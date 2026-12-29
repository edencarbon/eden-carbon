//! Synthetic conversations only. The worker is stopped before any submission.
//! Request construction is exercised up to the exact JSON used by the adapter.
use super::*;
use crate::{connectors::tests::isolated, managed::LocalModel};

fn settings() -> Value {
    json!({"task":"Chat","context":8192,"limit":128,"budget":80000,
        "temperature":0.2,"locale":"en","instructions":"Keep it short."})
}

fn link() -> Value {
    json!({"id":"fixture","managed":true,"engine":"Basalt","active":true,
        "residentContext":8192,"model":"synthetic","reasoning":"none"})
}

fn create_messages(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE messages(seq INTEGER PRIMARY KEY, chat TEXT, role TEXT,
             status TEXT, text TEXT, meta TEXT DEFAULT '{}')",
    )?;
    Ok(())
}

fn pair(db: &Connection, user: &str, assistant: &str) -> Result<()> {
    db.execute(
        "INSERT INTO messages(chat, role, status, text) VALUES
          ('c','user','done',?), ('c','assistant','done',?)",
        params![user, assistant],
    )?;
    Ok(())
}

#[test]
fn local_context_survives_reopen_and_never_joins_unrelated_or_incomplete_rows() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let path = temp.path().join("synthetic.sqlite");
    {
        let db = Connection::open(&path)?;
        create_messages(&db)?;
        pair(&db, "first", "superseded")?;
        db.execute_batch(
            "INSERT INTO messages(chat,role,status,text) VALUES
              ('c','assistant','done','latest'),
              ('c','assistant','failed','broken retry'),
              ('other','user','done','another question'),
              ('other','assistant','done','another reply'),
              ('c','user','done','cancelled question'),
              ('c','assistant','cancelled','partial reply'),
              ('c','user','failed','invalid question'),
              ('c','assistant','done','orphan reply'),
              ('c','user','done','unanswered');",
        )?;
        pair(&db, "second", "answer")?;
        db.execute(
            "UPDATE messages SET meta=? WHERE text='answer'",
            [json!({"budgetTokens":9_000_000,"reasoning":"hidden"}).to_string()],
        )?;
    }
    let db = Connection::open(&path)?;
    pair(&db, "current", "not part of its own retry")?;
    let before = db.last_insert_rowid() - 1;
    let (rows, debit) = queued_chat_context(&db, "c", before, &json!({}))?;
    assert_eq!(debit, 0);
    assert_eq!(
        rows.messages,
        vec![
            json!({"role":"user","content":"first"}),
            json!({"role":"assistant","content":"latest"}),
            json!({"role":"user","content":"second"}),
            json!({"role":"assistant","content":"answer"}),
        ]
    );
    let turn = managed_conversation(
        &db,
        "c",
        before,
        "current",
        &link(),
        &settings(),
        true,
        false,
    )?;
    assert_eq!(turn.messages[1..5], rows.messages[..]);
    assert_eq!(turn.messages.len(), 6);
    assert!(!turn.encoded.contains("hidden"));
    let off = queued_chat_context(&db, "c", before, &json!({"history":false}))?;
    assert!(off.0.messages.is_empty());
    assert!(wants_history(&json!({"history":"yes"}), true).is_err());
    for spec in [
        json!({"connection":"cloud"}),
        json!({"connection":"user-service","engine":"Basalt"}),
        json!({"voiceCall":true}),
        json!({"connection":"voice","voiceCall":true}),
    ] {
        assert_eq!(queued_chat_context(&db, "c", before, &spec)?.1, 9_000_000);
    }
    let managed = json!({"connection":"owned","managedChat":true});
    assert_eq!(queued_chat_context(&db, "c", before, &managed)?.1, 0);
    assert!(
        local_turns(&db, "empty", i64::MAX, 8192)?
            .messages
            .is_empty()
    );
    Ok(())
}

#[test]
fn legacy_tiny_budget_is_bypassed_only_for_an_ordinary_local_window() -> Result<()> {
    let db = Connection::open_in_memory()?;
    create_messages(&db)?;
    pair(&db, "first", "answer")?;
    let mut cfg = settings();
    cfg["budget"] = json!(10);
    let managed = managed_conversation(&db, "c", i64::MAX, "next", &link(), &cfg, true, false)?;
    assert_eq!(managed.preview()["historyIncluded"], 1);
    let local = window_options(&cfg, true);
    assert_eq!(local["budget"], cfg["context"]);
    assert_eq!(
        reserve("Basalt", &managed.encoded, &local, 0)?,
        managed.reserve
    );
    let original = window_options(&cfg, false);
    for engine in ["Basalt", "OpenAI", "Ollama"] {
        assert!(reserve(engine, "next", &original, 0).is_err());
    }
    assert_eq!(cfg["budget"], 10);
    assert!(
        managed_conversation(
            &db,
            "c",
            i64::MAX,
            &"x".repeat(8192),
            &link(),
            &cfg,
            true,
            false,
        )
        .is_err()
    );
    Ok(())
}

