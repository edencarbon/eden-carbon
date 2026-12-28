//! No queue worker, model, transport, microphone or speaker.
use super::*;
use crate::{managed::LocalModel, voice::isolated_voice_fixture};
use std::sync::Arc;

const PROJECT: &str = "10101010101010101010101010101010";
const CHAT: &str = "20202020202020202020202020202020";
const OTHER_CHAT: &str = "30303030303030303030303030303030";

fn fixture() -> Result<(tempfile::TempDir, Arc<Service>)> {
    let (dir, app) = isolated_voice_fixture()?;
    let db = app.conn()?;
    crate::downloads::init_history(&db)?;
    let meta = json!({
        "id":"a".repeat(64),"origin":"hf","repo":"example/fixture","revision":"f".repeat(40),
        "container":"Basalt","file":"example.basalt","license":"mit",
        "external":true,"bytes":42,"blocked":""
    });
    db.execute(
        "INSERT INTO transfers(id,state,size,done,updated,reason,meta)
         VALUES(?,'done',42,42,1,'',?)",
        params!["a".repeat(64), meta.to_string()],
    )?;
    drop(db);
    Ok((dir, app))
}

fn attach(app: &Service) -> Result<Value> {
    let model = LocalModel {
        id: "synthetic-server-label".into(),
        generation: new_id(),
        token: new_id(),
        port: 31212,
        pid: 4401,
    };
    app.link_managed(
        &*app.conn()?,
        PROJECT,
        &model,
        "none",
        8192,
        json!({"id":"a".repeat(64),"reasoning":"none","context":8192,"parallel":1}),
    )?;
    let state = app.snapshot()?;
    let choice = &state["previousManaged"];
    assert_eq!(choice["model"], "a".repeat(64));
    assert_eq!(id(choice, "ticket")?.len(), 32);
    assert_ne!(choice["ticket"], state["connection"]["id"]);
    assert_ne!(choice["ticket"], model.generation);
    assert_ne!(choice["ticket"], model.token);
    assert_eq!(choice.as_object().unwrap().len(), 2);
    assert_eq!(setting(&*app.conn()?, &key(PROJECT)), *choice);
    Ok(choice.clone())
}

fn accept(choice: &Value) -> Value {
    json!({"project":PROJECT,"model":"e".repeat(64),"ticket":choice["ticket"]})
}

fn send(choice: &Value) -> Value {
    json!({
        "project":PROJECT,"chat":CHAT,"text":"fixture","refs":[],
        "model":"e".repeat(64),"confirmedManagedTicket":choice["ticket"]
    })
}

#[test]
fn choice_survives_database_reopen_without_using_global_preferences() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("choice.sqlite");
    let ticket = new_id();
    {
        let mut db = Connection::open(&path)?;
        db.execute_batch("CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)")?;
        set(&db, "managedBasalt", &json!({"id":"f".repeat(64)}))?;
        set(
            &db,
            &format!("managedAuto:{PROJECT}"),
            &json!({"id":"f".repeat(64)}),
        )?;
        assert!(pending(&db, PROJECT)?.is_none());
        let tx = db.transaction()?;
        record(&tx, PROJECT, &ticket, "not-a-package")?;
        tx.commit()?;
    }
    let db = Connection::open(path)?;
    let choice = pending(&db, PROJECT)?.unwrap();
    assert_eq!(choice.ticket, ticket);
    assert!(choice.model.is_empty());
    assert!(pending(&db, &new_id())?.is_none());
    Ok(())
}

