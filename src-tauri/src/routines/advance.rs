use super::*;
use rusqlite::Transaction;
use std::sync::Arc;

const SAVE: &str = "Report non salvato. Controlla la biblioteca prima di ripetere la routine.";
const RETRY: &str = "Questa fase richiede una nuova anteprima della routine.";
const LIVE: &str = "SELECT 1 FROM jobs WHERE id=? AND project=? AND kind='routine'
                    AND status IN ('queued','running','writing')";

fn halt(db: &Connection, j: &str, state: &str, issue: &str) -> Result<()> {
    db.execute(
        "UPDATE jobs SET result=json_set(result, '$.error', ?) WHERE id=?",
        [issue, j],
    )?;
    jobs::record(db, j, state, issue)
}

pub(super) fn halt_pending(db: &Connection, stop: bool) -> Result<()> {
    for row in rows(
        db,
        "SELECT id FROM jobs WHERE kind='routine' AND status IN ('queued','running','writing')",
        [],
    )? {
        let j = id(&row, "id")?;
        if stop {
            halt(db, j, "cancelled", CANCELLED)?;
        } else {
            halt(db, j, "interrupted", ENDED)?;
        }
    }
    Ok(())
}

// The old step and its successor are committed together. Even a failure after
// INSERT (for instance writing a queue event) rolls back the successor.
pub(super) fn complete(tx: &mut Transaction<'_>, job: &Value, mut result: Value) -> Result<bool> {
    let j = id(job, "id")?;
    let p = id(job, "project")?;
    current(tx, p)?;
    ensure!(
        tx.has_row(
            "SELECT 1 FROM jobs WHERE id=? AND project=? AND parent=? AND kind='routine' AND status='running'",
            params![j,p,id(&job["spec"],"routine")?],
        )?,
        RETRY
    );
    let next = {
        let mut save = tx.savepoint()?;
        match plan::advance(&save, job, &result) {
            Ok(publish) => {
                save.commit()?;
                Ok(publish)
            }
            Err(e) => {
                // ROLLBACK TO keeps the savepoint open. Release it explicitly
                // before recording the failure in the outer transaction.
                save.rollback()?;
                save.commit()?;
                Err(e)
            }
        }
    };
    let (state, detail) = match next {
        Ok(false) => ("done", "Risposta completata".to_owned()),
        Ok(true) => ("writing", "Salvataggio del report della routine".to_owned()),
        Err(e) => {
            let message = jobs::safe_error(&e);
            if !result.is_object() {
                result = json!({});
            }
            result["error"] = json!(message);
            ("error", message)
        }
    };
    tx.execute(
        "UPDATE jobs SET result=? WHERE id=?",
        params![result.to_string(), j],
    )?;
    jobs::record(tx, j, state, &detail)?;
    Ok(state == "writing")
}

// The generated document is inert data. No model output is used as a path,
// a title, an instruction for a tool, or a destination selector.
pub(super) fn report_text(text: &str) -> Result<String> {
    crate::library::report_literal(text).context(SAVE)
}

pub(super) fn link_note(db: &Connection, p: &str, j: &str, n: &Value) -> Result<()> {
    current(db, p)?;
    let note = id(n, "id")?;
    ensure!(n["rev"] == 1 && n["kind"] == "report", SAVE);
    let changed = db.execute(
        "UPDATE jobs SET result=json_set(result,'$.noteId',?)
         WHERE id=? AND project=? AND kind='routine' AND status='writing'
         AND json_extract(result,'$.noteId') IS NULL
         AND EXISTS (SELECT 1 FROM jobs AS first
             WHERE first.project=jobs.project AND first.parent=jobs.parent AND first.kind='routine'
             AND json_extract(first.spec,'$.routineIndex')=0
             AND json_extract(first.spec,'$.chainKey')=json_extract(jobs.spec,'$.chainKey')
             AND json_extract(first.spec,'$.frozen.header.saveNote')=1
             AND json_extract(first.spec,'$.frozen.permissions.newReport')=1
             AND json_array_length(first.spec,'$.frozen.header.steps')=json_extract(jobs.spec,'$.routineIndex')+1)
         AND EXISTS (SELECT 1 FROM notes WHERE id=? AND project=? AND rev=1 AND kind='report')",
        params![note,j,p,note,p],
    )?;
    ensure!(changed == 1, SAVE);
    jobs::record(db, j, "done", "Report della routine salvato")
}

impl Service {
    fn live(&self, job: &Value, active: &jobs::Active) -> bool {
        self.routines_ready()
            && active.flag.load(SeqCst) == 0
            && job["spec"]["routineEpoch"].as_u64() == Some(self.routines.epoch.load(SeqCst))
    }

