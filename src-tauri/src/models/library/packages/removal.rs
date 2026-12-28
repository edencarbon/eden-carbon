//! Remove only the local Hub copy or pinned component asset. A GGUF import
//! source and a WeightKit export are never accepted as removal paths.
use super::*;
use crate::{qwenvision, vision};

#[cfg(test)]
mod gguf_tests;

const BUSY: &str =
    "Il pacchetto è in uso. Attendi la fine del lavoro o arresta il servizio e riprova.";
const CONFIRM: &str = "Conferma la rimozione e attendi il download";
const UNAVAILABLE: u32 = FILE_ATTRIBUTE_REPARSE_POINT | 0x1000 | 0x40000 | 0x400000;
const READ_ONLY: &str = "Il file è di sola lettura. Il modello resta nella libreria.";
const CHANGED: &str = "Il file è stato modificato. Rimozione automatica bloccata";
const RESIDUE: &str = "Rimozione precedente da verificare";

fn receipt(db: &Connection, a: &Value, item: &Value) -> Result<i64> {
    // Older callers did not supply the optional review timestamp or UI scope.
    if a.get("project").is_some() || a.get("chat").is_some() {
        scope(db, &json!({"project":a["project"],"chat":a["chat"]}), false)?;
    }
    let mid = string(item, "id");
    let (meta, updated): (String, i64) = db
        .query_row(
            "SELECT meta,updated FROM transfers
             WHERE id=?1 AND size=?2 AND done=size AND state='done'
               AND NOT EXISTS(SELECT 1 FROM models WHERE id=?1)",
            params![mid, item["bytes"].as_i64().context(STALE)?],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .context(STALE)?;
    ensure!(
        parse(&meta) == *item
            && a.get("updated")
                .is_none_or(|value| value.as_i64() == Some(updated)),
        STALE
    );
    Ok(updated)
}

fn removal_handle(path: &Path) -> Result<fs::File> {
    const READ_DELETE: u32 = 0x8000_0000 | 0x0001_0000;
    fs::File::options()
        .read(true)
        .access_mode(READ_DELETE)
        .share_mode(0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
        .context(BUSY)
}

fn disposition(file: &fs::File, remove: bool) -> Result<()> {
    let info = FILE_DISPOSITION_INFO {
        DeleteFile: remove.into(),
    };
    // SAFETY: this live, exclusive file owns the inspected handle. The
    // initialized disposition remains valid for the duration of this call.
    ensure!(
        unsafe {
            SetFileInformationByHandle(
                file.as_raw_handle(),
                FileDispositionInfo,
                std::ptr::from_ref(&info).cast(),
                std::mem::size_of::<FILE_DISPOSITION_INFO>() as u32,
            )
        } != 0,
        BUSY
    );
    Ok(())
}

// Do not retire a registration until Windows has accepted the deletion
// of the very same exclusive handle we verified. Undo the mark if SQL fails.
fn commit_file_removal(tx: rusqlite::Transaction<'_>, file: fs::File, path: &Path) -> Result<()> {
    disposition(&file, true)?;
    if let Err(error) = tx.commit() {
        disposition(&file, false)?;
        return Err(error.into());
    }
    drop(file);
    ensure!(absent(path), BUSY);
    Ok(())
}

impl Service {
    // The caller holds relocation admission, the backup guard and runtime
    // lane. Reserve this digest as well, but never hold SQLite during SHA-256.
    pub(in crate::models) fn remove_registered_gguf(&self, a: &Value) -> Result<Value> {
        let mid = digest_id(string(a, "id"))?;
        let bytes = a["bytes"].as_u64().context(STALE)?;
        crate::models::removal::require_clear(&*self.conn()?, a)?;
        let path = self.model_file(mid)?;
        self.with_repair_slot(mid, |flag| {
            let _pins = pin_directories(path.parent().context(INVALID)?)?;
            // Older versions could leave a renamed file after an interruption.
            // Never replace, delete or adopt that file in this operation.
            let residue = path.with_extension("removing");
            ensure!(absent(&residue), RESIDUE);
            let stopped = || {
                flag.load(SeqCst) != 0 || self.closing.load(SeqCst) || self.emergency.load(SeqCst)
            };
            let held = if absent(&path) {
                None
            } else {
                let meta = path.symlink_metadata()?;
                ensure!(
                    meta.is_file() && meta.file_attributes() & UNAVAILABLE == 0,
                    CHANGED
                );
                ensure!(!meta.permissions().readonly(), READ_ONLY);
                crate::storage::relocate::check_removal(&path)?;
                let file = removal_handle(&path)?;
                let current = file.metadata()?;
                ensure!(!current.permissions().readonly(), READ_ONLY);
                ensure!(
                    current.file_attributes() & UNAVAILABLE == 0
                        && single_partial_len(&file)? == bytes
                        && self.hash_model_until(&file, bytes, stopped)? == mid,
                    CHANGED
                );
                Some(file)
            };
            let mut db = self.conn()?;
            let tx = db.transaction()?;
            crate::models::removal::require_clear(&tx, a)?;
            ensure!(absent(&residue), RESIDUE);
            ensure!(
                tx.execute("DELETE FROM models WHERE id=?", [mid])? == 1,
                STALE
            );
            tx.execute(
                "UPDATE transfers SET state='removed',done=0,reason='Copia rimossa' WHERE id=?",
                [mid],
            )?;
            tx.execute(
                "UPDATE settings SET value=json_set(value,'$.model','')
                 WHERE key LIKE 'options:%' AND json_extract(value,'$.model')=?",
                [mid],
            )?;
            if setting(&tx, "defaultModel") == mid {
                set(&tx, "defaultModel", &json!(""))?;
            }
            ensure!(!stopped(), STOPPED);
            if let Some(file) = held {
                ensure!(single_partial_len(&file)? == bytes, CHANGED);
                commit_file_removal(tx, file, &path)?;
            } else {
                // Preserve the existing cleanup of an already absent original.
                ensure!(absent(&path), STALE);
                tx.commit()?;
            }
            Ok(Value::Null)
        })
    }

    // Return false only for unrelated download kinds, which retain their
    // existing cleanup flow. A rejected model never falls back to it.
    pub(in crate::models) fn remove_model_package(&self, a: &Value, item: &Value) -> Result<bool> {
        let mid = string(item, "id");
        let runtime =
            crate::components::pinned(mid).filter(|pin| runtime_package(string(pin, "code")));
        if !matches!(string(item, "container"), "Basalt" | "Strata")
            && !visual::supported(mid)
            && item["weightkit"] != true
            && runtime.is_none()
        {
            return Ok(false);
        }
        ensure!(a["consent"] == true, CONFIRM);
        ensure!(
            a.as_object().is_some_and(|o| o.keys().all(|k| {
                matches!(
                    k.as_str(),
                    "project" | "chat" | "id" | "updated" | "consent"
                )
            })) && a["id"] == mid
                && item["ticket"].is_null(),
            STALE
        );
        if let Some(pin) = &runtime {
            // These assets are installed in place. A legacy or bulk cleanup
            // request cannot stand in for review of this specific receipt.
            ensure!(
                item == pin
                    && item["component"] == "package"
                    && item["origin"] == "vendor"
                    && a.as_object().is_some_and(|o| o.len() == 5)
                    && a["updated"].as_i64().is_some_and(|stamp| stamp > 0),
                STALE
            );
        } else {
            ensure!(
                item["external"] == true && item["component"].is_null(),
                STALE
            );
            match mid {
                qwenvision::PROJECTOR_ID => {
                    qwenvision::check_projector_package(item).context(STALE)?
                }
                vision::DETECTOR_ID => vision::check_detector_receipt(item).context(STALE)?,
                _ => ensure!(engine(item) || item["weightkit"] == true, STALE),
            }
        }
        // model_package_path checks the Hub receipt and all WeightKit pins.
        // In particular it never creates folders for a missing file.
        let path = self.model_package_path(item)?;
        let reviewed = receipt(&*self.conn()?, a, item)?;
        let _admission = self.relocate.admit()?;
        let _backup = self
            .backup
            .busy
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Operazione di backup già attiva"))?;
        // The installer lane also covers NOCA, vision, generation, WeightKit
        // copy and startup. Basalt retains its source after leaving that lane.
        let _step = self.begin_installer("remove")?;
        ensure!(!self.managed.uses_package(mid), BUSY);
        self.with_repair_slot(mid, |flag| {
            let _pins = pin_directories(path.parent().context(INVALID)?).context(INVALID)?;
            let partial = if runtime.is_some() {
                path.with_extension("part")
            } else {
                path.with_file_name(format!("{mid}.part"))
            };
            let meta = path.symlink_metadata().context(INVALID)?;
            ensure!(
                absent(&partial) && meta.is_file() && meta.file_attributes() & UNAVAILABLE == 0,
                INVALID
            );
            let file = removal_handle(&path)?;
            let bytes = item["bytes"].as_u64().context(INVALID)?;
            let stopped = || flag.load(SeqCst) != 0 || self.check_installer(false).is_err();
            ensure!(
                file.metadata()?.file_attributes() & UNAVAILABLE == 0
                    && single_partial_len(&file).context(INVALID)? == bytes
                    && self.hash_model_until(&file, bytes, stopped)? == mid,
                INVALID
            );
            ensure!(!self.managed.uses_package(mid), BUSY);
            let mut db = self.conn()?;
            let tx = db.transaction()?;
            ensure!(
                receipt(&tx, a, item)? == reviewed
                    && absent(&partial)
                    && single_partial_len(&file).context(INVALID)? == bytes,
                STALE
            );
            Self::retire_model_receipt(&tx, mid, reviewed)?;
            ensure!(!stopped(), STOPPED);
            commit_file_removal(tx, file, &path)?;
            Ok(Value::Null)
        })?;
        Ok(true)
    }
}
