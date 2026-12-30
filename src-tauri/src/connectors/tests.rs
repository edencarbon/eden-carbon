//! Synthetic API checks. No transport is installed and no credentials are used.
use super::*;
use crate::jobs;
use rusqlite::params;
use std::sync::Arc;

#[test]
fn provider_pin_binds_a_single_session_and_never_becomes_an_attachment() -> Result<()> {
    let info = json!({"active":true,"id":"session-a","model":"example"});
    let pin = json!({"id":"session-a","type":"provider","model":"example","name":"private-label"});
    let file = json!({"id":"note-id","type":"note","name":"draft"});
    let refs = json!([pin, file]);
    assert_eq!(message_refs(&refs, &info)?, json!([file]));
    assert_eq!(message_refs(&json!([pin]), &info)?, json!([]));
    for mismatch in [
        Value::Null,
        json!({"active":false,"id":"session-a","model":"example"}),
        json!({"active":true,"id":"session-b","model":"example"}),
        json!({"active":true,"id":"session-a","model":"different"}),
    ] {
        assert!(message_refs(&refs, &mismatch).is_err());
    }
    assert!(message_refs(&json!([pin, pin]), &info).is_err());
    assert!(message_refs(&json!([{"type":"provider"}]), &json!({"active":true})).is_err());
    assert!(message_refs(&Value::Array(vec![file; 13]), &info).is_err());
    Ok(())
}

fn catalog() -> ConnectionInfo {
    ConnectionInfo {
        request_limits: None,
        managed: None,
        id: new_id(),
        engine: "Anthropic".into(),
        resource: String::new(),
        model: String::new(),
        port: 0,
        auth: None,
        active: false,
        latency: 0,
        tested: 1,
        pending: false,
        models: vec!["claude-example-a".into(), "claude-example-b".into()],
    }
}

pub(super) fn isolated(dir: &tempfile::TempDir) -> Result<Arc<Service>> {
    let service = Service::open(
        dir.path().join("synthetic"),
        dir.path().join("empty-engine"),
        false,
        Box::new(|_| {}),
    )?;
    // Stop the empty worker before injecting a catalog or job. Nothing in
    // this fixture can run the queue, even if a preflight assertion regresses.
    service.closing.store(true, SeqCst);
    service.wake();
    assert!(service.wait_for_worker_exit(Duration::from_secs(8)));
    service.closing.store(false, SeqCst);
    Ok(service)
}

fn activate(service: &Service, p: &str) -> Result<Value> {
    let info = catalog();
    let initial = info.id.clone();
    service.connections.lock().unwrap().insert(p.into(), info);
    let active = service.connector_action(
        "connection.use",
        &json!({"project":p, "id":initial, "model":"claude-example-a", "consent":true}),
    )?;
    assert_ne!(active["id"], initial);
    Ok(active)
}

#[test]
fn direct_managed_chat_cannot_authorize_manual_basalt_or_a_cloud_request() -> Result<()> {
    for cloud in [false, true] {
        let temp = tempfile::tempdir()?;
        let app = isolated(&temp)?;
        let state = app.snapshot()?;
        let p = id(&state, "project")?;
        let chat = id(&state, "chat")?;
        let link = if cloud {
            activate(&app, p)?
        } else {
            // Same engine name and loopback port as an owned instance.
            let mut manual = ConnectionInfo::new(
                &json!({"engine":"Basalt","port":8082,"model":"example","managed":true}),
            )?;
            manual.pending = false;
            manual.active = true;
            app.connections.lock().unwrap().insert(p.into(), manual);
            app.connection_info(p)
        };
        assert_eq!(link["managed"], false);
        let mut args = json!({"project":p, "chat":chat, "connection":link["id"],
            "text":"keep this draft", "history":false, "refs":[]});
        app.store("draft", &args)?;
        let preview = app.connector_action("connection.preview", &args)?;
        args["digest"] = preview["digest"].clone();
        assert!(app.send(&args).is_err());
        args["directManaged"] = json!(true);
        assert!(app.send(&args).is_err());
        args["consent"] = json!(true);
        assert!(app.send(&args).is_err());
        assert_eq!(app.snapshot()?["messages"], json!([]));
        assert!(app.conn()?.has_row(
            "SELECT 1 FROM chats WHERE id=? AND draft='keep this draft'",
            [chat]
        )?);
        args.as_object_mut().unwrap().remove("directManaged");
        app.send(&args)?;
        assert_eq!(app.snapshot()?["messages"].as_array().unwrap().len(), 2);
    }
    Ok(())
}

