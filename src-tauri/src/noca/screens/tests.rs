use super::*;

fn scope() -> Value {
    json!({"project":new_id(),"chat":new_id()})
}

impl Service {
    // Simulate only the private roster. No WSL, Docker, viewer or input.
    pub(crate) fn simulate_running_desktop(&self) -> Result<()> {
        self.noca
            .screens
            .roster(json!({"installed":true,"running":[2]}))?;
        Ok(())
    }
}

#[test]
fn desktop_work_survives_project_actions_and_never_prevents_stop() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let root = temp.path().join("Data");
    std::fs::create_dir(&root)?;
    {
        let db = crate::store::init(&root)?;
        let mut profile = setting(&db, "profile");
        profile["offline"] = true.into();
        profile["gpuMonitor"] = false.into();
        crate::util::set(&db, "profile", &profile)?;
    }
    let app = Service::open(root, temp.path().join("unused"), true, Box::new(|_| {}))?;
    let result = (|| -> Result<()> {
        let initial = app.snapshot()?;
        let project = &initial["project"];
        let projects = initial["projects"].as_array().context("Missing projects")?;
        let active = projects
            .iter()
            .find(|p| p["id"] == *project)
            .context("Active project")?;
        let space = &active["space"];
        let other = projects
            .iter()
            .find(|p| p["space"] != *space)
            .context("Other space")?;
        let select = json!({"project":other["id"]});
        let same = json!({"project":project});
        {
            // A start may have reached Linux without publishing its roster.
            let _pending = app.noca.screens.channel.lock().unwrap();
            let err = app.dispatch("project.select", &select).unwrap_err();
            assert_eq!(err.to_string(), BUSY);
            app.dispatch("project.select", &same)?;
        }
        app.simulate_running_desktop()?;
        app.dispatch("project.select", &same)?;
        app.dispatch("chat.new", &same)?;
        assert!(app.has_running_virtual_desktops());
        let before = app.snapshot()?;
        let inspect = |sid: &Value| -> Result<Value> {
            let info = app.dispatch("space.inspect", &json!({"space":sid}))?;
            Ok(json!({"space":sid,"digest":info["digest"],"confirmed":true}))
        };
        let remove = inspect(space)?;
        for (command, args) in [
            ("project.select", select.clone()),
            (
                "project.create",
                json!({"space":space,"name":"New project"}),
            ),
            ("space.create", json!({"name":"New space","icon":"folder"})),
            (
                "project.archive",
                json!({"project":project,"archived":true}),
            ),
            ("project.trash", json!({"project":project,"confirmed":true})),
            ("space.trash", remove.clone()),
        ] {
            let error = app.dispatch(command, &args).unwrap_err();
            assert_eq!(
                error.to_string(),
                "Termina prima il lavoro sui desktop Linux e fermali per continuare.",
                "{command}"
            );
            assert!(app.has_running_virtual_desktops());
        }
        let after = app.snapshot()?;
        for field in ["project", "chat", "spaces", "projects", "removedSpaces"] {
            assert_eq!(before[field], after[field], "{field}");
        }
        // Other projects and spaces can still be managed without switching.
        app.dispatch(
            "project.archive",
            &json!({"project":other["id"],"archived":true}),
        )?;
        app.dispatch(
            "project.trash",
            &json!({"project":other["id"],"confirmed":true}),
        )?;
        app.dispatch("project.restore", &select)?;
        let other_space = inspect(&other["space"])?;
        app.dispatch("space.trash", &other_space)?;
        app.dispatch("space.restore", &inspect(&other["space"])?)?;
        assert_eq!(app.snapshot()?["project"], *project);
        assert!(app.has_running_virtual_desktops());
        app.dispatch("global", &json!({"action":"pause"}))?;
        assert!(app.has_running_virtual_desktops());
        app.dispatch("global", &json!({"action":"stop"}))?;
        assert!(!app.has_running_virtual_desktops());
        app.dispatch("global", &json!({"action":"resume"}))?;
        app.dispatch("project.select", &select)?;
        assert_eq!(app.snapshot()?["project"], other["id"]);
        Ok(())
    })();
    app.close();
    app.wait_for_worker_exit(Duration::from_secs(3));
    drop(app);
    result?;
    temp.close()?;
    Ok(())
}

