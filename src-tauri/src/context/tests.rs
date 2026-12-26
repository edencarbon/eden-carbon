//! All fixtures are in-memory. No window, runtime, network, model or live data.
use super::*;
use crate::{store, util::set};

const P: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const CH: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const OTHER: &str = "cccccccccccccccccccccccccccccccc";
const SCHEMA: &str = include_str!("../schema.sql");
const TAIL_JOB: &str = "dddddddddddddddddddddddddddddddd";

fn fixture() -> Result<Connection> {
    let db = Connection::open_in_memory()?;
    db.execute_batch(SCHEMA)?;
    db.execute(
        "INSERT INTO spaces(id,name,icon) VALUES('s','Example','book')",
        [],
    )?;
    db.execute(
        "INSERT INTO projects(id,space,name,created,modified) VALUES(?,'s','One',1,1)",
        [P],
    )?;
    db.execute(
        "INSERT INTO chats(id,project,title,created,modified) VALUES(?,?,'Test',1,1)",
        [CH, P],
    )?;
    set(&db, "project", &json!(P))?;
    set(&db, &format!("chat:{P}"), &json!(CH))?;
    set(&db, "profile", &json!({"id":"fixture","locale":"en"}))?;
    Ok(db)
}

fn metrics(total: u64) -> Value {
    json!({"engine":"llama.cpp b13665","context":1024,"total":total,"estimated":false})
}

fn add(db: &Connection, n: usize, text: &str, meta: Value) -> Result<()> {
    let role = if n % 2 == 0 { "assistant" } else { "user" };
    db.execute(
        "INSERT INTO messages(id,chat,role,text,created,status,meta) VALUES(?,?,?,?,?,'done',?)",
        params![
            format!("{n:032x}"),
            CH,
            role,
            text,
            n as i64,
            meta.to_string()
        ],
    )?;
    Ok(())
}

fn ticket(n: usize) -> Value {
    json!({"project":P,"chat":CH,"through":format!("{n:032x}"),"revision":0})
}

fn pair(db: &Connection) -> Result<Value> {
    add(
        db,
        1,
        "Question",
        json!({"refs":[{"name":"attachment-marker"}]}),
    )?;
    add(db, 2, "Answer", metrics(768))?;
    Ok(ticket(2))
}

fn failed_turn(db: &Connection, status: &str) -> Result<Value> {
    add(db, 3, "SECRET FAILED QUESTION", json!({"refs":[]}))?;
    add(
        db,
        4,
        "SECRET PARTIAL STREAM",
        json!({"reason":"SECRET ERROR DETAIL"}),
    )?;
    db.execute(
        "UPDATE messages SET status=? WHERE id=?",
        params![status, format!("{:032x}", 4)],
    )?;
    let spec = json!({"message":format!("{:032x}",4),"user":format!("{:032x}",3),
        "refs":[],"settings":{"model":"a".repeat(64),"backend":"CPU"}});
    db.execute(
        "INSERT INTO jobs(id,project,chat,kind,title,status,priority,created,modified,spec,attempt)
        VALUES(?,?,?,'chat','Synthetic',?,7,3,4,?,1)",
        params![TAIL_JOB, P, CH, status, spec.to_string()],
    )?;
    Ok(spec)
}

fn view(db: &Connection) -> Result<Value> {
    Ok(json!({
        "messages":rows(db,"SELECT id,role,status,meta meta_json FROM messages WHERE chat=? ORDER BY seq",[CH])?,
        "jobs":rows(db,"SELECT id,kind,status,attempt,spec spec_json FROM jobs WHERE project=?",[P])?
    }))
}

