use super::*;
mod upgrade_040;
use std::time::{Duration, Instant};
fn engine() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("resources")
        .join("engine")
}
#[test]
#[ignore = "Requires an explicitly supplied local GGUF. GPU package checks are opt-in."]
fn compare_local_devices() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = open(&dir);
    let st = app.snapshot()?;
    let project = &st["project"];
    let model = app.import_model(&PathBuf::from(std::env::var("EDEN_TEST_MODEL")?))?;
    app.dispatch("model.use", &json!({"project":project,"id":model["id"]}))?;
    let cuda = std::env::var_os("EDEN_TEST_CUDA");
    if let Some(ref folder) = cuda {
        let packages = devices::cuda_catalog();
        let paths = packages
            .as_array()
            .unwrap()
            .iter()
            .map(|r| PathBuf::from(folder).join(string(r, "file")))
            .collect::<Vec<_>>();
        app.cuda_install(&paths)?;
    }
    let devices = app.devices()?;
    let all = devices["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| string(x, "id"))
        .collect::<Vec<_>>();
    println!("Available compute paths {all:?}");
    let v = json!({"project":project,"devices":all,"consent":true});
    assert!(
        app.dispatch("benchmark.start", &json!({"project":project,"devices":all}))
            .is_err()
    );
    let j = app.dispatch("benchmark.start", &v)?;
    wait_for(|| {
        app.snapshot().unwrap()["jobs"]
            .as_array()
            .unwrap()
            .iter()
            .any(|a| a["id"] == j["id"] && matches!(string(a, "status"), "done" | "error"))
    });
    let out = app.snapshot()?;
    let row = &out["jobs"][0];
    println!(
        "Benchmark status {} {}",
        row["status"], row["result"]["error"]
    );
    assert_eq!(row["status"], "done");
    let result = &row["result"]["benchmark"];
    for stat in result["rows"].as_array().unwrap() {
        println!(
            "{} · load {} ms · median TTFT {} ms · median decode {} t/s · median elapsed {} ms · status {}",
            stat["id"], stat["coldMs"], stat["ttft"], stat["tps"], stat["elapsed"], stat["error"]
        );
    }
    if let Ok(file) = std::env::var("EDEN_TEST_RESULT") {
        fs::write(file, serde_json::to_string_pretty(result)?)?;
    }
    if cuda.is_some() {
        assert!(all.iter().any(|x| x.starts_with("CUDA")));
        assert!(all.iter().any(|x| x.starts_with("Vulkan")));
    }
    assert!(
        result["rows"]
            .as_array()
            .unwrap()
            .iter()
            .all(|d| d["error"].is_null())
    );
    if all.len() >= 2 {
        let best = result["best"].as_str().unwrap();
        assert_eq!(app.resolved_backend(&out["settings"]), best);
        println!("Best measured {best}");
    }
    drop_service(app);
    Ok(())
}
fn open(d: &tempfile::TempDir) -> Arc<Service> {
    Service::open(
        d.path().join("Dati à è Ω"),
        engine(),
        true,
        Box::new(|_| {}),
    )
    .unwrap()
}
fn wait_for(mut condition: impl FnMut() -> bool) {
    let t = Instant::now();
    loop {
        if condition() {
            return;
        }
        assert!(t.elapsed() < Duration::from_secs(60), "timeout");
        std::thread::sleep(Duration::from_millis(40));
    }
}
fn drop_service(s: Arc<Service>) {
    let w = Arc::downgrade(&s);
    s.close();
    drop(s);
    wait_for(|| w.strong_count() == 0);
}
#[test]
fn accent_is_optional_validated_and_scoped_across_restarts() -> Result<()> {
    let d = tempfile::tempdir()?;
    let s = open(&d);
    let mut profile = s.snapshot()?["profile"].clone();
    let original = profile.clone();
    assert!(profile.get("accent").is_none());
    s.dispatch("profile", &json!({"value":profile}))?;
    for accent in ["default", "amethyst", "ocean", "amber", "leaf", "rose"] {
        profile["accent"] = json!(accent);
        s.dispatch("profile", &json!({"value":profile}))?;
        assert_eq!(s.snapshot()?["profile"], profile);
    }
    for bad in [
        Value::Null,
        json!(false),
        json!(1),
        json!([]),
        json!({}),
        json!("red"),
        json!("#ffaabb"),
    ] {
        let mut candidate = profile.clone();
        candidate["accent"] = bad;
        assert!(s.dispatch("profile", &json!({"value":candidate})).is_err());
        assert_eq!(s.snapshot()?["profile"], profile);
    }
    drop_service(s);
    let other = tempfile::tempdir()?;
    let s = open(&other);
    assert!(s.snapshot()?["profile"].get("accent").is_none());
    drop_service(s);
    let s = open(&d);
    assert_eq!(s.snapshot()?["profile"], profile);
    s.dispatch("profile", &json!({"value":original}))?;
    assert_eq!(s.snapshot()?["profile"], original);
    drop_service(s);
    Ok(())
}
#[test]
fn home_wave_pause_is_local_to_the_profile_and_validated_on_save() -> Result<()> {
    let d = tempfile::tempdir()?;
    let s = open(&d);
    let mut profile = s.snapshot()?["profile"].clone();
    assert!(profile.get("wavePaused").is_none());
    profile["motion"] = json!(true);
    profile["wavePaused"] = json!(true);
    s.dispatch("profile", &json!({"value":profile}))?;
    drop_service(s);
    let s = open(&d);
    assert_eq!(s.snapshot()?["profile"], profile);
    for bad in [Value::Null, json!(1), json!("false"), json!([])] {
        let mut next = profile.clone();
        next["wavePaused"] = bad;
        assert!(s.dispatch("profile", &json!({"value":next})).is_err());
        assert_eq!(s.snapshot()?["profile"], profile);
    }
    profile["wavePaused"] = json!(false);
    s.dispatch("profile", &json!({"value":profile}))?;
    assert_eq!(s.snapshot()?["profile"], profile);
    drop_service(s);
    let other = tempfile::tempdir()?;
    let s = open(&other);
    assert!(s.snapshot()?["profile"].get("wavePaused").is_none());
    drop_service(s);
    Ok(())
}
#[test]
fn disable_periodic_gpu_readings_across_restarts() -> Result<()> {
    let d = tempfile::tempdir()?;
    let s = open(&d);
    let mut profile = s.snapshot()?["profile"].clone();
    assert!(s.gpu_monitor.load(SeqCst));
    profile["gpuMonitor"] = json!("false");
    assert!(s.dispatch("profile", &json!({"value":profile})).is_err());
    assert!(s.gpu_monitor.load(SeqCst));
    profile["gpuMonitor"] = json!(false);
    s.dispatch("profile", &json!({"value":profile}))?;
    fn check(s: &Arc<Service>) -> Result<()> {
        let status = s.dispatch("system", &json!({}))?;
        assert_eq!(status["gpuMonitor"], false);
        assert!(status["gpu"].is_null());
        assert_eq!(status["adapters"], json!([]));
        assert!(status["total"].as_u64().unwrap() > 0);
        assert!(s.hardware.get().is_none());
        Ok(())
    }
    check(&s)?;
    drop_service(s);
    let s = open(&d);
    check(&s)?;
    profile["gpuMonitor"] = json!(true);
    s.dispatch("profile", &json!({"value":profile}))?;
    assert!(s.gpu_monitor.load(SeqCst));
    assert!(s.hardware.get().is_none());
    drop_service(s);
    Ok(())
}
#[test]
fn startup_projects_and_drafts() -> Result<()> {
    let d = tempfile::tempdir()?;
    let app = open(&d);
    let st = app.snapshot()?;
    assert_eq!(st["spaces"].as_array().unwrap().len(), 7);
    assert!(st["models"].as_array().unwrap().is_empty());
    assert!(st["messages"].as_array().unwrap().is_empty());
    assert!(
        app.dispatch(
            "chat.send",
            &json!({"project":st["project"],"chat":st["chat"],"text":"test"})
        )
        .is_err()
    );
    let p = &st["project"];
    let ch = &st["chat"];
    app.store(
        "draft",
        &json!({"project":p,"chat":ch,"text":"Caffè e tè","refs":[]}),
    )?;
    let mut profile = st["profile"].clone();
    profile["name"] = json!("Clio");
    profile["id"] = json!("changed");
    app.store("profile", &json!({"value":profile}))?;
    assert!(Service::open(app.root.clone(), engine(), true, Box::new(|_| {})).is_err());
    drop_service(app);
    let b = open(&d);
    let saved = b.snapshot()?;
    assert_eq!(saved["profile"]["name"], "Clio");
    assert_eq!(saved["profile"]["id"], st["profile"]["id"]);
    assert_eq!(saved["chats"][0]["draft"], "Caffè e tè");
    assert_eq!(saved["chats"][0]["hasDraft"], true);
    assert_eq!(saved["project"], *p);
    drop_service(b);
    Ok(())
}
#[test]
fn older_active_assignments_stay_reachable_outside_recent_history() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = open(&dir);
    let initial = app.snapshot()?;
    let project = string(&initial, "project");
    let db = app.conn()?;
    db.execute(
        "WITH RECURSIVE items(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM items WHERE n<153)
         INSERT INTO jobs(id,project,kind,title,status,priority,created,modified,spec)
         SELECT 'item-'||n, ?, CASE n WHEN 1 THEN 'routine' ELSE 'agent' END, 'Task',
                CASE WHEN n IN (1,2,153) THEN 'paused' ELSE 'done' END,
                1, n, n, '{}' FROM items",
        [project],
    )?;
    drop(db);
    let current = app.snapshot()?;
    let jobs = current["jobs"].as_array().unwrap();
    assert_eq!(jobs.len(), 152);
    assert_eq!(jobs[0]["id"], "item-153");
    assert_eq!(jobs[149]["id"], "item-4");
    assert_eq!(jobs[150]["id"], "item-2");
    assert_eq!(jobs[151]["id"], "item-1");
    assert!(!jobs.iter().any(|job| job["id"] == "item-3"));
    drop_service(app);
    Ok(())
}