#[test]
fn desktop_api_is_closed_to_paths_commands_and_unsolicited_grants() {
    let mut args = scope();
    assert!(protocol::parse("status", &args).is_ok());
    assert!(protocol::parse("run", &args).is_err());
    assert!(protocol::parse("prepare", &args).is_err());
    args["consent"] = json!(true);
    for op in ["prepare", "stopAll"] {
        assert!(protocol::parse(op, &args).is_ok());
    }
    for op in ["open", "start", "stop"] {
        for n in 1..=8 {
            args["slot"] = json!(n);
            assert!(protocol::parse(op, &args).is_ok())
        }
        for n in [
            json!(0),
            json!(9),
            json!(-1),
            json!(1.5),
            json!("1"),
            json!(true),
            Value::Null,
        ] {
            args["slot"] = n;
            assert!(protocol::parse(op, &args).is_err())
        }
    }
    args["slot"] = json!(1);
    args["command"] = json!("echo test");
    assert!(protocol::parse("start", &args).is_err());
    args.as_object_mut().unwrap().remove("command");
    args["consent"] = json!(false);
    assert!(protocol::parse("open", &args).is_err());
    args["consent"] = json!(true);
    args["chat"] = json!("../bad");
    assert!(protocol::parse("open", &args).is_err());
}

#[test]
fn bounded_events_cannot_address_another_desktop_or_send_modifiers() {
    for valid in [
        json!({"type":"click","button":3,"x":1023,"y":0}),
        json!({"type":"drag","x":0,"y":0,"toX":1023,"toY":639}),
        json!({"type":"scroll","x":0,"y":639,"direction":-1}),
        json!({"type":"key","key":"F11"}),
        json!({"type":"text","text":"È una prova 😀"}),
    ] {
        assert!(protocol::input(&valid).is_ok())
    }
    for invalid in [
        json!({"type":"click","button":2,"x":0,"y":0}),
        json!({"type":"drag","x":0,"y":0,"toX":1024,"toY":639}),
        json!({"type":"scroll","x":0,"y":640,"direction":-1}),
        json!({"type":"scroll","x":1,"y":1,"direction":0}),
        json!({"type":"key","key":"ctrl+alt+Delete"}),
        json!({"type":"key","key":"F11","slot":2}),
        json!({"type":"text","text":"first\nsecond"}),
        json!({"type":"text","text":"a".repeat(129)}),
        json!({"type":"text","text":""}),
        json!({"type":"paste","file":"a"}),
    ] {
        assert!(protocol::input(&invalid).is_err())
    }
}

#[test]
fn input_requires_one_recent_large_frame_and_the_same_chat() -> Result<()> {
    let desk = Desk::default();
    let mut a = scope();
    let (p, ch) = (
        string(&a, "project").to_owned(),
        string(&a, "chat").to_owned(),
    );
    assert!(desk.allow(1, &p, &ch, 0).is_err());
    desk.roster(json!({"installed":true,"running":[1,2]}))?;
    a["ticket"] = desk.allow(1, &p, &ch, 0)?["ticket"].clone();
    assert!(desk.grant(&a, true, None).is_err());
    desk.grant(&a, false, Some(true))?;
    assert!(desk.grant(&a, true, None).is_err());
    desk.grant(&a, false, Some(false))?;
    assert!(desk.grant(&a, true, None).is_err());
    a["control"] = desk.arm(&a)?["control"].clone();
    assert_eq!(desk.grant(&a, true, None)?, 1);
    let old = a.clone();
    desk.disarm(&a);
    assert!(desk.grant(&old, true, None).is_err());
    a["control"] = desk.arm(&a)?["control"].clone();
    desk.disarm(&old);
    assert_eq!(desk.grant(&a, true, None)?, 1);
    assert!(desk.grant(&old, true, None).is_err());
    let mut switched = a.clone();
    switched["chat"] = json!(new_id());
    assert!(desk.grant(&switched, false, None).is_err());
    desk.allow(2, &p, &ch, 0)?;
    assert!(desk.grant(&a, true, None).is_err());
    desk.roster(json!({"installed":true,"running":[2]}))?;
    assert!(desk.grant(&a, false, None).is_err());
    a["ticket"] = desk.allow(2, &p, &ch, 0)?["ticket"].clone();
    desk.revoke_views();
    assert!(desk.grant(&a, false, None).is_err());
    assert!(desk.allow(2, &p, &ch, 0).is_err());
    assert_eq!(desk.status.lock().unwrap().running, vec![2]);
    a["ticket"] = desk.allow(2, &p, &ch, 1)?["ticket"].clone();
    desk.shutdown();
    assert!(desk.grant(&a, false, None).is_err());
    Ok(())
}