#[test]
fn terminal_local_turn_keeps_only_the_previous_measured_sources() -> Result<()> {
    for status in ["error", "cancelled", "interrupted"] {
        let mut db = fixture()?;
        let before = pair(&db)?;
        let old = read(&db, &before, false)?;
        failed_turn(&db, status)?;
        if status == "interrupted" {
            db.execute("UPDATE messages SET meta='{}' WHERE seq=4", [])?;
        }
        let marker = snapshot(&db, P, CH, &view(&db)?)?;
        assert_eq!(marker["tailJob"], TAIL_JOB);
        assert_eq!(marker["through"], before["through"]);
        assert_eq!(marker["used"], 768);
        assert!(read(&db, &before, false).is_err());
        let report = read(&db, &marker, false)?;
        assert_ne!(report["digest"], old["digest"]);
        assert_eq!(report["items"], old["items"]);
        assert_eq!(report["draft"], old["draft"]);
        assert!(!report.to_string().contains("SECRET"));
        let mut request = marker.clone();
        request["digest"] = report["digest"].clone();
        for n in [3, 4] {
            request["id"] = json!(format!("{n:032x}"));
            assert!(read(&db, &request, true).is_err());
        }
        request["id"] = before["through"].clone();
        assert_eq!(read(&db, &request, true)?["text"], "Answer");
        let mut binding = request.clone();
        let mut args = marker.clone();
        args["draft"] = json!("Reviewed continuation");
        let tx = db.transaction()?;
        assert!(authorize(&tx, &args, &binding).is_err());
        binding["consent"] = json!(true);
        binding["digest"] = old["digest"].clone();
        assert!(authorize(&tx, &args, &binding).is_err());
        binding["digest"] = report["digest"].clone();
        authorize(&tx, &args, &binding)?;
        assert!(authorize(&tx, &args, &binding).is_err());
        tx.rollback()?;
        let tx = db.transaction()?;
        assert_eq!(toggle(&tx, &binding, true)?["revision"], 1);
        tx.commit()?;
        let revoked = snapshot(&db, P, CH, &view(&db)?)?;
        assert_eq!(revoked["revoked"], true);
        assert!(read(&db, &revoked, false).is_err());
        assert!(read(&db, &request, true).is_err());
    }
    Ok(())
}

#[test]
fn fallback_requires_the_exact_local_job_and_never_skips_another_pair() -> Result<()> {
    let db = fixture()?;
    pair(&db)?;
    let spec = failed_turn(&db, "error")?;
    let original = view(&db)?;
    let receipt = snapshot(&db, P, CH, &original)?;
    assert_eq!(receipt["tailJob"], TAIL_JOB);
    for (field, bad) in [
        ("connection", json!("provider")),
        ("engine", json!("API")),
        ("history", json!(false)),
        ("consented", json!(1)),
        ("message", json!(OTHER)),
        ("user", json!(OTHER)),
        ("refs", json!([{"id":OTHER}])),
        ("settings", json!({"model":"external"})),
    ] {
        let mut invalid = spec.clone();
        invalid[field] = bad;
        db.execute("UPDATE jobs SET spec=?", [invalid.to_string()])?;
        assert!(snapshot(&db, P, CH, &view(&db)?)?.is_null());
        assert!(read(&db, &receipt, false).is_err());
    }
    db.execute("UPDATE jobs SET spec=?", [spec.to_string()])?;
    db.execute(
        "INSERT INTO projects(id,space,name,created,modified) VALUES('mismatch','s','Other',1,1)",
        [],
    )?;
    for status in ["queued", "streaming", "paused", "running", "done"] {
        db.execute_batch("SAVEPOINT in_progress")?;
        db.execute("UPDATE jobs SET status=?", [status])?;
        db.execute("UPDATE messages SET status=? WHERE seq=4", [status])?;
        assert!(snapshot(&db, P, CH, &view(&db)?)?.is_null());
        assert!(read(&db, &receipt, false).is_err());
        db.execute_batch("ROLLBACK TO in_progress; RELEASE in_progress;")?;
    }
    for change in [
        "UPDATE jobs SET attempt=0",
        "UPDATE jobs SET attempt=2",
        "UPDATE jobs SET status='running'",
        "UPDATE jobs SET kind='agent'",
        "UPDATE jobs SET chat='mismatch'",
        "UPDATE jobs SET project='mismatch'",
        "UPDATE messages SET meta='{}' WHERE seq=3",
        "UPDATE messages SET meta='{\"cloud\":true}' WHERE seq=4",
        "UPDATE messages SET meta=json_set(meta,'$.total',767) WHERE seq=2",
        "UPDATE messages SET meta=json_set(meta,'$.external',1) WHERE seq=2",
        "DELETE FROM jobs",
    ] {
        db.execute_batch("SAVEPOINT change")?;
        db.execute(change, [])?;
        assert!(snapshot(&db, P, CH, &view(&db)?)?.is_null(), "{change}");
        assert!(read(&db, &receipt, false).is_err(), "{change}");
        db.execute_batch("ROLLBACK TO change; RELEASE change;")?;
    }
    let mut stale = receipt.clone();
    stale["tailJob"] = json!(OTHER);
    assert!(read(&db, &stale, false).is_err());
    let mut hidden = original.clone();
    hidden["jobs"] = json!([]);
    assert!(snapshot(&db, P, CH, &hidden)?.is_null());
    hidden["jobs"] = json!([original["jobs"][0], original["jobs"][0]]);
    assert!(snapshot(&db, P, CH, &hidden)?.is_null());
    hidden = original;
    hidden["connection"] = json!({"active":true});
    assert!(snapshot(&db, P, CH, &hidden)?.is_null());
    add(&db, 5, "Another question", json!({"refs":[]}))?;
    assert!(read(&db, &receipt, false).is_err());
    add(&db, 6, "Another incomplete answer", json!({}))?;
    db.execute("UPDATE messages SET status='error' WHERE seq=6", [])?;
    assert!(snapshot(&db, P, CH, &view(&db)?)?.is_null());
    assert!(read(&db, &receipt, false).is_err());
    Ok(())
}

