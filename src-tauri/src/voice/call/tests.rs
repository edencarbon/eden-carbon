//! Offline fixtures only. No worker, network, process, microphone or speaker.
use super::*;
use crate::util::{rows, set};
use std::sync::Mutex;

mod budget;
mod destination;
mod retirement;

const SPACE: &str = "40404040404040404040404040404040";
const PROJECT: &str = "10101010101010101010101010101010";
const CHAT: &str = "20202020202020202020202020202020";
const OTHER: &str = "30303030303030303030303030303030";
const LAST: &str = "Una frase sintetica";

pub(crate) fn fixture() -> Result<(tempfile::TempDir, Arc<Service>)> {
    let dir = tempfile::tempdir()?;
    let work = dir.path();
    let db = Connection::open_in_memory()?;
    db.execute_batch(include_str!("../../schema.sql"))?;
    db.execute(
        "INSERT INTO spaces(id,name,icon) VALUES(?,'Test','icon')",
        [SPACE],
    )?;
    db.execute(
        "INSERT INTO projects(id,space,name,created,modified) VALUES(?,?,'Test',1,1)",
        [PROJECT, SPACE],
    )?;
    for ch in [CHAT, OTHER] {
        db.execute(
            "INSERT INTO chats(id,project,title,created,modified) VALUES(?,?,'Nuova chat',1,1)",
            [ch, PROJECT],
        )?;
    }
    db.execute(
        "INSERT INTO models(id,name,bytes,source,installed) VALUES(?,'Fixture',1,'fixture',1)",
        ["e".repeat(64)],
    )?;
    set(&db, "project", &json!(PROJECT))?;
    set(&db, &format!("chat:{PROJECT}"), &json!(CHAT))?;
    set(&db, "defaultModel", &json!("e".repeat(64)))?;
    set(&db, "profile", &json!({"locale":"it"}))?;
    let (wakeup, receiver) = std::sync::mpsc::sync_channel(1);
    drop(receiver);
    let app = Arc::new(Service {
        root: work.to_owned(),
        engine_dir: work.join("absent"),
        portable: false,
        startup_fallback: false.into(),
        personal_count: 0.into(),
        db: Mutex::new(db),
        _lock: tempfile::tempfile_in(work)?,
        runtime: Default::default(),
        managed: Default::default(),
        parallel: Default::default(),
        recall: Default::default(),
        emergency: false.into(),
        paused: false.into(),
        offline: false.into(),
        closing: false.into(),
        active: Default::default(),
        hub_files: Default::default(),
        connections: Default::default(),
        transfers: Default::default(),
        downloads: Default::default(),
        installation: Default::default(),
        noca: Default::default(),
        checking_updates: Default::default(),
        backup: Default::default(),
        storage: Default::default(),
        relocate: Default::default(),
        generation: Default::default(),
        media: Default::default(),
        managed_media: Default::default(),
        voice: Default::default(),
        desktop: Default::default(),
        vision: Default::default(),
        remote: Default::default(),
        routines: Default::default(),
        flow_review: Default::default(),
        research: Default::default(),
        mcp: Default::default(),
        vault: Default::default(),
        import: Default::default(),
        wakeup,
        worker_exit: Default::default(),
        emit_fn: Box::new(|_| {}),
        parent_window: Default::default(),
        system: Mutex::new(sysinfo::System::new()?),
        gpu_monitor: false.into(),
        suspend_gpu_monitor: true,
        light_launch: false,
        hardware: Default::default(),
    });
    Ok((dir, app))
}

fn begin() -> Value {
    json!({
        "project":PROJECT, "chat":CHAT, "input":true, "output":true, "consent":true,
        "call":true, "autoSend":true, "model":"e".repeat(64), "connection":null
    })
}

fn operation(grant: &Value) -> Value {
    json!({
        "project":PROJECT, "chat":CHAT, "session":grant["session"], "sequence":1,
        "consent":true, "model":"e".repeat(64), "connection":null
    })
}

fn start(app: &Service) -> Result<Value> {
    Ok(operation(&app.voice_action("voice.begin", &begin())?))
}

fn advance(a: &mut Value) {
    a["sequence"] = json!(a["sequence"].as_u64().unwrap() + 1);
}

// Inject a synthetic string at the exact successful decoder boundary.
fn recognize(app: &Service, op: &mut Value, text: &str) -> Result<()> {
    let (cancel, end) = app.voice.start(PROJECT, op, true)?;
    let task = Task {
        app,
        project: PROJECT,
        cancel,
        end,
    };
    app.check_call_scope(op, &task)?;
    app.voice.remember(op, &task, text)?;
    drop(task);
    advance(op);
    Ok(())
}

