//! Reviewed serial automation on the ordinary local worker. One queue row
//! exists per started step. No timer, additional worker or network connector.
mod advance;
mod history;
mod plan;
mod template;
pub(crate) use template::validate_template;
#[cfg(test)]
mod service_tests;
#[cfg(test)]
mod tests;

use crate::{Service, jobs, util::*};
use anyhow::{Context, Result, bail, ensure};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde_json::{Value, json};
use std::sync::{
    Mutex, Weak,
    atomic::{AtomicU8, AtomicU64, Ordering::SeqCst},
};
use std::time::{Duration, Instant};

const BAD: &str = "Controlla obiettivo, incarichi e permessi della routine.";
const REVIEW: &str = "La routine è cambiata o la conferma è scaduta. Rivedi il piano.";
const HALTED: &str = "Riprendi la coda prima di iniziare";
const ENDED: &str = "Routine interrotta. Rivedi il piano per una nuova esecuzione.";
const CANCELLED: &str = "Routine annullata";
const BUDGET: &str = "Budget della routine insufficiente per il passaggio successivo.";
const DUPLICATE: &str = "Questa routine è già in esecuzione.";
const TTL: u64 = 300;
const PRIORITY: i64 = 5;

struct Approval {
    ticket: String,
    project: String,
    digest: String,
    expires: Instant,
    epoch: u64,
}

/// Only an opaque challenge, a digest and cancellation handle outlive an IPC call.
/// The database never holds reusable review tickets or pending approvals.
#[derive(Default)]
pub(crate) struct Workspace {
    epoch: AtomicU64,
    approval: Mutex<Option<Approval>>,
    active: Mutex<Weak<AtomicU8>>,
}

impl Workspace {
    pub(crate) fn revoke_all(&self) {
        self.epoch.fetch_add(1, SeqCst);
        self.approval
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take();
        let flag = self
            .active
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .upgrade();
        if let Some(flag) = flag {
            let _ = flag.compare_exchange(0, 1, SeqCst, SeqCst);
        }
    }

    fn issue(&self, project: &str, digest: &str, epoch: u64) -> Result<String> {
        let mut issued = self.approval.lock().map_err(|_| anyhow::anyhow!(REVIEW))?;
        ensure!(epoch == self.epoch.load(SeqCst), REVIEW);
        let ticket = new_id();
        *issued = Some(Approval {
            ticket: ticket.clone(),
            digest: digest.to_owned(),
            project: project.to_owned(),
            expires: Instant::now() + Duration::from_secs(TTL),
            epoch,
        });
        Ok(ticket)
    }

    fn consume(&self, p: &str, a: &Value) -> Result<Approval> {
        let mut slot = self.approval.lock().map_err(|_| anyhow::anyhow!(REVIEW))?;
        let current = slot.as_ref().context(REVIEW)?;
        ensure!(
            current.project == p && a["ticket"] == current.ticket,
            REVIEW
        );
        let value = slot.take().context(REVIEW)?;
        ensure!(
            a["consent"] == true
                && a["digest"] == value.digest
                && Instant::now() < value.expires
                && value.epoch == self.epoch.load(SeqCst),
            REVIEW
        );
        Ok(value)
    }
}

fn current(db: &Connection, p: &str) -> Result<()> {
    ensure_project(db, p)?;
    ensure!(setting(db, "project") == p, REVIEW);
    Ok(())
}

fn keys(v: &Value, extra: &[&str]) -> Result<()> {
    ensure!(
        v.as_object()
            .context(BAD)?
            .keys()
            .all(|k| { matches!(k.as_str(), "project" | "chat") || extra.contains(&k.as_str()) }),
        BAD
    );
    Ok(())
}

impl Service {
    fn routines_ready(&self) -> bool {
        !self.closing.load(SeqCst) && !self.emergency.load(SeqCst) && !self.paused.load(SeqCst)
    }

    pub(crate) fn routine(&self, method: &str, a: &Value) -> Result<Value> {
        let p = id(a, "project")?;
        let write = matches!(method, "routine.start" | "routine.stop");
        let mut connection = self.conn()?;
        let tx = connection.transaction_with_behavior(if write {
            TransactionBehavior::Immediate
        } else {
            TransactionBehavior::Deferred
        })?;
        current(&tx, p)?;
        let answer = match method {
            "routine.list" => {
                keys(a, &["id"])?;
                let selected = if a["id"].is_null() {
                    None
                } else {
                    Some(id(a, "id")?)
                };
                return history::list(&tx, p, selected);
            }
            "routine.stop" => {
                keys(a, &["id"])?;
                let run = id(a, "id")?;
                let row = rows(
                    &tx,
                    "SELECT id FROM jobs WHERE project=? AND parent=? AND kind='routine'
                     AND status IN ('queued','running','writing')",
                    [p, run],
                )?
                .pop()
                .context("Lavoro già terminato")?;
                self.routine_job_action(&tx, p, id(&row, "id")?, "cancel")?;
                json!({"id":run})
            }
            "routine.preview" => {
                keys(a, &["goal", "steps", "note", "saveNote"])?;
                ensure!(self.routines_ready(), HALTED);
                let epoch = self.routines.epoch.load(SeqCst);
                let note = self.routine_note(&tx, p, a)?;
                let prepared = plan::build(&tx, p, a, note)?;
                let digest = plan::fingerprint(&prepared);
                let mut preview = prepared["header"].clone();
                preview["ticket"] = json!(self.routines.issue(p, &digest, epoch)?);
                preview["digest"] = json!(digest);
                preview["expiresIn"] = json!(TTL);
                return Ok(preview);
            }
            "routine.start" => {
                keys(
                    a,
                    &[
                        "goal", "steps", "note", "saveNote", "ticket", "digest", "consent",
                    ],
                )?;
                let approval = self.routines.consume(p, a)?;
                ensure!(self.routines_ready(), HALTED);
                let note = self.routine_note(&tx, p, a)?;
                let prepared = plan::build(&tx, p, a, note)?;
                ensure!(
                    approval.epoch == self.routines.epoch.load(SeqCst)
                        && Instant::now() < approval.expires
                        && self.routines_ready(),
                    REVIEW
                );
                let run = plan::start(&tx, p, prepared, &approval.digest, approval.epoch)?;
                json!({"id":run})
            }
            _ => bail!(BAD),
        };
        tx.commit()?;
        drop(connection);
        self.wake();
        self.emit(json!({"kind":"refresh"}));
        Ok(answer)
    }

    fn routine_note(&self, db: &Connection, p: &str, a: &Value) -> Result<Value> {
        if a["note"].is_null() {
            return Ok(Value::Null);
        }
        let source = id(a, "note")?;
        let rev: i64 = db
            .query_row(
                "SELECT rev FROM notes WHERE id=? AND project=?",
                [source, p],
                |r| r.get(0),
            )
            .optional()?
            .context("Nota non presente in questo progetto")?;
        let refs = json!([{"id":source, "type":"note"}]);
        let note = self.references(db, p, &refs)?.pop().context(REVIEW)?;
        ensure!(
            string(&note, "text").len() <= 128_000,
            "La nota della routine supera 128.000 byte."
        );
        Ok(json!({"id":source,"rev":rev,"title":note["name"],"text":note["text"]}))
    }
}
