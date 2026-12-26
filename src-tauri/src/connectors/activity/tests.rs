//! Synthetic Chat and Arena metrics in the production schema, with no Service,
//! filesystem, credentials, workers, models or network.
use super::*;
use crate::util::set;

mod arena;

const PROJECT: &str = "11111111111111111111111111111111";
const OTHER: &str = "22222222222222222222222222222222";
const TODAY: i64 = 20_000 * DAY;
const NOW: i64 = TODAY + 12_345;

fn fixture() -> Result<Connection> {
    let db = Connection::open_in_memory()?;
    db.execute_batch(include_str!("../../schema.sql"))?;
    db.execute(
        "INSERT INTO spaces(id,name,icon) VALUES('space','fixture','folder')",
        [],
    )?;
    for (p, chat) in [(PROJECT, "main"), (OTHER, "foreign")] {
        db.execute(
            "INSERT INTO projects(id,space,name,created,modified) VALUES(?1,'space',?1,1,1)",
            [p],
        )?;
        db.execute(
            "INSERT INTO chats(id,project,title,created,modified) VALUES(?,?,'PRIVATE_CHAT',1,1)",
            params![chat, p],
        )?;
    }
    db.execute("INSERT INTO chats(id,project,title,created,modified) VALUES('second',?,'PRIVATE_CHAT',1,1)",[PROJECT])?;
    set(&db, "project", &json!(PROJECT))?;
    Ok(db)
}

fn args(period: &str) -> Value {
    json!({"project":PROJECT, "chat":"main", "period":period})
}

fn sample() -> Value {
    json!({"cloud":true,"external":true,"engine":"API","backend":"OpenAI","model":"gpt-fixture",
        "total":10,"budgetTokens":10,"estimated":false,"prompt":6,"output":4,"cachedPrompt":3,
        "reasoning":2,"reason":"PRIVATE_REASON","tool":{"value":"PRIVATE_BODY"}})
}

fn insert(db: &Connection, chat: &str, at: i64, status: &str, metrics: Value) -> Result<()> {
    db.execute(
        "INSERT INTO messages(id,chat,role,text,created,status,meta)
        VALUES((SELECT printf('msg-%d',coalesce(max(seq),0)+1) FROM messages),
        ?,'assistant','PRIVATE_TEXT',?,?,?)",
        params![chat, at, status, metrics.to_string()],
    )?;
    Ok(())
}