fn prepared(app: &Service) -> Result<Value> {
    let mut op = start(app)?;
    recognize(app, &mut op, LAST)?;
    Ok(op)
}

fn queued(app: &Service, receipt: &Value) -> Result<(Value, Active)> {
    let db = app.conn()?;
    let id = string(receipt, "id");
    let row = rows(
        &db,
        "SELECT id,project,chat,kind,attempt,spec spec_json FROM jobs WHERE id=? AND status='queued'",
        [id],
    )?.pop().context("missing receipt")?;
    let active = Active {
        id: id.into(),
        project: PROJECT.into(),
        flag: Arc::new(0.into()),
    };
    Ok((row, active))
}

fn empty(app: &Service) -> Result<()> {
    let db = app.conn()?;
    assert!(!db.has_row("SELECT 1 FROM jobs", [])?);
    assert!(!db.has_row("SELECT 1 FROM messages", [])?);
    Ok(())
}

#[test]
fn separate_explicit_grant_is_required_even_with_manual_input_and_output() -> Result<()> {
    let (_dir, app) = fixture()?;
    for key in ["call", "autoSend", "input", "output", "consent"] {
        let mut a = begin();
        a[key] = json!(false);
        assert!(app.voice_action("voice.begin", &a).is_err(), "{key}");
        a.as_object_mut().unwrap().remove(key);
        assert!(
            app.voice_action("voice.begin", &a).is_err(),
            "missing {key}"
        );
    }
    let a = json!({"project":PROJECT, "chat":CHAT, "input":true, "output":true, "consent":true});
    let grant = app.voice_action("voice.begin", &a)?;
    let mut op = operation(&grant);
    recognize(&app, &mut op, LAST)?;
    assert!(app.voice_action("voice.call.send", &op).is_err());
    assert!(app.voice.revoke_call().is_none());
    assert!(app.voice.session.lock().unwrap().is_some());
    empty(&app)
}

#[test]
fn call_is_local_and_never_accepts_client_text_or_history() -> Result<()> {
    let (_dir, app) = fixture()?;
    assert!(app.remote_action("voice.begin", &begin()).is_err());
    let op = prepared(&app)?;
    assert!(app.remote_action("voice.call.send", &op).is_err());
    assert!(app.remote_action("remote.voice.call.send", &op).is_err());
    for key in [
        "text",
        "history",
        "refs",
        "regenerate",
        "digest",
        "autoSend",
        "command",
        "engine",
    ] {
        let mut a = op.clone();
        a[key] = json!("injected");
        assert!(app.dispatch("voice.call.send", &a).is_err(), "{key}");
    }
    for (key, value) in [
        ("consent", json!(false)),
        ("project", json!(OTHER)),
        ("chat", json!(OTHER)),
        ("session", json!(new_id())),
        ("sequence", json!(1)),
        ("sequence", json!(3)),
    ] {
        let mut a = op.clone();
        a[key] = value;
        assert!(app.dispatch("voice.call.send", &a).is_err(), "{key}");
    }
    empty(&app)?;
    app.dispatch("voice.call.send", &op)?;
    Ok(())
}

#[test]
fn latest_recognition_gets_one_message_and_one_nonretryable_job_even_under_race() -> Result<()> {
    let (_dir, app) = fixture()?;
    let mut op = start(&app)?;
    recognize(&app, &mut op, "Prima frase")?;
    recognize(&app, &mut op, LAST)?;
    let receipts = std::thread::scope(|scope| {
        let submit = || app.dispatch("voice.call.send", &op);
        let first = scope.spawn(submit);
        let second = submit();
        [first.join().unwrap(), second]
    });
    let accepted: Vec<Value> = receipts.into_iter().filter_map(Result::ok).collect();
    assert_eq!(accepted.len(), 1);
    let receipt = &accepted[0];
    let (job, _) = queued(&app, receipt)?;
    assert_eq!(job["spec"]["message"], receipt["message"]);
    assert_eq!(job["spec"]["voiceCall"], true);
    assert_eq!(job["spec"]["refs"], json!([]));
    assert_ne!(job["spec"]["history"], true);
    for value in [string(&op, "session"), LAST, "Prima frase"] {
        assert!(!job["spec"].to_string().contains(value));
    }
    let messages = rows(
        &*app.conn()?,
        "SELECT role,text FROM messages ORDER BY seq",
        [],
    )?;
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[0], json!({"role":"user","text":LAST}));
    assert_eq!(messages[1]["role"], "assistant");
    advance(&mut op);
    assert!(app.voice.start(PROJECT, &op, true).is_err());
    assert!(app.voice_action("voice.call.send", &op).is_err());
    assert!(start(&app).is_err());
    for action in ["resume", "pause", "start"] {
        let a = json!({"project":PROJECT,"id":receipt["id"],"action":action});
        assert!(app.job_action("job.action", &a).is_err());
    }
    let cancel = json!({"project":PROJECT,"id":receipt["id"],"action":"cancel"});
    app.job_action("job.action", &cancel)?;
    assert!(app.voice_action("voice.call.send", &op).is_err());
    recognize(&app, &mut op, LAST)?;
    app.voice_action("voice.call.send", &op)?;
    Ok(())
}

