//! A component may already have its final name when Windows closes EDEN
//! before the last receipt update. This path can only repair that receipt.
use super::*;
use crate::storage::relocate::pin_directories;

#[cfg(test)]
mod tests;

const INCOMPLETE: &str = "Manca il pacchetto completo. Riprendi il download quando sei online.";
const MIXED: &str = "Sono presenti sia il file finale sia quello parziale. Controlla la cartella prima di procedere.";

fn receipt(db: &Connection, a: &Value, pin: &Value) -> Result<(String, i64, String)> {
    scope(
        db,
        &json!({"project":a["project"], "chat":a["chat"]}),
        false,
    )?;
    ensure!(setting(db, "profile")["id"] == id(a, "profile")?, STALE);
    let updated = a["updated"].as_i64().filter(|v| *v > 0).context(STALE)?;
    let row: (String, i64, String) = db
        .query_row(
            "SELECT state,done,meta FROM transfers
             WHERE id=?1 AND updated=?2 AND size=?3 AND done BETWEEN 0 AND size
               AND (state IN ('error','paused') OR (state='cancelled' AND done=0))
               AND NOT EXISTS(SELECT 1 FROM models WHERE id=?1)",
            params![
                string(pin, "id"),
                updated,
                pin["bytes"].as_i64().context(STALE)?
            ],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .context(STALE)?;
    // saved_download normalizes vendor records. Recovery instead checks the
    // original receipt, including its exact source, revision and file name.
    ensure!(parse(&row.2) == *pin, STALE);
    Ok(row)
}

fn no_partial(path: &Path) -> bool {
    path.with_extension("part")
        .symlink_metadata()
        .is_err_and(|e| e.kind() == ErrorKind::NotFound)
}

impl Service {
    // On reopening, an interrupted final rename can look like a paused
    // download. Cancelling it deliberately removes only the .part file.
    // Offer a local check for the surviving final name, never for a partial.
    // This metadata-only hint does not make the package ready for use.
    pub(crate) fn cancelled_package_checks(&self, pins: &[Value]) -> Result<Value> {
        let ids: Vec<_> = pins.iter().map(|pin| string(pin, "id")).collect();
        let cancelled = rows(
            &*self.conn()?,
            "SELECT id,updated,size,meta meta_json FROM transfers t
             WHERE state='cancelled' AND done=0 AND updated>0
               AND id IN (SELECT value FROM json_each(?))
               AND NOT EXISTS(SELECT 1 FROM models WHERE id=t.id)",
            [serde_json::to_string(&ids)?],
        )?;
        let mut offers = json!({});
        for row in cancelled {
            let mid = string(&row, "id");
            let Some(pin) = pins.iter().find(|pin| pin["id"] == mid) else {
                continue;
            };
            if row["meta"] != *pin
                || row["size"] != pin["bytes"]
                || pin["component"] != "package"
                || pin["origin"] != "vendor"
                || crate::components::package_issue(&self.root, pin).is_some()
            {
                continue;
            }
            // Derive the entire path from the compiled pin, never the row.
            let file = self
                .root
                .join("Componenti/Pacchetti")
                .join(string(pin, "code"))
                .join(string(pin, "file"));
            if no_partial(&file) {
                offers[mid] = row["updated"].clone();
            }
        }
        Ok(offers)
    }

    pub(in crate::models) fn recheck_package(&self, a: &Value) -> Result<Value> {
        let mid = digest_id(string(a, "id"))?;
        let pin = crate::components::pinned(mid).context(STALE)?;
        self.recheck_pinned_package(a, &pin)
    }

    // Production callers supply only the compiled catalog entry above.
    // An isolated test can substitute a tiny, in-memory fixture for that pin.
    fn recheck_pinned_package(&self, a: &Value, pin: &Value) -> Result<Value> {
        let mid = digest_id(string(a, "id"))?;
        ensure!(
            a["consent"] == true
                && a.as_object().is_some_and(|o| o.len() == 6)
                && pin["id"] == mid
                && pin["component"] == "package"
                && pin["origin"] == "vendor"
                && pin["external"] != true
                && pin["weightkit"].is_null()
                && pin["ticket"].is_null()
                && !comfypack::reserved(mid),
            STALE
        );
        let expected = receipt(&*self.conn()?, a, pin)?;
        let _admission = self.relocate.admit()?;
        let _backup = self
            .backup
            .busy
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Operazione di backup già attiva"))?;
        let _step = self.begin_installer("test")?;
        self.with_repair_slot(mid, |flag| {
            let stopped =
                || self.transfer_stopped(flag, true) || self.check_installer(false).is_err();
            ensure!(!stopped(), STOPPED);
            // Never call download_path here. A missing folder must stay
            // missing. Only the final catalog file may be opened for reading.
            let folder = self
                .root
                .join("Componenti/Pacchetti")
                .join(string(pin, "code"));
            let path = folder.join(string(pin, "file"));
            match crate::components::package_issue(&self.root, pin) {
                Some("missing") => bail!(INCOMPLETE),
                Some(_) => bail!(INVALID),
                None => (),
            }
            let _pins = pin_directories(&folder).context(INVALID)?;
            ensure!(no_partial(&path), MIXED);
            let local = Local::Package(locked_local_input(&path).context(INVALID)?);
            let bytes = pin["bytes"].as_u64().context(INVALID)?;
            let file = local.reader(bytes)?;
            ensure!(
                file.metadata()?.file_attributes() & (0x400 | 0x1000 | 0x40000 | 0x400000) == 0
                    && self.hash_model_until(file, bytes, stopped)? == mid,
                INVALID
            );
            ensure!(no_partial(&path), MIXED);
            local.reader(bytes)?;
            let mut db = self.conn()?;
            let tx = db.transaction()?;
            ensure!(receipt(&tx, a, pin)? == expected, STALE);
            ensure!(
                tx.execute(
                    "UPDATE transfers SET state='done', done=size, updated=?, reason='Copia verificata'
                     WHERE id=?",
                    params![now(), mid],
                )? == 1,
                STALE
            );
            // A paused attempt is finishing for the first time. Failed and
            // cancelled attempts keep their history entry, including a cleared one.
            if expected.0 == "paused" {
                tx.execute("INSERT INTO download_history(id) VALUES(?)", [mid])?;
            }
            ensure!(!stopped(), STOPPED);
            tx.commit()?;
            drop(local);
            Ok(json!({"id":mid}))
        })
    }
}
