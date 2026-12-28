//! Opt-in Windows interoperability test. The Windows certificate store is
//! never involved. The fake worker is a pair of UPDATEs on in-memory SQLite.
use super::*;
use rusqlite::{Connection, params};
use std::path::{Component, Path, PathBuf, Prefix};
use zeroize::Zeroizing;
mod bridge;
mod windows;
use bridge::Node;

const ASK: &str = "Synthetic café request";
const ANSWER: &str = "Synthetic answer for device A only";
const OLD: &str = "Earlier synthetic conversation";
const PROJECT: &str = "10101010101010101010101010101010";

// Do not use Service::open: it would start the normal job executor. There are
// no model files, network providers, user data or worker receiving wakeups.
fn service(work: &Path) -> Result<Arc<Service>> {
    let db = Connection::open_in_memory()?;
    db.execute_batch(include_str!("../../schema.sql"))?;
    db.execute(
        "INSERT INTO spaces(id,name,icon) VALUES('space','Test','icon')",
        [],
    )?;
    db.execute(
        "INSERT INTO projects(id,space,name,created,modified) VALUES(?,'space','Test',1,1)",
        [PROJECT],
    )?;
    crate::util::set(&db, "project", &json!(PROJECT))?;
    crate::util::set(&db, "profile", &json!({"offline":false,"locale":"en"}))?;
    db.execute("INSERT INTO models(id,name,bytes,source,installed) VALUES(?,'Synthetic model',1,'fixture',1)",["e".repeat(64)])?;
    db.execute(
        "INSERT INTO chats(id,project,title,created,modified) VALUES('old',?,'Private',1,1)",
        [PROJECT],
    )?;
    db.execute("INSERT INTO messages(id,chat,role,text,created,status) VALUES('before','old','assistant',?,1,'done')",[OLD])?;
    let (wakeup, receiver) = std::sync::mpsc::sync_channel(1);
    drop(receiver);
    Ok(Arc::new(Service {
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
    }))
}