#[test]
fn roster_and_guest_replies_are_validated_before_display() {
    let mut data = vec![
        255, 216, 255, 192, 0, 17, 8, 2, 128, 4, 0, 3, 1, 17, 0, 2, 17, 1, 3, 17, 1, 255, 218, 0,
        12, 3, 1, 0, 2, 17, 3, 17, 0, 63, 0, 0, 255, 217,
    ];
    assert!(baseline(&data, false));
    assert!(!baseline(&data, true));
    for size in 0..data.len() {
        assert!(!baseline(&data[..size], false));
    }
    data[7] = 255;
    assert!(!baseline(&data, false));
    for value in [
        json!({"installed":false,"running":[1]}),
        json!({"installed":true,"running":[1,1]}),
        json!({"installed":true,"running":[9]}),
        json!({"installed":true,"running":[],"file":"a"}),
    ] {
        assert!(Roster::parse(value).is_err())
    }
    assert!(jpeg(&json!({"jpeg":"data:image/svg+xml;base64,a"}), false).is_err());
    assert!(jpeg(&json!({"jpeg":"no","path":"example"}), false).is_err());
}

#[test]
fn passive_status_does_not_create_linux_or_an_installation() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let app = Service::open(
        tmp.path().join("Data"),
        tmp.path().join("unused"),
        true,
        Box::new(|_| {}),
    )?;
    let current = app.snapshot()?;
    let args = json!({"project":current["project"],"chat":current["chat"]});
    assert_eq!(
        app.dispatch("noca.screens.status", &args)?,
        Roster::default().view(false, false)
    );
    let mut wrong = args.clone();
    wrong["chat"] = json!(new_id());
    assert!(app.dispatch("noca.screens.status", &wrong).is_err());
    let mut consent = args.clone();
    consent["consent"] = json!(true);
    assert!(app.dispatch("noca.screens.prepare", &consent).is_err());
    assert!(!tmp.path().join("NOCA").exists());
    app.close();
    Ok(())
}