#[test]
fn direct_managed_chat_requires_a_live_resident_and_never_falls_back_to_gguf() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let app = isolated(&temp)?;
    let state = app.snapshot()?;
    let p = id(&state, "project")?;
    let chat = id(&state, "chat")?;
    let mut args = json!({"project":p,"chat":chat,"text":"fixture","history":true,
        "refs":[],"directManaged":true});
    {
        let db = app.conn()?;
        let mut opts = state["settings"].clone();
        opts["model"] = json!("c".repeat(64));
        db.execute(
            "INSERT INTO models(id,name,bytes,source,installed,context)
             VALUES(?,'Synthetic',4096,'fixture',1,8192)",
            [string(&opts, "model")],
        )?;
        set(&db, &format!("options:{p}"), &opts)?;
    }
    assert!(app.send(&args).is_err());
    let model = crate::managed::LocalModel {
        id: "example".into(),
        generation: new_id(),
        token: new_id(),
        port: 8082,
        pid: 4401,
    };
    app.link_managed(&*app.conn()?, p, &model, "none", 8192, json!({}))?;
    args["connection"] = app.connection_info(p)["id"].clone();
    args["digest"] = app.connector_action("connection.preview", &args)?["digest"].clone();
    // A disconnected worker can briefly leave a binding with a valid digest.
    assert!(app.send(&args).is_err());
    app.forget_connection(p);
    assert!(app.send(&args).is_err());
    assert_eq!(app.snapshot()?["messages"], json!([]));
    assert_eq!(app.snapshot()?["jobs"], json!([]));
    Ok(())
}

#[test]
fn service_request_limits_are_scoped_to_the_selected_api_model() -> Result<()> {
    let mut info = catalog();
    cloud::activate(&mut info, &json!({"model":"claude-example-a"}))?;
    info.active = true;
    let current = info.id.clone();
    info.request_limits = Some([8192, 1500]);
    assert!(cloud::activate(&mut info, &json!({"model":"absent"})).is_err());
    cloud::activate(&mut info, &json!({"model":"claude-example-a"}))?;
    assert_eq!(info.id, current);
    assert_eq!(info.request_limits, Some([8192, 1500]));
    cloud::activate(&mut info, &json!({"model":"claude-example-b"}))?;
    assert_ne!(info.id, current);
    assert!(info.request_limits.is_none());
    Ok(())
}

#[test]
fn unlink_idle_managed_preserves_an_api_and_a_new_generation() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let service = isolated(&temp)?;
    let state = service.snapshot()?;
    let project = string(&state, "project");
    let api = activate(&service, project)?;
    let old = new_id();
    service.unlink_idle_managed(&*service.conn()?, project, &old, || Ok(()))?;
    assert_eq!(service.connection_info(project), api);
    service.forget_connection(project);
    let model = crate::managed::LocalModel {
        id: "fixture".into(),
        port: 8082,
        pid: 42,
        generation: new_id(),
        token: new_id(),
    };
    let db = service.conn()?;
    service.link_managed(&db, project, &model, "none", 8192, json!({}))?;
    service.unlink_idle_managed(&db, project, &old, || Ok(()))?;
    assert!(
        service
            .unlink_idle_managed(&db, project, &model.generation, || anyhow::bail!("refused"))
            .is_err()
    );
    assert!(service.is_managed_link(project, &model.generation));
    Ok(())
}

