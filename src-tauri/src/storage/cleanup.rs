//! Cleanup covers completed, pinned setup packages. Single-file removal
//! also accepts a model package validated by saved_download.
//! Recheck after moving to a private staging directory. Never recurse to erase
//! files added by another process, even on failure.
use super::*;

struct Preview {
    ticket: String,
    created: i64,
    ids: BTreeSet<String>,
}
#[derive(Default)]
pub(crate) struct Review {
    pub(super) lane: Mutex<()>,
    active: Mutex<Option<Preview>>,
}
fn ready(s: &Service, id: &str) -> Result<i64> {
    ensure!(
        !s.transfers.lock().unwrap().contains_key(id),
        "Attendi il completamento del trasferimento"
    );
    s.conn()?
        .query_row(
            "SELECT updated FROM transfers WHERE state='done' AND id=?",
            [id],
            |r| r.get(0),
        )
        .context("Pacchetto cambiato. Aggiorna il riepilogo")
}
fn mark_removed(db: &rusqlite::Connection, mid: &str, reviewed: Option<i64>) -> Result<()> {
    // Removing a file is not a new download. Keep its existing history
    // identity if visible and never resurrect an entry the user cleared.
    ensure!(
        db.execute(
            "UPDATE transfers SET state='removed',done=0,reason='Copia rimossa',updated=?1
             WHERE state='done' AND id=?2 AND (?3 IS NULL OR updated=?3)",
            rusqlite::params![now(), mid, reviewed],
        )? == 1,
        "Pacchetto cambiato. Aggiorna il riepilogo"
    );
    Ok(())
}
#[test]
fn removal_review_does_not_apply_to_a_later_attempt() -> Result<()> {
    let db = rusqlite::Connection::open_in_memory()?;
    db.execute_batch(
        "CREATE TABLE transfers(id TEXT, state TEXT, done INTEGER, updated INTEGER, reason TEXT);
         INSERT INTO transfers VALUES('sample', 'done', 8, 201, '');",
    )?;
    assert!(mark_removed(&db, "sample", Some(200)).is_err());
    assert!(db.has_row("SELECT 1 FROM transfers WHERE state='done' AND done=8", [])?);
    mark_removed(&db, "sample", Some(201))?;
    assert!(db.has_row(
        "SELECT 1 FROM transfers WHERE state='removed' AND done=0",
        []
    )?);
    Ok(())
}
fn verify(path: &Path, id: &str) -> Result<()> {
    checked_file(path)?;
    ensure!(
        file_hash(path)? == id,
        "Il pacchetto è cambiato. Pulizia bloccata"
    );
    Ok(())
}
struct Staged {
    dir: PathBuf,
    files: Vec<(PathBuf, PathBuf)>,
    committed: bool,
}
impl Staged {
    fn new(root: &Path) -> Result<Self> {
        // Retain the directory if a rename is blocked, never replace an existing file.
        let dir = tempfile::Builder::new()
            .prefix("recovery-")
            .tempdir_in(root)?
            .keep();
        Ok(Self {
            dir,
            files: Vec::new(),
            committed: false,
        })
    }
    fn stage(&mut self, path: &Path, id: &str) -> Result<()> {
        checked_file(path)?;
        let tmp = self.dir.join(models::digest_id(id)?);
        ensure!(!tmp.try_exists()?, "Pacchetto già presente");
        fs::rename(path, &tmp)?;
        self.files.push((path.to_owned(), tmp.clone()));
        verify(&tmp, id)
    }
    fn finish(mut self) -> Result<()> {
        self.committed = true;
        for (_, tmp) in &self.files {
            fs::remove_file(tmp)?
        }
        Ok(())
    }
}
impl Drop for Staged {
    fn drop(&mut self) {
        if !self.committed {
            for (path, tmp) in self.files.iter().rev() {
                if path.try_exists().is_ok_and(|v| !v) {
                    let _ = fs::rename(tmp, path);
                }
            }
        }
        let _ = fs::remove_dir(&self.dir);
    }
}
impl Service {
    pub(crate) fn remove_download_copy(&self, item: &Value, path: &Path) -> Result<()> {
        let mid = string(item, "id");
        let _backup = self
            .backup
            .busy
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Operazione di backup già attiva"))?;
        let reviewed = ready(self, mid)?;
        let mut retired = Staged::new(path.parent().context("Destinazione non raggiungibile")?)?;
        retired.stage(path, mid)?;
        // A retry can start while hashing a large file. Roll back the move
        // if the transfer, its destination or the database update changed.
        ensure!(
            ready(self, mid)? == reviewed
                && !path.try_exists()?
                && &self.saved_download(mid)? == item,
            "Pacchetto cambiato. Aggiorna il riepilogo"
        );
        mark_removed(&*self.conn()?, mid, Some(reviewed))?;
        retired
            .finish()
            .context("Alcuni file sono rimasti nella cartella di recupero")
    }