#[test]
fn only_the_current_binding_can_expose_a_decision_and_remote_never_receives_it() -> Result<()> {
    let (_dir, app) = fixture()?;
    // Compare the exact project export digest with no weights selected.
    app.conn()?.execute("UPDATE models SET bytes=4096", [])?;
    let plan = json!({"projects":[PROJECT],"weights":[]});
    let before = app.dispatch("backup.plan", &plan)?;
    let first = attach(&app)?;
    let after = app.dispatch("backup.plan", &plan)?;
    assert!(after["digest"].is_string());
    assert_eq!(before["digest"], after["digest"]);
    assert!(app.dispatch("chat.acceptLocal", &accept(&first)).is_err());
    for method in ["remote.status", "remote.signal"] {
        let remote = app.dispatch(method, &json!({"project":PROJECT}))?;
        assert!(remote.get("previousManaged").is_none());
        assert!(!remote.to_string().contains(string(&first, "ticket")));
    }
    let mut state = json!({"connection":{"managed":false,"active":true,"cloud":true}});
    app.add_managed_choice(&*app.conn()?, PROJECT, &mut state)?;
    assert!(state.get("previousManaged").is_none());
    set(&*app.conn()?, &key(PROJECT), &json!({"ticket":new_id()}))?;
    assert!(app.snapshot()?.get("previousManaged").is_none());
    app.forget_connection(PROJECT);
    let second = attach(&app)?;
    assert_ne!(first["ticket"], second["ticket"]);
    app.forget_connection(PROJECT);
    assert_eq!(app.snapshot()?["previousManaged"], second);
    assert!(app.dispatch("chat.acceptLocal", &accept(&first)).is_err());
    assert!(app.send(&send(&first)).is_err());
    app.conn()?
        .execute("UPDATE transfers SET state='removed',done=0", [])?;
    assert_eq!(
        app.snapshot()?["previousManaged"],
        json!({"ticket":second["ticket"],"model":""})
    );
    Ok(())
}

#[test]
fn accepting_local_matches_the_active_project_chat_and_registered_model_once() -> Result<()> {
    let (_dir, app) = fixture()?;
    let choice = attach(&app)?;
    app.forget_connection(PROJECT);
    let mut args = accept(&choice);
    args["chat"] = json!(CHAT);
    for (field, invalid) in [
        ("chat", json!(OTHER_CHAT)),
        ("project", json!(new_id())),
        ("ticket", json!(new_id())),
        (
            "ticket",
            json!(format!(" {}", choice["ticket"].as_str().unwrap())),
        ),
        ("model", json!("d".repeat(64))),
        ("connection", Value::Null),
    ] {
        let mut bad = args.clone();
        bad[field] = invalid;
        assert!(app.dispatch("chat.acceptLocal", &bad).is_err());
    }
    set(&*app.conn()?, "project", &json!(new_id()))?;
    assert!(app.dispatch("chat.acceptLocal", &args).is_err());
    set(&*app.conn()?, "project", &json!(PROJECT))?;
    assert_eq!(app.snapshot()?["previousManaged"], choice);
    assert!(app.dispatch("chat.acceptLocal", &args)?.is_null());
    assert!(app.dispatch("chat.acceptLocal", &args).is_err());
    assert!(app.snapshot()?.get("previousManaged").is_none());
    assert!(app.send(&send(&choice)).is_err());
    assert!(!app.conn()?.has_row("SELECT 1 FROM jobs", [])?);
    Ok(())
}

#[test]
fn sending_rejects_stale_destinations_and_rolls_back_a_failed_queue_insert() -> Result<()> {
    let (_dir, app) = fixture()?;
    let choice = attach(&app)?;
    app.forget_connection(PROJECT);
    let args = send(&choice);
    app.conn()?
        .execute("UPDATE chats SET draft='keep' WHERE id=?", [CHAT])?;
    for (field, invalid) in [
        ("confirmedManagedTicket", Value::Null),
        ("confirmedManagedTicket", json!(new_id())),
        ("model", Value::Null),
        ("model", json!("d".repeat(64))),
        ("chat", json!(OTHER_CHAT)),
        ("regenerate", json!(true)),
    ] {
        let mut bad = args.clone();
        bad[field] = invalid;
        assert!(app.send(&bad).is_err());
    }
    app.conn()?.execute_batch(
        "CREATE TRIGGER reject_job BEFORE INSERT ON jobs
         BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;",
    )?;
    assert!(app.send(&args).is_err());
    {
        let db = app.conn()?;
        assert!(!db.has_row("SELECT 1 FROM jobs", [])?);
        assert!(!db.has_row("SELECT 1 FROM messages", [])?);
        assert!(db.has_row("SELECT 1 FROM chats WHERE draft='keep' AND id=?", [CHAT])?);
        db.execute_batch("DROP TRIGGER reject_job")?;
    }
    assert_eq!(app.snapshot()?["previousManaged"], choice);
    app.send(&args)?;
    let db = app.conn()?;
    assert!(pending(&db, PROJECT)?.is_none());
    assert!(db.has_row("SELECT 1 FROM jobs WHERE status='queued'", [])?);
    assert!(!db.has_row(
        "SELECT 1 FROM jobs WHERE instr(spec,?) OR instr(spec,'confirmedManagedTicket')",
        [string(&choice, "ticket")]
    )?);
    Ok(())
}

