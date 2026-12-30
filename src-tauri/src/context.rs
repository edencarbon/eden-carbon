//! Local excerpts are a projection of completed messages. Only the opt-out and
//! revision are stored. No model, attached files, system prompt or network.
use crate::{
    Service,
    util::{ensure_chat, hash, id, rows, setting, string},
};
use anyhow::{Context, Result, ensure};
use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde_json::{Value, json};
use std::collections::BTreeSet;

#[cfg(test)]
mod tests;

const STALE: &str = "Estratto locale cambiato o non disponibile. Riapri la chat originale.";
const CONSENT: &str = "Conferma la scelta per questo estratto locale.";
const DRAFT: &str = "La bozza dell’estratto deve contenere da 1 a 20.000 caratteri validi.";
const LONG: &str = "Questo originale è troppo lungo per il pannello dell’estratto locale.";
const MAX_REVISION: i64 = 9_007_199_254_740_991;

// Keep the v1 backup shape. Only the opt-out travels between profiles.
pub(super) fn backup_chats(db: &Connection, p: &str) -> Result<Value> {
    Ok(Value::Array(rows(
        db,
        "SELECT c.id,c.title,c.draft,c.created,c.modified,c.refs refs_json,
                coalesce(k.revoked,0) contextRevoked
         FROM chats c LEFT JOIN context_controls k ON k.chat=c.id
         WHERE c.project=? ORDER BY c.rowid",
        [p],
    )?))
}

pub(super) fn restore_control(db: &Connection, ch: &str, row: &Value) -> Result<()> {
    let Some(value) = row.get("contextRevoked") else {
        return Ok(()); // A backup made before local excerpts were introduced.
    };
    let flag = value.as_u64().filter(|n| *n <= 1).context(STALE)?;
    if flag == 1 {
        db.execute(
            "INSERT INTO context_controls(chat,revision,revoked) VALUES(?,1,1)",
            [ch],
        )?;
    }
    Ok(())
}

fn local_reply(row: &Value) -> bool {
    let m = &row["meta"];
    row["role"] == "assistant"
        && row["status"] == "done"
        && string(m, "engine")
            .strip_prefix("llama.cpp b")
            .is_some_and(|build| !build.is_empty() && build.bytes().all(|b| b.is_ascii_digit()))
        && m.get("external").is_none()
        && m.get("cloud").is_none()
}

// Use the last answer's actual context window, never cumulative chat usage or
// the size configured for the next turn. No text scan on snapshot refresh.
fn metadata(db: &Connection, p: &str, ch: &str, row: &Value) -> Result<Value> {
    let m = &row["meta"];
    let used = m["total"].as_u64().unwrap_or_default();
    let capacity = m["context"].as_u64().unwrap_or_default();
    if !local_reply(row)
        || id(row, "id").is_err()
        || !(512..=crate::store::MAX_CONTEXT).contains(&capacity)
        || used > capacity
        || used * 4 < capacity * 3
    {
        return Ok(Value::Null);
    }
    let (revision, revoked) = db
        .query_row(
            "SELECT revision,revoked FROM context_controls WHERE chat=?",
            [ch],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, bool>(1)?)),
        )
        .optional()?
        .unwrap_or_default();
    Ok(json!({
        "project":p, "chat":ch, "through":row["id"], "revision":revision,
        "used":used, "capacity":capacity, "estimated":m["estimated"] != false,
        "revoked":revoked
    }))
}

fn failed_reply(row: &Value) -> bool {
    row["role"] == "assistant"
        && matches!(string(row, "status"), "error" | "cancelled" | "interrupted")
        && row["meta"]
            .as_object()
            .is_some_and(|meta| meta.keys().all(|key| key == "reason"))
}

