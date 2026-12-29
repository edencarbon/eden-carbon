//! Connection previews, queue validation, and attached chats must agree on
//! the text of an exchange. A user row alone is marked done before inference.
use super::*;
use rusqlite::{Connection, params};
use std::borrow::Cow;

#[cfg(test)]
mod tests;

/// The caller checks project ownership with ensure_chat. Work in a bounded
/// window of row metadata, then fetch only the approved pairs' actual text.
pub(crate) fn completed_turns(
    db: &Connection,
    chat: &str,
    before: i64,
    limit: u8,
) -> Result<Vec<Value>> {
    let count = usize::from(limit.min(16));
    let recent = rows(
        db,
        "SELECT seq,role,status FROM messages WHERE chat=? AND seq<? ORDER BY seq DESC LIMIT ?",
        params![chat, before, (count + 2) as i64],
    )?;
    // A reference to this same chat is read a second time after enqueue.
    // Keep the new pending pair out of both the selection and its row budget.
    let mut skip = 0;
    if let Some(tail) = recent.first()
        && tail["role"] == "assistant"
        && matches!(string(tail, "status"), "queued" | "streaming" | "paused")
    {
        skip = if recent.get(1).is_some_and(|row| row["role"] == "user") {
            2
        } else {
            1
        };
    }
    let mut approved = Vec::new();
    let mut answer = None;
    for row in recent.iter().skip(skip).take(count) {
        if row["role"] == "assistant" {
            // Regeneration appends another assistant row. Retain the newest
            // completed one for this request, never a partial regeneration.
            if row["status"] == "done" && answer.is_none() {
                answer = row["seq"].as_i64();
            }
            continue;
        }
        // Every other role closes the group, even if it is not eligible.
        if let Some(reply) = answer.take()
            && row["role"] == "user"
            && row["status"] == "done"
            && let Some(prompt) = row["seq"].as_i64()
        {
            approved.extend([prompt, reply]);
        }
    }
    if approved.is_empty() {
        return Ok(vec![]);
    }
    rows(
        db,
        "SELECT role,text FROM messages
         WHERE chat=? AND status='done' AND seq IN (SELECT value FROM json_each(?))
         ORDER BY seq",
        params![chat, json!(approved).to_string()],
    )
}

/// Only ordinary local chats default to retaining the preceding conversation.
/// A malformed preference must never silently opt a request into more context.
pub(crate) fn wants_history(a: &Value, default_on: bool) -> Result<bool> {
    match a.get("history") {
        None => Ok(default_on),
        Some(Value::Bool(value)) => Ok(*value),
        Some(Value::Null) => Ok(false),
        _ => bail!("Scelta cronologia non valida"),
    }
}

/// Older projects can still have a lifetime chat budget below one window.
/// Only an ordinary, owned local conversation may ignore that legacy cap.
/// Keep persisted settings intact for cloud, voice, tasks and shared budgets.
pub(crate) fn window_options(settings: &Value, ordinary_local: bool) -> Cow<'_, Value> {
    let mut result = Cow::Borrowed(settings);
    if ordinary_local
        && let Some(budget) = settings["budget"].as_u64()
        && let Some(context) = settings["context"].as_u64()
        && budget > 0
        && budget < context
    {
        result.to_mut()["budget"] = json!(context);
    }
    result
}

#[derive(Default)]
pub(crate) struct LocalTurns {
    pub(crate) messages: Vec<Value>,
    pub(crate) omitted: usize,
}

