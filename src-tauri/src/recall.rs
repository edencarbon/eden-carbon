//! Project-scoped local retrieval. Only reviewed passages may become context.
#[cfg(test)]
mod tests;
mod vector;

const PACKAGE: &str = "recall-e5";
const INVALID: &str = "Indice locale non valido. Ricostruiscilo e riprova.";
const NOT_READY: &str = "Modello di ricerca non disponibile. Verifica Multilingual E5 Small.";

mod index;
mod search;
use crate::{
    Service,
    components::pin,
    local_cpu,
    runtime::memory::has_room,
    util::{checked_file, ensure_chat, id, required, setting},
};
use anyhow::{Context, Result, bail, ensure};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, Ordering::SeqCst},
};
use std::time::{Duration, Instant};
const STALE: &str = "La nota o il progetto è cambiato. Ripeti la ricerca.";
const BUSY: &str = "Il motore locale è occupato. Riprova tra poco.";
const STOPPED: &str = "Ricerca locale interrotta.";
const REVIEW: &str = "Controlla le note e conferma la creazione dell’indice.";
const MEMORY: &str = "Memoria insufficiente per avviare la ricerca locale.";
const SCOPE: &str = "Apri la chat attiva di questo progetto.";
const FAILED: &str = "Ricerca semantica non riuscita. Puoi usare la ricerca per parole.";

pub(crate) fn init(db: &Connection) -> Result<()> {
    db.execute_batch(include_str!("recall/schema.sql"))?;
    db.execute(
        "DELETE FROM recall_vectors WHERE encoder<>?",
        [index::encoder()?],
    )?;
    Ok(())
}

#[derive(Default)]
pub(crate) struct Workspace(Mutex<Option<Arc<Run>>>);
struct Run {
    project: String,
    operation: String,
    revoked: AtomicBool,
}
struct Lease<'a> {
    workspace: &'a Workspace,
    run: Arc<Run>,
}
impl Workspace {
    pub(crate) fn stop(&self) {
        if let Some(run) = self.0.lock().unwrap().as_ref() {
            run.revoked.store(true, SeqCst)
        }
    }
    fn cancel(&self, p: &str, token: &str) {
        if let Some(run) = self.0.lock().unwrap().as_ref()
            && run.project == p
            && run.operation == token
        {
            run.revoked.store(true, SeqCst)
        }
    }
    fn begin(&self, p: &str, token: &str) -> Result<Lease<'_>> {
        let mut slot = self.0.lock().unwrap();
        ensure!(slot.is_none(), BUSY);
        let run = Arc::new(Run {
            project: p.into(),
            operation: token.into(),
            revoked: false.into(),
        });
        *slot = Some(run.clone());
        Ok(Lease {
            workspace: self,
            run,
        })
    }
}
impl Drop for Lease<'_> {
    fn drop(&mut self) {
        let mut slot = self.workspace.0.lock().unwrap();
        if slot.as_ref().is_some_and(|run| Arc::ptr_eq(&self.run, run)) {
            *slot = None;
        }
    }
}
fn scope(db: &Connection, p: &str, ch: &str) -> Result<()> {
    ensure_chat(db, p, ch)?;
    ensure!(
        setting(db, "project") == p && setting(db, &format!("chat:{p}")) == ch,
        SCOPE
    );
    Ok(())
}
impl Service {
    fn recall_worker<T>(
        &self,
        cancelled: &dyn Fn() -> bool,
        work: impl FnOnce(&mut vector::Encoder<'_>) -> Result<T>,
    ) -> Result<T> {
        let _installation = self
            .installation
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        let _compute = self
            .runtime
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        let _location = self.relocate.admit()?;
        ensure!(!cancelled(), STOPPED);
        ensure!(has_room(3 * 1024 * 1024 * 1024)?, MEMORY);
        let model = self.download_path(pin(PACKAGE)?)?;
        let file = self.verified_package(PACKAGE).context(NOT_READY)?;
        local_cpu::embeddings(
            &self.engine_dir,
            &model,
            &file,
            Instant::now() + Duration::from_secs(90),
            cancelled,
            |worker| work(worker),
        )
        .map_err(|_cause| {
            #[cfg(test)]
            eprintln!("CPU recall fixture failed at {_cause:#}");
            anyhow::anyhow!(if cancelled() { STOPPED } else { FAILED })
        })
    }
    pub(crate) fn recall_action(&self, method: &str, a: &Value) -> Result<Value> {
        let p = id(a, "project")?;
        let ch = id(a, "chat")?;
        if method == "recall.cancel" {
            self.recall.cancel(p, id(a, "operation")?);
            return Ok(Value::Null);
        }
        let mut db = self.conn()?;
        scope(&db, p, ch)?;
        if method == "recall.status" {
            let item = pin(PACKAGE)?;
            let path = self.download_path(item)?;
            let ready = checked_file(&path).is_ok()
                && path
                    .metadata()
                    .is_ok_and(|m| Some(m.len()) == item["bytes"].as_u64());
            return Ok(
                json!({"index":index::inventory(&db,p)?.status(),"item":item,"ready":ready}),
            );
        }
        if method == "recall.clear" {
            ensure!(a["consent"] == true, REVIEW);
            let tx = db.transaction()?;
            ensure!(index::inventory(&tx, p)?.revision == a["revision"], STALE);
            self.recall.stop();
            let removed = index::clear(&tx, p)?;
            tx.commit()?;
            return Ok(json!({"removed":removed}));
        }
        if method == "recall.take" {
            ensure!(a["consent"] == true, REVIEW);
            return search::take(self, &db, p, a);
        }
        let lease = self.recall.begin(p, id(a, "operation")?)?;
        let cancelled = || {
            lease.run.revoked.load(SeqCst)
                || self.closing.load(SeqCst)
                || self.emergency.load(SeqCst)
                || self.paused.load(SeqCst)
        };
        ensure!(!cancelled(), STOPPED);
        match method {
            "recall.index" => {
                let inv = index::inventory(&db, p)?;
                ensure!(
                    a["consent"] == true && inv.revision == a["revision"],
                    REVIEW
                );
                let days = a["days"].as_i64().context(REVIEW)?;
                let batch = index::Batch::prepare(self, &db, p, inv, days)?;
                if batch.empty() {
                    return Ok(index::inventory(&db, p)?.status());
                }
                drop(db);
                let vectors = self.recall_worker(&cancelled, |worker| batch.encode(worker))?;
                let mut db = self.conn()?;
                scope(&db, p, ch)?;
                batch.commit(self, &mut db, p, &vectors, cancelled)
            }
            "recall.find" => {
                let q = required(a, "query", 440)?;
                let semantic = a["semantic"].as_bool().context(INVALID)?;
                let query = if semantic {
                    let inv = index::inventory(&db, p)?;
                    ensure!(
                        inv.notes.iter().any(|n| n.count > 0) && a["revision"] == inv.revision,
                        STALE
                    );
                    drop(db);
                    let result = self
                        .recall_worker(&cancelled, |worker| vector::encode(worker, &[q], true))?;
                    db = self.conn()?;
                    scope(&db, p, ch)?;
                    ensure!(index::inventory(&db, p)?.revision == inv.revision, STALE);
                    Some(result.into_iter().next().context(INVALID)?)
                } else {
                    None
                };
                search::find(self, &db, p, q, query.as_ref(), cancelled)
            }
            _ => bail!(INVALID),
        }
    }
}