#[test]
fn latest_local_answer_drives_threshold_without_cumulative_or_external_usage() -> Result<()> {
    let db = fixture()?;
    let mut s = json!({
        "usage":900_000, "settings":{"context":512},
        "messages":[{"role":"assistant","status":"done","id":format!("{:032x}",2),
                     "meta":metrics(767),"text":"source-marker"}]
    });
    assert!(snapshot(&db, P, CH, &s)?.is_null());
    s["messages"][0]["meta"]["total"] = json!(768);
    s["messages"][0]["meta"]["estimated"] = json!(true);
    let status = snapshot(&db, P, CH, &s)?;
    assert_eq!(status["used"], 768);
    assert_eq!(status["capacity"], 1024);
    assert_eq!(status["estimated"], true);
    assert_eq!(status["revision"], 0);
    assert_eq!(status["revoked"], false);
    assert!(!status.to_string().contains("source-marker"));
    assert!(status.get("items").is_none() && status.get("digest").is_none());
    s["connection"] = json!({"active":true});
    assert!(snapshot(&db, P, CH, &s)?.is_null());
    s["connection"] = Value::Null;
    for status in ["queued", "streaming", "paused", "error", "cancelled"] {
        s["messages"][0]["status"] = json!(status);
        assert!(snapshot(&db, P, CH, &s)?.is_null());
    }
    s["messages"][0]["status"] = json!("done");
    for invalid in [
        metrics(1025),
        metrics(u64::MAX),
        json!({"engine":"API","total":768,"context":1024}),
        json!({"engine":"llama.cpp remote","total":768,"context":1024}),
        json!({"engine":"Servizio locale","total":768,"context":1024}),
        json!({"engine":"llama.cpp b13665","external":true,"total":768,"context":1024}),
        json!({"engine":"llama.cpp b13665","cloud":true,"total":768,"context":1024}),
    ] {
        s["messages"][0]["meta"] = invalid;
        assert!(snapshot(&db, P, CH, &s)?.is_null());
    }
    Ok(())
}

