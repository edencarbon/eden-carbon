//! Explicit, offline repair of model registrations. Only files with a
//! matching record in this profile can be addressed, never a path from JS.
use super::*;
use crate::{media::locked_local_input, storage::relocate::Target};
use rusqlite::Connection;
use sha2::{Digest, Sha256};
use std::collections::HashSet;

mod local_receipt;
mod packages;
mod published;
mod qwen_receipt;
#[cfg(test)]
mod runtime_packages;

pub(super) use published::publish_model;

const STALE: &str = "Elenco cambiato. Aggiorna i file locali e riprova.";
const INVALID: &str = "Il file non corrisponde al download. La copia è rimasta invariata.";
const STOPPED: &str = "Importazione interrotta";

fn inventory_receipts(db: &Connection) -> Result<Vec<Value>> {
    // A previous deletion is final. Only a separate, successful reimport of
    // the pinned GGUF can make its original vision receipt relevant again.
    rows(
        db,
        "SELECT id,updated,state,size,done,meta meta_json FROM transfers
         WHERE state IN ('done','paused','error') OR (state='cancelled' AND done=0)
         OR (state='removed' AND done=0 AND id=?1
             AND EXISTS(SELECT 1 FROM models WHERE models.id=transfers.id))",
        [crate::qwenvision::TEXT_ID],
    )
}

pub(super) fn scope(db: &Connection, a: &Value, recover: bool) -> Result<()> {
    let project = id(a, "project")?;
    let chat = id(a, "chat")?;
    ensure!(
        a.as_object().is_some_and(|o| o.keys().all(|k| {
            matches!(k.as_str(), "project" | "chat")
                || recover && matches!(k.as_str(), "id" | "updated" | "consent")
        })) && setting(db, "project") == project
            && setting(db, &format!("chat:{project}")) == chat,
        STALE
    );
    ensure_chat(db, project, chat)
}

enum Local {
    Text(Target),
    Package(fs::File),
}

fn component_model(meta: &Value) -> bool {
    meta["component"] == "package"
        && meta["origin"] == "vendor"
        && weight_package(string(meta, "code"))
}

impl Local {
    fn reader(&self, bytes: u64) -> Result<&fs::File> {
        match self {
            Self::Text(target) => target.reader(bytes),
            Self::Package(file) => {
                let mut info = BY_HANDLE_FILE_INFORMATION::default();
                // SAFETY: this open file owns its handle and info is an initialized output buffer.
                let ok = unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) };
                ensure!(
                    ok != 0 && info.nNumberOfLinks == 1 && file.metadata()?.len() == bytes,
                    INVALID
                );
                Ok(file)
            }
        }
    }
}

impl Service {
    pub(super) fn may_have_copy(&self, src: &Path, bytes: u64) -> Result<bool> {
        // A selected unregistered digest-named file in the models folder
        // should also be reusable without another full file's free space.
        Ok(src
            .file_stem()
            .and_then(|v| v.to_str())
            .is_some_and(|v| digest_id(v).is_ok())
            || self.conn()?.has_row(
                "SELECT 1 FROM models WHERE bytes=?1 UNION ALL SELECT 1 FROM transfers
                 WHERE size=?1 AND state IN ('done','paused','error') LIMIT 1",
                [bytes as i64],
            )?)
    }

    pub(super) fn hash_model(&self, file: &fs::File, bytes: u64) -> Result<String> {
        self.hash_model_until(file, bytes, || false)
    }

    fn hash_model_until(
        &self,
        mut file: &fs::File,
        bytes: u64,
        stopped: impl Fn() -> bool,
    ) -> Result<String> {
        let mut digest = Sha256::new();
        let mut buf = vec![0u8; 1024 * 1024];
        let mut n = 0;
        loop {
            ensure!(
                !self.emergency.load(SeqCst) && !self.closing.load(SeqCst) && !stopped(),
                STOPPED
            );
            let size = file.read(&mut buf)?;
            if size == 0 {
                break;
            }
            n += size as u64;
            ensure!(n <= bytes, INVALID);
            digest.update(&buf[..size]);
        }
        ensure!(n == bytes, INVALID);
        Ok(format!("{:x}", digest.finalize()))
    }