    pub(crate) fn begin_routine(&self, job: &Value, active: &jobs::Active) -> Result<()> {
        let db = self.conn()?;
        let p = id(job, "project")?;
        current(&db, p)?;
        ensure!(
            job["attempt"] == 0
                && active.id == string(job, "id")
                && active.project == p
                && db.has_row(
                    "SELECT 1 FROM jobs WHERE id=? AND project=? AND kind='routine'
                     AND parent=? AND status='running' AND attempt=1",
                    params![active.id, p, id(&job["spec"], "routine")?],
                )?,
            RETRY
        );
        let mut slot = self
            .routines
            .active
            .lock()
            .map_err(|_| anyhow::anyhow!(ENDED))?;
        ensure!(self.live(job, active), ENDED);
        plan::check_model(&db, &job["spec"])?;
        *slot = Arc::downgrade(&active.flag);
        Ok(())
    }

    pub(crate) fn routine_job_action(
        &self,
        db: &Connection,
        p: &str,
        j: &str,
        action: &str,
    ) -> Result<()> {
        ensure!(action == "cancel", RETRY);
        current(db, p)?;
        ensure!(db.has_row(LIVE, [j, p])?, "Lavoro già terminato");
        halt(db, j, "cancelled", CANCELLED)?;
        // Use the ordinary cancellation flag. Never touch another project's
        // engine if the requested routine is still waiting in the queue.
        let active = self.active.lock().map_err(|_| anyhow::anyhow!(ENDED))?;
        if let Some(task) = active.as_ref().filter(|x| x.id == j && x.project == p) {
            task.flag.store(2, SeqCst);
            self.runtime.unload();
        }
        Ok(())
    }

    pub(crate) fn interrupt_routines(&self, stop: bool) -> Result<()> {
        let mut db = self.conn()?;
        let tx = db.transaction()?;
        halt_pending(&tx, stop)?;
        tx.commit()?;
        Ok(())
    }

    pub(crate) fn finish_routine(
        &self,
        job: &Value,
        active: &jobs::Active,
        response: Result<Value>,
    ) -> Result<()> {
        let p = id(job, "project")?;
        let j = id(job, "id")?;
        let mut db = self.conn()?;
        let mut tx = db.transaction()?;
        if !tx.has_row(
            "SELECT 1 FROM jobs WHERE id=? AND project=? AND kind='routine' AND status='running'",
            [j, p],
        )? {
            // A committed stop wins even over a late successful inference.
            return Ok(());
        }
        let mut pending = None;
        if active.flag.load(SeqCst) == 2 || self.emergency.load(SeqCst) {
            halt(&tx, j, "cancelled", CANCELLED)?;
        } else if !self.live(job, active) || current(&tx, p).is_err() {
            halt(&tx, j, "interrupted", ENDED)?;
        } else {
            match response {
                Err(e) => halt(&tx, j, "error", &jobs::safe_error(&e))?,
                Ok(result) => {
                    let text = string(&result, "text").to_owned();
                    if complete(&mut tx, job, result)? {
                        pending = Some(text);
                    }
                }
            }
        }
        tx.commit()?;
        drop(db);
        // Never nest the database mutex. Writing is a durable reservation,
        // never a retryable task. Startup marks an unfinished reservation as
        // interrupted even if Windows stopped after the Markdown file write.
        if let Some(body) = pending {
            let save = report_text(&body).and_then(|content| {
                let key = id(&job["spec"], "routine")?;
                let req = json!({
                    "project": p, "kind":"report",
                    "title":format!("EDEN Carbon · {}", &key[..8]), "content":content
                });
                self.save_note_checked(&req, |tx, note| {
                    ensure!(self.live(job, active), ENDED);
                    link_note(tx, p, j, note)
                })
            });
            if save.is_err() {
                let mut db = self.conn()?;
                let tx = db.transaction()?;
                if tx.has_row(
                    "SELECT 1 FROM jobs WHERE id=? AND project=? AND kind='routine' AND status='writing'",
                    [j,p],
                )? {
                    if self.emergency.load(SeqCst) || active.flag.load(SeqCst) == 2 {
                        halt(&tx, j, "cancelled", CANCELLED)?;
                    } else if !self.live(job, active) || current(&tx, p).is_err() {
                        halt(&tx, j, "interrupted", ENDED)?;
                    } else {
                        halt(&tx, j, "error", SAVE)?;
                    }
                }
                tx.commit()?;
            }
        }
        Ok(())
    }
}