#[test]
fn opening_and_recent_local_excerpts_are_faithful_and_link_beyond_snapshot() -> Result<()> {
    let db = fixture()?;
    let prefix = "β🌳".repeat(240);
    let body = format!("{prefix}hidden suffix");
    add(&db, 1, &body, json!({"refs":[{"name":"private-marker"}]}))?;
    add(&db, 2, "Opening reply", metrics(519))?;
    for n in 2..=104 {
        add(&db, n * 2 - 1, "Question", json!({}))?;
        add(&db, n * 2, "Answer", metrics(500))?;
    }
    add(&db, 209, "api-marker", json!({}))?;
    add(
        &db,
        210,
        "api-marker",
        json!({"engine":"API","external":true}),
    )?;
    add(&db, 211, "Latest", json!({}))?;
    add(&db, 212, "Conclusion", metrics(768))?;
    let mut a = ticket(212);
    let before = db.total_changes();
    let report = read(&db, &a, false)?;
    assert_eq!(report, read(&db, &a, false)?);
    assert_eq!(report["items"].as_array().unwrap().len(), 8);
    assert_eq!(report["items"][0]["text"], prefix);
    assert_eq!(report["items"][0]["truncated"], true);
    assert_eq!(report["items"][7]["id"], a["through"]);
    assert_eq!(report["items"][7]["role"], "assistant");
    assert_eq!(report["items"][7]["truncated"], false);
    assert!(string(&report, "draft").contains(P));
    assert!(string(&report, "draft").contains(string(&a, "through")));
    for token in ["private-marker", "api-marker", "hidden suffix"] {
        assert!(!report.to_string().contains(token));
    }
    a["id"] = report["items"][0]["id"].clone();
    a["digest"] = report["digest"].clone();
    assert_eq!(read(&db, &a, true)?["text"], body);
    assert_eq!(db.total_changes(), before);
    a["id"] = json!(format!("{:032x}", 210));
    assert!(read(&db, &a, true).is_err());
    a["id"] = report["items"][0]["id"].clone();
    db.execute(
        "UPDATE messages SET text=? WHERE id=?",
        params![format!("{prefix}changed"), string(&a, "id")],
    )?;
    assert!(read(&db, &a, true).is_err());
    assert_ne!(read(&db, &a, false)?["digest"], a["digest"]);
    Ok(())
}

#[test]
fn projection_ignores_external_turns_and_does_not_depend_on_metadata_size() -> Result<()> {
    let db = fixture()?;
    add(&db, 1, "external prompt", json!({"external":true}))?;
    add(
        &db,
        2,
        "external answer",
        json!({"engine":"API","external":true}),
    )?;
    add(
        &db,
        3,
        "User question",
        json!({"refs":[{"name":"attachment"}]}),
    )?;
    let mut meta = metrics(768);
    meta["unrelated"] = json!("x".repeat(9000));
    add(&db, 4, "Local answer", meta)?;
    let request = ticket(4);
    let report = read(&db, &request, false)?;
    assert_eq!(report["items"].as_array().unwrap().len(), 2);
    assert_eq!(report["items"][0]["text"], "User question");
    assert_eq!(report["items"][1]["id"], request["through"]);
    assert!(!report.to_string().contains("external"));
    assert!(!report.to_string().contains("attachment"));
    let mut unlisted = request;
    unlisted["id"] = json!(format!("{:032x}", 2));
    unlisted["digest"] = report["digest"].clone();
    assert!(read(&db, &unlisted, true).is_err());
    Ok(())
}

#[test]
fn scope_language_head_and_complete_source_are_checked_again() -> Result<()> {
    let db = fixture()?;
    let mut a = pair(&db)?;
    let report = read(&db, &a, false)?;
    a["id"] = a["through"].clone();
    a["digest"] = report["digest"].clone();
    for field in ["project", "chat", "through", "digest", "id"] {
        let mut stale = a.clone();
        stale[field] = json!(OTHER);
        assert!(read(&db, &stale, true).is_err());
    }
    set(&db, &format!("chat:{P}"), &json!(OTHER))?;
    assert!(read(&db, &a, true).is_err());
    set(&db, &format!("chat:{P}"), &json!(CH))?;
    for locale in ["it", "fr", "es", "de"] {
        set(&db, "profile", &json!({"id":"fixture","locale":locale}))?;
        assert!(read(&db, &a, true).is_err());
        assert_ne!(read(&db, &a, false)?["draft"], report["draft"]);
    }
    set(&db, "profile", &json!({"id":"restored","locale":"en"}))?;
    assert!(read(&db, &a, true).is_err());
    db.execute(
        "UPDATE messages SET text=? WHERE role='assistant'",
        ["x".repeat(256_001)],
    )?;
    assert_eq!(read(&db, &a, true).unwrap_err().to_string(), STALE);
    a["digest"] = read(&db, &a, false)?["digest"].clone();
    assert_eq!(read(&db, &a, true).unwrap_err().to_string(), LONG);
    add(&db, 3, "Next question", json!({}))?;
    assert!(read(&db, &a, false).is_err());
    add(&db, 4, "Next answer", metrics(789))?;
    assert!(read(&db, &a, false).is_err());
    assert!(read(&db, &ticket(4), false).is_ok());
    Ok(())
}