// Keep the last measured answer only behind one ordinary failed local pair.
// The job ID binds the new review to this attempt. Retries, regeneration,
// unknown provenance and restored histories without the receipt fail closed.
fn after_failure(
    db: &Connection,
    p: &str,
    ch: &str,
    messages: &[Value],
    job: &str,
) -> Result<Value> {
    let [.., previous, user, failed] = messages else {
        return Ok(Value::Null);
    };
    if !failed_reply(failed)
        || !local_reply(previous)
        || user["role"] != "user"
        || user["status"] != "done"
        || !user["meta"].as_object().is_some_and(|meta| meta.len() == 1)
        || !user["meta"]["refs"].is_array()
        || id(user, "id").is_err()
        || id(failed, "id").is_err()
    {
        return Ok(Value::Null);
    }
    // Primary-key lookup, scoped to this project and chat. Only the local
    // form produced by jobs::send is recognised. No provider flags allowed.
    let Some(receipt) = rows(
        db,
        "SELECT spec spec_json FROM jobs
         WHERE id=? AND project=? AND chat=? AND kind='chat' AND status=? AND attempt=1",
        params![job, p, ch, string(failed, "status")],
    )?
    .pop() else {
        return Ok(Value::Null);
    };
    let spec = &receipt["spec"];
    if !spec.as_object().is_some_and(|fields| fields.len() == 4)
        || spec["message"] != failed["id"]
        || spec["user"] != user["id"]
        || spec["refs"] != user["meta"]["refs"]
        || crate::models::digest_id(string(&spec["settings"], "model")).is_err()
    {
        return Ok(Value::Null);
    }
    let mut previous = metadata(db, p, ch, previous)?;
    if !previous.is_null() {
        previous["tailJob"] = json!(job)
    }
    Ok(previous)
}

pub(super) fn snapshot(db: &Connection, p: &str, ch: &str, s: &Value) -> Result<Value> {
    if s["connection"]["active"] == true {
        return Ok(Value::Null);
    }
    let Some(messages) = s["messages"].as_array() else {
        return Ok(Value::Null);
    };
    let Some(last) = messages.last() else {
        return Ok(Value::Null);
    };
    if !failed_reply(last) {
        return metadata(db, p, ch, last);
    }
    // Only consult the bounded job slice that is already in this snapshot.
    let Some(jobs) = s["jobs"].as_array() else {
        return Ok(Value::Null);
    };
    let mut matches = jobs
        .iter()
        .filter(|j| j["kind"] == "chat" && j["spec"]["message"] == last["id"]);
    let Some(job) = matches.next() else {
        return Ok(Value::Null);
    };
    let Ok(key) = id(job, "id") else {
        return Ok(Value::Null);
    };
    if matches.next().is_some() {
        return Ok(Value::Null);
    }
    after_failure(db, p, ch, messages, key)
}

// Read the head and the controls again inside the database transaction.
// 'scope' comes from the request and 'ticket' can be a nested contextSource.
fn current(db: &Connection, scope: &Value, ticket: &Value) -> Result<Value> {
    let p = id(scope, "project")?;
    let ch = id(scope, "chat")?;
    ensure_chat(db, p, ch)?;
    ensure!(
        setting(db, "project") == p && setting(db, &format!("chat:{p}")) == ch,
        STALE
    );
    let recovery = ticket.get("tailJob").is_some();
    let mut recent = rows(
        db,
        "SELECT id,role,status,meta meta_json FROM messages WHERE chat=? ORDER BY seq DESC LIMIT ?",
        params![ch, if recovery { 3 } else { 1 }],
    )?;
    let state = if recovery {
        recent.reverse();
        after_failure(db, p, ch, &recent, id(ticket, "tailJob")?)?
    } else {
        metadata(db, p, ch, recent.first().context(STALE)?)?
    };
    ensure!(
        !state.is_null()
            && ticket.get("tailJob") == state.get("tailJob")
            && ticket["through"] == state["through"]
            && ticket["revision"] == state["revision"],
        STALE
    );
    Ok(state)
}

fn advance(tx: &Transaction<'_>, state: &Value, revoked: bool) -> Result<Value> {
    let revision = state["revision"].as_i64().context(STALE)?;
    ensure!((0..MAX_REVISION).contains(&revision), STALE);
    let count = tx.execute(
        "INSERT INTO context_controls(chat,revision,revoked) VALUES(?1,?2,?3)
         ON CONFLICT(chat) DO UPDATE SET revision=excluded.revision, revoked=excluded.revoked
         WHERE context_controls.revision=?4",
        params![id(state, "chat")?, revision + 1, revoked, revision],
    )?;
    ensure!(count == 1, STALE);
    Ok(json!({"revoked":revoked,"revision":revision+1}))
}