#[test]
fn inactive_chats_expose_only_the_draft_marker() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = open(&dir);
    let initial = app.snapshot()?;
    let project = &initial["project"];
    let first = &initial["chat"];
    app.store("chat.new", &json!({"project":project,"chat":first}))?;
    for (text, refs, expected) in [
        ("Appunti in corso", json!([]), true),
        ("", json!([{"id":"local","name":"Appunti.txt"}]), true),
        (" \t\r\n", json!([]), false),
        ("\u{00a0}\u{2009}\u{202f}\u{3000}\u{feff}", json!([]), false),
        ("\u{00a0}一\u{00a0}", json!([]), true),
        ("", json!([]), false),
    ] {
        app.store(
            "draft",
            &json!({"project":project,"chat":first,"text":text,"refs":refs}),
        )?;
        let current = app.snapshot()?;
        assert_ne!(current["chat"], *first);
        let row = current["chats"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["id"] == *first)
            .unwrap();
        assert_eq!(row["hasDraft"], expected);
        assert_eq!(row["draft"], "");
        assert_eq!(row["refs"], json!([]));
    }
    drop_service(app);
    Ok(())
}

#[test]
fn notes_are_scoped_versioned_and_searchable() -> Result<()> {
    let d = tempfile::tempdir()?;
    let app = open(&d);
    let st = app.snapshot()?;
    let a = &st["project"];
    let punctuation = app.save_note(
        &json!({"project":a,"title":"Q/A · Come si usa? Un esempio.","content":"Titolo naturale"}),
    )?;
    assert_eq!(punctuation["title"], "Q/A · Come si usa? Un esempio.");
    let b = st["projects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] != *a)
        .unwrap()["id"]
        .clone();
    let first =
        app.save_note(&json!({"project":a,"title":"Analisi","content":"girasole [[Studio]]"}))?;
    app.save_note(&json!({"project":b,"title":"Analisi","content":"snowfall"}))?;
    for (p, q, count) in [
        (a, "gira", 1),
        (a, "snowfall", 0),
        (&b, "girasole", 0),
        (&b, "snowfall", 1),
    ] {
        let r = app.library("search", &json!({"project":p,"q":q}))?;
        assert_eq!(r["notes"].as_array().unwrap().len(), count);
    }
    let n = &first["id"];
    let refs = json!([{"id":n,"type":"note"}]);
    assert!(
        app.library("references", &json!({"project":b,"refs":refs}))
            .is_err()
    );
    assert_eq!(
        app.library("references", &json!({"project":a,"refs":refs}))?[0]["text"],
        "girasole [[Studio]]"
    );
    assert_eq!(
        app.library("note.links", &json!({"project":a}))?[0]["target"],
        "Studio"
    );
    let edit = json!({"project":a,"id":n,"title":"Analisi","rev":1,"content":"nuovo"});
    assert_eq!(app.save_note(&edit)?["rev"], 2);
    assert!(app.save_note(&edit).is_err());
    assert_eq!(
        app.store("versions", &json!({"project":a,"id":n}))?[0]["data"]["content"],
        first["content"]
    );
    app.library(
        "note.toggle",
        &json!({"project":a,"id":n,"field":"excluded"}),
    )?;
    assert!(
        app.library("references", &json!({"project":a,"refs":refs}))
            .is_err()
    );
    let path = library::path(
        &app.root,
        &*app.conn()?,
        a.as_str().unwrap(),
        n.as_str().unwrap(),
        "note",
    )?;
    fs::write(&path, "testo esterno")?;
    assert!(
        app.save_note(&json!({"project":a,"id":n,"title":"Analisi","rev":2,"content":"errore"}))
            .is_err()
    );
    assert_eq!(fs::read_to_string(path)?, "testo esterno");
    assert!(
        app.store("chat.select", &json!({"project":b,"chat":st["chat"]}))
            .is_err()
    );
    drop_service(app);
    Ok(())
}
#[test]
fn rejects_broken_files_and_unapproved_transfers() -> Result<()> {
    let d = tempfile::tempdir()?;
    let app = open(&d);
    for bytes in [vec![0; 4096], b"GGUF".to_vec()] {
        let p = d.path().join("bad.gguf");
        fs::write(&p, &bytes)?;
        assert!(app.import_model(&p).is_err());
        assert_eq!(fs::read(p)?, bytes);
    }
    assert!(app.model_file("../outside").is_err());
    assert!(
        app.dispatch("download.start", &json!({"id":models::catalog()[0]["id"]}))
            .is_err()
    );
    assert!(
        app.dispatch("download.start", &json!({"id":"alien","consent":true}))
            .is_err()
    );
    assert!(
        app.dispatch("hub.search", &json!({"query":"test"}))
            .is_err()
    );
    // The RAM check must not initialize DXGI or NVML on the host.
    let mut profile = app.snapshot()?["profile"].clone();
    profile["gpuMonitor"] = json!(false);
    app.dispatch("profile", &json!({"value":profile}))?;
    assert!(!app.gpu_monitor.load(SeqCst));
    assert!(!app.system_status()?["total"].is_null());
    assert!(app.hardware.get().is_none());
    drop_service(app);
    Ok(())
}
#[test]
fn detects_wrong_runtime() {
    let t = tempfile::tempdir().unwrap();
    assert!(runtime::verify_engine(t.path()).is_err());
}
#[test]
#[ignore = "uses the user-authorized test GGUF only"]
fn local_stream_stop_and_restart() -> Result<()> {
    let d = tempfile::tempdir()?;
    let count = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let events = count.clone();
    let app = Service::open(
        d.path().join("Dati à è Ω"),
        engine(),
        true,
        Box::new(move |v| {
            if v["kind"] == "chunk" {
                events.fetch_add(1, SeqCst);
            }
        }),
    )?;
    let model = std::env::var("EDEN_TEST_MODEL").context("Choose an authorized GGUF fixture")?;
    let selected = app.inspect_import(PathBuf::from(&model))?;
    let m = app.dispatch(
        "model.import",
        &json!({"ticket":selected["ticket"],"consent":true}),
    )?;
    assert_eq!(m["id"], models::catalog()[0]["id"]);
    let st = app.snapshot()?;
    let p = &st["project"];
    let ch = &st["chat"];
    app.dispatch("model.use", &json!({"project":p,"id":m["id"]}))?;
    app.dispatch("engine.verify", &json!({}))?;
    let mut profile = st["profile"].clone();
    profile["offline"] = json!(true);
    app.store("profile", &json!({"value":profile}))?;
    assert!(
        app.dispatch("hub.search", &json!({"query":"test","consent":true}))
            .is_err()
    );
    let ask = json!({"project":p,"chat":ch,"text":"Spiega con parole semplici a cosa serve un dizionario.","refs":[]});
    app.send(&ask)?;
    assert!(app.send(&ask).is_err());
    wait_for(|| {
        !matches!(
            app.snapshot().unwrap()["jobs"][0]["status"].as_str(),
            Some("queued" | "running")
        )
    });
    let done = app.snapshot()?;
    let reply = &done["messages"][1];
    println!(
        "Stream {}, events {}, answer {}, metrics {}",
        reply["status"],
        count.load(SeqCst),
        cut(string(reply, "text"), 145),
        reply["meta"]
    );
    assert_eq!(reply["status"], "done");
    assert!(count.load(SeqCst) > 0);
    let m = reply["meta"]["model"].clone();
    let note = app.save_note(&json!({"project":p,"title":"Risposta","content":reply["text"]}))?;
    count.store(0, SeqCst);
    let running=app.send(&json!({"project":p,"chat":ch,"text":"Elenca e descrivi cento città italiane, con tre frasi per città.","refs":[]}))?;
    wait_for(|| count.load(SeqCst) >= 2);
    app.job_action(
        "job.action",
        &json!({"project":p,"id":running["id"],"action":"cancel"}),
    )?;
    wait_for(|| app.snapshot().unwrap()["jobs"][0]["status"] == "cancelled");
    assert!(!app.runtime.is_loaded(m.as_str().unwrap()));
    drop_service(app);
    let b = open(&d);
    let after = b.snapshot()?;
    assert_eq!(after["messages"][1]["text"], reply["text"]);
    assert_eq!(after["messages"][3]["status"], "cancelled");
    assert_eq!(after["notes"][0]["id"], note["id"]);
    assert!(b.offline.load(SeqCst));
    b.send(&json!({"project":p,"chat":ch,"text":"Ripeti solo la parola ciao.","refs":[{"id":note["id"],"type":"note"}]}))?;
    wait_for(|| {
        !matches!(
            b.snapshot().unwrap()["jobs"][0]["status"].as_str(),
            Some("queued" | "running")
        )
    });
    let s = b.snapshot()?;
    assert_eq!(
        s["messages"][5]["status"], "done",
        "{}",
        s["messages"][5]["meta"]
    );
    println!(
        "Offline reboot: {}",
        cut(string(&s["messages"][5], "text"), 120)
    );
    drop_service(b);
    Ok(())
}

#[test]
#[ignore = "One pre-approved GGUF, no access to existing servers"]
fn explicit_chat_adapter_loopback() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let svc = open(&dir);
    let st = svc.snapshot()?;
    let p = &st["project"];
    let mid = svc.import_model(&PathBuf::from(std::env::var("EDEN_TEST_MODEL")?))?;
    let cfg = svc.dispatch("model.use", &json!({"project":p,"id":mid["id"]}))?;
    svc.load_model(&cfg, &AtomicU8::new(0))?;
    let (port, key) = svc.runtime.isolated_adapter_target();
    let t = tempfile::tempdir()?;
    let client = open(&t);
    let cs = client.snapshot()?;
    let q = &cs["project"];
    let mut args = json!({"project":q,"engine":"Compatibile","model":"eden","port":port});
    assert!(client.dispatch("connection.test", &args).is_err());
    args["consent"] = json!(true);
    let bad = client
        .dispatch("connection.test", &args)
        .unwrap_err()
        .to_string();
    assert!(bad.contains("chiave"));
    args["key"] = json!(key);
    let info = client.dispatch("connection.test", &args)?;
    assert!(!info.to_string().contains(&key));
    assert_eq!(info["active"], false);
    client.dispatch(
        "connection.use",
        &json!({"project":q,"id":info["id"],"consent":true}),
    )?;
    let mut prompt = json!({"project":q,"chat":cs["chat"],"text":"Scrivi soltanto la parola Ciao.","refs":[],"connection":info["id"]});
    let preview = client.dispatch("connection.preview", &prompt)?;
    assert_eq!(preview["text"], prompt["text"]);
    prompt["digest"] = preview["digest"].clone();
    assert!(client.dispatch("chat.send", &prompt).is_err());
    prompt["consent"] = json!(true);
    prompt["text"] = json!("Modificato");
    assert!(client.dispatch("chat.send", &prompt).is_err());
    prompt["text"] = preview["text"].clone();
    client.dispatch("chat.send", &prompt)?;
    wait_for(|| {
        matches!(
            string(&client.snapshot().unwrap()["messages"][1], "status"),
            "done" | "error"
        )
    });
    let after = client.snapshot()?;
    assert_eq!(
        after["messages"][1]["status"], "done",
        "{:?}",
        after["messages"][1]["meta"]
    );
    assert!(!string(&after["messages"][1], "text").is_empty());
    assert_eq!(after["messages"][1]["meta"]["external"], true);
    assert!(!after.to_string().contains(&key));
    assert!(after["models"].as_array().unwrap().is_empty());
    let copy = client.import_model(&PathBuf::from(std::env::var("EDEN_TEST_MODEL")?))?;
    let mut batch = json!({"project":q,"prompt":"Scrivi soltanto la parola Ciao.","limit":24,"refs":[],"entries":[
        {"source":"gguf","model":copy["id"],"backend":"CPU","temperature":0.1},
        {"source":"service","model":"eden","connection":info["id"],"temperature":0.1}
    ]});
    let view = client.dispatch("arena.preview", &batch)?;
    assert_eq!(view["requests"], 1);
    assert!(!view.to_string().contains(&key));
    batch["digest"] = view["digest"].clone();
    assert!(client.dispatch("arena.start", &batch).is_err());
    batch["consent"] = json!(true);
    let room = client.dispatch("arena.start", &batch)?;
    let read = json!({"project":q,"id":room["id"]});
    wait_for(|| {
        client.dispatch("arena.get", &read).unwrap()["jobs"]
            .as_array()
            .unwrap()
            .iter()
            .all(|j| j["status"] == "done" || j["status"] == "error")
    });
    let jobs = client.dispatch("arena.get", &read)?["jobs"].clone();
    assert_eq!(jobs[0]["status"], "done");
    assert_eq!(jobs[1]["status"], "done", "{}", jobs[1]["result"]);
    assert_eq!(jobs[1]["result"]["metrics"]["external"], true);
    assert!(!jobs.to_string().contains(&key));
    client.dispatch("connection.disable", &json!({"project":q}))?;
    assert!(client.dispatch("arena.start", &batch).is_err());
    assert!(client.dispatch("chat.send", &prompt).is_err());
    drop_service(client);
    let boot = open(&t);
    assert!(boot.snapshot()?["connection"].is_null());
    drop_service(boot);
    drop_service(svc);
    Ok(())
}
#[test]
fn connector_limits_and_offline() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let svc = open(&dir);
    let st = svc.snapshot()?;
    let mut a =
        json!({"project":st["project"],"model":"alias","engine":"Basalt","port":80,"consent":true});
    for port in [
        json!(-1),
        json!(0),
        json!(80),
        json!(65536),
        json!("8080/other"),
    ] {
        a["port"] = port;
        assert!(svc.dispatch("connection.test", &a).is_err());
    }
    a["port"] = json!(8080);
    svc.offline.store(true, SeqCst);
    assert!(
        svc.dispatch("connection.test", &a)
            .unwrap_err()
            .to_string()
            .contains("offline")
    );
    drop_service(svc);
    Ok(())
}