    // Reconstruct paths without creating absent package folders or looking
    // for copies that a user may have exported to another program.
    fn model_package_path(&self, item: &Value) -> Result<PathBuf> {
        if item["component"] == "package" && runtime_package(string(item, "code")) {
            let pin = crate::components::pin(string(item, "code"))?;
            ensure!(item == pin, INVALID);
            return Ok(self
                .root
                .join("Componenti/Pacchetti")
                .join(string(pin, "code"))
                .join(string(pin, "file")));
        }
        if item["weightkit"] == true {
            comfypack::validate_weight(item)?;
        }
        crate::hub::validate_item(item)?;
        ensure!(item["external"] == true, INVALID);
        let key = hash(format!("{}@{}", string(item, "repo"), string(item, "revision")).as_bytes());
        Ok(self
            .root
            .join("Modelli/Pacchetti")
            .join(&key[..20])
            .join(string(item, "file")))
    }

    // Generic repair never handles a component or a Studio recipe. The
    // model relocation journal remains authoritative for chat GGUF files.
    fn local_model(&self, item: &Value) -> Result<Local> {
        let mid = digest_id(string(item, "id"))?;
        ensure!(ordinary_model(item), INVALID);
        if item["external"] == true {
            let path = self.model_package_path(item)?;
            Ok(Local::Package(locked_local_input(&path)?))
        } else {
            ensure!(self.root.join("Modelli").is_dir(), INVALID);
            Ok(Local::Text(self.registered_model(mid)?))
        }
    }

    // A rejected registration is different from an unavailable file.
    // Do not probe a path until we can account for its source.
    fn transfer_present(&self, row: &Value) -> Result<bool> {
        let mid = string(row, "id");
        ensure!(!self.transfers.lock().unwrap().contains_key(mid), STALE);
        let item = self.saved_download(mid)?;
        let bytes = item["bytes"].as_u64().context(INVALID)?;
        ensure!(
            bytes > 0 && item == row["meta"] && item["bytes"] == row["size"],
            INVALID
        );
        let _published = (row["state"] == "cancelled")
            .then(|| self.guard_cancelled_publication(&item))
            .transpose()?;
        let local = if item["external"] == true
            || !item["component"].is_null()
            || item["weightkit"] == true
        {
            let path = self.model_package_path(&item)?;
            locked_local_input(&path).map(Local::Package)
        } else {
            self.local_model(&item)
        };
        Ok(local.is_ok_and(|f| f.reader(bytes).is_ok()))
    }