#[test]
fn drafts_references_and_busy_chat_are_never_overwritten() -> Result<()> {
    let (_dir, app) = fixture()?;
    for (text, refs) in [("testo", "[]"), (" ", "[]"), ("", "[{}]"), ("", "null")] {
        let op = prepared(&app)?;
        app.conn()?.execute(
            "UPDATE chats SET draft=?,refs=? WHERE id=?",
            [text, refs, CHAT],
        )?;
        assert!(app.voice_action("voice.call.send", &op).is_err());
        assert!(start(&app).is_err());
        let db = app.conn()?;
        assert!(db.has_row(
            "SELECT 1 FROM chats WHERE draft=? AND refs=? AND id=?",
            [text, refs, CHAT]
        )?);
        db.execute("UPDATE chats SET draft='',refs='[]' WHERE id=?", [CHAT])?;
    }
    empty(&app)?;
    let op = prepared(&app)?;
    crate::jobs::queue(
        &*app.conn()?,
        PROJECT,
        Some(CHAT),
        "chat",
        "busy",
        &json!({}),
        "queued",
        7,
        None,
    )?;
    assert!(start(&app).is_err());
    assert!(app.voice_action("voice.call.send", &op).is_err());
    assert!(!app.conn()?.has_row("SELECT 1 FROM messages", [])?);
    Ok(())
}

#[test]
fn changed_chat_target_or_consent_blocks_capture_and_delivery() -> Result<()> {
    let (_dir, app) = fixture()?;
    let mut op = start(&app)?;
    op["chat"] = json!(OTHER);
    assert!(app.voice.start(PROJECT, &op, true).is_err());
    let op = prepared(&app)?;
    let chat_key = format!("chat:{PROJECT}");
    set(&*app.conn()?, &chat_key, &json!(OTHER))?;
    assert!(app.voice_action("voice.call.send", &op).is_err());
    set(&*app.conn()?, &chat_key, &json!(CHAT))?;
    let op = prepared(&app)?;
    set(&*app.conn()?, "defaultModel", &json!("f".repeat(64)))?;
    assert!(app.voice_action("voice.call.send", &op).is_err());
    assert!(start(&app).is_err());
    set(&*app.conn()?, "defaultModel", &json!("e".repeat(64)))?;
    for key in ["model", "connection"] {
        let mut a = prepared(&app)?;
        a[key] = json!(new_id());
        assert!(app.voice_action("voice.call.send", &a).is_err());
    }
    for disabled in [&app.paused, &app.emergency, &app.closing] {
        let op = prepared(&app)?;
        disabled.store(true, SeqCst);
        assert!(app.voice_action("voice.call.send", &op).is_err());
        assert!(start(&app).is_err());
        disabled.store(false, SeqCst);
    }
    empty(&app)
}

#[test]
fn cancelled_decoder_stale_recognition_and_expired_grants_never_send() -> Result<()> {
    let (_dir, app) = fixture()?;
    let mut op = start(&app)?;
    let (cancel, end) = app.voice.start(PROJECT, &op, true)?;
    let task = Task {
        app: &app,
        cancel,
        end,
        project: PROJECT,
    };
    app.voice_action("voice.stop", &op)?;
    assert!(app.voice.remember(&op, &task, LAST).is_err());
    drop(task);
    advance(&mut op);
    assert!(app.voice_action("voice.call.send", &op).is_err());

    let mut op = prepared(&app)?;
    app.voice_action("voice.stop", &op)?;
    advance(&mut op);
    assert!(app.voice_action("voice.call.send", &op).is_err());
    let op = prepared(&app)?;
    app.voice_action("voice.revoke", &op)?;
    assert!(app.voice_action("voice.call.send", &op).is_err());
    let op = prepared(&app)?;
    assert!(app.voice.revoke_call().is_none());
    assert!(app.voice_action("voice.call.send", &op).is_err());
    let op = prepared(&app)?;
    let _next = start(&app)?;
    assert!(app.voice_action("voice.call.send", &op).is_err());
    for whole_session in [false, true] {
        let op = prepared(&app)?;
        {
            let mut lock = app.voice.session.lock().unwrap();
            let s = lock.as_mut().unwrap();
            if whole_session {
                s.end = Instant::now();
            } else {
                s.call.as_mut().unwrap().caption.as_mut().unwrap().expires = Instant::now();
            }
        }
        assert!(app.voice_action("voice.call.send", &op).is_err());
    }
    empty(&app)
}

