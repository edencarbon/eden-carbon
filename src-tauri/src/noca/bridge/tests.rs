//! Synthetic unit tests have no live service or networking. The optional
//! integration helper below is not a test entry point and has no auto-run.
use super::*;
use std::{
    io::{Read, Write},
    net::{Ipv4Addr, TcpListener},
    process::Stdio,
    thread,
};

#[test]
fn existing_agent_requires_a_scoped_local_only_confirmation() {
    let consent = json!({"project":new_id(),"chat":new_id(),"ticket":new_id(),
        "consent":true,"resumeOnly":true});
    assert!(validate_resume(&consent).is_ok());
    for (field, value) in [
        ("chat", json!("bad")),
        ("project", Value::Null),
        ("ticket", Value::Null),
        ("consent", json!(false)),
        ("resumeOnly", json!(false)),
        ("imageConsent", json!(true)),
        ("borrow", json!(true)),
    ] {
        let mut bad = consent.clone();
        bad[field] = value;
        assert!(validate_resume(&bad).is_err());
    }
}

#[test]
fn profiles_cannot_select_an_arbitrary_parent_or_borrow_a_restore() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let base = dir.path();
    let isolated = base.join("Profili").join(new_id());
    assert_eq!(standard_base(&isolated.join("Dati")), Some(base));
    for path in [
        base.join("Dati"),
        isolated.join("Ripristino").join(new_id()).join("Dati"),
        base.join("Profili").join("other").join("Dati"),
        base.join("Other").join(new_id()).join("Dati"),
    ] {
        assert!(standard_base(&path).is_none());
    }
    assert!(Instance::at_base(base, false)?.is_none());
    assert!(!base.join("NOCA").exists());
    Ok(())
}

#[test]
fn unload_serializes_with_noca_and_preserves_a_matching_review() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let service = Service::open(
        temp.path().join("data"),
        temp.path().join("engine"),
        true,
        Box::new(|_| {}),
    )?;
    let generation = new_id();
    let target = target::identity("fixture", 8082, 42, &generation, &new_id())?;
    let review = Review::new(&new_id(), target, false);
    let ticket = review.ticket.clone();
    *service.noca.bridge_review.lock().unwrap() = Some(review);
    assert!(service.guard_noca_unload(&generation).is_err());
    {
        let _admission = service.guard_noca_unload(&new_id())?;
        assert!(service.noca.operation.try_lock().is_err());
    }
    {
        let mut slot = service.noca.bridge_review.lock().unwrap();
        let review = slot.as_mut().unwrap();
        assert_eq!(review.ticket, ticket);
        review.expires = now() - 1;
    }
    drop(service.guard_noca_unload(&generation)?);
    service.close();
    Ok(())
}

#[test]
fn offline_appearance_changes_leave_noca_review_intact() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let service = Service::open(
        temp.path().join("data"),
        temp.path().join("engine"),
        true,
        Box::new(|_| {}),
    )?;
    let state = service.snapshot()?;
    let mut profile = state["profile"].clone();
    profile["offline"] = json!(true);
    service.dispatch("profile", &json!({"value":profile}))?;
    // The real stop path clears this ticket before looking for a distribution.
    // No distribution, live session, network service or process is required.
    let target = target::identity("fixture", 8082, 42, &new_id(), &new_id())?;
    let review = Review::new(string(&state, "project"), target, false);
    let ticket = review.ticket.clone();
    *service.noca.bridge_review.lock().unwrap() = Some(review);
    for (field, value) in [
        ("accent", json!("ocean")),
        ("theme", json!("light")),
        ("density", json!("compact")),
        ("zoom", json!(130)),
    ] {
        profile[field] = value;
        service.dispatch("profile", &json!({"value":profile}))?;
        assert_eq!(service.snapshot()?["profile"], profile);
        let slot = service.noca.bridge_review.lock().unwrap();
        assert_eq!(slot.as_ref().unwrap().ticket, ticket);
    }

    // Combining a visual change with any other edit retains the regular
    // profile guard. The existing offline stop policy must still apply.
    profile["accent"] = json!("leaf");
    profile["gpuMonitor"] = json!(false);
    service.dispatch("profile", &json!({"value":profile}))?;
    assert!(service.noca.bridge_review.lock().unwrap().is_none());
    service.close();
    Ok(())
}

