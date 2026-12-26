//! Only local IPC can call these functions. The mobile UI can propose a
//! prompt or queue operation, but cannot select a model, job, file or chat.
use super::*;
use crate::util::DbQuery;
use rusqlite::{Connection, OptionalExtension, params};
use sessions::{Dispatch, Phase, safe_text};
use std::sync::TryLockError;

#[cfg(test)]
mod tests;

fn queue_chat(db: &Connection, project: &str, model: &str, prompt: &str) -> Result<Dispatch> {
    crate::models::digest_id(model).context(MODEL)?;
    ensure!(
        db.has_row("SELECT 1 FROM models WHERE id=? AND context>=4096", [model])?,
        MODEL
    );
    let locale = setting(db, "profile");
    let language = match string(&locale, "locale") {
        "it" | "en" | "fr" | "es" | "de" => string(&locale, "locale"),
        _ => "en",
    };
    // Never inherit a linked provider, references, instructions, memory,
    // tool settings or messages from an existing chat.
    let options = json!({
        "model":model, "backend":"auto", "context":4096, "limit":512, "budget":4096,
        "preset":"Bilanciato", "temperature":0.55, "mode":"Diretta", "locale":language,
        "task":"Chat", "instructions":""
    });
    crate::store::validate_options(&options)?;
    let chat = new_id();
    let user = new_id();
    let message = new_id();
    let at = now();
    db.execute(
        "INSERT INTO chats(id,project,title,created,modified) VALUES(?,?,'EDEN Remote',?,?)",
        params![chat, project, at, at],
    )?;
    db.execute(
        "INSERT INTO messages(id,chat,role,text,created,status) VALUES(?,?,'user',?,?,'done')",
        params![user, chat, prompt, at],
    )?;
    db.execute(
        "INSERT INTO messages(id,chat,role,text,created,status) VALUES(?,?,'assistant','',?,'queued')",
        params![message,chat,at],
    )?;
    let spec = json!({"settings":options, "message":message, "user":user, "refs":[]});
    let id = crate::jobs::queue(
        db,
        project,
        Some(&chat),
        "chat",
        "EDEN Remote",
        &spec,
        "queued",
        7,
        None,
    )?;
    Ok(Dispatch { id, chat, message })
}

fn queue_action(db: &Connection, project: &str, target: &str, kind: Kind) -> Result<()> {
    let (from, to) = match kind {
        Kind::Pause => ("queued", "paused"),
        Kind::Resume => ("paused", "queued"),
        Kind::Chat => bail!(JOB),
    };
    if from == "paused" {
        crate::delegation::budget::reserve_again(db, project, target, from)?;
    }
    // Conditional UPDATE prevents a stale confirmation from pausing a task
    // that has already started, or resuming one that has already finished.
    let updated = db.execute(
        "UPDATE jobs SET status=?,modified=? WHERE id=? AND project=? AND status=?
         AND kind='agent' AND chat IS NULL AND json_extract(spec,'$.connection') IS NULL
         AND (status!='paused' OR attempt<3)",
        params![to, now(), target, project, from],
    )?;
    ensure!(updated == 1, JOB);
    db.execute(
        "INSERT INTO events(job,status,at,info) VALUES(?,?,?,'EDEN Remote')",
        params![target, to, now()],
    )?;
    Ok(())
}

