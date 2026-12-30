use super::*;

fn preferences() -> Value {
    json!({"id":"a".repeat(64),"parallel":6,"context":32768,"reasoning":"high"})
}

#[test]
fn startup_meter_follows_a_pending_launch_and_clears_on_stop() -> Result<()> {
    let (_temp, app) = crate::voice::isolated_voice_fixture()?;
    let meter =
        || -> Result<Value> { Ok(app.dispatch("system", &json!({}))?["managedStartup"].take()) };
    assert!(meter()?.is_null());
    app.managed.test_pending_voice_start();
    let initial = meter()?;
    assert_eq!(initial["phase"], "runtime");
    assert!(initial["elapsedMs"].is_u64());
    assert_eq!(initial.as_object().unwrap().len(), 2);
    app.cancel_managed_start();
    assert!(meter()?.is_null());
    Ok(())
}

#[test]
fn failed_launch_keeps_only_the_requested_chat_plan_without_saving_or_starting_it() -> Result<()> {
    let (_dir, mut app) = crate::voice::isolated_voice_fixture()?;
    let base = app.root.join("Componenti");
    for path in [integrity::PYTHON, integrity::EXE] {
        let file = base.join(integrity::BASALT).join(path);
        std::fs::create_dir_all(file.parent().unwrap())?;
        std::fs::write(file, b"fixture")?;
    }
    std::fs::write(
        base.join(format!("{}.manifest.json", integrity::BASALT)),
        b"{}",
    )?;
    let project = setting(&*app.conn()?, "project")
        .as_str()
        .unwrap()
        .to_owned();
    let chat_key = format!("chat:{project}");
    let chat = setting(&*app.conn()?, &chat_key);
    let auto_key = format!("managedAuto:{project}");
    let mut previous = preferences();
    previous["id"] = json!(hash(b"first"));
    let mut request = json!({
        "id":hash(b"second"),"parallel":2,"context":16384,"reasoning":"medium",
        "project":project,"chat":chat,"consent":true
    });
    for label in ["first", "second"] {
        let data = label.as_bytes();
        let row = json!({
            "id":hash(data),"name":label,"repo":"test/fixture",
            "file":format!("{label}.basalt"),"bytes":data.len(),"revision":"e".repeat(40),
            "external":true,"container":"Basalt","origin":"hf","license":"test","blocked":""
        });
        std::fs::write(app.external_file(&row)?, data)?;
        app.transfer_update(&row, data.len() as u64, "done", "", 0.)?;
    }
    set(&*app.conn()?, "managedBasalt", &previous)?;
    set(&*app.conn()?, &auto_key, &previous)?;
    let initial = app.managed_view(&project)?;
    assert_eq!(initial["choices"].as_array().unwrap().len(), 2);
    assert_eq!(initial["selected"], previous["id"]);
    let remembered = initial["choices"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["id"] == previous["id"])
        .unwrap();
    assert_eq!(remembered["last"], previous);
    assert_eq!(initial["autoStart"], true);
    // A view that no longer owns the original command still needs to
    // re-read managedBusy once the native pending slot is gone.
    let (events, incoming) = std::sync::mpsc::channel();
    Arc::get_mut(&mut app).unwrap().emit_fn = Box::new(move |event| {
        let _ = events.send(event);
    });
    // Busy installation is a deterministic preflight failure. No runtime,
    // device, network or background process is needed for this test.
    {
        let _busy = app.installation.lane.lock().unwrap();
        let error = app.managed_action("managed.start", &request).unwrap_err();
        assert_eq!(error.to_string(), "Installazione in corso");
    }
    assert_eq!(incoming.try_recv().ok(), Some(json!({"kind":"refresh"})));
    let failed = app.managed_view(&project)?;
    assert_eq!(failed["state"], "error");
    assert_eq!(failed["selected"], request["id"]);
    assert_eq!(failed["name"], "second");
    for key in ["context", "parallel", "reasoning"] {
        assert_eq!(failed[key], request[key]);
    }
    assert_eq!(failed["autoStart"], true);
    assert_eq!(failed["autoStartDifferent"], true);
    assert!(!app.managed.busy());
    let other: String = app.conn()?.query_row(
        "SELECT id FROM chats WHERE project=? AND id<>?",
        rusqlite::params![project, chat.as_str().unwrap()],
        |r| r.get(0),
    )?;
    set(&*app.conn()?, &chat_key, &json!(other))?;
    let elsewhere = app.managed_view(&project)?;
    assert_eq!(elsewhere["selected"], previous["id"]);
    assert!(elsewhere["reason"].is_null());
    assert_eq!(elsewhere["state"], "idle");
    assert_eq!(elsewhere["autoStartDifferent"], false);
    set(&*app.conn()?, &chat_key, &chat)?;
    app.managed.inner.lock().unwrap().reason = Some(engine::RUNTIME_FAILED.into());
    app.managed.record_verification(None);
    let checked = app.managed_view(&project)?;
    assert_eq!(checked["state"], "idle");
    assert_eq!(checked["selected"], request["id"]);
    // A vanished choice must not turn a retry into a launch of the other package.
    request["id"] = json!("c".repeat(64));
    assert!(app.managed_action("managed.start", &request).is_err());
    let missing = app.managed_view(&project)?;
    assert_eq!(missing["selected"], request["id"]);
    assert!(missing["name"].is_null());
    assert!(!app.managed.busy());
    assert_eq!(setting(&*app.conn()?, "managedBasalt"), previous);
    assert_eq!(setting(&*app.conn()?, &auto_key), previous);
    app.stop_managed()?;
    assert_eq!(app.managed_view(&project)?["selected"], previous["id"]);
    Ok(())
}