#[test]
fn one_distribution_one_windows_lease() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let inst = Instance {
        root: dir.path().to_owned(),
        id: new_id(),
    };
    let standard = Lease::acquire(&inst, None)?;
    assert!(!standard.managed && !standard.borrowed);
    assert!(Lease::acquire(&inst, Some(true)).is_err());
    drop(standard);
    let managed = Lease::acquire(&inst, Some(true))?;
    assert!(managed.managed && managed.borrowed);
    assert!(Lease::acquire(&inst, None).is_err());
    drop(managed);
    assert_eq!(
        std::fs::metadata(dir.path().join(".active-session"))?.len(),
        0
    );
    Ok(())
}

#[test]
fn binding_requires_exact_project_generation_and_explicit_borrow() -> Result<()> {
    let project = new_id();
    let generation = new_id();
    let token = new_id();
    let target = target::identity("fixture", 8082, 42, &generation, &token)?;
    let mut review = Review::new(&project, target.clone(), true);
    let visible = review.view();
    assert_eq!(visible.as_object().unwrap().len(), 5);
    assert!(!visible.to_string().contains(&generation));
    assert!(!visible.to_string().contains(&token));
    assert!(!visible.to_string().contains(&project));
    let method = "noca.basalt.connect";
    let args = json!({"project":project,"ticket":review.ticket,"consent":true,"borrow":true});
    validate(method, &args)?;
    assert!(review.matches(&args, &target, true));
    assert!(!review.matches(&args, &target, false));
    let next = target::identity("fixture", 8082, 42, &new_id(), &token)?;
    assert!(!review.matches(&args, &next, true));
    for key in [
        "generation",
        "token",
        "path",
        "endpoint",
        "port",
        "model",
        "request",
        "url",
    ] {
        let mut bad = args.clone();
        bad[key] = json!("anything");
        assert!(validate(method, &bad).is_err());
    }
    for (field, value) in [
        ("consent", json!(false)),
        ("borrow", json!(false)),
        ("project", json!(new_id())),
        ("ticket", json!(new_id())),
    ] {
        let mut bad = args.clone();
        bad[field] = value;
        assert!(!review.matches(&bad, &target, true));
    }
    review.expires = now() - 1;
    assert!(!review.matches(&args, &target, true));
    Ok(())
}

// Optional diagnostic, compiled only in this test module. A successful
// reciprocal challenge means the two loopbacks reached one another on that
// one ephemeral port at that moment. It does not imply 8082 is shared.
const DIAGNOSTIC: &str = r#"
import os, re, socket, sys
if os.geteuid() != 1000 or not re.fullmatch('[a-f0-9]{32}',sys.argv[1]):
    sys.exit(3)
with open('/etc/eden-carbon-id','rb') as f:
    if f.read(35).strip() != sys.argv[1].encode('ascii'):
        sys.exit(3)
data = sys.stdin.buffer.readline(80).split()
if len(data)!=2 or not all(re.fullmatch(b'[a-f0-9]{32}',v) for v in data):
    sys.exit(3)
try:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(1.0)
        s.connect(('127.0.0.1',int(sys.argv[2])))
        if s.recv(32,socket.MSG_WAITALL) != data[0]:
            sys.exit(4)
        s.sendall(data[1])
except OSError:
    sys.exit(4)
"#;

