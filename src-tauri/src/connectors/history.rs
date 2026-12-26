//! Connection previews, queue validation, and attached chats must agree on
//! the text of an exchange. A user row alone is marked done before inference.
use super::*;
use rusqlite::{Connection, params};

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
