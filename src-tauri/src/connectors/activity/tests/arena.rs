//! Synthetic Arena receipts alongside chat history in the real SQLite schema.
use super::*;
use crate::connectors::{ConnectionInfo, Stream};
use std::time::Instant;

fn scoped(scope: &str) -> Value {
    let mut op = args("today");
    op["scope"] = json!(scope);
    op
}

// A real comparison stores the answer only in jobs.result and references
// each contender from its project's room. Keep every other field private.
fn arena(db: &Connection, project: &str, at: i64, status: &str, metrics: Value) -> Result<String> {
    let n: i64 = db.query_row("SELECT count(*) FROM jobs", [], |r| r.get(0))?;
    let room = format!("PRIVATE_ROOM_{n}");
    let id = format!("PRIVATE_JOB_{n}");
    let settings = json!({"revealed":true,"blind":false,"jobs":[id],"ratings":{}});
    db.execute(
        "INSERT INTO objects(id,project,kind,name,data,rev,modified)
         VALUES(?,?,'arena','PRIVATE_TITLE',?,1,?)",
        params![room, project, settings.to_string(), at],
    )?;
    let spec = json!({"arena":room,"slot":"PRIVATE_SLOT","prompt":"PRIVATE_INPUT",
        "source":"service","connection":"PRIVATE_CONNECTION","cloud":true});
    let result = json!({"metrics":metrics,"text":"PRIVATE_BODY","error":"PRIVATE_ERROR"});
    db.execute(
        "INSERT INTO jobs(id,project,kind,title,status,priority,created,modified,spec,result,parent)
         VALUES(?,?,'arena','PRIVATE_JOB_TITLE',?,5,?,?,?,?,?)",
        params![id, project, status, at, at, spec.to_string(), result.to_string(), room],
    )?;
    Ok(room)
}

#[test]
fn separate_scopes_and_combined_totals_do_not_duplicate_chat_jobs() -> Result<()> {
    let db = fixture()?;
    for chat in ["main", "second"] {
        insert(&db, chat, NOW, "done", sample())?;
    }
    // jobs::finish also writes a copy of the chat metrics to the job.
    db.execute(
        "INSERT INTO jobs(id,project,chat,kind,title,status,priority,created,modified,spec,result)
         VALUES('duplicate',?,'main','chat','PRIVATE_TITLE','done',7,?,?,'{}',?)",
        params![PROJECT, NOW, NOW, json!({"metrics":sample()}).to_string()],
    )?;
    arena(&db, PROJECT, TODAY, "done", sample())?;
    arena(
        &db,
        PROJECT,
        NOW,
        "done",
        json!({
            "cloud":true, "external":true, "engine":"API", "backend":"Gemini",
            "model":"gemini-fixture", "prompt":6,"output":2,"total":8,"budgetTokens":8,
            "estimated":false,"cachedPrompt":0,"reasoning":0
        }),
    )?;
    arena(&db, OTHER, NOW, "done", sample())?;
    arena(&db, PROJECT, TODAY - 1, "done", sample())?;
    arena(&db, PROJECT, NOW + 1, "done", sample())?;
    for state in ["queued", "running", "starting", "paused"] {
        arena(&db, PROJECT, NOW, state, sample())?;
    }
    // A queued/cancelled intent or HTTP refusal is not an accepted response.
    arena(&db, PROJECT, NOW, "cancelled", Value::Null)?;
    arena(&db, PROJECT, NOW, "error", Value::Null)?;
    arena(
        &db,
        PROJECT,
        NOW,
        "done",
        json!({"cloud":false,"external":true,
        "backend":"Basalt","total":1000}),
    )?;
    arena(
        &db,
        PROJECT,
        NOW,
        "done",
        json!({"backend":"CPU","total":1000}),
    )?;

    let legacy = report(&db, &args("today"), NOW, LIMITS)?;
    let chats = report(&db, &scoped("chat"), NOW, LIMITS)?;
    assert_eq!(legacy, chats);
    assert_eq!(chats["scope"], "chat");
    assert_eq!(chats["totals"]["requests"], 2);
    assert_eq!(chats["totals"]["budgetTokens"], 20);
    let rooms = report(&db, &scoped("arena"), NOW, LIMITS)?;
    assert_eq!(rooms["scope"], "arena");
    assert_eq!(rooms["totals"]["requests"], 2);
    assert_eq!(rooms["totals"]["budgetTokens"], 18);
    let all = report(&db, &scoped("all"), NOW, LIMITS)?;
    assert_eq!(all["scope"], "all");
    assert_eq!(all["totals"]["requests"], 4);
    assert_eq!(all["totals"]["reportedTokens"], 38);
    assert_eq!(all["totals"]["inputKnown"], 4);
    assert_eq!(all["totals"]["outputKnown"], 4);
    assert_eq!(all["totals"]["cachedPromptKnown"], 4);
    assert_eq!(all["totals"]["reasoningKnown"], 4);
    let rows = all["rows"].as_array().unwrap();
    assert_eq!(rows.len(), 2);
    let combined = rows.iter().find(|r| r["provider"] == "OpenAI").unwrap();
    assert_eq!(combined["requests"], 3);
    for value in [&chats, &rooms, &all] {
        assert_eq!(value["partial"], false);
        assert!(!value.to_string().contains("PRIVATE_"));
        totals_match(value);
    }
    for scope in [
        Value::Null,
        json!(true),
        json!(""),
        json!("project"),
        json!(["all"]),
    ] {
        let mut op = args("today");
        op["scope"] = scope;
        assert!(report(&db, &op, NOW, LIMITS).is_err());
    }
    Ok(())
}