fn diagnose(service: &Service) -> Result<bool> {
    let _operation = service
        .noca
        .operation
        .try_lock()
        .map_err(|_| anyhow::anyhow!(BUSY))?;
    service.check_noca()?;
    let link = service.noca_bridge_link().context(BRIDGE)?;
    ensure!(link.connected(service), BRIDGE);
    let inst = Instance::locate(service, false)?.context(NO_INSTANCE)?;
    ensure!(inst.registered()?, NO_INSTANCE);
    {
        let mut tracked = service.noca.tracked.lock().unwrap();
        tracked.refresh();
        ensure!(tracked.session.active(&inst.id), NO_INSTANCE);
    }
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    listener.set_nonblocking(true)?;
    let port = listener.local_addr()?.port();
    ensure!(
        port >= 1024 && !matches!(port, 8080 | 8090) && port != link.target.port,
        BRIDGE
    );
    let first = new_id();
    let second = new_id();
    let mut child = inst
        .command()?
        .args([
            "--distribution",
            &inst.name(),
            "--user",
            "eden",
            "--cd",
            "/",
            "--exec",
            "/usr/bin/env",
            "-i",
            "/usr/bin/python3",
            "-I",
            "-S",
            "-B",
            "-c",
            &DIAGNOSTIC.replace('\r', ""),
            &inst.id,
            &port.to_string(),
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    let result = (|| -> Result<bool> {
        writeln!(child.stdin.take().context(BRIDGE)?, "{first} {second}")?;
        let end = Instant::now() + Duration::from_secs(5);
        while Instant::now() < end {
            service.check_noca()?;
            if let Ok((mut peer, address)) = listener.accept() {
                ensure!(address.ip().is_loopback(), BRIDGE);
                peer.set_nonblocking(false)?;
                peer.set_write_timeout(Some(Duration::from_secs(1)))?;
                peer.set_read_timeout(Some(Duration::from_secs(1)))?;
                peer.write_all(first.as_bytes())?;
                let mut reply = [0; 32];
                return Ok(
                    peer.read_exact(&mut reply).is_ok() && reply.as_slice() == second.as_bytes()
                );
            }
            if child.try_wait()?.is_some() {
                return Ok(false);
            }
            thread::sleep(Duration::from_millis(50));
        }
        Ok(false)
    })();
    let _ = child.kill();
    let _ = child.wait();
    result
}

impl Service {
    /// Manual QA only. The caller owns an isolated Service and has already
    /// started an authenticated Basalt session with a verified test model.
    #[allow(dead_code)]
    pub(crate) fn noca_managed_roundtrip_qa(
        self: &Arc<Self>,
        project: &str,
        borrow: bool,
        check_loopback: bool,
    ) -> Result<Value> {
        ensure!(safe_id(project), STALE);
        let scope = json!({"project":project});
        let before = self.dispatch("noca.status", &scope)?;
        ensure!(
            before["owned"] == false && before["session"] == false,
            STOP_FIRST
        );
        let reviewed = self.dispatch("noca.basalt.preview", &scope)?;
        if reviewed["borrow"].as_bool() != Some(borrow) {
            self.dispatch(
                "noca.basalt.cancel",
                &json!({"project":project,"ticket":reviewed["ticket"]}),
            )?;
            bail!(STALE)
        }
        self.dispatch(
            "noca.basalt.connect",
            &json!({
                "project":project,"ticket":reviewed["ticket"],"consent":true,"borrow":borrow
            }),
        )?;
        let result = (|| -> Result<Value> {
            let status = self.dispatch("noca.status", &scope)?;
            ensure!(status["live"]["basalt"]["connected"] == true, BRIDGE);
            let loopback = if check_loopback {
                json!(diagnose(self)?)
            } else {
                Value::Null
            };
            let plan = self.dispatch("noca.capabilities.preview", &scope)?;
            ensure!(
                plan["port"] == 8090
                    && plan["planning"] == reviewed["model"]
                    && plan["general"] == reviewed["model"]
                    && plan["requests"] == 3
                    && plan["maxTokens"] == 576,
                BRIDGE
            );
            let grant = json!({"project":project,"ticket":plan["ticket"],"consent":true});
            let report = self.dispatch("noca.capabilities.run", &grant)?;
            let preview = self.dispatch(
                "noca.plan.preview",
                &json!({"project":project,"locale":"it","goal":"Scrivi due passi brevi per ordinare appunti, senza strumenti."}),
            )?;
            let drafted = self.dispatch(
                "noca.plan.run",
                &json!({"project":project,"ticket":preview["ticket"],"consent":true}),
            )?;
            ensure!(
                drafted["alias"] == "noca/planning"
                    && !string(&drafted, "text").trim().is_empty()
                    && drafted["truncated"] == false,
                BRIDGE
            );
            // Replay rejection is covered with a pure synthetic ticket.
            // Never repeat an authorization against a real model.
            Ok(json!({"report":report, "loopbackObserved":loopback,
                "planMs":drafted["elapsedMs"],"planChars":string(&drafted,"text").chars().count()}))
        })();
        let stopped = self.dispatch("noca.stop", &json!({"project":project,"consent":true}))?;
        let after = self.dispatch("noca.status", &scope)?;
        ensure!(
            after["owned"] == false && after["session"] == false,
            STOP_FIRST
        );
        let mut out = result?;
        out["forcedStop"] = json!(stopped["forced"] == true);
        Ok(out)
    }
}