fn toggle(tx: &Transaction<'_>, a: &Value, revoke: bool) -> Result<Value> {
    ensure!(a["consent"] == true, CONSENT);
    let state = current(tx, a, a)?;
    ensure!(state["revoked"] != revoke, STALE);
    advance(tx, &state, revoke)
}

// Select the opening local exchange and the three most recent local exchanges.
// Windows are bounded and evaluated separately, so a gap can never associate
// an unrelated user message with an answer. Don't bring API turns along.
fn selected(db: &Connection, ch: &str, through: Option<&str>) -> Result<BTreeSet<i64>> {
    let mut ids = BTreeSet::new();
    // Never consider a later failed user request or a partial stream. The
    // boundary is the measured reply, even when it is not the latest row.
    let end = if let Some(source) = through {
        db.query_row(
            "SELECT seq FROM messages WHERE chat=? AND id=?",
            [ch, source],
            |row| row.get::<_, i64>(0),
        )?
    } else {
        i64::MAX
    };
    for (window, limit) in [("ASC LIMIT 16", 1usize), ("DESC LIMIT 48", 3usize)] {
        let sql = format!(
            "SELECT seq,role,status,CASE WHEN json_valid(meta) THEN
               CASE WHEN json_type(meta,'$.external') IS NULL AND json_type(meta,'$.cloud') IS NULL
                    THEN json_object('engine',json_extract(meta,'$.engine')) END
               END meta_json
             FROM messages WHERE chat=? AND seq<=? ORDER BY seq {window}"
        );
        let mut sample = rows(db, &sql, params![ch, end])?;
        if limit > 1 {
            sample.reverse();
        }
        let mut selected = sample
            .iter()
            .enumerate()
            .filter(|(_, row)| local_reply(row));
        for _ in 0..limit {
            let item = if limit == 1 {
                selected.next()
            } else {
                selected.next_back()
            };
            let Some((i, row)) = item else { break };
            if i > 0
                && sample[i - 1]["role"] == "user"
                && sample[i - 1]["status"] == "done"
                && sample[i - 1]["meta"].is_object()
            {
                ids.insert(sample[i - 1]["seq"].as_i64().context(STALE)?);
            }
            ids.insert(row["seq"].as_i64().context(STALE)?);
        }
    }
    Ok(ids)
}

fn draft(locale: &str, state: &Value, items: &[Value]) -> String {
    let (heading, project, user, assistant) = match locale {
        "it" => (
            "Estratti della chat locale",
            "Progetto",
            "Utente",
            "Assistente",
        ),
        "es" => (
            "Extractos del chat local",
            "Proyecto",
            "Usuario",
            "Asistente",
        ),
        "fr" => (
            "Extraits de la discussion locale",
            "Projet",
            "Utilisateur",
            "Assistant",
        ),
        "de" => (
            "Auszüge aus dem lokalen Chat",
            "Projekt",
            "Nutzer",
            "Assistent",
        ),
        _ => ("Local chat excerpts", "Project", "User", "Assistant"),
    };
    let mut out = format!("{heading}\n{project} · {}", string(state, "project"));
    for row in items {
        let role = if row["role"] == "user" {
            user
        } else {
            assistant
        };
        let body = string(row, "text").replace('\n', "\n> ");
        out.push_str(&format!("\n\n{role} [{}]\n> {body}", string(row, "id")));
        if row["truncated"] == true {
            out.push_str(" […]");
        }
    }
    out
}