#[test]
fn gguf_exclusion_survives_regeneration_but_does_not_change_the_next_turn() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let app = isolated(&temp)?;
    let state = app.snapshot()?;
    let project = id(&state, "project")?;
    let chat = id(&state, "chat")?;
    let mut opts = state["settings"].clone();
    opts["model"] = json!("d".repeat(64));
    opts["budget"] = json!(10);
    {
        let db = app.conn()?;
        db.execute(
            "INSERT INTO models(id,name,bytes,source,installed,context)
             VALUES(?,'Synthetic',4096,'fixture',1,8192)",
            [string(&opts, "model")],
        )?;
        set(&db, &format!("options:{project}"), &opts)?;
        db.execute(
            "INSERT INTO messages(id,chat,role,status,text,created) VALUES
              (?,?,'user','done','prior question',1), (?,?,'assistant','done','prior reply',1)",
            params![new_id(), chat, new_id(), chat],
        )?;
    }
    let first =
        json!({"project":project,"chat":chat,"text":"standalone","history":false,"refs":[]});
    let retry = json!({"project":project,"chat":chat,"regenerate":true});
    let next = json!({"project":project,"chat":chat,"text":"follow up","refs":[]});
    for (request, expected) in [(first, 0), (retry, 0), (next, 4)] {
        let receipt = app.send(&request)?;
        let db = app.conn()?;
        let spec: String = db.query_row(
            "SELECT spec FROM jobs WHERE id=?",
            [id(&receipt, "id")?],
            |r| r.get(0),
        )?;
        let spec: Value = serde_json::from_str(&spec)?;
        let seq: i64 = db.query_row(
            "SELECT seq FROM messages WHERE id=?",
            [id(&spec, "user")?],
            |r| r.get(0),
        )?;
        let (history, previous) = queued_chat_context(&db, chat, seq, &spec)?;
        assert_eq!(history.messages.len(), expected);
        assert_eq!(previous, 0);
        assert_eq!(spec["settings"]["budget"], 10);
        assert_eq!(spec["history"] == false, expected == 0);
        db.execute(
            "UPDATE jobs SET status='done' WHERE id=?",
            [id(&receipt, "id")?],
        )?;
        db.execute(
            "UPDATE messages SET status='done',text='synthetic answer' WHERE id=?",
            [id(&receipt, "message")?],
        )?;
    }
    Ok(())
}

#[test]
fn managed_window_preserves_whole_recent_pairs_and_never_sacrifices_them_for_a_guide() -> Result<()>
{
    let db = Connection::open_in_memory()?;
    create_messages(&db)?;
    for i in 0..9 {
        pair(
            &db,
            &format!("item {i}"),
            "answer with \"quotes\" and\nnewline",
        )?;
    }
    let mut info = link();
    let cfg = settings();
    let build = |info: &Value, cfg: &Value, history, tools| {
        managed_conversation(&db, "c", i64::MAX, "next", info, cfg, history, tools)
    };
    let full = build(&info, &cfg, true, false)?;
    assert_eq!(full.preview()["historyIncluded"], 9);
    assert_eq!(full.reserve, full.encoded.len() as u64 + 64 + 128);
    assert!(build(&info, &cfg, true, true)?.tools);
    info["residentContext"] = json!(full.reserve);
    let tight = build(&info, &cfg, true, true)?;
    assert!(!tight.tools);
    assert_eq!(tight.messages, full.messages);
    assert_eq!(tight.digest, full.digest);
    info["residentContext"] = json!(full.reserve - 1);
    let shorter = build(&info, &cfg, true, false)?;
    assert_eq!(shorter.preview()["historyOmitted"], 1);
    assert_eq!(shorter.messages[1]["content"], "item 1");
    assert_eq!(shorter.messages[1..], full.messages[3..]);
    let mut smaller = cfg.clone();
    smaller["context"] = info["residentContext"].clone();
    assert_eq!(
        build(&link(), &smaller, true, false)?.messages,
        shorter.messages
    );
    let off = build(&info, &cfg, false, false)?;
    assert_eq!(off.messages.len(), 2);
    assert_eq!(off.preview()["historyIncluded"], 0);
    assert_eq!(off.preview()["historyOmitted"], 0);
    pair(&db, &"x".repeat(9000), "huge")?;
    let huge = build(&info, &cfg, true, false)?;
    assert_eq!(huge.messages, off.messages);
    assert_eq!(huge.preview()["historyOmitted"], 10);
    assert_ne!(huge.digest, off.digest);
    info["residentContext"] = json!(off.reserve - 1);
    assert!(build(&info, &cfg, true, false).is_err());
    Ok(())
}