#[test]
fn delayed_manual_grants_cannot_displace_a_newer_queued_or_running_call() -> Result<()> {
    for (input, output) in [(false, true), (true, false), (true, true)] {
        let (_dir, app) = fixture()?;
        let manual = json!({
            "project":PROJECT, "chat":CHAT, "input":input, "output":output, "consent":true
        });
        let ticket = || {
            app.voice
                .ipc_ticket("voice.begin", &manual, || true)
                .unwrap()
                .unwrap()
        };
        let before_blur = ticket();
        assert!(app.voice.revoke_call().is_none());
        assert!(
            app.voice_action_at("voice.begin", &manual, before_blur)
                .is_err()
        );
        assert!(app.voice.session.lock().unwrap().is_none());

        let stale = ticket();
        let op = prepared(&app)?;
        let receipt = app.voice_action("voice.call.send", &op)?;
        assert!(app.voice_action_at("voice.begin", &manual, stale).is_err());
        let (job, active) = queued(&app, &receipt)?;
        let clock = app.register_voice_turn(&job, &active)?;
        assert!(app.voice_action_at("voice.begin", &manual, stale).is_err());
        clock.check()?;
        assert_eq!(active.flag.load(SeqCst), 0);
        app.voice_action("voice.revoke", &op)?;
        assert_eq!(active.flag.load(SeqCst), 2);
    }
    Ok(())
}

#[test]
fn admission_uses_the_receipt_deadline_until_the_exact_worker_dispatches() -> Result<()> {
    let (_dir, app) = fixture()?;
    let op = prepared(&app)?;
    let receipt = app.voice_action("voice.call.send", &op)?;
    let (job, active) = queued(&app, &receipt)?;
    let (start_by, end) = {
        let mut session = app.voice.session.lock().unwrap();
        let s = session.as_mut().unwrap();
        let turn = s.call.as_mut().unwrap().turn.as_mut().unwrap();
        // Simulate time already spent in the queue, without sleeping.
        turn.expires -= Duration::from_secs(30);
        (turn.expires, s.end)
    };
    assert!(start_by < end);
    let clock = app.register_voice_turn(&job, &active)?;
    assert_eq!(clock.check()?, start_by);
    assert!(clock.before_send().is_err());
    assert_eq!(clock.before_preparation()?, start_by);
    let worker =
        app.authorize_voice_inference(PROJECT, &active.flag, None, LAST, &job["spec"]["settings"])?;
    assert!(Arc::ptr_eq(&clock, &worker));
    assert_eq!(clock.check()?, start_by);
    assert!(clock.before_preparation().is_err());
    assert_eq!(worker.before_send()?, end);
    assert!(worker.before_send().is_err());
    assert_eq!(clock.check()?, end);
    app.voice_action("voice.revoke", &op)?;
    assert!(clock.check().is_err());
    Ok(())
}

#[test]
fn worker_requires_original_job_and_unchanged_bytes_right_before_the_request() -> Result<()> {
    let (_dir, app) = fixture()?;
    let op = prepared(&app)?;
    let receipt = app.voice_action("voice.call.send", &op)?;
    let (job, active) = queued(&app, &receipt)?;
    let mut changed = job.clone();
    changed["attempt"] = json!(1);
    assert!(app.register_voice_turn(&changed, &active).is_err());
    let mut changed = job.clone();
    changed["spec"]["connection"] = json!(new_id());
    assert!(app.register_voice_turn(&changed, &active).is_err());
    let src = string(&job["spec"], "user");
    app.conn()?
        .execute("UPDATE messages SET text='replaced' WHERE id=?", [src])?;
    assert!(app.register_voice_turn(&job, &active).is_err());
    app.conn()?
        .execute("UPDATE messages SET text=? WHERE id=?", [LAST, src])?;
    app.register_voice_turn(&job, &active)?;
    assert!(app.register_voice_turn(&job, &active).is_err());
    let opts = &job["spec"]["settings"];
    let send = |flag: &AtomicU8, text: &str, settings: &Value| {
        app.authorize_voice_inference(PROJECT, flag, None, text, settings)
    };
    assert!(send(&AtomicU8::new(0), LAST, opts).is_err());
    assert!(send(&active.flag, "injected", opts).is_err());
    let mut changed = opts.clone();
    changed["temperature"] = json!(1.7);
    assert!(send(&active.flag, LAST, &changed).is_err());
    active.flag.store(2, SeqCst);
    assert!(send(&active.flag, LAST, opts).is_err());
    active.flag.store(0, SeqCst);
    send(&active.flag, LAST, opts)?;
    assert!(send(&active.flag, LAST, opts).is_err());
    app.voice_action("voice.revoke", &op)?;
    assert_eq!(active.flag.load(SeqCst), 2);
    Ok(())
}