#[test]
#[ignore = "Requires explicit consent, isolated EDEN WSL marker, approved Docker download and idle machine"]
fn virtual_desktops_live() -> Result<()> {
    use std::{env, fs, path::PathBuf};
    let variable = |key: &str| {
        env::var_os(key)
            .map(PathBuf::from)
            .context("Explicit test opt-in required")
    };
    ensure!(
        env::var("EDEN_TEST_DESKTOPS").as_deref() == Ok("1"),
        "Opt-in missing"
    );
    let base = variable("EDEN_NOCA_TEST_PARENT")?;
    let marker = fs::read_to_string(variable("EDEN_NOCA_TEST_MARKER")?)?;
    ensure!(
        safe_id(&marker) && fs::read_to_string(base.join("NOCA/instance.id"))? == marker,
        "Wrong test instance"
    );
    let temp = tempfile::Builder::new()
        .prefix("test-desktops-")
        .tempdir_in(&base)?;
    let app = Service::open(
        temp.path().to_path_buf(),
        temp.path().join("unused"),
        false,
        Box::new(|_| {}),
    )?;
    let test = || -> Result<()> {
        let live = app.noca_action("noca.status", &Value::Null)?;
        ensure!(
            live["registered"] == true
                && live["session"] == false
                && live["record"]["gateway"].is_number(),
            "Missing fixture"
        );
        let s = app.snapshot()?;
        let call = |op: &str, mut fields: Value| -> Result<Value> {
            fields["project"] = s["project"].clone();
            fields["chat"] = s["chat"].clone();
            app.dispatch(&format!("noca.screens.{op}"), &fields)
                .with_context(|| format!("Desktop operation {op}"))
        };
        let empty = call("status", json!({}))?;
        ensure!(empty["available"] == false, "Unexpected session");
        eprintln!("Verified owned WSL fixture and passive status. Starting dedicated gateway.");
        app.noca_action("noca.start", &json!({"consent":true}))
            .context("Start EDEN gateway")?;
        let before = call("status", json!({}))?;
        ensure!(
            before["available"] == true && before["running"] == json!([]),
            "Expected empty roster"
        );
        eprintln!(
            "Dedicated gateway and private socket available. Building or verifying desktop image."
        );
        let req = |slot: u8| json!({"slot":slot,"consent":true});
        let installed = call("prepare", json!({"consent":true}))?;
        ensure!(installed["installed"] == true, "Missing desktop image");
        ensure!(
            call("prepare", json!({"consent":true}))? == installed,
            "Unexpected reinstall"
        );
        let mut images = std::collections::BTreeSet::new();
        let mut first = Value::Null;
        for slot in 1..=8u8 {
            let view = call("start", req(slot))?;
            ensure!(view["running"] == json!((1..=slot).collect::<Vec<_>>()));
            let token = call("open", req(slot))?["ticket"].clone();
            if slot == 1 {
                first = token.clone()
            }
            let preview = call("frame", json!({"ticket":token,"small":true}))?;
            jpeg(&preview, true)?;
            ensure!(call("arm", json!({"ticket":token,"consent":true})).is_err());
            ensure!(
                images.insert(string(&preview, "jpeg").to_owned()),
                "Duplicate preview"
            );
            ensure!(
                call(
                    "input",
                    json!({"ticket":token,"event":{"type":"key","key":"Home"}})
                )
                .is_err(),
                "Small view accepted input"
            );
            call("close", json!({"ticket":token}))?;
            ensure!(call("frame", json!({"ticket":token,"small":true})).is_err());
            eprintln!("Desktop {slot}: real preview, read-only view and revocation verified");
        }
        let ticket = call("open", req(1))?["ticket"].clone();
        ensure!(ticket != first);
        let full = || call("frame", json!({"ticket":ticket,"small":false}));
        // The large, fresh view and control are separate permissions.
        let wait = || std::thread::sleep(Duration::from_millis(650));
        let before = full()?;
        let control = call("arm", json!({"ticket":ticket,"consent":true}))?["control"].clone();
        let event = |event: Value| {
            call(
                "input",
                json!({"ticket":ticket,"control":control,"event":event}),
            )
        };
        event(json!({"type":"click","button":1,"x":200,"y":375}))?;
        wait();
        let editor = full()?;
        ensure!(before != editor, "Click did not change the virtual desktop");
        event(json!({"type":"text","text":"EDEN Carbon 059"}))?;
        event(json!({"type":"key","key":"Enter"}))?;
        event(json!({"type":"text","text":"Synthetic Linux input"}))?;
        wait();
        let typed = full()?;
        ensure!(
            typed != editor,
            "Expected key input to change the virtual editor"
        );
        if let Ok(folder) = variable("EDEN_DESKTOP_TEST_OUTPUT") {
            use std::io::Write;
            ensure!(
                folder.is_dir() && folder.read_dir()?.next().is_none(),
                "Expected empty fixture folder"
            );
            for (file, value) in [("desktop.jpg", before), ("editor.jpg", typed)] {
                fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(folder.join(file))?
                    .write_all(&STANDARD.decode(string(&value, "jpeg"))?)?;
            }
        }
        event(json!({"type":"scroll","x":160,"y":200,"direction":-1}))?;
        event(json!({"type":"drag","x":160,"y":202,"toX":181,"toY":202}))?;
        call("disarm", json!({"ticket":ticket,"control":control}))?;
        ensure!(event(json!({"type":"key","key":"Home"})).is_err());
        ensure!(app.has_running_virtual_desktops());
        app.job_action("global", &json!({"action":"pause"}))?;
        ensure!(full().is_err() && call("status", json!({})).is_err());
        ensure!(app.has_running_virtual_desktops());
        app.job_action("global", &json!({"action":"resume"}))?;
        ensure!(full().is_err(), "Resuming revived a viewing permission");
        ensure!(call("status", json!({}))?["running"] == json!([1, 2, 3, 4, 5, 6, 7, 8]));
        let fresh = call("open", req(1))?["ticket"].clone();
        ensure!(fresh != ticket);
        jpeg(
            &call("frame", json!({"ticket":fresh,"small":false}))?,
            false,
        )?;
        call("close", json!({"ticket":fresh}))?;
        eprintln!("Pause kept all eight guests and invalidated the previous view");
        ensure!(call("stop", req(1))?["running"] == json!([2, 3, 4, 5, 6, 7, 8]));
        ensure!(full().is_err() && event(json!({"type":"key","key":"Home"})).is_err());
        let final_state = call("stopAll", json!({"consent":true}))?;
        ensure!(final_state["running"] == json!([]));
        ensure!(!app.has_running_virtual_desktops());
        eprintln!("Real guest mouse, text, key, scroll, drag, single stop and stop-all verified");
        Ok(())
    };
    let outcome = test();
    let stop = app.noca_action("noca.stop", &json!({"consent":true}));
    app.close();
    app.wait_for_worker_exit(Duration::from_secs(3));
    outcome?;
    ensure!(stop?["forced"] == false, "Stop was unconfirmed");
    Ok(())
}