#[test]
fn provider_pin_is_rechecked_before_queuing_and_excluded_from_history() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let service = isolated(&temp)?;
    let state = service.snapshot()?;
    let p = string(&state, "project");
    let chat = string(&state, "chat");
    let link = activate(&service, p)?;
    let pin =
        json!({"id":link["id"],"model":link["model"],"type":"provider","name":"never-share-label"});
    let mut args = json!({"project":p,"chat":chat,"connection":link["id"],"consent":true,
        "text":"Only this text","refs":[pin]});
    let preview = service.connector_action("connection.preview", &args)?;
    assert_eq!(preview["text"], "Only this text");
    args["digest"] = preview["digest"].clone();
    args["refs"][0]["id"] = json!(new_id());
    assert!(
        service
            .connector_action("connection.preview", &args)
            .is_err()
    );
    assert!(service.send(&args).is_err());
    assert_eq!(service.snapshot()?["messages"], json!([]));
    args["refs"][0] = pin;
    service.send(&args)?;
    let messages = service.snapshot()?["messages"].clone();
    assert_eq!(messages[0]["text"], "Only this text");
    assert_eq!(messages[0]["meta"]["refs"], json!([]));
    assert!(!messages.to_string().contains("never-share-label"));
    Ok(())
}

#[test]
fn budget_failure_keeps_draft_and_history_unchanged() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let service = isolated(&temp)?;
    let state = service.snapshot()?;
    let p = string(&state, "project");
    let chat = string(&state, "chat");
    let link = activate(&service, p)?;
    let opts = state["settings"].clone();
    let too_large = "a".repeat(3521);
    let mut args = json!({"project":p, "chat":chat, "connection":link["id"],
        "text":too_large, "refs":[], "consent":true, "digest":digest(&too_large,&opts)});
    service.store("draft", &args)?;
    assert!(
        service
            .connector_action("connection.preview", &args)
            .is_err()
    );
    // A caller submitting even the correct digest still cannot bypass preflight.
    assert!(service.send(&args).is_err());
    let after = service.snapshot()?;
    for field in ["messages", "jobs"] {
        assert_eq!(after[field], state[field]);
    }
    assert_eq!(after["chats"][0]["draft"], too_large);
    assert_eq!(after["chats"][0]["refs"], json!([]));
    let message = "é".repeat(1760); // 3520 UTF-8 bytes, exactly at the boundary.
    args["text"] = json!(message);
    service.store("draft", &args)?;
    let preview = service.connector_action("connection.preview", &args)?;
    assert_eq!(preview["reserve"], 4096);
    args["digest"] = preview["digest"].clone();
    // Existing usage changes after preview without changing the text or settings.
    service.conn()?.execute(
        "INSERT INTO messages(id,chat,role,text,status,created,meta)
         VALUES(?,?,'assistant','old','done',0,?)",
        params![new_id(), chat, json!({"total":75905}).to_string()],
    )?;
    let before = service.snapshot()?;
    assert!(service.send(&args).is_err());
    let after = service.snapshot()?;
    for field in ["messages", "jobs", "chats", "usage"] {
        assert_eq!(before[field], after[field]);
    }
    assert_eq!(after["usage"], 75905);
    assert_eq!(after["chats"][0]["draft"], message);
    Ok(())
}