/// Read from the same chat on disk, never from the UI's paginated snapshot.
/// The caller checks project ownership. Keep failed and interrupted rows in
/// the ordering: removing them first can attach a retry to the wrong user.
/// Only the visible text of completed pairs is recovered. Old attachments,
/// instructions, hidden reasoning and job metadata do not follow the turn.
fn local_turns(
    db: &Connection,
    chat: &str,
    before: i64,
    mut remaining_bytes: usize,
) -> Result<LocalTurns> {
    let mut result = LocalTurns::default();
    let mut meta = db
        .prepare("SELECT seq,role,status FROM messages WHERE chat=? AND seq<? ORDER BY seq DESC")?;
    let mut body =
        db.prepare("SELECT text FROM messages WHERE chat=? AND seq=? AND status='done'")?;
    let read = |r: &rusqlite::Row<'_>| r.get::<_, String>(0);
    let mut rows = meta.query(params![chat, before])?;
    let mut answer: Option<i64> = None;
    while let Some(row) = rows.next()? {
        let role: String = row.get(1)?;
        let done = row.get::<_, String>(2)? == "done";
        if role == "assistant" {
            if done && answer.is_none() {
                answer = Some(row.get(0)?);
            }
            continue;
        }
        let Some(reply) = answer.take() else {
            continue;
        };
        if role != "user" || !done {
            continue;
        }
        if result.omitted != 0 {
            // Count older pairs without loading their contents. Never skip
            // a recent large exchange in order to backfill stale snippets.
            result.omitted += 1;
            continue;
        }
        let question = body.query_row(params![chat, row.get::<_, i64>(0)?], read)?;
        let response = body.query_row(params![chat, reply], read)?;
        if question.trim().is_empty() || response.trim().is_empty() {
            continue;
        }
        // Bound memory independently of the precise tokenizer/template pass.
        let size = question
            .len()
            .saturating_add(response.len())
            .saturating_add(32);
        if size > remaining_bytes {
            result.omitted += 1;
            continue;
        }
        remaining_bytes -= size;
        result
            .messages
            .push(json!({"role":"assistant","content":response}));
        result
            .messages
            .push(json!({"role":"user","content":question}));
    }
    result.messages.reverse();
    Ok(result)
}

/// Ordinary local turns are already billed for every message included in
/// this window. External sends, legacy links and voice permits keep their
/// lifetime debit. Linked chat history is built separately under consent.
pub(crate) fn queued_chat_context(
    db: &Connection,
    chat: &str,
    before: i64,
    spec: &Value,
) -> Result<(LocalTurns, u64)> {
    let linked = spec["connection"].is_string();
    let prior = if !linked && wants_history(spec, true)? {
        local_turns(db, chat, before, 1_500_000)?
    } else {
        LocalTurns::default()
    };
    let previous = if spec["voiceCall"] == true || linked && spec["managedChat"] != true {
        chat_usage(db, chat)?.0
    } else {
        0
    };
    Ok((prior, previous))
}

/// A native-only value. No text or JSON received from the UI is treated as
/// an array of roles. Preview, queue validation and actual dispatch rebuild
/// the same conversation from independently checked local rows.
pub(crate) struct ManagedConversation {
    messages: Vec<Value>,
    encoded: String,
    reserve: u64,
    omitted: usize,
    pub(crate) tools: bool,
    pub(crate) digest: String,
}

impl ManagedConversation {
    pub(crate) fn skipped_messages(&self) -> usize {
        self.omitted * 2
    }

    pub(crate) fn preview(&self) -> Value {
        json!({
            "text":self.encoded,"messages":self.messages,"bytes":self.encoded.len(),
            "reserve":self.reserve,"digest":self.digest,"edenTools":self.tools,
            "historyIncluded":(self.messages.len()-2)/2,"historyOmitted":self.omitted,
        })
    }
}

#[derive(Clone, Copy)]
pub(super) enum ServicePrompt<'a> {
    Single(&'a str),
    Conversation(&'a ManagedConversation),
}

impl<'a> From<&'a str> for ServicePrompt<'a> {
    fn from(text: &'a str) -> Self {
        Self::Single(text)
    }
}