fn totals_match(report: &Value) {
    for (key, value) in report["totals"].as_object().unwrap() {
        let sum: u64 = report["rows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r[key.as_str()].as_u64().unwrap())
            .sum();
        assert_eq!(sum, value.as_u64().unwrap(), "{key}");
    }
}

#[test]
fn cloud_counts_include_legacy_estimates_without_double_counting_the_cache() -> Result<()> {
    let db = fixture()?;
    insert(&db, "main", NOW, "done", sample())?;
    insert(
        &db,
        "main",
        NOW,
        "done",
        json!({
            "cloud":true,"backend":"OpenAI","model":"gpt-fixture","estimated":true,"total":8
        }),
    )?;
    let mut anthropic = json!({
        "cloud":true,"backend":"Anthropic","model":"claude-fixture","estimated":false,
        "prompt":5,"output":2,"cacheRead":3,"cacheWrite":2,"budgetTokens":12,"total":12
    });
    insert(&db, "second", NOW, "done", anthropic.clone())?;
    anthropic["output"] = Value::Null;
    anthropic["total"] = Value::Null;
    anthropic["estimated"] = json!(true);
    anthropic["budgetTokens"] = json!(90);
    anthropic["partialUsage"] = json!(true);
    insert(&db, "second", NOW, "cancelled", anthropic)?;
    insert(
        &db,
        "second",
        NOW,
        "error",
        json!({
            "cloud":true,"backend":"Gemini","model":"gemini-fixture"
        }),
    )?;
    insert(
        &db,
        "second",
        NOW,
        "interrupted",
        json!({
            "cloud":true,"backend":"OpenRouter","model":"vendor/model:free","estimated":false,"total":20
        }),
    )?;
    insert(
        &db,
        "main",
        NOW,
        "done",
        json!({
            "cloud":true,"backend":"Azure OpenAI","model":"Trial_A","estimated":false,
            "budgetTokens":10,"total":10,"resource":"PRIVATE_AZURE"
        }),
    )?;
    let report = report(&db, &args("today"), NOW, LIMITS)?;
    assert_eq!(report["partial"], false);
    assert_eq!(
        report["totals"],
        json!({
            "requests":7,"reportedRequests":4,"estimatedRequests":2,"uncounted":1,"interrupted":3,
            "input":16,"output":6,"cacheRead":6,"cacheWrite":4,"cachedPrompt":3,"reasoning":2,
            "inputKnown":3,"outputKnown":2,"cacheReadKnown":2,"cacheWriteKnown":2,
            "cachedPromptKnown":1,"reasoningKnown":1,
            "reportedTokens":52,"estimatedTokens":98,"budgetTokens":150
        })
    );
    let rows = report["rows"].as_array().unwrap();
    assert_eq!(rows.len(), 5);
    let row = rows.iter().find(|r| r["provider"] == "Anthropic").unwrap();
    assert_eq!(row["budgetTokens"], 102);
    assert_eq!(row["interrupted"], 1);
    totals_match(&report);
    assert!(!report.to_string().contains("PRIVATE_"));
    Ok(())
}

#[test]
fn periods_are_inclusive_utc_calendar_days_and_exclude_future_rows() -> Result<()> {
    let db = fixture()?;
    for timestamp in [
        NOW + 1,
        NOW,
        TODAY,
        TODAY - 1,
        TODAY - 6 * DAY,
        TODAY - 6 * DAY - 1,
        TODAY - 29 * DAY,
        TODAY - 29 * DAY - 1,
    ] {
        insert(&db, "main", timestamp, "done", sample())?;
    }
    for (period, start, count) in [
        ("today", Some(TODAY), 2),
        ("7d", Some(TODAY - 6 * DAY), 4),
        ("30d", Some(TODAY - 29 * DAY), 6),
        ("all", None, 7),
    ] {
        let result = report(&db, &args(period), NOW, LIMITS)?;
        assert_eq!(result["period"], period);
        assert_eq!(result["from"], json!(start));
        assert_eq!(result["asOf"], NOW);
        assert_eq!(result["totals"]["requests"], count);
        assert_eq!(result["partial"], false);
    }
    assert!(report(&db, &args("week"), NOW, LIMITS).is_err());
    let mut op = args("today");
    op["query"] = json!("PRIVATE_QUERY");
    assert!(report(&db, &op, NOW, LIMITS).is_err());
    Ok(())
}

#[test]
fn only_terminal_assistant_rows_in_the_active_live_project_qualify() -> Result<()> {
    let db = fixture()?;
    insert(&db, "main", NOW, "done", sample())?;
    db.execute("UPDATE messages SET role='user'", [])?;
    insert(&db, "foreign", NOW, "done", sample())?;
    insert(&db, "main", NOW, "streaming", sample())?;
    insert(&db, "main", NOW, "queued", sample())?;
    insert(
        &db,
        "main",
        NOW,
        "done",
        json!({"backend":"CPU","total":100}),
    )?;
    insert(
        &db,
        "main",
        NOW,
        "done",
        json!({"cloud":false,"external":true,"backend":"Basalt","total":500}),
    )?;
    insert(
        &db,
        "main",
        NOW,
        "error",
        json!({"reason":"PRIVATE_REASON"}),
    )?;
    let op = args("all");
    let empty = report(&db, &op, NOW, LIMITS)?;
    assert_eq!(empty["totals"]["requests"], 0);
    assert_eq!(empty["partial"], false);
    assert_eq!(empty["rows"], json!([]));
    let mut other = op.clone();
    other["project"] = json!(OTHER);
    assert!(report(&db, &other, NOW, LIMITS).is_err());
    set(&db, "project", &json!(OTHER))?;
    assert!(report(&db, &op, NOW, LIMITS).is_err());
    set(&db, "project", &json!(PROJECT))?;
    for state in [1, 2] {
        db.execute(
            "UPDATE projects SET archived=? WHERE id=?",
            params![state, PROJECT],
        )?;
        assert!(report(&db, &op, NOW, LIMITS).is_err());
    }
    db.execute("UPDATE projects SET archived=0 WHERE id=?", [PROJECT])?;
    db.execute("INSERT INTO space_bin(space,stamp) VALUES('space',1)", [])?;
    assert!(report(&db, &op, NOW, LIMITS).is_err());
    db.execute("DELETE FROM space_bin", [])?;
    db.execute("DELETE FROM chats WHERE project=?", [PROJECT])?;
    db.execute("DELETE FROM projects WHERE id=?", [PROJECT])?;
    assert!(report(&db, &op, NOW, LIMITS).is_err());
    Ok(())
}

#[test]
fn oversized_untrusted_and_inconsistent_metadata_never_leaves_the_report() -> Result<()> {
    let db = fixture()?;
    insert(&db, "main", NOW, "done", sample())?;
    db.execute("UPDATE messages SET meta='{broken'", [])?;
    let mut large = sample();
    large["extra"] = json!("PRIVATE_DATA".repeat(META / 5));
    insert(&db, "main", NOW, "done", large)?;
    for (field, bad) in [
        ("model", json!("https://example.invalid/PRIVATE_URL")),
        ("model", json!("sk-PRIVATE_KEY")),
        ("backend", json!("PRIVATE_PROVIDER")),
        ("output", json!(u64::MAX)),
        ("budgetTokens", json!(4)),
        ("cacheRead", json!({"PRIVATE_COUNTER":3})),
    ] {
        let mut row = sample();
        row[field] = bad;
        insert(&db, "main", NOW, "done", row)?;
    }
    let result = report(&db, &args("all"), NOW, LIMITS)?;
    assert_eq!(result["partial"], true);
    assert_eq!(result["totals"]["requests"], 4);
    assert_eq!(result["totals"]["uncounted"], 2);
    assert_eq!(result["totals"]["budgetTokens"], 20);
    assert!(
        result["rows"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["model"].is_null())
    );
    assert!(!result.to_string().contains("PRIVATE_"));
    totals_match(&result);
    Ok(())
}

#[test]
fn group_overflow_preserves_provider_totals_and_scan_caps_are_explicit() -> Result<()> {
    let db = fixture()?;
    for n in 0..4 {
        let mut row = sample();
        row["model"] = json!(format!("gpt-{n}"));
        insert(&db, "main", NOW, "done", row)?;
    }
    let op = args("all");
    let grouped = report(
        &db,
        &op,
        NOW,
        Limits {
            models: 1,
            ..LIMITS
        },
    )?;
    assert_eq!(grouped["partial"], true);
    assert_eq!(grouped["rows"].as_array().unwrap().len(), 2);
    assert_eq!(grouped["totals"]["budgetTokens"], 40);
    totals_match(&grouped);
    let bounded = report(&db, &op, NOW, Limits { rows: 2, ..LIMITS })?;
    assert_eq!(bounded["partial"], true);
    assert_eq!(bounded["totals"]["budgetTokens"], 20);
    totals_match(&bounded);
    let exact = report(&db, &op, NOW, Limits { rows: 4, ..LIMITS })?;
    assert_eq!(exact["partial"], false);
    let small = report(&db, &op, NOW, Limits { bytes: 1, ..LIMITS })?;
    assert_eq!(small["partial"], true);
    assert_eq!(small["totals"]["requests"], 0);
    Ok(())
}