#[test]
fn tool_guide_uses_remaining_budget_and_never_switches_after_review() -> Result<()> {
    for keep_guide in [true, false] {
        let temp = tempfile::tempdir()?;
        let service = isolated(&temp)?;
        let state = service.snapshot()?;
        let p = string(&state, "project");
        let chat = string(&state, "chat");
        let link = activate(&service, p)?;
        let text = "Caffè";
        let mut args = json!({"project":p, "chat":chat, "connection":link["id"],
            "text":text, "refs":[], "consent":true, "edenTools":true});
        service.store("draft", &args)?;
        let mut opts = state["settings"].clone();
        let preview = service.connector_action("connection.preview", &args)?;
        assert_eq!(preview["edenTools"], true);
        assert_eq!(preview["text"], jobs::eden_tools::link_prompt(text));
        args["digest"] = preview["digest"].clone();

        // Even a larger budget must be reviewed again, despite identical text.
        let budget = opts["budget"].as_u64().unwrap() + 1;
        opts["budget"] = json!(budget);
        service.store("options", &json!({"project":p, "value":opts}))?;
        assert!(service.send(&args).is_err());
        let guided = service.connector_action("connection.preview", &args)?;
        assert_eq!(guided["text"], preview["text"]);
        assert_ne!(guided["digest"], preview["digest"]);
        args["digest"] = guided["digest"].clone();
        let guided_cost = guided["reserve"].as_u64().unwrap();
        let plain_cost = reserve("Anthropic", text, &opts, 0)?;
        assert!(guided_cost > plain_cost);
        let cost = if keep_guide { guided_cost } else { plain_cost };
        service.conn()?.execute(
            "INSERT INTO messages(id,chat,role,text,status,created,meta)
             VALUES(?,?,'assistant','old','done',0,?)",
            params![
                new_id(),
                chat,
                json!({"budgetTokens":budget-cost, "total":1}).to_string()
            ],
        )?;
        if !keep_guide {
            // The original request still fits. Do not silently downgrade an
            // already approved request or clear its draft during validation.
            assert!(service.send(&args).is_err());
            let after = service.snapshot()?;
            assert_eq!(after["chats"][0]["draft"], text);
            assert_eq!(after["messages"].as_array().unwrap().len(), 1);
            assert_eq!(after["jobs"], json!([]));
        }
        let approved = service.connector_action("connection.preview", &args)?;
        assert_eq!(approved["reserve"], cost);
        assert_eq!(approved["edenTools"], keep_guide);
        assert_eq!(approved["digest"] == guided["digest"], keep_guide);
        args["digest"] = approved["digest"].clone();
        service.send(&args)?;
        let queued = service.snapshot()?;
        let spec = &queued["jobs"][0]["spec"];
        assert_eq!(spec["edenTools"] == true, keep_guide);
        let replay = if spec["edenTools"] == true {
            jobs::eden_tools::link_prompt(text)
        } else {
            text.to_owned()
        };
        assert_eq!(approved["text"], replay);
        assert_eq!(approved["bytes"], replay.len());
        assert_eq!(spec["digest"], digest(&replay, &spec["settings"]));
        assert_eq!(spec["digest"], approved["digest"]);
    }
    Ok(())
}

#[test]
fn tool_guide_respects_the_service_context_and_original_errors() -> Result<()> {
    let db = rusqlite::Connection::open_in_memory()?;
    db.execute_batch("CREATE TABLE messages(chat TEXT, role TEXT, meta TEXT);")?;
    let mut link = json!({"engine":"Basalt","managed":true,"residentContext":581});
    let mut opts = json!({"context":4096,"limit":512,"budget":4096,"temperature":0.0});
    let mut text = "Hello".to_owned();
    assert_eq!(
        chat_preflight(&db, "c", &link, &mut text, &opts, true)?,
        (false, 581)
    );
    assert_eq!(text, "Hello");
    link["residentContext"] = json!(580);
    assert!(chat_preflight(&db, "c", &link, &mut text, &opts, true).is_err());
    link["residentContext"] = json!(4096);
    opts["budget"] = json!(580);
    assert!(chat_preflight(&db, "c", &link, &mut text, &opts, true).is_err());
    opts["budget"] = json!(4096);
    let mut long = "x".repeat(3520);
    assert_eq!(
        chat_preflight(&db, "c", &link, &mut long, &opts, true)?,
        (false, 4096)
    );
    assert_eq!(long.len(), 3520);
    assert_eq!(
        chat_preflight(&db, "c", &link, &mut text, &opts, false)?,
        (false, 581)
    );
    assert_eq!(text, "Hello");
    Ok(())
}

#[test]
fn preflight_counts_references_and_openai_minimum() {
    let cfg = json!({"context":4096,"limit":512,"budget":4096});
    let body = reference_prompt("request", &[json!({"name":"note","text":"a".repeat(3520)})]);
    assert!(checks::reserve("Anthropic", &body, &cfg, 0).is_err());
    assert_eq!(checks::reserve("Anthropic", "a", &cfg, 3519).unwrap(), 577);
    assert!(checks::reserve("Anthropic", "a", &cfg, 3520).is_err());
    let small = json!({"context":4096,"limit":15,"budget":4096});
    assert!(checks::reserve("OpenAI", "a", &small, 0).is_err());
    assert!(checks::reserve("Anthropic", "a", &small, 0).is_ok());
}