    pub(super) fn model_inventory(&self, a: &Value) -> Result<Value> {
        let _admission = self.relocate.admit()?;
        // Never hold the shared SQLite connection across file I/O or calls
        // to registered_model() and saved_download(), which acquire it again.
        let (models, entries) = {
            let db = self.conn()?;
            scope(&db, a, false)?;
            (
                rows(&db, "SELECT id,bytes FROM models", [])?,
                inventory_receipts(&db)?,
            )
        };
        let mut missing = Vec::new();
        let mut recoverable = Vec::new();
        let mut restore_packages = Vec::new();
        let mut unchecked = Vec::new();
        let mut installed = HashSet::new();
        for row in models {
            let mid = string(&row, "id");
            installed.insert(mid.to_owned());
            if !self
                .local_model(&row)
                .is_ok_and(|f| f.reader(row["bytes"].as_u64().unwrap_or(0)).is_ok())
            {
                missing.push(mid.to_owned());
            }
        }
        // Only registered GGUFs appear in missing at this point. A secondary
        // folder can be active for a subset of them. Use the validated journal
        // while the read lease is held, without returning any paths to the UI.
        let mut missing_secondary = Vec::<String>::new();
        if !missing.is_empty() {
            let status = self.move_models("storage.moveStatus", a)?;
            let record = &status["record"];
            if record["state"] == "active" {
                let active: HashSet<_> = record["ids"]
                    .as_array()
                    .context(STALE)?
                    .iter()
                    .filter_map(Value::as_str)
                    .collect();
                missing_secondary.extend(
                    missing
                        .iter()
                        .filter(|mid| active.contains(mid.as_str()))
                        .cloned(),
                );
            }
        }
        for row in entries {
            let mid = string(&row, "id");
            let meta = &row["meta"];
            let done = row["state"] == "done" && row["size"] == row["done"];
            let cancelled = row["state"] == "cancelled";
            let dedicated = component_model(meta) || meta["weightkit"] == true;
            if mid == crate::qwenvision::TEXT_ID && installed.contains(mid) && !done {
                // The chat registration is intact. Only the matching final
                // Qwen receipt may need recovery, including after reimport.
                if self.can_repair_qwen_receipt(&row) {
                    recoverable.push(json!({"id":mid,"updated":row["updated"],"registered":true}));
                }
                continue;
            }
            if !meta["component"].is_null() && !dedicated
                || dedicated && !done
                || (done || cancelled) && installed.contains(mid)
            {
                continue;
            }
            match self.transfer_present(&row) {
                Ok(true) if cancelled => {
                    recoverable.push(json!({"id":mid,"updated":row["updated"],"published":true}));
                }
                Ok(true) if !dedicated && (!done || meta["external"] != true) => {
                    recoverable.push(json!({"id":mid,"updated":row["updated"]}));
                }
                Ok(false) if done => {
                    if self.can_restore_package(meta) {
                        restore_packages.push(json!({"id":mid,"updated":row["updated"]}));
                    }
                    missing.push(mid.to_owned())
                }
                Err(_) if done => unchecked.push(mid.to_owned()),
                _ => {}
            }
        }
        let restore_vision = self.vision_restores(&missing)?;
        scope(&*self.conn()?, a, false)?;
        let mut result = json!({"missing":missing,"recoverable":recoverable});
        if !restore_vision.is_empty() {
            result["restoreVision"] = json!(restore_vision);
        }
        if !unchecked.is_empty() {
            result["unchecked"] = json!(unchecked);
        }
        if !missing_secondary.is_empty() {
            result["missingSecondary"] = json!(missing_secondary);
        }
        if !restore_packages.is_empty() {
            result["restorePackages"] = json!(restore_packages);
        }
        Ok(result)
    }

    // Both repair paths reserve the very same ID as downloads and removals.
    // Never hold the registry mutex over filesystem or database work.
    fn with_repair_slot(
        &self,
        mid: &str,
        repair: impl FnOnce(&AtomicU8) -> Result<Value>,
    ) -> Result<Value> {
        let flag = Arc::new(AtomicU8::new(0));
        {
            let mut active = self.transfers.lock().unwrap();
            ensure!(!active.contains_key(mid), STALE);
            active.insert(mid.to_owned(), flag.clone());
        }
        let result = repair(&flag);
        self.transfers.lock().unwrap().remove(mid);
        result
    }

    pub(super) fn recover_model(&self, a: &Value) -> Result<Value> {
        let _admission = self.relocate.admit()?;
        ensure!(a["consent"] == true, "Conferma prima di importare");
        let mid = digest_id(string(a, "id"))?;
        self.with_repair_slot(mid, |flag| {
            if a.get("registered").is_some() {
                ensure!(
                    mid == crate::qwenvision::TEXT_ID && a["registered"] == true,
                    STALE
                );
                return self.repair_qwen_receipt(a, flag);
            }
            if mid == crate::qwenvision::TEXT_ID {
                ensure!(
                    !self
                        .conn()?
                        .has_row("SELECT 1 FROM models WHERE id=?", [mid])?,
                    STALE
                );
            }
            self.repair_registration(mid, a, flag)
        })
    }