#[test]
#[ignore = "Live public metadata only. Never downloads weights."]
fn hub_live_catalog() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let svc = open(&dir);
    for (q, author, format) in [
        ("Qwen2.5-0.5B-Instruct-GGUF", "Qwen", "gguf"),
        ("Qwen", "jesdga", "basalt"),
        ("Qwen", "strata-engine", "strata"),
    ] {
        let r = svc.dispatch(
            "hub.search",
            &json!({"query":q,"format":format,"author":author,"consent":true}),
        )?;
        let first = &r["items"][0];
        assert!(!first.is_null(), "Empty filtered result {format}");
        let files = svc.dispatch(
            "hub.files",
            &json!({"repo":first["name"],"revision":first["revision"],"consent":true}),
        )?;
        let f = files
            .as_array()
            .unwrap()
            .iter()
            .find(|f| {
                f["ticket"].is_string() && string(f, "container").eq_ignore_ascii_case(format)
            })
            .context("No verified candidate")?;
        assert!(svc.resolve_ticket(string(f, "id"), "fake").is_err());
        let item = svc.resolve_ticket(string(f, "id"), string(f, "ticket"))?;
        let url = hub::file_url(&item)?;
        assert!(
            url.starts_with("https://huggingface.co/") && url.contains(string(first, "revision"))
        );
        println!(
            "Public metadata {format}: {} repositories, {} files in first result, pinned digest OK",
            r["items"].as_array().unwrap().len(),
            files.as_array().unwrap().len()
        );
    }
    assert!(svc.snapshot()?["transfers"].as_array().unwrap().is_empty());
    drop_service(svc);
    Ok(())
}