#[test]
fn reselection_is_idempotent_and_disconnect_releases_only_this_queue() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let service = isolated(&temp)?;
    let state = service.snapshot()?;
    let p = string(&state, "project");
    let other = state["projects"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| string(x, "id"))
        .find(|&v| v != p)
        .unwrap();
    let link = activate(&service, p)?;
    let other_link = activate(&service, other)?;
    let mut args = json!({"project":p,"chat":state["chat"],"connection":link["id"],
        "text":"example","refs":[],"consent":true});
    let preview = service.connector_action("connection.preview", &args)?;
    args["digest"] = preview["digest"].clone();
    let queued = service.send(&args)?;
    let mut pick = json!({"project":p,"id":link["id"],"model":link["model"],"consent":true});
    assert_eq!(
        service.connector_action("connection.use", &pick)?["id"],
        link["id"]
    );
    pick["model"] = json!("claude-example-b");
    assert!(service.connector_action("connection.use", &pick).is_err());
    let unrelated = {
        let db = service.conn()?;
        assert!(service.require_idle_connection(&db, p).is_err());
        jobs::queue(
            &db,
            p,
            None,
            "agent",
            "Synthetic",
            &json!({}),
            "queued",
            1,
            None,
        )?
    };
    assert!(
        service
            .connector_action("connection.disable", &json!({"project":p,"id":new_id()}))
            .is_err()
    );
    assert_eq!(service.connection_info(p)["id"], link["id"]);
    service.connector_action("connection.disable", &json!({"project":p,"id":link["id"]}))?;
    assert!(service.connection_info(p).is_null());
    assert_eq!(service.connection_info(other)["id"], other_link["id"]);
    {
        let db = service.conn()?;
        assert!(db.has_row(
            "SELECT 1 FROM jobs WHERE id=? AND status='cancelled'",
            [string(&queued, "id")]
        )?);
        assert!(db.has_row(
            "SELECT 1 FROM messages WHERE id=? AND status='cancelled'",
            [string(&queued, "message")]
        )?);
        assert!(db.has_row(
            "SELECT 1 FROM jobs WHERE id=? AND status='queued'",
            [&unrelated]
        )?);
    }
    let fresh = activate(&service, p)?;
    assert!(service.send(&args).is_err());
    pick["id"] = fresh["id"].clone();
    let switched = service.connector_action("connection.use", &pick)?;
    assert_ne!(switched["id"], fresh["id"]);
    assert_eq!(switched["model"], "claude-example-b");
    Ok(())
}

#[test]
fn offline_revokes_pending_and_active_sessions_without_interrupting_a_local_job() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let service = isolated(&temp)?;
    let state = service.snapshot()?;
    let p = string(&state, "project");
    let other = state["projects"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| string(x, "id"))
        .find(|&v| v != p)
        .unwrap();
    let link = activate(&service, p)?;
    let other_link = activate(&service, other)?;
    let (active, waiting, local) = {
        let db = service.conn()?;
        let running = jobs::queue(
            &db,
            p,
            None,
            "arena",
            "A",
            &json!({"connection":link["id"]}),
            "running",
            5,
            None,
        )?;
        let waiting = jobs::queue(
            &db,
            other,
            None,
            "arena",
            "B",
            &json!({"connection":other_link["id"]}),
            "queued",
            5,
            None,
        )?;
        let local = jobs::queue(
            &db,
            p,
            None,
            "agent",
            "Local",
            &json!({}),
            "queued",
            1,
            None,
        )?;
        (
            jobs::Active {
                id: running,
                project: p.into(),
                flag: Arc::new(AtomicU8::new(0)),
            },
            waiting,
            local,
        )
    };
    *service.active.lock().unwrap() = Some(active.clone());
    // Exercise the same revocation as Solo locale, without touching unrelated
    // optional services or system settings.
    service.offline.store(true, SeqCst);
    {
        let db = service.conn()?;
        service.revoke_connections(&db, None)?;
    }
    assert_eq!(active.flag.load(SeqCst), 2);
    assert!(service.connections.lock().unwrap().is_empty());
    let db = service.conn()?;
    assert!(db.has_row(
        "SELECT 1 FROM jobs WHERE id=? AND status='cancelled'",
        [&waiting]
    )?);
    assert!(db.has_row(
        "SELECT 1 FROM jobs WHERE id=? AND status='queued'",
        [&local]
    )?);
    Ok(())
}