#[test]
fn runtime_check_only_clears_an_idle_installation_error() {
    let manager = Workspace::default();
    manager.inner.lock().unwrap().reason = Some(engine::RUNTIME_FAILED.into());
    manager.record_verification(Some(RuntimeIssue::Cache([1; 32])));
    assert_eq!(manager.runtime_issue(), Some(RuntimeIssue::Cache([1; 32])));
    assert_eq!(
        manager.inner.lock().unwrap().reason.as_deref(),
        Some(engine::RUNTIME_FAILED)
    );
    manager.record_verification(None);
    assert!(manager.inner.lock().unwrap().reason.is_none());
    assert!(manager.runtime_issue().is_none());
    manager.inner.lock().unwrap().reason = Some(BUSY.into());
    manager.record_verification(None);
    assert_eq!(manager.inner.lock().unwrap().reason.as_deref(), Some(BUSY));
    manager.inner.lock().unwrap().reason = Some(engine::RUNTIME_FAILED.into());
    manager.test_pending_voice_start();
    manager.record_verification(None);
    assert_eq!(
        manager.inner.lock().unwrap().reason.as_deref(),
        Some(engine::RUNTIME_FAILED)
    );
}

#[test]
fn plans_are_bounded_and_include_all_sessions_and_the_device_reserve() -> Result<()> {
    let valid = preferences();
    let plan = Plan::read(&valid)?;
    assert_eq!(plan.save(), valid);
    let bytes = 18 * 1024 * 1024 * 1024;
    assert_eq!(plan.estimate(bytes), 18432 + 2048 + 2304 + RESERVE);
    for (field, val) in [
        ("context", json!(0)),
        ("context", json!(100001)),
        ("parallel", json!(0)),
        ("parallel", json!(65)),
        ("parallel", json!(1.5)),
        ("reasoning", json!("--debug")),
        ("id", json!("../bad")),
    ] {
        let mut bad = valid.clone();
        bad[field] = val;
        assert!(Plan::read(&bad).is_err());
    }
    Ok(())
}

#[test]
fn installed_runtimes_have_independent_pins_and_cannot_be_chosen_by_path() {
    let root = tempfile::tempdir().unwrap();
    let p = root.path();
    assert!(!integrity::present(p));
    assert_ne!(
        integrity::family_hash(integrity::BASALT).unwrap(),
        integrity::family_hash("OmniVision-2").unwrap()
    );
    assert!(verified_tool(p, "../untrusted", "python.exe").is_err());
    assert!(verified_tool(p, "OmniVision-2", "../../windows.exe").is_err());
    assert!(std::fs::read_dir(p).unwrap().next().is_none());
    let base = p.join("Componenti");
    std::fs::create_dir_all(base.join("OmniVision-2")).unwrap();
    std::fs::write(base.join("OmniVision-2.manifest.json"), b"{}").unwrap();
    assert!(verified_tool(p, "OmniVision-2", "detect.py").is_err());
}

#[test]
fn errors_do_not_echo_internal_paths_or_bearer_values() {
    for raw in [
        r"failed on C:\data\model",
        "Bearer sensitive",
        "/profile/model",
        "private error without a path",
        "Temperatura della GPU troppo alta (untrusted suffix)",
    ] {
        assert_ne!(safe_reason(&anyhow::anyhow!("{raw}")), raw);
    }
    for raw in [
        BUSY,
        STOPPED,
        "Temperatura della GPU troppo alta",
        "Avvio annullato",
    ] {
        assert_eq!(safe_reason(&anyhow::anyhow!("{raw}")), raw);
    }
}
