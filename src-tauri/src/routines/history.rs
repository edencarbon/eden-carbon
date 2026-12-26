use super::*;

// Summaries contain the reviewed goal, identities, assignment text and counts.
// Full prompts, local instructions and the attached note never go through list.
pub(super) fn list(db: &Connection, p: &str, single: Option<&str>) -> Result<Value> {
    let ids = rows(
        db,
        "SELECT parent FROM jobs WHERE project=?1 AND kind='routine'
          AND (?2 IS NULL OR parent=?2) GROUP BY parent ORDER BY max(rowid) DESC LIMIT 30",
        params![p, single],
    )?;
    let mut runs = Vec::new();
    for key in ids {
        let run = id(&key, "parent")?;
        let parts = rows(
            db,
            "SELECT id,created,modified,status,attempt,
                 json_extract(spec,'$.routineIndex') num,
                 json_extract(spec,'$.frozen.header') heading_json,
                 json_extract(result,'$.noteId') noteId,
                 json_extract(result,'$.error') error,
                 json_extract(result,'$.metrics.total') used,
                 json_extract(result,'$.metrics.estimated') estimated,
                 CASE WHEN ?3 THEN json_extract(result,'$.text') ELSE '' END body
             FROM jobs WHERE project=?1 AND parent=?2 AND kind='routine'
             ORDER BY num",
            params![p, run, single.is_some()],
        )?;
        let first = parts.first().context(BAD)?;
        let last = parts.last().context(BAD)?;
        let head = &first["heading"];
        let cards = head["steps"].as_array().context(BAD)?;
        ensure!(
            head["project"] == p && parts.len() <= cards.len() && cards.len() <= 8,
            BAD
        );
        let state = match string(last, "status") {
            "writing" | "running" => "running",
            "queued" => "queued",
            "done" if cards.len() != parts.len() => "interrupted",
            x @ ("done" | "error" | "cancelled") => x,
            _ => "interrupted",
        };
        let open = matches!(state, "queued" | "running");
        let mut used = 0u64;
        let mut estimated = false;
        let mut output = Vec::new();
        let mut issue = String::new();
        for (i, card) in cards.iter().enumerate() {
            let mut item = card.clone();
            if let Some(row) = parts.get(i) {
                ensure!(row["num"].as_u64() == Some(i as u64), BAD);
                let actual = if i + 1 == parts.len() {
                    state
                } else {
                    string(row, "status")
                };
                let value = row["used"].as_u64().unwrap_or_default();
                used = used.saturating_add(value);
                estimated |= row["estimated"] == 1
                    || (value == 0
                        && row["attempt"].as_u64().unwrap_or_default() > 0
                        && matches!(actual, "interrupted" | "error" | "cancelled"));
                let error = match (string(row, "error"), actual) {
                    ("", "cancelled") => CANCELLED,
                    ("", "interrupted") => ENDED,
                    (message, _) => message,
                };
                if !error.is_empty() {
                    issue = error.to_owned();
                }
                item["status"] = json!(actual);
                item["job"] = row["id"].clone();
                item["text"] = json!(string(row, "body"));
                item["used"] = json!(value);
                item["error"] = json!(error);
            } else {
                item["status"] = json!(if open { "waiting" } else { "skipped" });
                item["job"] = Value::Null;
                item["text"] = json!("");
                item["used"] = json!(0);
                item["error"] = json!("");
            }
            output.push(item);
        }
        runs.push(json!({
            "project": p, "id": run, "goal":head["goal"], "note":head["note"],
            "saveNote":head["saveNote"], "noteId":last["noteId"], "budget":head["budget"],
            "created":first["created"],"modified":last["modified"],"status":state,
            "used":used,"estimated":estimated,"error":issue,"steps":output
        }));
    }
    Ok(json!(runs))
}