#[test]
fn refusal_content_cannot_become_a_successful_tool_reply() -> Result<()> {
    let mut info = catalog();
    info.engine = "OpenAI".into();
    let text = "EDEN:noca_start";
    for (kind, marker, expected) in [
        ("response.refusal.delta", false, "other"),
        ("response.output_text.delta", true, "other"),
        ("response.output_text.delta", false, "stop"),
    ] {
        let mut stream = Stream {
            accepted_cloud: true,
            provider: info.engine.clone(),
            ..Default::default()
        };
        let output = if marker {
            json!([{"type":"message","content":[{"type":"refusal","refusal":text}]}])
        } else {
            json!([])
        };
        let started = Instant::now();
        for event in [
            json!({"type":kind,"delta":text}),
            json!({"type":"response.completed","response":{"status":"completed","output":output,
                "usage":{"input_tokens":8,"output_tokens":5,"total_tokens":13}}}),
        ] {
            stream.accept(&event.to_string(), started, &mut |_, _| Ok(()))?;
        }
        assert!(stream.finished);
        assert_eq!(stream.text, text);
        let metrics = stream.metrics(&info, 10, 90, 4096, true);
        assert_eq!(metrics["finish"], expected);
        assert_eq!(metrics["budgetTokens"], 13);
    }
    Ok(())
}

#[test]
fn a_stop_trailer_cannot_repair_an_ambiguous_stream() -> Result<()> {
    let mut info = catalog();
    info.port = 30202;
    info.engine = "Basalt".into();
    for (first, later, refusal, expected) in [
        ("length", "", false, "other"),
        ("content_filter", "", false, "other"),
        ("stop", "start", false, "other"),
        ("stop", "", true, "other"),
        ("stop", "", false, "stop"),
    ] {
        let mut stream = Stream::default();
        let started = Instant::now();
        let text = if later.is_empty() {
            "EDEN:noca_start"
        } else {
            "EDEN:noca_"
        };
        let mut delta = json!({"content":text});
        if refusal {
            delta["refusal"] = json!("refused");
        }
        for event in [
            json!({"choices":[{"delta":delta,"finish_reason":first}]}),
            json!({"choices":[{"delta":{"content":later},"finish_reason":"stop"}],
                "usage":{"prompt_tokens":8,"completion_tokens":5,"total_tokens":13}}),
        ] {
            stream.accept(&event.to_string(), started, &mut |_, _| Ok(()))?;
        }
        stream.accept("[DONE]", started, &mut |_, _| Ok(()))?;
        assert_eq!(stream.text, "EDEN:noca_start");
        let metrics = stream.metrics(&info, 10, 90, 4096, true);
        assert_eq!(metrics["finish"], expected);
        assert_eq!(metrics["budgetTokens"], 13);
    }
    Ok(())
}