fn finish_synthetic_job(app: &Service) -> Result<()> {
    let mut db = app.conn()?;
    let tx = db.transaction()?;
    let (job, chat, message): (String, String, String) = tx.query_row(
        "SELECT id,chat,json_extract(spec,'$.message') FROM jobs WHERE project=?
         AND kind='chat' AND status='queued' AND chat!='old'
         AND json_extract(spec,'$.connection') IS NULL AND json_array_length(spec,'$.refs')=0",
        [PROJECT],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;
    let prompt: String = tx.query_row(
        "SELECT text FROM messages WHERE chat=? AND role='user'",
        [&chat],
        |r| r.get(0),
    )?;
    ensure!(prompt == ASK, "PC enqueued different text");
    ensure!(tx.execute("UPDATE messages SET status='done',text=? WHERE id=? AND chat=? AND role='assistant' AND status='queued'",params![ANSWER,message,chat])?==1, "Missing synthetic message");
    ensure!(
        tx.execute(
            "UPDATE jobs SET status='done' WHERE id=? AND status='queued'",
            [job]
        )? == 1,
        "Missing synthetic job"
    );
    tx.commit()?;
    Ok(())
}

struct Device {
    slot: u8,
    id: String,
    token: Zeroizing<String>,
}

impl Device {
    fn new(slot: u8) -> Self {
        Self {
            slot,
            id: String::new(),
            token: Zeroizing::new(String::new()),
        }
    }

    fn send(&self, mobile: &mut Node, route: &str, body: Value, expected: u16) -> Result<Value> {
        let response = mobile.call(json!({
            "op":"request","client":self.slot,"path":route,"body":body,"token":self.token.as_str()
        })).with_context(||format!("HTTPS exchange failed on {route}"))?;
        ensure!(
            response["status"] == expected,
            "Unexpected HTTPS status on {route}"
        );
        let result = &response["result"];
        let serialized = result.to_string();
        ensure!(
            !serialized.contains(OLD) && !serialized.contains("Synthetic model"),
            "Private state escaped"
        );
        Ok(result.clone())
    }

    fn state(&self, mobile: &mut Node) -> Result<Value> {
        self.send(mobile, "/api/state", json!({}), 200)
    }

    fn pair(&mut self, app: &Arc<Service>, mobile: &mut Node, granted: &str) -> Result<()> {
        let invite =
            app.remote_action("remote.invite", &json!({"project":PROJECT,"consent":true}))?;
        let label = format!("Device {}", self.slot);
        let pair = json!({"label":label,"code":invite["code"],"scopes":["status","chat"]});
        let auth = self.send(mobile, "/api/pair", pair.clone(), 200)?;
        self.id = id(&auth, "id")?.to_owned();
        self.token = Zeroizing::new(string(&auth, "token").to_owned());
        ensure!(self.token.len() == 64, "Missing session");
        let before = self.state(mobile)?;
        ensure!(
            before["id"] == self.id
                && before["state"] == "pending"
                && before["summary"].is_null()
                && before["scopes"] == json!([]),
            "Unapproved session"
        );
        let host = app.remote_action("remote.status", &json!({"project":PROJECT}))?;
        ensure!(
            host["sessions"]
                .as_array()
                .context("Sessions")?
                .iter()
                .any(|d| d["id"] == self.id && d["label"] == label && d["state"] == "pending"),
            "PC comparison did not match"
        );
        ensure!(
            !host.to_string().contains(string(&invite, "code"))
                && !host.to_string().contains(self.token.as_str()),
            "Credentials visible on PC"
        );
        let mut approval = json!({"project":PROJECT,"session":self.id,"allow":true,"reviewed":false,"scopes":[granted]});
        ensure!(
            app.remote_action("remote.pair", &approval).is_err(),
            "Missing review was accepted"
        );
        approval["reviewed"] = json!(true);
        app.remote_action("remote.pair", &approval)?;
        let after = self.state(mobile)?;
        ensure!(
            after["state"] == "connected" && after["scopes"] == json!([granted]),
            "Scope mismatch"
        );
        if self.slot == 0 {
            Device::new(1).send(mobile, "/api/pair", pair, 401)?;
        }
        Ok(())
    }
}

fn scenario(
    app: &Arc<Service>,
    mobile: &mut Node,
    run: &str,
    addr: SocketAddrV4,
    gate: &Gate,
) -> Result<()> {
    let mut a = Device::new(0);
    let mut b = Device::new(1);
    for (path, mime) in [
        ("/", "text/html"),
        ("/app.css", "text/css"),
        ("/app.js", "text/javascript"),
    ] {
        let resource = a.send(mobile, path, Value::Null, 200)?;
        ensure!(
            resource["bytes"].as_u64().unwrap_or_default() > 0
                && string(&resource, "type").starts_with(mime),
            "Missing mobile resource"
        );
    }
    a.pair(app, mobile, "chat")?;
    b.pair(app, mobile, "status")?;
    ensure!(
        a.id != b.id && a.token.as_str() != b.token.as_str(),
        "Device sessions collided"
    );
    app.remote_refresh(run)?;
    let question = json!({"kind":"chat","text":ASK});
    b.send(mobile, "/api/propose", question.clone(), 403)?;
    let proposal = a.send(mobile, "/api/propose", question, 200)?;
    let target = id(&proposal, "id")?;
    let status = app.remote_action("remote.status", &json!({"project":PROJECT}))?;
    let q = &status["proposals"][0];
    ensure!(
        q["session"] == a.id && q["id"] == target && q["text"] == ASK && q["state"] == "pending",
        "PC review was incomplete"
    );
    let mut decide = json!({"project":PROJECT,"request":target,"kind":"chat","text":"Changed",
        "model":"e".repeat(64),"allow":true,"reviewed":true});
    ensure!(
        app.remote_action("remote.decide", &decide).is_err(),
        "Changed question was accepted"
    );
    ensure!(
        app.conn()?
            .query_row("SELECT COUNT(*) FROM jobs", [], |row| row.get::<_, i64>(0))?
            == 0,
        "Early dispatch"
    );
    decide["text"] = q["text"].clone();
    app.remote_action("remote.decide", &decide)?;
    app.remote_refresh(run)?;
    let view = b.state(mobile)?;
    ensure!(
        view["summary"] == json!({"running":0,"queued":1,"paused":false})
            && view["requests"] == json!([])
            && !view.to_string().contains(ASK),
        "Device B saw another request"
    );
    finish_synthetic_job(app)?;
    app.remote_refresh(run)?;
    let waiting = a.state(mobile)?;
    ensure!(
        waiting["summary"].is_null()
            && waiting["requests"][0]["state"] == "running"
            && !waiting.to_string().contains(ANSWER),
        "Early disclosure"
    );
    let review = app.remote_action("remote.status", &json!({"project":PROJECT}))?;
    let q = &review["proposals"][0];
    ensure!(
        q["id"] == target && q["state"] == "review" && q["reply"] == ANSWER,
        "PC reply review missing"
    );
    let mut share =
        json!({"project":PROJECT,"request":target,"allow":true,"reviewed":true,"reply":"Changed"});
    ensure!(
        app.remote_action("remote.reply", &share).is_err(),
        "Changed reply was shared"
    );
    share["reply"] = q["reply"].clone();
    app.remote_action("remote.reply", &share)?;
    let done = a.state(mobile)?;
    ensure!(
        done["requests"][0]["state"] == "done" && done["requests"][0]["reply"] == ANSWER,
        "Missing approved reply"
    );
    let isolated = b.state(mobile)?;
    ensure!(
        isolated["requests"] == json!([]) && !isolated.to_string().contains(ANSWER),
        "Device B saw another reply"
    );
    app.remote_action("remote.revoke", &json!({"project":PROJECT,"session":a.id}))?;
    a.send(mobile, "/api/state", json!({}), 401)?;
    ensure!(
        b.state(mobile)?["state"] == "connected",
        "Unrelated device revoked"
    );
    ensure!(
        b.send(mobile, "/api/disconnect", json!({}), 200)?["ok"] == true,
        "Disconnect failed"
    );
    b.send(mobile, "/api/state", json!({}), 401)?;

    // Stop with a live session. A later connect must fail at the TCP boundary.
    let mut again = Device::new(1);
    again.pair(app, mobile, "status")?;
    app.remote_action("remote.stop", &json!({"project":PROJECT}))?;
    let stopped = app.remote_action("remote.status", &json!({"project":PROJECT}))?;
    ensure!(
        !gate.active() && stopped["running"] == false && stopped["sessions"] == json!([]),
        "Host still running"
    );
    let audit = stopped["audit"].to_string();
    ensure!(
        [
            a.token.as_str(),
            b.token.as_str(),
            again.token.as_str(),
            ASK,
            ANSWER
        ]
        .iter()
        .all(|s| !audit.contains(*s)),
        "Audit contained private data"
    );
    for event in ["accept", "share", "revoke", "disconnect", "stop"] {
        ensure!(
            stopped["audit"]
                .as_array()
                .context("Missing log")?
                .iter()
                .any(|e| e["event"] == event),
            "Missing audit event {event}"
        );
    }
    ensure!(
        matches!(TcpStream::connect_timeout(&SocketAddr::V4(addr),Duration::from_secs(3)),
        Err(err) if err.kind()==io::ErrorKind::ConnectionRefused),
        "Could not confirm connection refusal"
    );
    Ok(())
}

struct CloseOnExit(Arc<Gate>);
impl Drop for CloseOnExit {
    fn drop(&mut self) {
        self.0.close();
    }
}

fn trusted_node() -> Result<PathBuf> {
    let node = PathBuf::from(
        std::env::var_os("EDEN_TEST_REMOTE_NODE").context("Explicit test opt-in required")?,
    );
    ensure!(
        node.is_absolute()
            && matches!(node.components().next(),Some(Component::Prefix(d)) if matches!(d.kind(),Prefix::Disk(_)))
            && node
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|s| s.eq_ignore_ascii_case("node.exe")),
        "Supply a reviewed local Node runtime"
    );
    crate::util::checked_file(&node)?;
    ensure!(
        host::unlocked(),
        "An unlocked Windows test session is required"
    );
    Ok(node)
}