    pub(super) fn cache_entry(&self, mid: &str) -> Result<Option<Value>> {
        let item = if let Some(item) = components::pinned(mid) {
            item
        } else if let Some(item) = crate::devices::cuda_catalog()
            .as_array()
            .unwrap()
            .iter()
            .find(|it| it["id"] == mid)
        {
            item.clone()
        } else {
            return Ok(None);
        };
        let base = self.root.join("Componenti");
        let parent = base.join("Pacchetti");
        if !regular_dir(&self.root) || !regular_dir(&base) || !regular_dir(&parent) {
            return Ok(None);
        }
        let code = string(&item, "code");
        let mut uses = vec![];
        let path = if item["component"] == "cuda" {
            uses.push("CUDA");
            parent.join(format!("{mid}.zip"))
        } else {
            for (id, label) in [
                ("python", "Python"),
                ("torch-cpu", "PyTorch CPU"),
                ("torch-cu130", "PyTorch CUDA"),
                ("ffmpeg", "FFmpeg"),
                ("noca", "NVIDIA NOCA"),
            ] {
                if components::group(id)?.contains(&code) {
                    uses.push(label)
                }
            }
            let dir = parent.join(code);
            if !regular_dir(&dir) {
                return Ok(None);
            }
            dir.join(string(&item, "file"))
        };
        if checked_file(&path).is_err() || !path.metadata().is_ok_and(|m| item["bytes"] == m.len())
        {
            return Ok(None);
        }
        Ok(Some(
            json!({"id":mid,"name":item["name"],"file":item["file"],"bytes":item["bytes"],"uses":uses}),
        ))
    }
    fn checked_package(&self, mid: &str) -> Result<(Value, PathBuf)> {
        self.check_installer(false)?;
        ready(self, mid)?;
        let item = self
            .cache_entry(mid)?
            .context("Pacchetto cambiato. Aggiorna il riepilogo")?;
        let path = self.download_path(&models::catalog_item(mid)?)?;
        Ok((item, path))
    }
    pub(super) fn review_cache(&self, a: &Value) -> Result<Value> {
        let _step = self.begin_installer("storage")?;
        *self.storage.active.lock().unwrap() = None;
        let ids = a["ids"].as_array().context("Seleziona i pacchetti")?;
        ensure!(!ids.is_empty() && ids.len() <= 128, "Seleziona i pacchetti");
        let mut files = Vec::new();
        let mut selected = BTreeSet::new();
        let mut total = 0;
        for entry in ids {
            let mid = models::digest_id(entry.as_str().unwrap_or_default())?;
            ensure!(selected.insert(mid.to_owned()), "Pacchetto già presente");
            let (item, path) = self.checked_package(mid)?;
            verify(&path, mid)?;
            total += item["bytes"].as_u64().unwrap();
            files.push(item)
        }
        self.check_installer(false)?;
        let ticket = new_id();
        *self.storage.active.lock().unwrap() = Some(Preview {
            ticket: ticket.clone(),
            created: now(),
            ids: selected,
        });
        Ok(json!({"files":files,"bytes":total,"ticket":ticket}))
    }
    pub(super) fn clean_cache(&self, a: &Value) -> Result<Value> {
        ensure!(a["consent"] == true, "Conferma la pulizia");
        let _step = self.begin_installer("storage")?;
        let _backup = self
            .backup
            .busy
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Operazione di backup già attiva"))?;
        let preview = self
            .storage
            .active
            .lock()
            .unwrap()
            .take()
            .filter(|v| {
                v.ticket == string(a, "ticket") && (0..900_000).contains(&(now() - v.created))
            })
            .context("Rivedi la selezione prima della pulizia")?;
        let mut retired = Staged::new(&self.packages()?)?;
        let mut bytes = 0;
        for mid in &preview.ids {
            let (item, path) = self.checked_package(mid)?;
            retired.stage(&path, mid)?;
            bytes += item["bytes"].as_u64().unwrap();
        }
        self.check_installer(false)?;
        {
            let mut db = self.conn()?;
            let tx = db.transaction()?;
            for mid in &preview.ids {
                mark_removed(&tx, mid, None)?;
            }
            tx.commit()?;
        }
        retired
            .finish()
            .context("Alcuni file sono rimasti nella cartella di recupero")?;
        Ok(json!({"bytes":bytes,"count":preview.ids.len()}))
    }
}