#[test]
fn interrupted_usage_is_not_a_final_total_and_is_budgeted_once() -> Result<()> {
    let info = catalog();
    let began = Instant::now();
    let mut stream = Stream::default();
    for event in [
        json!({"type":"message_start","message":{"usage":{"input_tokens":5,"output_tokens":0,
            "cache_read_input_tokens":3, "cache_creation_input_tokens":2}}}),
        json!({"type":"content_block_delta","delta":{"type":"text_delta","text":"partial"}}),
    ] {
        stream.accept(&event.to_string(), began, &mut |_, _| Ok(()))?;
    }
    let error = stream
        .accept(
            r#"{"type":"error","error":{"message":"private response body"}}"#,
            began,
            &mut |_, _| Ok(()),
        )
        .unwrap_err();
    let failed: Result<Value> = Err(usage::interrupted(
        error,
        stream.metrics(&info, 10, 90, 4096, false),
    ));
    let partial = interrupted_metrics(&failed).unwrap();
    assert_eq!(partial["prompt"], 5);
    assert_eq!(partial["cacheRead"], 3);
    assert_eq!(partial["cacheWrite"], 2);
    assert!(partial["total"].is_null() && partial["output"].is_null());
    assert_eq!(partial["budgetTokens"], 90);
    assert!(partial["estimated"] == true && partial["partialUsage"] == true);
    assert!(!partial.to_string().contains("private response body"));
    assert!(
        !failed
            .unwrap_err()
            .to_string()
            .contains("private response body")
    );

    let mut success = Stream::default();
    for event in [
        json!({"type":"message_start","message":{"usage":{"input_tokens":5,
            "cache_read_input_tokens":3,"cache_creation_input_tokens":2}}}),
        json!({"type":"content_block_delta","delta":{"type":"text_delta","text":"answer"}}),
        json!({"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":2}}),
        json!({"type":"message_stop"}),
    ] {
        success.accept(&event.to_string(), began, &mut |_, _| Ok(()))?;
    }
    let done = success.metrics(&info, 20, 90, 4096, true);
    assert_eq!(done["total"], 12);
    assert_eq!(done["budgetTokens"], 12);
    assert!(done["estimated"] == false && done["partialUsage"] == false);
    assert_eq!(
        interrupted_metrics(&Ok(json!({"metrics":done}))).unwrap(),
        done
    );
    assert!(interrupted_metrics(&Err(anyhow::anyhow!("preflight"))).is_none());
    let db = rusqlite::Connection::open_in_memory()?;
    db.execute_batch("CREATE TABLE messages(chat TEXT,role TEXT,meta TEXT)")?;
    for meta in [partial, done, json!({"total":8,"estimated":true})] {
        db.execute(
            "INSERT INTO messages VALUES('x','assistant',?)",
            params![meta.to_string()],
        )?;
    }
    assert_eq!(chat_usage(&db, "x")?, (110, true));
    assert_eq!(chat_usage(&db, "other")?, (0, false));
    Ok(())
}

#[test]
fn arena_applies_service_minimum_to_preview_and_submit_before_creating_a_room() -> Result<()> {
    // The fixture shuts down its empty worker first. No connector is contacted.
    let temp = tempfile::tempdir()?;
    let service = isolated(&temp)?;
    let state = service.snapshot()?;
    let p = string(&state, "project");
    for (engine, name, minimum) in [
        ("OpenAI", "gpt-fixture", 16),
        ("Azure OpenAI", "fixture-deployment", 16),
        ("Anthropic", "claude-fixture", 1),
    ] {
        let mut info = catalog();
        info.engine = engine.to_owned();
        if engine == "Azure OpenAI" {
            info.resource = "fixture-test".to_owned();
        }
        let other = format!("{name}-other");
        info.active = true;
        info.model = name.to_owned();
        info.models = vec![name.to_owned(), other.clone()];
        let connection = info.id.clone();
        service
            .connections
            .lock()
            .unwrap()
            .insert(p.to_owned(), info);
        let mut plan = json!({
            "project":p, "prompt":"fixture", "limit":minimum, "refs":[],
            "entries":[
                {"source":"service", "connection":connection, "model":name, "temperature":0.2},
                {"source":"service", "connection":connection, "model":other, "temperature":0.8}
            ]
        });
        let preview = service.arena("arena.preview", &plan)?;
        assert_eq!(preview["requests"], 2);
        assert_eq!(preview["limit"], minimum);
        if minimum == 16 {
            plan["consent"] = json!(true);
            plan["digest"] = preview["digest"].clone();
            for rejected in [1, 15] {
                plan["limit"] = json!(rejected);
                for method in ["arena.preview", "arena.start"] {
                    // A stale digest alone would also reject the submission.
                    // Verify that the specific provider check ran before it.
                    let error = service.arena(method, &plan).unwrap_err();
                    assert_eq!(
                        error.to_string(),
                        "Per questa API imposta almeno 16 token di risposta"
                    );
                }
            }
        }
        let db = service.conn()?;
        assert!(!db.has_row("SELECT 1 FROM jobs WHERE kind='arena'", [])?);
        assert!(!db.has_row("SELECT 1 FROM objects WHERE kind='arena'", [])?);
        assert!(!db.has_row("SELECT 1 FROM events", [])?);
    }
    Ok(())
}