impl<'a> ServicePrompt<'a> {
    pub(super) fn text(self) -> &'a str {
        match self {
            Self::Single(text) => text,
            Self::Conversation(turn) => &turn.encoded,
        }
    }

    pub(super) fn approved(self, info: &ConnectionInfo, spec: &Value) -> bool {
        match self {
            Self::Single(text) => {
                spec["managedChat"] != true && spec["digest"] == digest(text, &spec["settings"])
            }
            Self::Conversation(turn) => {
                spec["managedChat"] == true
                    && spec["engine"] == "Basalt"
                    && spec["voiceCall"] != true
                    && spec["arena"].is_null()
                    && info.managed.is_some()
                    && info.engine == "Basalt"
                    && info.port != 0
                    && !info.pending
                    && spec["digest"] == turn.digest
                    && turn.digest
                        == conversation_digest(
                            &turn.encoded,
                            &info.describe(),
                            &spec["settings"],
                            spec["history"] == true,
                            spec["edenTools"] == true,
                        )
            }
        }
    }

    pub(super) fn request(self, info: &ConnectionInfo, limit: u64, temp: f64) -> Result<Value> {
        match self {
            Self::Single(text) => Ok(info.request(text, limit, temp)),
            Self::Conversation(turn) => {
                ensure!(
                    info.managed.is_some() && info.engine == "Basalt" && info.port != 0,
                    "Sessione Basalt cambiata"
                );
                let mut body = info.request("", limit, temp);
                body["messages"] = Value::Array(turn.messages.clone());
                Ok(body)
            }
        }
    }
}

fn conversation_digest(
    encoded: &str,
    link: &Value,
    opts: &Value,
    history: bool,
    tools: bool,
) -> String {
    hash(
        json!([
            "managed.chat.v1",
            link["id"],
            link["model"],
            link["reasoning"],
            history,
            tools,
            digest(encoded, opts)
        ])
        .to_string()
        .as_bytes(),
    )
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn managed_conversation(
    db: &Connection,
    chat: &str,
    before: i64,
    prompt: &str,
    link: &Value,
    settings: &Value,
    history: bool,
    requested_tools: bool,
) -> Result<ManagedConversation> {
    ensure!(
        link["managed"] == true && link["engine"] == "Basalt" && link["active"] == true,
        "Sessione Basalt cambiata"
    );
    let system = crate::jobs::task_prompt(settings);
    let mut messages = vec![
        json!({"role":"system","content":system}),
        json!({"role":"user","content":prompt}),
    ];
    let mut encoded = serde_json::to_string(&messages)?;
    // Basalt supplies the tokenizer. Keep the existing conservative estimate,
    // charging the whole role array and the response against both windows.
    // Completed requests in this local chat do not reduce the next window.
    let window = window_options(settings, true);
    let mut reserve = checks::quote(link, &encoded, &window, 0)?;
    let mut omitted = 0;
    if history {
        let context = settings["context"]
            .as_u64()
            .unwrap_or(0)
            .min(link["residentContext"].as_u64().unwrap_or(0));
        let mut room = context.saturating_sub(reserve) as usize;
        let mut prior = local_turns(db, chat, before, room)?;
        omitted = prior.omitted;
        let mut start = prior.messages.len();
        for pair in prior.messages.rchunks_exact(2) {
            // Replacing the enclosing brackets with a joining comma removes
            // one byte from the serialized size of each inserted pair.
            let added = serde_json::to_string(pair)?.len() - 1;
            if added > room {
                break;
            }
            room -= added;
            start -= 2;
        }
        omitted += start / 2;
        if start < prior.messages.len() {
            messages.splice(1..1, prior.messages.drain(start..));
            encoded = serde_json::to_string(&messages)?;
            reserve = checks::quote(link, &encoded, &window, 0)?;
        }
    }
    // Optional proposals must never displace a completed exchange.
    let mut tools = false;
    if requested_tools {
        let guide = crate::jobs::eden_tools::system(system);
        let original = std::mem::replace(&mut messages[0]["content"], Value::String(guide));
        let candidate = serde_json::to_string(&messages)?;
        if let Ok(n) = checks::quote(link, &candidate, &window, 0) {
            encoded = candidate;
            reserve = n;
            tools = true;
        } else {
            messages[0]["content"] = original;
        }
    }
    let digest = conversation_digest(&encoded, link, settings, history, tools);
    Ok(ManagedConversation {
        messages,
        encoded,
        reserve,
        omitted,
        tools,
        digest,
    })
}