#[test]
fn interrupted_stream_distinguishes_known_zero_from_missing_output() -> Result<()> {
    let db = fixture()?;
    let link = ConnectionInfo {
        request_limits: None,
        managed: None,
        id: "PRIVATE_CONNECTION".into(),
        engine: "Anthropic".into(),
        resource: String::new(),
        model: "claude-fixture".into(),
        port: 0,
        auth: None,
        active: true,
        latency: 0,
        tested: 1,
        pending: false,
        models: Vec::new(),
    };
    let mut stream = Stream {
        accepted_cloud: true,
        provider: link.engine.clone(),
        ..Default::default()
    };
    let began = Instant::now();
    stream.accept(
        r#"{"type":"message_start","message":{"usage":{"input_tokens":4,"output_tokens":0,"cache_read_input_tokens":0}}}"#,
        began, &mut |_, _| Ok(()),
    )?;
    // The initial zero is a placeholder, not a measured final output.
    let early = stream.metrics(&link, 10, 48, 1024, false);
    assert!(early["output"].is_null() && early["total"].is_null());
    arena(&db, PROJECT, NOW, "cancelled", early)?;
    let first = report(&db, &scoped("arena"), NOW, LIMITS)?;
    assert_eq!(first["totals"]["output"], 0);
    assert_eq!(first["totals"]["outputKnown"], 0);
    assert_eq!(first["totals"]["estimatedTokens"], 48);

    stream.accept(
        r#"{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":0,"total_tokens":4}}"#,
        began, &mut |_, _| Ok(()),
    )?;
    // The final delta was received, then the stream stopped before message_stop.
    let late = stream.metrics(&link, 12, 48, 1024, false);
    assert_eq!(late["output"], 0);
    assert_eq!(late["total"], 4);
    arena(&db, PROJECT, NOW, "interrupted", late)?;
    let mixed = report(&db, &scoped("arena"), NOW, LIMITS)?;
    let t = &mixed["totals"];
    assert_eq!(t["requests"], 2);
    assert_eq!(t["interrupted"], 2);
    assert_eq!(t["inputKnown"], 2);
    assert_eq!(t["output"], 0);
    assert_eq!(t["outputKnown"], 1);
    assert_eq!(t["cacheReadKnown"], 2);
    assert_eq!(t["cacheWriteKnown"], 0);
    assert_eq!(t["reportedTokens"], 4);
    assert_eq!(t["estimatedTokens"], 48);
    assert_eq!(t["budgetTokens"], 52);
    assert_eq!(t["uncounted"], 0);
    totals_match(&mixed);
    Ok(())
}