#[test]
fn regeneration_requires_the_same_explicit_local_confirmation() -> Result<()> {
    let (_dir, app) = fixture()?;
    let choice = attach(&app)?;
    app.forget_connection(PROJECT);
    app.conn()?.execute(
        "INSERT INTO messages(id,chat,role,text,created,status,meta)
         VALUES(?,?,'user','fixture',1,'done','{\"refs\":[]}')",
        params![new_id(), CHAT],
    )?;
    let mut args = json!({"project":PROJECT,"chat":CHAT,"regenerate":true});
    assert!(app.send(&args).is_err());
    args["confirmedManagedTicket"] = choice["ticket"].clone();
    assert!(app.send(&args).is_err());
    args["model"] = json!("e".repeat(64));
    app.send(&args)?;
    let db = app.conn()?;
    assert!(pending(&db, PROJECT)?.is_none());
    assert!(db.has_row(
        "SELECT count(*) FROM messages WHERE role='user' HAVING count(*)=1",
        []
    )?);
    Ok(())
}

#[test]
fn a_managed_start_blocks_confirmed_send_without_consuming_the_decision() -> Result<()> {
    let (_dir, app) = fixture()?;
    let choice = attach(&app)?;
    app.forget_connection(PROJECT);
    app.managed.test_pending_voice_start();
    assert!(app.send(&send(&choice)).is_err());
    assert_eq!(app.snapshot()?["previousManaged"], choice);
    assert!(!app.conn()?.has_row("SELECT 1 FROM jobs", [])?);
    Ok(())
}

#[test]
fn accepting_a_model_never_submits_a_gguf_while_basalt_is_resident() -> Result<()> {
    let (_dir, app) = fixture()?;
    let choice = attach(&app)?;
    app.forget_connection(PROJECT);
    app.managed.test_pending_voice_start();
    app.accept_local(&accept(&choice))?;
    assert!(app.snapshot()?.get("previousManaged").is_none());
    let local = json!({"project":PROJECT,"chat":CHAT,"text":"fixture","refs":[]});
    assert_eq!(
        app.send(&local).unwrap_err().to_string(),
        "Ferma Basalt prima di caricare un altro modello"
    );
    let db = app.conn()?;
    assert!(!db.has_row("SELECT 1 FROM jobs", [])?);
    assert!(!db.has_row("SELECT 1 FROM messages", [])?);
    Ok(())
}

#[test]
fn testing_an_unrelated_provider_never_accepts_the_old_gguf() -> Result<()> {
    let (_dir, app) = fixture()?;
    let choice = attach(&app)?;
    for pending in [true, false] {
        let probe = crate::connectors::ConnectionInfo::test_local_probe(pending)?;
        app.connections
            .lock()
            .unwrap()
            .insert(PROJECT.to_owned(), probe);
        let state = app.snapshot()?;
        assert_eq!(state["connection"]["active"], false);
        assert!(
            app.send(&json!({"project":PROJECT,"chat":CHAT,"text":"unconfirmed","refs":[]}))
                .is_err()
        );
        if pending {
            assert!(state.get("previousManaged").is_none());
            assert!(app.accept_local(&accept(&choice)).is_err());
        } else {
            assert_eq!(state["previousManaged"], choice);
            app.accept_local(&accept(&choice))?;
            assert!(app.snapshot()?.get("previousManaged").is_none());
        }
    }
    assert!(!app.conn()?.has_row("SELECT 1 FROM jobs", [])?);
    Ok(())
}

#[test]
fn a_voice_call_cannot_implicitly_accept_the_old_local_model() -> Result<()> {
    let (_dir, app) = fixture()?;
    let choice = attach(&app)?;
    app.forget_connection(PROJECT);
    let call = json!({
        "project":PROJECT,"chat":CHAT,"consent":true,"call":true,"autoSend":true,
        "input":true,"output":true,"model":"e".repeat(64),"connection":null
    });
    assert_eq!(
        app.voice_action("voice.begin", &call)
            .unwrap_err()
            .to_string(),
        CHANGED
    );
    assert_eq!(app.snapshot()?["previousManaged"], choice);
    app.dispatch("chat.acceptLocal", &accept(&choice))?;
    app.voice_action("voice.begin", &call)?;
    app.voice.revoke_all();
    assert!(!app.conn()?.has_row("SELECT 1 FROM jobs", [])?);
    Ok(())
}