#[test]
fn old_jobs_never_run_after_revocation_stop_or_deadline() -> Result<()> {
    for case in ["replaced", "expired", "stopped", "blur", "expired in queue"] {
        let (_dir, app) = fixture()?;
        let op = prepared(&app)?;
        let receipt = app.voice_action("voice.call.send", &op)?;
        let (job, active) = queued(&app, &receipt)?;
        let expire = || {
            let mut session = app.voice.session.lock().unwrap();
            let call = session.as_mut().unwrap().call.as_mut().unwrap();
            call.turn.as_mut().unwrap().expires = Instant::now();
        };
        match case {
            "replaced" => {
                app.voice.revoke_all();
                assert!(app.register_voice_turn(&job, &active).is_err());
                continue;
            }
            "expired in queue" => {
                expire();
                assert!(app.register_voice_turn(&job, &active).is_err());
                continue;
            }
            _ => {}
        }
        app.register_voice_turn(&job, &active)?;
        match case {
            "expired" => expire(),
            "stopped" => {
                app.voice_action("voice.stop", &op)?;
            }
            "blur" => assert!(app.voice.revoke_call().is_none()),
            _ => unreachable!(),
        }
        if case != "expired" {
            assert_eq!(active.flag.load(SeqCst), 2);
        }
        let result = app.authorize_voice_inference(
            PROJECT,
            &active.flag,
            None,
            LAST,
            &job["spec"]["settings"],
        );
        assert!(result.is_err(), "{case}");
    }
    Ok(())
}

#[test]
fn only_live_managed_basalt_with_the_same_generation_and_process_can_receive_a_turn() -> Result<()>
{
    let (_dir, app) = fixture()?;
    let model = LocalModel {
        id: "local".into(),
        port: 31212,
        token: new_id(),
        generation: new_id(),
        pid: 4401,
    };
    app.link_managed(&*app.conn()?, PROJECT, &model, "none", 8192, json!({}))?;
    let link = app.connection_info(PROJECT);
    let id = string(&link, "id");
    let target = Target::basalt(&link, &model)?;
    let mut a = begin();
    a["model"] = json!(model.id);
    a["connection"] = json!(id);
    assert!(target.accepts(&a));
    assert!(target.matches_transport(Some((id, &model))));
    assert!(!target.matches_transport(None));
    assert!(!target.matches_transport(Some((&new_id(), &model))));
    let mut replaced = model.clone();
    replaced.generation = new_id();
    assert!(!target.matches_transport(Some((id, &replaced))));
    let mut replaced = model.clone();
    replaced.pid += 1;
    assert!(!target.matches_transport(Some((id, &replaced))));
    for (field, value) in [
        ("managed", json!(false)),
        ("cloud", json!(true)),
        ("active", json!(false)),
        ("pending", json!(true)),
        ("engine", json!("Ollama")),
        ("port", json!(0)),
        ("model", json!("other")),
        ("id", json!("")),
    ] {
        let mut changed = link.clone();
        changed[field] = value;
        assert!(Target::basalt(&changed, &model).is_err(), "{field}");
    }
    // A native-looking link alone is not evidence that the process is alive.
    assert!(app.voice_action("voice.begin", &a).is_err());
    assert!(start(&app).is_err());
    empty(&app)
}

#[test]
fn json_cannot_upgrade_an_ordinary_message_to_a_voice_job() -> Result<()> {
    let (_dir, app) = fixture()?;
    let receipt = app.send(&json!({
        "project":PROJECT, "chat":CHAT, "text":LAST, "refs":[],
        "voiceCall":true, "autoSend":true, "session":new_id(),
    }))?;
    let (job, _) = queued(&app, &receipt)?;
    assert!(job["spec"].get("voiceCall").is_none());
    Ok(())
}