// Only the selected, bounded excerpts are returned. Bind full message bodies,
// including unseen suffixes, without building a second transcript in memory.
fn extract(db: &Connection, mut state: Value) -> Result<Value> {
    ensure!(state["revoked"] == false, STALE);
    let ch = id(&state, "chat")?;
    let mut items = Vec::new();
    let mut hashes = Vec::new();
    let mut stmt =
        db.prepare("SELECT id,role,created,text FROM messages WHERE chat=? AND seq=?")?;
    let through = if state.get("tailJob").is_some() {
        Some(id(&state, "through")?)
    } else {
        None
    };
    for seq in selected(db, ch, through)? {
        let mut cursor = stmt.query(params![ch, seq])?;
        let row = cursor.next()?.context(STALE)?;
        let key = row.get_ref(0)?.as_str()?;
        let role = row.get_ref(1)?.as_str()?;
        let created: i64 = row.get(2)?;
        let body = row.get_ref(3)?.as_str()?;
        let end = body.char_indices().nth(480).map_or(body.len(), |(i, _)| i);
        let item = json!({
            "id":key,"role":role,"created":created,"text":&body[..end],"truncated":end<body.len()
        });
        ensure!(
            id(&item, "id")? == key && (0..=8_640_000_000_000_000).contains(&created),
            STALE
        );
        hashes.push(hash(body.as_bytes()));
        items.push(item);
    }
    ensure!(
        items
            .last()
            .is_some_and(|item| item["id"] == state["through"]),
        STALE
    );
    let profile = setting(db, "profile");
    let locale = string(&profile, "locale");
    state["draft"] = Value::String(draft(locale, &state, &items));
    state["items"] = Value::Array(items);
    let digest = hash(&serde_json::to_vec(&(
        "local-excerpt-v1",
        &profile["id"],
        locale,
        &state,
        hashes,
    ))?);
    state["digest"] = json!(digest);
    Ok(state)
}

fn read(db: &Connection, a: &Value, source: bool) -> Result<Value> {
    let state = current(db, a, a)?;
    let report = extract(db, state)?;
    if !source {
        return Ok(report);
    }
    // Validate the reviewed projection first. A stale reference must not even
    // reveal whether the current full message fits in the viewer.
    ensure!(a["digest"] == report["digest"], STALE);
    let target = id(a, "id")?;
    let item = report["items"]
        .as_array()
        .context(STALE)?
        .iter()
        .find(|row| row["id"] == target)
        .context(STALE)?;
    let mut stmt = db.prepare("SELECT text FROM messages WHERE chat=? AND id=?")?;
    let mut cursor = stmt.query([id(&report, "chat")?, target])?;
    let row = cursor.next()?.context(STALE)?;
    let body = row.get_ref(0)?.as_str()?;
    ensure!(body.chars().take(256_001).count() <= 256_000, LONG);
    Ok(json!({"id":target,"role":item["role"],"created":item["created"],"text":body}))
}

// A reviewed draft can differ from the excerpts. Only its provenance is bound.
// Consume this revision in the same transaction that creates the new chat.
fn authorize(tx: &Transaction<'_>, a: &Value, source: &Value) -> Result<()> {
    ensure!(source["consent"] == true, CONSENT);
    let text = string(a, "draft");
    ensure!(
        !text.trim().is_empty()
            && text.encode_utf16().take(20_001).count() <= 20_000
            && !text
                .chars()
                .any(|c| c.is_control() && !matches!(c, '\r' | '\n' | '\t')),
        DRAFT
    );
    let state = current(tx, a, source)?;
    let report = extract(tx, state)?;
    ensure!(source["digest"] == report["digest"], STALE);
    advance(tx, &report, false)?;
    Ok(())
}

impl Service {
    pub(super) fn context_action(&self, method: &str, a: &Value) -> Result<Value> {
        let mut db = self.conn()?;
        let tx = db.transaction()?;
        let p = id(a, "project")?;
        // connection.use must acquire this same database lock before activation.
        ensure!(self.connection_info(p)["active"] != true, STALE);
        let out = match method {
            "context.read" => read(&tx, a, false)?,
            "context.source" => read(&tx, a, true)?,
            "context.revoke" => toggle(&tx, a, true)?,
            "context.enable" => toggle(&tx, a, false)?,
            _ => anyhow::bail!(STALE),
        };
        tx.commit()?;
        Ok(out)
    }

    pub(super) fn authorize_context_draft(
        &self,
        tx: &Transaction<'_>,
        a: &Value,
        source: &Value,
    ) -> Result<()> {
        let p = id(a, "project")?;
        ensure!(self.connection_info(p)["active"] != true, STALE);
        authorize(tx, a, source)
    }
}
