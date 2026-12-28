//! A registered Qwen GGUF can still have an interrupted transfer receipt.
//! Keep the registration, model selection and history exactly as they are.
use super::*;

#[cfg(test)]
mod tests;

fn check_scope(db: &Connection, a: &Value) -> Result<()> {
    ensure!(
        a.as_object().is_some_and(|o| o.len() == 7)
            && a["consent"] == true
            && a["registered"] == true
            && setting(db, "profile")["id"] == id(a, "profile")?,
        STALE
    );
    scope(db, &json!({"project":a["project"],"chat":a["chat"]}), false)
}

fn receipt(db: &Connection, pin: &Value, updated: i64) -> Result<Value> {
    let mid = digest_id(string(pin, "id"))?;
    let bytes = pin["bytes"].as_i64().context(STALE)?;
    ensure!(updated > 0, STALE);
    let row = rows(
        db,
        "SELECT t.meta meta_json,t.state,t.done,m.name,m.source,m.installed,m.context,m.architecture
         FROM transfers t JOIN models m ON m.id=t.id
         WHERE t.id=?1 AND t.size=?2 AND t.updated=?3 AND t.done BETWEEN 0 AND t.size
           AND (t.state IN ('paused','error') OR (t.state IN ('cancelled','removed') AND t.done=0)
                OR (t.state='done' AND t.done<t.size))
           AND m.bytes=t.size AND m.context>=?4",
        params![mid, bytes, updated, crate::local_cpu::CONTEXT as i64],
    )?
    .pop()
    .context(STALE)?;
    let meta = &row["meta"];
    crate::hub::validate_item(meta)?;
    ensure!(
        ordinary_model(meta)
            && meta["weightkit"].is_null()
            && meta["ticket"].is_null()
            && [
                "id",
                "repo",
                "revision",
                "file",
                "origin",
                "container",
                "bytes",
                "external",
                "license"
            ]
            .iter()
            .all(|&key| meta[key] == pin[key]),
        STALE
    );
    Ok(row)
}

impl Service {
    fn no_qwen_partial(&self, mid: &str, target: &Target) -> Result<()> {
        let primary = self.root.join("Modelli").join(format!("{mid}.part"));
        for path in [primary, target.path().with_extension("part")] {
            ensure!(
                matches!(path.symlink_metadata(), Err(e) if e.kind() == ErrorKind::NotFound),
                STALE
            );
        }
        Ok(())
    }

    fn qwen_target(&self, pin: &Value) -> Result<Target> {
        let mid = digest_id(string(pin, "id"))?;
        ensure!(self.root.join("Modelli").is_dir(), STALE);
        // Respect the active disk. A stale primary is never a fallback.
        let target = self.registered_model(mid)?;
        target.reader(pin["bytes"].as_u64().context(STALE)?)?;
        self.no_qwen_partial(mid, &target)?;
        Ok(target)
    }

    pub(super) fn can_repair_qwen_receipt(&self, row: &Value) -> bool {
        let Ok([pin, _]) = crate::qwenvision::setup_files() else {
            return false;
        };
        let mid = string(&pin, "id");
        if row["id"] != mid || self.transfers.lock().unwrap().contains_key(mid) {
            return false;
        }
        let eligible = self
            .conn()
            .and_then(|db| receipt(&db, &pin, row["updated"].as_i64().context(STALE)?));
        eligible.is_ok_and(|r| r["state"] == row["state"] && r["meta"] == row["meta"])
            && self.qwen_target(&pin).is_ok()
    }

    pub(super) fn repair_qwen_receipt(&self, a: &Value, flag: &AtomicU8) -> Result<Value> {
        let [pin, _] = crate::qwenvision::setup_files()?;
        self.repair_pinned_qwen(a, flag, &pin)
    }

    fn repair_pinned_qwen(&self, a: &Value, flag: &AtomicU8, pin: &Value) -> Result<Value> {
        let mid = digest_id(string(pin, "id"))?;
        let bytes = pin["bytes"].as_u64().context(STALE)?;
        let updated = a["updated"].as_i64().context(STALE)?;
        ensure!(a["id"] == mid, STALE);
        let _backup = self
            .backup
            .busy
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Operazione di backup già attiva"))?;
        let before = {
            let db = self.conn()?;
            check_scope(&db, a)?;
            receipt(&db, pin, updated)?
        };
        let stopped = || self.transfer_stopped(flag, true);
        ensure!(!stopped(), STOPPED);
        let target = self.qwen_target(pin)?;
        ensure!(
            self.hash_model_until(target.reader(bytes)?, bytes, stopped)? == mid,
            INVALID
        );
        self.no_qwen_partial(mid, &target)?;
        let mut db = self.conn()?;
        let tx = db.transaction()?;
        check_scope(&tx, a)?;
        ensure!(receipt(&tx, pin, updated)? == before, STALE);
        // Only INSERT creates a history entry. Avoid replacing a hidden receipt.
        ensure!(
            tx.execute(
                "UPDATE transfers SET state='done', done=size, reason='Copia verificata', updated=?
                 WHERE id=? AND updated=?",
                params![now(), mid, updated],
            )? == 1,
            STALE
        );
        ensure!(!stopped(), STOPPED);
        tx.commit()?;
        drop(target);
        Ok(json!({"id":mid}))
    }
}