    fn repair_registration(&self, mid: &str, a: &Value, flag: &AtomicU8) -> Result<Value> {
        let updated = a["updated"].as_i64().context(STALE)?;
        scope(&*self.conn()?, a, true)?;
        let item = self.saved_download(mid)?;
        let bytes = item["bytes"].as_u64().context(INVALID)?;
        let (meta, state, done): (String, String, i64) = self
            .conn()?
            .query_row(
                "SELECT meta,state,done FROM transfers WHERE id=? AND updated=? AND size=?
             AND (state IN ('done','paused','error') OR (state='cancelled' AND done=0
                  AND NOT EXISTS(SELECT 1 FROM models WHERE models.id=transfers.id)))",
                params![mid, updated, bytes as i64],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .context(STALE)?;
        ensure!(
            parse(&meta) == item
                && (state != "done"
                    || done != bytes as i64
                    || item["external"] != true
                        && !self
                            .conn()?
                            .has_row("SELECT 1 FROM models WHERE id=?", [mid])?),
            STALE
        );
        let _published = (state == "cancelled")
            .then(|| self.guard_cancelled_publication(&item))
            .transpose()?;
        let file = self.local_model(&item)?;
        ensure!(
            self.hash_model_until(file.reader(bytes)?, bytes, || flag.load(SeqCst) != 0)? == mid,
            INVALID
        );
        let info = match &file {
            Local::Text(target) => Some(gguf::inspect(target.path())?),
            Local::Package(_) => None,
        };
        // A retry or cancellation while hashing invalidates the review. Do
        // not let a repair re-create a cleared row in download_history.
        let mut db = self.conn()?;
        let tx = db.transaction()?;
        scope(&tx, a, true)?;
        ensure!(
            !self.emergency.load(SeqCst) && !self.closing.load(SeqCst) && flag.load(SeqCst) == 0,
            STOPPED
        );
        ensure!(
            tx.execute(
                "UPDATE transfers SET state='done', done=size, reason='', updated=?
             WHERE id=? AND updated=? AND state=? AND done=? AND size=? AND meta=?",
                params![now(), mid, updated, state, done, bytes as i64, meta],
            )? == 1,
            STALE
        );
        if let Some(info) = info {
            let name = cut(string(&item, "name"), 110);
            ensure!(!name.trim().is_empty(), INVALID);
            tx.execute(
                "INSERT OR IGNORE INTO models(id,name,bytes,source,installed,context,architecture)
                 VALUES(?,?,?,?,?,?,?)",
                params![
                    mid,
                    name,
                    bytes as i64,
                    string(&item, "repo"),
                    now(),
                    info.context as i64,
                    info.arch
                ],
            )?;
        }
        tx.commit()?;
        Ok(json!({"id":mid}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::relocate::tests::synthetic;

    pub(super) fn setup() -> Result<(tempfile::TempDir, Arc<Service>, Value)> {
        let dir = tempfile::tempdir()?;
        let s = Service::open(
            dir.path().join("Data"),
            PathBuf::new(),
            false,
            Box::new(|_| {}),
        )?;
        s.offline.store(true, SeqCst);
        let db = s.conn()?;
        let p = setting(&db, "project");
        let ch = setting(&db, &format!("chat:{}", p.as_str().unwrap()));
        drop(db);
        Ok((dir, s, json!({"project":p, "chat":ch})))
    }

    pub(super) fn item(data: &[u8], kind: &str) -> Value {
        json!({"id":hash(data), "name":"Test", "repo":"test/fixture",
          "file":format!("dir/file.{}",kind.to_ascii_lowercase()), "bytes":data.len(),
          "revision":"e".repeat(40), "external":kind!="GGUF", "container":kind,
          "origin":"hf", "license":"test", "blocked":""})
    }

    fn proposal(s: &Arc<Service>, scope: &Value) -> Result<Value> {
        let list = s.dispatch("model.inventory", scope)?;
        assert_eq!(list["recoverable"].as_array().unwrap().len(), 1);
        assert_eq!(list["missing"], json!([]));
        let mut a = list["recoverable"][0].clone();
        a["project"] = scope["project"].clone();
        a["chat"] = scope["chat"].clone();
        a["consent"] = json!(true);
        Ok(a)
    }

    #[test]
    fn repair_gguf_offline_never_changes_the_chat_or_cleared_history() -> Result<()> {
        let (_dir, s, scope) = setup()?;
        let bytes = synthetic(31);
        let m = item(&bytes, "GGUF");
        let name = string(&m, "id");
        let path = s.model_file(name)?;
        fs::write(&path, &bytes)?;
        s.transfer_update(&m, bytes.len() as u64, "done", "", 0.)?;
        s.conn()?
            .execute("DELETE FROM download_history WHERE id=?", [name])?;
        let settings = format!("options:{}", string(&scope, "project"));
        let before = setting(&*s.conn()?, &settings);
        let a = proposal(&s, &scope)?;
        for (k, v) in [
            ("project", json!(new_id())),
            ("chat", json!(new_id())),
            ("path", json!("ignored")),
            ("updated", json!(-1)),
            ("consent", json!(false)),
            ("id", json!("../outside")),
        ] {
            let mut invalid = a.clone();
            invalid[k] = v;
            assert!(s.dispatch("model.recover", &invalid).is_err());
        }
        assert!(
            !s.conn()?
                .has_row("SELECT 1 FROM models WHERE id=?", [name])?
        );
        assert_eq!(s.dispatch("model.recover", &a)?["id"], name);
        assert!(s.dispatch("model.recover", &a).is_err());
        assert!(s.conn()?.has_row(
            "SELECT 1 FROM models WHERE id=? AND architecture='sample'",
            [name]
        )?);
        assert!(
            !s.conn()?
                .has_row("SELECT 1 FROM download_history WHERE id=?", [name])?
        );
        assert_eq!(setting(&*s.conn()?, &settings), before);
        assert_eq!(fs::read(path)?, bytes);
        assert_eq!(
            s.dispatch("model.inventory", &scope)?,
            json!({"missing":[],"recoverable":[]})
        );
        Ok(())
    }

    #[test]
    fn package_recovery_verifies_digest_and_does_not_make_a_gguf() -> Result<()> {
        let (_dir, s, scope) = setup()?;
        let data = b"synthetic fixture";
        let m = item(data, "Basalt");
        let name = string(&m, "id");
        let path = s.external_file(&m)?;
        fs::write(&path, vec![0u8; data.len()])?;
        s.transfer_update(&m, 0, "paused", "", 0.)?;
        let a = proposal(&s, &scope)?;
        assert!(s.dispatch("model.recover", &a).is_err());
        assert_eq!(fs::read(&path)?, vec![0u8; data.len()]);
        fs::write(&path, data)?;
        s.dispatch("model.recover", &a)?;
        assert!(s.conn()?.has_row(
            "SELECT 1 FROM transfers WHERE id=? AND state='done' AND done=size",
            [name]
        )?);
        assert!(
            !s.conn()?
                .has_row("SELECT 1 FROM models WHERE id=?", [name])?
        );
        assert_eq!(
            s.dispatch("model.inventory", &scope)?,
            json!({"missing":[],"recoverable":[]})
        );
        fs::remove_file(&path)?;
        assert_eq!(
            s.dispatch("model.inventory", &scope)?["missing"],
            json!([name])
        );
        Ok(())
    }

    #[test]
    fn missing_secondary_lists_only_unavailable_members_of_the_active_group() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let second = tempfile::tempdir()?;
        let s = Service::open(
            dir.path().join("Dati"),
            dir.path().join("engine"),
            false,
            Box::new(|_| {}),
        )?;
        s.offline.store(true, SeqCst);
        // Avoid competing with the empty worker for the exclusive move lease.
        s.closing.store(true, SeqCst);
        s.wake();
        assert!(s.wait_for_worker_exit(Duration::from_secs(8)));
        s.closing.store(false, SeqCst);
        let scope = {
            let db = s.conn()?;
            let project = setting(&db, "project");
            let chat = setting(&db, &format!("chat:{}", project.as_str().unwrap()));
            json!({"project":project,"chat":chat})
        };
        let import = |seed| -> Result<String> {
            let source = dir.path().join(format!("sample-{seed}.gguf"));
            fs::write(&source, synthetic(seed))?;
            Ok(string(&s.import_model(&source)?, "id").to_owned())
        };
        let detached = import(41)?;
        let available = import(42)?;
        let group = crate::storage::relocate::tests::move_fixture(&s, second.path())?;
        let folder = PathBuf::from(string(&group, "folder"));
        let later = import(43)?;
        assert_eq!(
            s.dispatch("model.inventory", &scope)?,
            json!({"missing":[],"recoverable":[]})
        );
        // One unavailable copy, one working copy in the same group,
        // and one unrelated missing original added after the move.
        let held = second.path().join("disconnected");
        fs::rename(folder.join(format!("{detached}.gguf")), &held)?;
        fs::rename(s.model_file(&later)?, dir.path().join("other"))?;
        let report = s.dispatch("model.inventory", &scope)?;
        assert_eq!(report["missingSecondary"], json!([detached]));
        assert_eq!(report["missing"].as_array().unwrap().len(), 2);
        assert!(
            report["missing"]
                .as_array()
                .unwrap()
                .contains(&json!(later))
        );
        assert!(!report.to_string().contains(&available));
        assert!(!report.to_string().contains("EDEN-GGUF-"));
        fs::rename(&folder, second.path().join("offline"))?;
        let report = s.dispatch("model.inventory", &scope)?;
        let affected = report["missingSecondary"].as_array().unwrap();
        assert_eq!(affected.len(), 2);
        assert!(affected.contains(&json!(detached)) && affected.contains(&json!(available)));
        assert!(s.import_model(&s.model_file(&detached)?).is_err());
        let review = s.dispatch(
            "storage.moveReturnPreview",
            &json!({"project":scope["project"],"id":group["id"]}),
        )?;
        s.dispatch(
            "storage.moveReturn",
            &json!({"project":scope["project"],"ticket":review["ticket"],"consent":true}),
        )?;
        assert_eq!(
            s.dispatch("model.inventory", &scope)?,
            json!({"missing":[later],"recoverable":[]})
        );
        assert_eq!(fs::read(held)?, synthetic(41));
        assert_eq!(fs::read(s.model_file(&detached)?)?, synthetic(41));
        Ok(())
    }

    #[test]
    fn inventory_checks_whisper_and_e5_without_treating_them_as_chat_models() -> Result<()> {
        let (_dir, s, scope) = setup()?;
        let runtime = crate::components::pin("whisper")?;
        s.transfer_update(runtime, runtime["bytes"].as_u64().unwrap(), "done", "", 0.)?;
        let mut weights = vec!["whisper-tiny", "recall-e5"];
        weights.extend(
            crate::components::group("voice-kit")?
                .into_iter()
                .filter(|code| crate::components::pinned_voice_weight(code)),
        );
        assert_eq!(weights.len(), 12);
        for code in weights {
            let pin = crate::components::pin(code)?;
            let mid = string(pin, "id");
            let size = pin["bytes"].as_u64().unwrap();
            let expected = s.model_package_path(pin)?;
            let folder = expected.parent().unwrap();
            let existed = folder.try_exists()?;
            s.transfer_update(pin, size, "done", "", 0.)?;
            s.conn()?
                .execute("DELETE FROM download_history WHERE id=?", [mid])?;
            let missing = json!({"missing":[mid],"recoverable":[]});
            assert_eq!(s.dispatch("model.inventory", &scope)?, missing);
            assert_eq!(folder.try_exists()?, existed, "inventory created a folder");
            assert_eq!(s.download_path(pin)?, expected);
            fs::write(&expected, b"incomplete fixture")?;
            assert_eq!(s.dispatch("model.inventory", &scope)?, missing);
            assert!(s.local_model(pin).is_err());
            assert!(
                !s.conn()?
                    .has_row("SELECT 1 FROM download_history WHERE id=?", [mid])?
            );
            let mut stale = pin.clone();
            stale["file"] = json!("../unknown");
            s.transfer_update(&stale, size, "done", "", 0.)?;
            assert_eq!(
                s.dispatch("model.inventory", &scope)?,
                json!({"missing":[],"recoverable":[],"unchecked":[mid]})
            );
            assert_eq!(fs::read(&expected)?, b"incomplete fixture");
            s.transfer_update(pin, 0, "paused", "", 0.)?;
            assert_eq!(
                s.dispatch("model.inventory", &scope)?,
                json!({"missing":[],"recoverable":[]})
            );
        }
        Ok(())
    }

    #[test]
    fn package_removal_preserves_visible_and_cleared_history() -> Result<()> {
        let (_dir, s, scope) = setup()?;
        let data = b"synthetic package";
        let m = item(data, "Basalt");
        let mid = string(&m, "id");
        let target = s.external_file(&m)?;
        let args = json!({"id":mid,"consent":true});
        for clear in [false, true] {
            fs::write(&target, data)?;
            s.transfer_update(&m, data.len() as u64, "done", "", 0.)?;
            let entry: i64 = s.conn()?.query_row(
                "SELECT entry FROM download_history WHERE id=?",
                [mid],
                |r| r.get(0),
            )?;
            if clear {
                let review = json!({"entries":[entry],"consent":true});
                assert_eq!(s.dispatch("download.clearHistory", &review)?["removed"], 1);
                assert_eq!(fs::read(&target)?, data);
            }
            s.dispatch("download.remove", &args)?;
            assert!(!target.exists());
            assert!(s.conn()?.has_row(
                "SELECT 1 FROM transfers WHERE id=? AND state='removed' AND done=0",
                [mid],
            )?);
            assert_eq!(
                s.conn()?
                    .has_row("SELECT 1 FROM download_history WHERE id=?", [mid])?,
                !clear,
            );
            assert_eq!(
                s.conn()?
                    .has_row("SELECT 1 FROM download_history WHERE entry=?", [entry])?,
                !clear,
            );
            assert_eq!(s.dispatch("model.inventory", &scope)?["missing"], json!([]));
        }
        Ok(())
    }

    #[test]
    fn failed_package_removal_leaves_the_file_and_registration_in_place() -> Result<()> {
        let (_dir, s, _) = setup()?;
        let data = b"managed package";
        let m = item(data, "Strata");
        let mid = string(&m, "id");
        let target = s.external_file(&m)?;
        let args = json!({"id":mid,"consent":true});
        fs::write(&target, b"not the package")?;
        s.transfer_update(&m, data.len() as u64, "done", "", 0.)?;
        assert!(s.dispatch("download.remove", &args).is_err());
        assert_eq!(fs::read(&target)?, b"not the package");
        fs::write(&target, data)?;
        s.conn()?.execute_batch(
            "CREATE TEMP TRIGGER fail_removal BEFORE UPDATE ON transfers
             BEGIN SELECT RAISE(ABORT, 'fixture'); END;",
        )?;
        assert!(s.dispatch("download.remove", &args).is_err());
        assert_eq!(fs::read(&target)?, data);
        assert!(s.conn()?.has_row(
            "SELECT 1 FROM transfers WHERE id=? AND state='done' AND done=size",
            [mid],
        )?);
        Ok(())
    }

    #[test]
    fn inventory_ignores_unknown_files_partial_data_and_removed_packages() -> Result<()> {
        let (_dir, s, scope) = setup()?;
        let data = synthetic(51);
        let m = item(&data, "GGUF");
        let unknown = s.model_file(&hash(&synthetic(52)))?;
        fs::write(&unknown, synthetic(52))?;
        let part = s.model_file(string(&m, "id"))?.with_extension("part");
        fs::write(&part, &data)?;
        s.transfer_update(&m, 0, "error", "", 0.)?;
        let pack = item(b"removed", "Strata");
        fs::write(s.external_file(&pack)?, b"removed")?;
        s.transfer_update(&pack, 0, "removed", "", 0.)?;
        let mut foreign = scope.clone();
        foreign["path"] = json!("ignored");
        assert!(s.dispatch("model.inventory", &foreign).is_err());
        assert_eq!(
            s.dispatch("model.inventory", &scope)?,
            json!({"missing":[],"recoverable":[]})
        );
        assert_eq!(fs::read(part)?, data);
        assert_eq!(fs::read(unknown)?, synthetic(52));
        Ok(())
    }

    #[test]
    fn repeated_import_reuses_digest_but_never_only_size() -> Result<()> {
        let (dir, s, _) = setup()?;
        let src = dir.path().join("manual.gguf");
        fs::write(&src, synthetic(4))?;
        let first = s.import_model(&src)?;
        assert_eq!(s.inspect_import(src.clone())?["checkExisting"], true);
        let second = s.import_model(&src)?;
        assert_eq!(second["id"], first["id"]);
        assert_eq!(second["reused"], true);
        let path = s.model_file(string(&first, "id"))?;
        assert_eq!(s.import_model(&path)?["reused"], true);
        fs::write(&src, synthetic(9))?;
        let other = s.import_model(&src)?;
        assert_ne!(other["id"], first["id"]);
        assert_eq!(fs::read(&path)?, synthetic(4));
        fs::write(&src, synthetic(4))?;
        fs::write(&path, synthetic(7))?;
        assert!(s.import_model(&src).is_err());
        assert_eq!(fs::read(src)?, synthetic(4));
        assert_eq!(fs::read(path)?, synthetic(7));
        Ok(())
    }
}
