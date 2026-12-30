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

// Show every setup recipe that can reuse this cached archive, even when its
// runtime is already installed. Only the pinned CUDA libraries are shared
// with Basalt. Its setup alias is never a separate file or transfer.
fn package_uses(item: &Value) -> Result<Vec<&'static str>> {
    let mut uses = Vec::new();
    let code = if item["component"] == "cuda" {
        uses.push("CUDA");
        if item["id"] != components::pin("basalt-cuda")?["id"] {
            return Ok(uses);
        }
        "basalt-cuda"
    } else {
        string(item, "code")
    };
    for (group, label) in [
        ("python", "Python"),
        ("torch-cpu", "PyTorch CPU"),
        ("torch-cu130", "PyTorch CUDA"),
        ("ffmpeg", "FFmpeg"),
        ("noca", "NVIDIA NOCA"),
        ("basalt", "Basalt"),
        ("omnivision", "OmniVision-2"),
        ("strata", "Strata"),
        ("whisper", "Whisper"),
        ("voice-kit", "CarbonVoice-1"),
        ("recall-e5", "Multilingual E5 Small"),
    ] {
        if components::group(group)?.contains(&code) {
            uses.push(label);
        }
    }
    Ok(uses)
}

impl Service {
    // Keep the transfer's history identity. Only grants for the retired
    // digest are invalidated, in the same transaction as the receipt.
    pub(crate) fn retire_model_receipt(
        tx: &rusqlite::Transaction<'_>,
        mid: &str,
        updated: i64,
    ) -> Result<()> {
        mark_removed(tx, mid, Some(updated))?;
        if components::pinned(mid).is_some_and(|p| models::runtime_package(string(&p, "code"))) {
            // Removing a component asset must not change any chat engine
            // settings, even if a stale launch grant mentions that ID.
            return Ok(());
        }
        tx.execute(
            "DELETE FROM settings
             WHERE (key='managedBasalt' OR key GLOB 'managedBasaltLast:*'
                    OR key GLOB 'managedAuto:*' OR key GLOB 'managedEffort:*')
               AND CASE WHEN json_valid(value) THEN json_extract(value,'$.id') END=?1",
            [mid],
        )?;
        Ok(())
    }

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
            // A cleanup review can never authorize removal of live data or
            // Whisper's CLI. Single-file removal checks the exact receipt.
            if models::runtime_package(string(&item, "code")) {
                return Ok(None);
            }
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
        let path = if item["component"] == "cuda" {
            parent.join(format!("{mid}.zip"))
        } else {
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
        let uses = package_uses(&item)?;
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

#[test]
fn storage_counts_live_packages_separately_and_preserves_partial_files() -> Result<()> {
    let mut codes = components::group("voice-kit")?;
    codes.extend(["whisper-tiny", "recall-e5"]);
    for code in codes {
        let pin = components::pin(code)?;
        let path = Path::new("Componenti/Pacchetti")
            .join(code)
            .join(string(pin, "file"));
        let expected = match code {
            "whisper" => "runtimes",
            "espeak-ng" | "omnivision" | "python" | "numpy" | "flatbuffers" | "protobuf"
            | "packaging" => "packages",
            _ => "models",
        };
        assert_eq!(category(&path), expected, "{code}");
        assert_eq!(category(&path.with_extension("part")), "partial");
        assert_eq!(category(&path.with_file_name("other.bin")), "packages");
    }
    Ok(())
}

#[test]
fn retiring_voice_data_preserves_unrelated_engine_settings() -> Result<()> {
    let mut db = rusqlite::Connection::open_in_memory()?;
    db.execute_batch(
        "CREATE TABLE transfers(id TEXT, state TEXT, done INTEGER, updated INTEGER, reason TEXT);
         CREATE TABLE settings(key TEXT, value TEXT);",
    )?;
    let mid = string(components::pin("voice-kit")?, "id");
    db.execute("INSERT INTO transfers VALUES(?, 'done', 8, 201, '')", [mid])?;
    db.execute(
        "INSERT INTO settings VALUES('managedBasalt', ?)",
        [json!({"id":mid}).to_string()],
    )?;
    let tx = db.transaction()?;
    Service::retire_model_receipt(&tx, mid, 201)?;
    tx.commit()?;
    assert!(db.has_row(
        "SELECT 1 FROM transfers WHERE state='removed' AND done=0",
        []
    )?);
    assert!(db.has_row("SELECT 1 FROM settings WHERE key='managedBasalt'", [])?);
    Ok(())
}

#[test]
fn cache_labels_cover_shared_dependencies_and_standalone_packages() -> Result<()> {
    let labels = |code: &str| package_uses(components::pin(code)?);
    assert_eq!(
        labels("python")?,
        [
            "Python",
            "PyTorch CPU",
            "PyTorch CUDA",
            "Basalt",
            "OmniVision-2",
            "CarbonVoice-1"
        ]
    );
    assert_eq!(
        labels("numpy")?,
        ["Basalt", "OmniVision-2", "CarbonVoice-1"]
    );
    assert_eq!(
        labels("typing-extensions")?,
        ["PyTorch CPU", "PyTorch CUDA"]
    );
    assert_eq!(labels("jinja2")?, ["PyTorch CPU", "PyTorch CUDA", "Basalt"]);
    assert_eq!(labels("ffmpeg")?, ["FFmpeg"]);
    assert_eq!(labels("basalt-ffmpeg")?, ["Basalt"]);
    assert_eq!(labels("strata")?, ["Strata"]);
    assert_eq!(labels("recall-e5")?, ["Multilingual E5 Small"]);
    assert_eq!(labels("whisper")?, ["Whisper", "CarbonVoice-1"]);
    assert_eq!(labels("whisper-tiny")?, ["Whisper"]);
    assert_eq!(labels("espeak-ng")?, ["CarbonVoice-1"]);
    assert_eq!(labels("whisper-turbo")?, ["CarbonVoice-1"]);
    assert_eq!(labels("voice-kit")?, ["CarbonVoice-1"]);
    for (group, label) in [
        ("basalt", "Basalt"),
        ("omnivision", "OmniVision-2"),
        ("voice-kit", "CarbonVoice-1"),
        ("noca", "NVIDIA NOCA"),
    ] {
        for code in components::group(group)? {
            let uses = labels(code)?;
            assert!(uses.contains(&label), "{code} missing {label}");
            assert_eq!(uses.iter().collect::<BTreeSet<_>>().len(), uses.len());
        }
    }
    Ok(())
}

#[test]
fn cache_labels_distinguish_cuda_libraries_from_the_inference_backend() -> Result<()> {
    let shared = components::pin("basalt-cuda")?;
    let catalog = crate::devices::cuda_catalog();
    let entries = catalog.as_array().unwrap();
    assert!(entries.len() > 1);
    let mut matched = 0;
    for item in entries {
        if item["id"] == shared["id"] {
            matched += 1;
            assert_eq!(package_uses(item)?, ["CUDA", "Basalt"]);
            assert_eq!(package_uses(item)?, package_uses(shared)?);
        } else {
            assert_eq!(package_uses(item)?, ["CUDA"]);
        }
    }
    assert_eq!(matched, 1);
    Ok(())
}