#[test]
fn arena_rejects_undeclared_services_and_untrusted_ratings() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = open(&dir);
    let st = app.snapshot()?;
    let p = &st["project"];
    let e =
        json!({"model":"example","temperature":0.2,"source":"service","connection":"unverified"});
    let req = json!({"project":p,"prompt":"hi","entries":[e,e],"limit":24,"consent":true});
    assert!(app.dispatch("arena.preview", &req).is_err());
    assert!(app.dispatch("arena.start", &req).is_err());
    assert!(
        app.dispatch("arena.rate", &json!({"project":p,"id":p,"rating":5}))
            .is_err()
    );
    assert!(
        app.dispatch(
            "object.save",
            &json!({"project":p,"kind":"arena","name":"fake","data":{}})
        )
        .is_err()
    );
    assert!(app.snapshot()?["jobs"].as_array().unwrap().is_empty());
    drop_service(app);
    Ok(())
}

#[test]
#[ignore = "One authorized GGUF. Compares settings, isolated missing CUDA module, cancellation and blind ratings."]
fn arena_serial_local() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = open(&dir);
    let st = app.snapshot()?;
    let p = &st["project"];
    let model = app.import_model(&PathBuf::from(std::env::var("EDEN_TEST_MODEL")?))?;
    let source = app.save_note(
        &json!({"project":p,"title":"Source","content":"The library opens on Friday."}),
    )?;
    let entry = |temp: f64, backend: &str| json!({"source":"gguf","temperature":temp,"model":model["id"],"backend":backend});
    let mut req = json!({"project":p,"prompt":"What day does the library open?","refs":[{"id":source["id"],"type":"note"}],"limit":48,"blind":true,
        "entries":[entry(0.1,"CPU"),entry(0.8,"CPU"),entry(0.5,"CUDA99")]});
    let preview = app.dispatch("arena.preview", &req)?;
    assert_eq!(preview["requests"], 0);
    assert_eq!(preview["entries"][0]["quant"], "Q4_K_M");
    assert!(string(&preview, "text").contains("Friday"));
    req["digest"] = preview["digest"].clone();
    assert!(app.dispatch("arena.start", &req).is_err());
    req["consent"] = json!(true);
    req["entries"][0]["temperature"] = json!(0.9);
    assert!(app.dispatch("arena.start", &req).is_err());
    req["entries"][0] = entry(0.1, "CPU");
    let row = app.dispatch("arena.start", &req)?;
    let mut room = json!({"project":p,"id":row["id"]});
    wait_for(|| {
        app.snapshot().unwrap()["jobs"]
            .as_array()
            .unwrap()
            .iter()
            .all(|j| matches!(string(j, "status"), "done" | "error"))
    });
    let done = app.dispatch("arena.get", &room)?;
    let jobs = done["jobs"].as_array().unwrap();
    let good: Vec<_> = jobs.iter().filter(|j| j["status"] == "done").collect();
    for j in jobs {
        println!(
            "Arena {} {} {}",
            j["spec"]["slot"], j["status"], j["result"]["metrics"]["output"]
        );
    }
    assert_eq!(good.len(), 2, "{}", done["jobs"]);
    assert_eq!(done["data"]["revealed"], false);
    assert!(
        good.iter()
            .all(|j| j["result"]["metrics"]["memory"]["ramUsed"].is_number()
                && j["result"]["metrics"]["ttft"].is_number())
    );
    room["job"] = good[0]["id"].clone();
    room["rating"] = json!(7);
    assert!(app.dispatch("arena.rate", &room).is_err());
    room["rating"] = json!(4);
    app.dispatch("arena.rate", &room)?;
    app.dispatch("arena.reveal", &room)?;
    assert!(app.snapshot()?["messages"].as_array().unwrap().is_empty());
    drop_service(app);
    let app = open(&dir);
    let saved = app.dispatch("arena.get", &room)?;
    assert_eq!(saved["data"]["revealed"], true);
    assert_eq!(saved["data"]["ratings"][string(&room, "job")], 4);
    let other = app.dispatch("arena.start", &req)?;
    let stop = json!({"project":p,"id":other["id"]});
    app.dispatch("arena.cancel", &stop)?;
    wait_for(|| {
        app.dispatch("arena.get", &stop).unwrap()["jobs"]
            .as_array()
            .unwrap()
            .iter()
            .all(|j| j["status"] == "cancelled" || j["status"] == "error")
    });
    assert_eq!(app.dispatch("arena.get", &room)?["jobs"], saved["jobs"]);
    drop_service(app);
    Ok(())
}