#[test]
fn revocation_survives_reinitialization_and_backup_without_exporting_approval() -> Result<()> {
    let mut db = fixture()?;
    let mut a = pair(&db)?;
    a["id"] = a["through"].clone();
    a["digest"] = read(&db, &a, false)?["digest"].clone();
    let tx = db.transaction()?;
    assert!(toggle(&tx, &a, true).is_err());
    a["consent"] = json!(true);
    assert_eq!(toggle(&tx, &a, true)?["revision"], 1);
    assert!(toggle(&tx, &a, true).is_err());
    tx.commit()?;
    db.execute_batch(SCHEMA)?;
    a["revision"] = json!(1);
    assert_eq!(current(&db, &a, &a)?["revoked"], true);
    assert!(read(&db, &a, false).is_err());
    assert!(read(&db, &a, true).is_err());
    let chats = backup_chats(&db, P)?;
    let row = &chats[0];
    assert_eq!(row["contextRevoked"], 1);
    assert!(row.get("revision").is_none() && row.get("digest").is_none());
    let restored = fixture()?;
    pair(&restored)?;
    restore_control(&restored, CH, &json!({"title":"prior v1 backup"}))?;
    assert_eq!(read(&restored, &ticket(2), false)?["revoked"], false);
    assert!(restore_control(&restored, CH, &json!({"contextRevoked":"1"})).is_err());
    restore_control(&restored, CH, row)?;
    assert_eq!(current(&restored, &a, &a)?["revoked"], true);
    let tx = db.transaction()?;
    assert_eq!(toggle(&tx, &a, false)?["revision"], 2);
    tx.commit()?;
    a["revision"] = json!(2);
    assert!(read(&db, &a, true).is_err());
    assert_ne!(read(&db, &a, false)?["digest"], a["digest"]);
    db.execute("DELETE FROM chats WHERE id=?", [CH])?;
    assert_eq!(
        db.query_row("SELECT count(*) FROM context_controls", [], |r| r
            .get::<_, i64>(0))?,
        0
    );
    Ok(())
}

#[test]
fn reviewed_draft_consumes_one_revision_only_if_new_chat_commits() -> Result<()> {
    let mut db = fixture()?;
    let mut a = pair(&db)?;
    let mut ticket = a.clone();
    ticket["digest"] = read(&db, &a, false)?["digest"].clone();
    a["draft"] = json!("Reviewed text");
    let tx = db.transaction()?;
    assert!(authorize(&tx, &a, &ticket).is_err());
    ticket["consent"] = json!(true);
    for text in [" ".into(), "\0".into(), "🌳".repeat(10_001)] {
        let mut invalid = a.clone();
        invalid["draft"] = json!(text);
        assert!(authorize(&tx, &invalid, &ticket).is_err());
    }
    let mut bad = ticket.clone();
    bad["digest"] = json!("0".repeat(64));
    assert!(authorize(&tx, &a, &bad).is_err());
    authorize(&tx, &a, &ticket)?;
    let _discarded = store::new_chat(&tx, P)?;
    tx.rollback()?;
    assert_eq!(read(&db, &a, false)?["digest"], ticket["digest"]);
    let tx = db.transaction()?;
    authorize(&tx, &a, &ticket)?;
    let _created = store::new_chat(&tx, P)?;
    tx.commit()?;
    set(&db, &format!("chat:{P}"), &json!(CH))?;
    let tx = db.transaction()?;
    assert!(authorize(&tx, &a, &ticket).is_err());
    ticket["revision"] = json!(1);
    assert!(authorize(&tx, &a, &ticket).is_err());
    assert_eq!(
        tx.query_row("SELECT count(*) FROM messages", [], |r| r.get::<_, i64>(0))?,
        2
    );
    assert_eq!(
        tx.query_row("SELECT count(*) FROM jobs", [], |r| r.get::<_, i64>(0))?,
        0
    );
    Ok(())
}
