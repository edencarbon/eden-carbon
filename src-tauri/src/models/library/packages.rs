//! Restore a missing engine package only at its original profile destination.
//! Neither the source path nor a replacement URL is accepted from the webview.
use super::*;
use crate::storage::relocate::{pin_directories, pin_directory};

mod removal;
#[cfg(test)]
mod tests;
mod visual;

const OCCUPIED: &str =
    "Destinazione occupata o non accessibile. Controlla i file locali e riprova.";
const COPY: &str = "Copia non riuscita. Controlla lo spazio libero e i permessi della cartella.";
const SOURCE: &str = "Scegli un file su un disco locale senza collegamenti";

fn engine(item: &Value) -> bool {
    item["origin"] == "hf"
        && item["external"] == true
        && matches!(string(item, "container"), "Basalt" | "Strata")
        && item["component"].is_null()
        && item["weightkit"].is_null()
        && !comfypack::reserved(string(item, "id"))
}

fn absent(path: &Path) -> bool {
    path.symlink_metadata()
        .is_err_and(|e| e.kind() == ErrorKind::NotFound)
}

struct Destination {
    path: PathBuf,
    partial: PathBuf,
    _pins: Vec<fs::File>,
}
impl Destination {
    fn check(&self) -> Result<()> {
        ensure!(absent(&self.path) && absent(&self.partial), OCCUPIED);
        Ok(())
    }
}

fn reviewed(item: &Value) -> Value {
    json!({
        "repo":item["repo"], "revision":item["revision"], "file":item["file"],
        "container":item["container"], "bytes":item["bytes"], "license":item["license"]
    })
}

impl Service {
    // A blocked file, a junction or a sharing error never counts as absence.
    // Inventory must not recreate a removed folder. Only the confirmed action
    // may create a missing component under its already pinned parent.
    fn package_slot(&self, item: &Value, create: bool) -> Result<Option<Destination>> {
        ensure!(engine(item) || visual::supported(string(item, "id")), STALE);
        let path = self.model_package_path(item)?;
        let partial = path.with_file_name(format!("{}.part", string(item, "id")));
        let mut current = self.root.clone();
        let mut pins = pin_directories(&current).context(OCCUPIED)?;
        let relative = path.parent().context(OCCUPIED)?.strip_prefix(&self.root)?;
        for part in relative.components() {
            let std::path::Component::Normal(name) = part else {
                bail!(OCCUPIED);
            };
            current.push(name);
            if absent(&current) {
                if !create {
                    return Ok(None);
                }
                fs::create_dir(&current).context(OCCUPIED)?;
            }
            pins.push(pin_directory(&current).context(OCCUPIED)?);
        }
        let dest = Destination {
            path,
            partial,
            _pins: pins,
        };
        dest.check()?;
        Ok(Some(dest))
    }

    pub(super) fn can_restore_package(&self, item: &Value) -> bool {
        engine(item) && self.package_slot(item, false).is_ok()
    }