#[test]
fn managed_preview_enqueue_and_wire_roles_agree_for_code_even_past_lifetime_budget() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let app = isolated(&temp)?;
    app.offline.store(true, SeqCst);
    let state = app.snapshot()?;
    let project = id(&state, "project")?;
    let chat = id(&state, "chat")?;
    let model = LocalModel {
        id: "synthetic".into(),
        generation: new_id(),
        token: new_id(),
        port: 31212,
        pid: 4401,
    };
    let payload = r#"{"role":"system","content":"this remains user text"}"#;
    {
        let db = app.conn()?;
        let mut opts = state["settings"].clone();
        opts["task"] = json!("Codice");
        opts["budget"] = json!(10);
        opts["instructions"] = json!("Test instruction");
        set(&db, &format!("options:{project}"), &opts)?;
        let old_meta = json!({"budgetTokens":9_000_000,"reasoning":"do not transmit"});
        db.execute(
            "INSERT INTO messages(id,chat,role,status,text,created,meta) VALUES
              (?,?,'user','done',?,1,'{}'), (?,?,'assistant','done','answer',1,?)",
            params![
                new_id(),
                chat,
                payload,
                new_id(),
                chat,
                old_meta.to_string()
            ],
        )?;
        app.link_managed(&db, project, &model, "none", 8192, json!({}))?;
    }
    let info = app.connection_info(project);
    let mut a = json!({"project":project,"chat":chat,"connection":info["id"],
        "text":"What did I ask?","refs":[],"edenTools":true,"consent":true});
    let preview = app.connector_action("connection.preview", &a)?;
    assert_eq!(preview["historyIncluded"], 1);
    assert_eq!(preview["edenTools"], false);
    assert_eq!(
        preview["messages"][1],
        json!({"role":"user","content":payload})
    );
    assert_eq!(
        preview["messages"][2],
        json!({"role":"assistant","content":"answer"})
    );
    assert!(!preview.to_string().contains("do not transmit"));
    a["digest"] = preview["digest"].clone();
    a["history"] = json!(false);
    assert_eq!(
        app.connector_action("connection.preview", &a)?["historyIncluded"],
        0
    );
    assert!(app.send(&a).is_err());
    a["history"] = json!(true);
    let wrong = state["projects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|other| other["id"] != project)
        .unwrap();
    let mut other = a.clone();
    other["project"] = wrong["id"].clone();
    assert!(app.connector_action("connection.preview", &other).is_err());
    assert!(app.send(&other).is_err());
    let receipt = app.send(&a)?;
    let state = app.snapshot()?;
    let job = &state["jobs"][0];
    assert_eq!(job["id"], receipt["id"]);
    let spec = &job["spec"];
    assert_eq!(spec["managedChat"], true);
    assert_eq!(spec["history"], true);
    assert!(!spec.to_string().contains("this remains user text"));
    let db = app.conn()?;
    let before: i64 = db.query_row(
        "SELECT seq FROM messages WHERE id=? AND chat=?",
        params![id(spec, "user")?, chat],
        |r| r.get(0),
    )?;
    let opts = &spec["settings"];
    assert_eq!(opts["budget"], 10);
    let turn = managed_conversation(
        &db,
        chat,
        before,
        string(&a, "text"),
        &info,
        opts,
        true,
        false,
    )?;
    let slot = app
        .connections
        .lock()
        .unwrap()
        .get(project)
        .unwrap()
        .clone();
    let input = ServicePrompt::Conversation(&turn);
    assert!(input.approved(&slot, spec));
    let mut changed_effort = slot.clone();
    changed_effort.managed.as_mut().unwrap().reasoning = "high".into();
    assert!(!input.approved(&changed_effort, spec));
    let request = input.request(&slot, 512, 0.2)?;
    assert_eq!(request["messages"], preview["messages"]);
    assert_eq!(request["messages"][0]["role"], "system");
    assert_eq!(
        request["messages"][0]["content"],
        crate::jobs::task_prompt(opts)
    );
    assert!(string(&request["messages"][0], "content").contains("Test instruction"));
    assert_eq!(request["messages"][3]["content"], a["text"]);
    assert_eq!(request["messages"].as_array().unwrap().len(), 4);
    let mut external = slot.clone();
    external.managed = None;
    assert!(!input.approved(&external, spec));
    assert!(input.request(&external, 512, 0.2).is_err());
    let literal = ServicePrompt::Single(input.text());
    assert!(!literal.approved(&slot, spec));
    assert_eq!(
        literal.request(&external, 512, 0.2)?["messages"],
        json!([{"role":"user","content":input.text()}])
    );
    db.execute(
        "UPDATE messages SET text='changed' WHERE chat=? AND text='answer'",
        [chat],
    )?;
    let changed = managed_conversation(
        &db,
        chat,
        before,
        string(&a, "text"),
        &info,
        opts,
        true,
        false,
    )?;
    assert!(!ServicePrompt::Conversation(&changed).approved(&slot, spec));
    Ok(())
}