fn fixture_listener(app: &Arc<Service>) -> Result<(SocketAddrV4, Arc<Gate>, String)> {
    // Ask Windows for a free port, then bind through the real gate. If another
    // process takes the port in between, fail before attempting any connection.
    let port = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?
        .local_addr()?
        .port();
    let addr = host::address(&json!({"ip":"127.0.0.1","port":port}))?;
    ensure!(host::unlocked(), "The test desktop was locked");
    let gate = Arc::new(Gate::bind(addr)?);
    let host = Host::new(PROJECT, addr, gate.clone());
    let run = host.run.clone();
    {
        let mut state = app.remote.state.lock().unwrap();
        state.host = Some(host);
        state.log.add(PROJECT, Ipv4Addr::LOCALHOST, "start");
    }
    Ok((addr, gate, run))
}

#[test]
#[ignore = "Explicit Windows HTTPS loopback fixture. Set EDEN_TEST_REMOTE_NODE to a trusted local node.exe"]
fn https_two_devices() -> Result<()> {
    let node = trusted_node()?;
    let work = tempfile::tempdir()?;
    let deadline = Instant::now() + Duration::from_secs(42);
    let app = service(work.path())?;
    let mut engine = Node::start(&node, work.path(), "tls", deadline)?;
    let public = engine
        .call(json!({"op":"init"}))
        .context("Ephemeral TLS identity unavailable")?;
    let mut mobile = Node::start(&node, work.path(), "clients", deadline)?;

    let (addr, gate, run) = fixture_listener(&app)?;
    mobile.call(json!({"op":"init","port":addr.port(),"cert":public["cert"]}))?;
    let state = app.remote.state.clone();
    thread::scope(|scope| {
        let worker_gate = gate.clone();
        let server_run = run.clone();
        let server = scope
            .spawn(move || bridge::serve(engine, state, worker_gate, server_run, addr, deadline));
        let guard = CloseOnExit(gate.clone());
        let result = scenario(&app, &mut mobile, &run, addr, &gate);
        drop(guard);
        server
            .join()
            .map_err(|_| anyhow::anyhow!("TLS test worker failed"))??;
        result
    })
}