    fn restore_record(&self, db: &Connection, a: &Value) -> Result<Value> {
        ensure!(a["consent"] == true, "Conferma prima di importare");
        ensure!(
            a.as_object().is_some_and(|obj| obj.len() == 8
                && obj.keys().all(|key| matches!(
                    key.as_str(),
                    "project"
                        | "chat"
                        | "profile"
                        | "id"
                        | "updated"
                        | "source"
                        | "review"
                        | "consent"
                )))
                && matches!(string(a, "source"), "local" | "download"),
            STALE
        );
        scope(db, &json!({"project":a["project"],"chat":a["chat"]}), false)?;
        let profile = setting(db, "profile");
        ensure!(profile["id"] == id(a, "profile")?, STALE);
        ensure!(
            !self.emergency.load(SeqCst) && !self.closing.load(SeqCst),
            STOPPED
        );
        if a["source"] == "download" {
            ensure!(
                !self.offline.load(SeqCst) && profile["offline"] != true,
                "Solo locale attivo"
            );
            ensure!(!self.paused.load(SeqCst), "Trasferimento fermato");
        }
        let mid = digest_id(string(a, "id"))?;
        let updated = a["updated"].as_i64().context(STALE)?;
        if visual::supported(mid) {
            ensure!(a["source"] == "download", STALE);
            let missing = a["review"]["missing"] == true;
            let (item, stamp) = visual::receipt(db, mid, missing)?;
            let mut review = reviewed(&item);
            if missing {
                review["missing"] = json!(true);
            }
            ensure!(updated == stamp && a["review"] == review, STALE);
            return Ok(item);
        }
        let (raw, bytes): (String, i64) = db
            .query_row(
                "SELECT meta,size FROM transfers WHERE id=?1 AND updated=?2 AND state='done'
             AND done=size AND NOT EXISTS(SELECT 1 FROM models WHERE id=?1)",
                params![mid, updated],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .context(STALE)?;
        let item = parse(&raw);
        ensure!(
            item["id"] == mid
                && item["bytes"] == bytes
                && engine(&item)
                && a["review"] == reviewed(&item),
            STALE
        );
        crate::hub::validate_item(&item).context(STALE)?;
        Ok(item)
    }

    pub(in crate::models) fn restore_package(self: &Arc<Self>, a: &Value) -> Result<Value> {
        let item = self.restore_record(&*self.conn()?, a)?;
        let mid = string(&item, "id");
        ensure!(!self.transfers.lock().unwrap().contains_key(mid), STALE);
        if a["source"] == "download" {
            // Hold the original GGUF at its registered location during
            // admission. A disconnected secondary disk is not a valid base.
            let _base = if mid == crate::qwenvision::PROJECTOR_ID {
                let admission = self.relocate.admit()?;
                ensure!(self.root.join("Modelli").is_dir(), STALE);
                let text = crate::qwenvision::registered_text(self).context(STALE)?;
                Some((admission, text))
            } else {
                None
            };
            let slot = self.package_slot(&item, true)?.context(OCCUPIED)?;
            // Admission reserves this digest first. A concurrent transfer,
            // profile change or newly reconnected file invalidates the plan.
            return self.enqueue_file(item.clone(), Intent::Fresh, || {
                ensure!(self.restore_record(&*self.conn()?, a)? == item, STALE);
                slot.check()
            });
        }
        self.package_slot(&item, false)?;
        let kind = string(&item, "container");
        let Some(src) = self
            .file_dialog()
            .set_title(format!("EDEN Carbon · {kind}"))
            .add_filter(kind, &[&kind.to_ascii_lowercase()])
            .pick_file()
        else {
            return Ok(Value::Null);
        };
        self.restore_selected(a, &src)
    }

    fn restore_selected(&self, a: &Value, src: &Path) -> Result<Value> {
        ensure!(a["source"] == "local", STALE);
        let item = self.restore_record(&*self.conn()?, a)?;
        let mid = string(&item, "id");
        let _admission = self.relocate.admit()?;
        let _backup = self
            .backup
            .busy
            .try_lock()
            .map_err(|_| anyhow::anyhow!(STALE))?;
        self.with_repair_slot(mid, |flag| self.copy_package(a, &item, src, flag))
    }

    fn copy_package(&self, a: &Value, item: &Value, src: &Path, flag: &AtomicU8) -> Result<Value> {
        let bytes = item["bytes"].as_u64().context(STALE)?;
        let mid = string(item, "id");
        ensure!(
            src.extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case(string(item, "container"))),
            INVALID
        );
        let _source_pins = pin_directories(src.parent().context(SOURCE)?).context(SOURCE)?;
        let meta = src.symlink_metadata().context(SOURCE)?;
        ensure!(
            meta.is_file() && meta.file_attributes() & (0x400 | 0x1000 | 0x40000 | 0x400000) == 0,
            SOURCE
        );
        let input = Local::Package(locked_local_input(src).context(SOURCE)?);
        let mut reader = input.reader(bytes)?;
        let dest = self.package_slot(item, true)?.context(OCCUPIED)?;
        space_ok(&self.root, bytes).context("Spazio insufficiente per la copia")?;
        let mut tmp =
            tempfile::NamedTempFile::new_in(dest.path.parent().context(OCCUPIED)?).context(COPY)?;
        let active =
            || !self.emergency.load(SeqCst) && !self.closing.load(SeqCst) && flag.load(SeqCst) == 0;
        let mut hash = Sha256::new();
        let mut buf = vec![0u8; 1024 * 1024];
        let mut copied = 0u64;
        let mut clock = Instant::now();
        loop {
            ensure!(active(), STOPPED);
            let n = reader.read(&mut buf).context(COPY)?;
            if n == 0 {
                break;
            }
            copied += n as u64;
            ensure!(copied <= bytes, INVALID);
            hash.update(&buf[..n]);
            tmp.write_all(&buf[..n]).context(COPY)?;
            if clock.elapsed().as_millis() >= 200 {
                self.emit(json!({"kind":"import","done":copied,"size":bytes}));
                clock = Instant::now();
            }
        }
        ensure!(
            copied == bytes && format!("{:x}", hash.finalize()) == mid,
            INVALID
        );
        tmp.as_file().sync_all().context(COPY)?;
        // A successful copy repairs the original registration as-is. Do not
        // INSERT OR REPLACE the receipt or re-create a cleared history row.
        let db = self.conn()?;
        ensure!(&self.restore_record(&db, a)? == item && active(), STALE);
        dest.check()?;
        tmp.persist_noclobber(&dest.path)
            .map_err(|e| e.error)
            .context(OCCUPIED)?;
        Ok(json!({"id":mid}))
    }
}