#[test]
fn hidden_room_never_discloses_the_provider_or_contender_until_reveal() -> Result<()> {
    let db = fixture()?;
    let room = arena(&db, PROJECT, NOW, "done", sample())?;
    db.execute(
        "UPDATE objects SET data=json_set(data,'$.blind',json('true'),'$.revealed',json('false')) WHERE id=?",
        [&room],
    )?;
    let op = scoped("arena");
    let hidden = report(&db, &op, NOW, LIMITS)?;
    assert_eq!(hidden["partial"], true);
    assert_eq!(hidden["totals"]["requests"], 0);
    assert_eq!(hidden["rows"], json!([]));
    assert!(!hidden.to_string().contains("PRIVATE_"));
    assert!(!hidden.to_string().contains("OpenAI"));
    assert_eq!(report(&db, &scoped("chat"), NOW, LIMITS)?["partial"], false);
    db.execute(
        "UPDATE objects SET data=json_set(data,'$.revealed',json('true')) WHERE id=?",
        [&room],
    )?;
    let visible = report(&db, &op, NOW, LIMITS)?;
    assert_eq!(visible["partial"], false);
    assert_eq!(visible["rows"][0]["model"], "gpt-fixture");
    assert_eq!(visible["totals"]["budgetTokens"], 10);

    for bad in [r#"{"revealed":true,"jobs":["wrong"]}"#, "{broken"] {
        db.execute("UPDATE objects SET data=? WHERE id=?", params![bad, room])?;
        assert_eq!(report(&db, &op, NOW, LIMITS)?, hidden);
    }
    db.execute("DELETE FROM objects WHERE id=?", [&room])?;
    assert_eq!(report(&db, &op, NOW, LIMITS)?, hidden);
    Ok(())
}

#[test]
fn unreadable_envelopes_and_inconsistent_fields_are_bounded_and_private() -> Result<()> {
    let db = fixture()?;
    let mut unknown = sample();
    unknown["model"] = json!("https://example.invalid/PRIVATE_URL");
    unknown["cachedPrompt"] = json!(7); // exceeds observed input
    unknown["reasoning"] = json!(5); // exceeds observed output
    arena(&db, PROJECT, NOW, "done", unknown)?;
    let mut no_total = sample();
    no_total["total"] = Value::Null;
    no_total["budgetTokens"] = Value::Null;
    arena(&db, PROJECT, NOW, "error", no_total)?;
    let broken = arena(&db, PROJECT, NOW, "done", sample())?;
    db.execute("UPDATE jobs SET result='{broken' WHERE parent=?", [&broken])?;
    arena(&db, PROJECT, NOW, "done", json!(sample().to_string()))?;
    let mut large = sample();
    large["ignored"] = json!("x".repeat(META));
    arena(&db, PROJECT, NOW, "done", large)?;
    let op = scoped("arena");
    let result = report(&db, &op, NOW, LIMITS)?;
    assert_eq!(result["partial"], true);
    assert_eq!(result["totals"]["requests"], 2);
    assert_eq!(result["totals"]["uncounted"], 1);
    assert_eq!(result["totals"]["cachedPromptKnown"], 1);
    assert_eq!(result["totals"]["reasoningKnown"], 1);
    assert!(
        result["rows"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["model"].is_null())
    );
    assert!(!result.to_string().contains("PRIVATE_"));
    totals_match(&result);

    let tiny = report(&db, &op, NOW, Limits { bytes: 1, ..LIMITS })?;
    assert_eq!(tiny["partial"], true);
    assert_eq!(tiny["totals"]["requests"], 0);
    insert(&db, "main", NOW, "done", sample())?;
    let combined = report(&db, &scoped("all"), NOW, Limits { rows: 1, ..LIMITS })?;
    assert_eq!(combined["partial"], true);
    assert_eq!(combined["totals"]["requests"], 1);
    Ok(())
}