impl Service {
    pub(super) fn remote_decide(&self, project: &str, a: &Value) -> Result<Value> {
        let request = id(a, "request")?;
        let kind = Kind::deserialize(&a["kind"]).map_err(|_| anyhow::anyhow!(BAD))?;
        let text = required_text(a, "text")?;
        let allow = a["allow"] == true;
        let mut db = self.conn()?;
        let tx = db.transaction()?;
        current(&tx, project)?;
        let mut state = self.remote.state.lock().unwrap();
        ensure!(self.remote_enabled(), BLOCKED);
        let (h, log) = state.selected(project)?;
        let (ip, proposal) = h.proposal(request)?;
        ensure!(matches!(proposal.phase, Phase::Pending), EXPIRED);
        ensure!(proposal.kind == kind && proposal.text == text, CONSENT);
        let phase = if !allow {
            Phase::Rejected
        } else if kind == Kind::Chat {
            ensure!(a["target"].is_null(), BAD);
            Phase::Running(queue_chat(
                &tx,
                project,
                string(a, "model"),
                &proposal.text,
            )?)
        } else {
            ensure!(a["model"].is_null(), BAD);
            queue_action(&tx, project, id(a, "target")?, kind)?;
            Phase::Done(None)
        };
        ensure!(self.remote_enabled(), BLOCKED);
        tx.commit()?;
        proposal.phase = phase;
        log.add(project, ip, if allow { "accept" } else { "deny" });
        drop(state);
        drop(db);
        if allow {
            self.wake();
        }
        Ok(Value::Null)
    }

    // Runs on the host supervisor, never on a mobile HTTP worker. Only the
    // counts and exact IDs that EDEN itself minted for this run are read.
    pub(super) fn remote_refresh(&self, run: &str) -> Result<()> {
        let db = match self.db.try_lock() {
            Ok(db) => db,
            Err(TryLockError::WouldBlock) => return Ok(()),
            Err(TryLockError::Poisoned(_)) => bail!(OFF),
        };
        let (project, count, pending) = {
            let mut state = self.remote.state.lock().unwrap();
            state.expire();
            let h = state.host.as_ref().filter(|h| h.run == run).context(OFF)?;
            let mut pending = Vec::new();
            for device in &h.devices {
                for proposal in &device.proposals {
                    if let Phase::Running(job) = &proposal.phase {
                        pending.push((proposal.id.clone(), job.clone()));
                    }
                }
            }
            (h.project.clone(), h.wants_status(), pending)
        };
        current(&db, &project)?;
        let summary = if count {
            let (running, queued): (i64, i64) = db.query_row(
                "SELECT count(*) FILTER(WHERE status IN ('running','starting')),
                    count(*) FILTER(WHERE status='queued') FROM jobs
                 WHERE project=? AND status IN ('queued','running','starting')",
                [&project],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?;
            json!({"running":running,"queued":queued,"paused":self.paused.load(SeqCst)})
        } else {
            Value::Null
        };
        let mut updates = Vec::new();
        for (request, job) in pending {
            if let Some(phase) = poll_answer(&db, &project, &job)? {
                updates.push((request, job.id, phase));
            }
        }
        drop(db);
        let mut state = self.remote.state.lock().unwrap();
        state.expire();
        let h = state.host.as_mut().filter(|h| h.run == run).context(OFF)?;
        h.summary = summary;
        for (request, id, phase) in updates {
            if let Ok((_, p)) = h.proposal(&request)
                && matches!(&p.phase, Phase::Running(job) if job.id == id)
            {
                p.phase = phase;
            }
        }
        Ok(())
    }
}

fn poll_answer(db: &Connection, project: &str, job: &Dispatch) -> Result<Option<Phase>> {
    let row: Option<(String, String, Option<String>)> = db
        .query_row(
            "SELECT j.status,m.status,CASE WHEN j.status='done' AND m.status='done'
             AND length(CAST(m.text AS BLOB)) BETWEEN 1 AND 24576 THEN m.text END
         FROM jobs AS j JOIN messages AS m ON m.chat=j.chat
         WHERE j.id=? AND j.project=? AND j.kind='chat' AND j.chat=?
             AND m.id=? AND m.role='assistant' AND json_extract(j.spec,'$.message')=m.id
             AND json_extract(j.spec,'$.connection') IS NULL",
            params![job.id, project, job.chat, job.message],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let Some((status, message, reply)) = row else {
        return Ok(Some(Phase::Failed));
    };
    Ok(match status.as_str() {
        "queued" | "starting" | "running" | "paused" => None,
        "done" if message == "done" => Some(match reply {
            Some(text) if safe_text(&text, true) => Phase::Review(text),
            _ => Phase::Failed,
        }),
        _ => Some(Phase::Failed),
    })
}
