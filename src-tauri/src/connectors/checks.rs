//! Per-chat limits and the lifetime of an explicitly authorized service.
use super::*;
use crate::jobs::{Active, record};
use rusqlite::{Connection, params};

const BUSY: &str = "Completa o interrompi le richieste del servizio prima di cambiare modello";
const REVOKED: &str = "Servizio scollegato. Per riprovare, autorizza un nuovo invio.";

pub(crate) fn chat_usage(db: &Connection, chat: &str) -> Result<(u64, bool)> {
    // Older rows store the fallback in total. New cloud rows keep the
    // conservative budget debit separate from provider-reported usage.
    Ok(db.query_row(
        "SELECT coalesce(sum(coalesce(json_extract(meta,'$.budgetTokens'),
                                       json_extract(meta,'$.total'),0)),0),
                coalesce(max(json_extract(meta,'$.estimated')=1),0)
         FROM messages WHERE chat=? AND role='assistant'",
        [chat],
        |r| Ok((r.get::<_, i64>(0)?.max(0) as u64, r.get(1)?)),
    )?)
}

pub(crate) fn reserve(engine: &str, text: &str, settings: &Value, previous: u64) -> Result<u64> {
    let limit = settings["limit"].as_u64().context("Limite assente")?;
    let context = settings["context"].as_u64().context("Contesto assente")?;
    // The remote server controls its tokenizer and chat template.
    let reserve = (text.len() as u64).saturating_add(64).saturating_add(limit);
    ensure!(
        reserve <= context,
        "Il testo supera la stima prudenziale di contesto. Riducilo o aumenta il contesto"
    );
    ensure!(
        previous.saturating_add(reserve) <= settings["budget"].as_u64().unwrap_or(0),
        "Budget insufficiente per testo e risposta"
    );
    if cloud::host(engine).is_some() || engine == "Azure OpenAI" {
        ensure!(
            settings["measurement"] != true,
            "Benchmark riservato ai servizi locali"
        );
        ensure!(
            !matches!(engine, "OpenAI" | "Azure OpenAI") || limit >= 16,
            "Per questa API imposta almeno 16 token di risposta"
        );
    }
    Ok(reserve)
}

pub(crate) fn preflight(
    db: &Connection,
    chat: &str,
    link: &Value,
    text: &str,
    settings: &Value,
) -> Result<u64> {
    let (previous, _) = chat_usage(db, chat)?;
    quote(link, text, settings, previous)
}

pub(super) fn quote(link: &Value, text: &str, settings: &Value, previous: u64) -> Result<u64> {
    crate::store::validate_options(settings)?;
    let tokens = reserve(string(link, "engine"), text, settings, previous)?;
    ensure!(
        link["managed"] != true || tokens <= link["residentContext"].as_u64().unwrap_or(0),
        "Il testo supera il contesto della sessione Basalt"
    );
    Ok(tokens)
}

pub(super) fn require_idle(db: &Connection, project: &str, connection: &str) -> Result<()> {
    ensure!(
        !db.has_row(
            "SELECT 1 FROM jobs WHERE project=? AND status IN ('queued','running','starting','paused')
             AND json_extract(spec,'$.connection')=?",
            [project, connection],
        )?,
        BUSY
    );
    Ok(())
}

fn cancel_linked(
    db: &Connection,
    project: &str,
    connection: &str,
    active: Option<&Active>,
) -> Result<()> {
    let pending = rows(
        db,
        "SELECT id,chat,json_extract(spec,'$.message') AS message
         FROM jobs WHERE project=? AND status IN ('queued','running','starting','paused')
         AND json_extract(spec,'$.connection')=?",
        [project, connection],
    )?;
    for item in pending {
        let job = string(&item, "id");
        if let Some(run) = active.filter(|job_run| job_run.project == project && job_run.id == job)
        {
            // The worker still owns the final text and the last usage event.
            run.flag.store(2, SeqCst);
            continue;
        }
        record(db, job, "cancelled", REVOKED)?;
        if let (Some(chat), Some(message)) = (item["chat"].as_str(), item["message"].as_str()) {
            db.execute(
                "UPDATE messages SET status='cancelled',meta=json_set(meta,'$.reason',?)
                 WHERE id=? AND chat=? AND role='assistant' AND status IN ('queued','streaming','paused')
                 AND EXISTS(SELECT 1 FROM chats WHERE id=? AND project=?)",
                params![REVOKED, message, chat, chat, project],
            )?;
        }
    }
    Ok(())
}

impl Service {
    pub(crate) fn require_idle_connection(&self, db: &Connection, project: &str) -> Result<()> {
        if let Some(info) = self.connections.lock().unwrap().get(project) {
            require_idle(db, project, &info.id)?;
        }
        Ok(())
    }

    /// Caller holds the database lock but has no open transaction. The lock
    /// serializes this with send, selection and next_job. Drop all credentials
    /// in the selected slots even if updating the local queue later fails.
    pub(crate) fn revoke_connections(
        &self,
        db: &Connection,
        target: Option<(&str, Option<&str>)>,
    ) -> Result<()> {
        let revoked: Vec<_> = {
            let mut slots = self.connections.lock().unwrap();
            if let Some((project, expected)) = target {
                if let Some(id) = expected {
                    ensure!(
                        slots.get(project).is_none_or(|v| v.id == id),
                        "La connessione è cambiata"
                    );
                }
                slots
                    .remove_entry(project)
                    .into_iter()
                    .map(|(p, v)| (p, v.id))
                    .collect()
            } else {
                slots.drain().map(|(p, v)| (p, v.id)).collect()
            }
        };
        if revoked.is_empty() {
            return Ok(());
        }
        for (project, _) in &revoked {
            self.parallel.revoke_project(project);
            self.managed_media.revoke_project(project);
        }
        let active = self.active.lock().unwrap().clone();
        let tx = db.unchecked_transaction()?;
        for (project, connection) in revoked {
            cancel_linked(&tx, &project, &connection, active.as_ref())?;
        }
        tx.commit()?;
        Ok(())
    }
}
