//! In-memory transaction fixtures. No Service, worker, GPU, files, keys or endpoint.
use super::*;

const CACHE: &str = "advice:fixture";
const MODEL: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

fn options() -> Value {
    json!({"model":MODEL,"context":4096,"limit":512,"budget":4096,"temperature":0.1,
        "backend":"CPU","preset":"Synthetic","instructions":""})
}

fn sample(id: &str, elapsed: u64) -> Value {
    let run = json!({"backend":id,"model":MODEL,"engine":"llama.cpp b13665","context":4096,
        "output":64,"prompt":20,"total":84,"estimated":false,"skipped":0,
        "duration":elapsed,"ttft":12,"tps":100.0});
    let mut row = benchmark::summarize(&vec![run; 3]).unwrap();
    row["id"] = json!(id);
    row
}

fn inventory() -> Value {
    let adapters = json!([{"vendor":"Synthetic","name":"Test","driver":"0","index":0}]);
    json!({"items":[{"id":"CPU"},{"id":"CUDA0"},{"id":"Vulkan0"}],"adapters":adapters,
        "advice":{"at":100,"model":MODEL,"context":4096,"threads":4,"seed":42,"maxTokens":64,
            "fitMiB":1024,"engine":"llama.cpp b13665","prompt":benchmark::PROMPT,
            "hardware":{"adapters":adapters},"samples":3,"best":"CUDA0",
            "rows":[sample("CPU",300),sample("CUDA0",160),{"id":"Vulkan0","error":"fixture"}]}})
}

fn link() -> ConnectionInfo {
    let mut info =
        ConnectionInfo::new(&json!({"engine":"Strata","model":"fixture","port":8080})).unwrap();
    info.tested = 10;
    info.pending = false;
    info.active = true;
    info
}

struct Fixture {
    db: Connection,
    slots: HashMap<String, ConnectionInfo>,
    gate: Option<Inventory>,
    p: String,
    args: Value,
}

impl Fixture {
    fn new() -> Result<Self> {
        let p = new_id();
        let db = Connection::open_in_memory()?;
        db.execute_batch(
            "PRAGMA foreign_keys=ON;
            CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);
            CREATE TABLE projects(id TEXT PRIMARY KEY,archived INTEGER DEFAULT 0);
            CREATE TABLE models(id TEXT PRIMARY KEY,context INTEGER);
            CREATE TABLE jobs(project TEXT,status TEXT,spec TEXT);",
        )?;
        db.execute("INSERT INTO projects(id) VALUES(?)", [&p])?;
        db.execute("INSERT INTO models VALUES(?,4096)", [MODEL])?;
        let chat = new_id();
        set(&db, "project", &json!(p))?;
        set(&db, &format!("chat:{p}"), &json!(chat))?;
        set(&db, "profile", &json!({"locale":"en","energy":"balanced"}))?;
        set(&db, &format!("options:{p}"), &options())?;
        let data = inventory();
        set(&db, CACHE, &data["advice"])?;
        let offer = Inventory::issue(&p, &options(), "balanced", CACHE.into(), &data, 4)?;
        let info = link();
        let args = json!({"project":p,"chat":chat,"ticket":offer.ticket,"backend":"auto","consent":true,
            "disconnect":true,"connection":info.id,"active":true});
        Ok(Self {
            db,
            slots: HashMap::from([(p.clone(), info)]),
            gate: Some(offer),
            p,
            args,
        })
    }

    fn submit(&mut self, a: &Value) -> Result<Value> {
        commit_choice(&mut self.db, &mut self.slots, &mut self.gate, a, CACHE)
    }
    fn unchanged(&self) {
        assert_eq!(store::options(&self.db, &self.p)["backend"], "CPU");
        assert_eq!(
            self.slots[&self.p].id,
            self.args["connection"].as_str().unwrap()
        );
        assert!(self.gate.is_some());
    }
}

#[test]
fn one_selection_updates_only_the_backend_and_exact_session() -> Result<()> {
    let mut f = Fixture::new()?;
    let other = new_id();
    let mut cloud = link();
    cloud.engine = "Anthropic".into();
    cloud.port = 0;
    f.slots.insert(other.clone(), cloud);
    let mut cfg = options();
    cfg["temperature"] = json!(0.7);
    set(&f.db, &format!("options:{}", f.p), &cfg)?;
    let args = f.args.clone();
    f.submit(&args)?;
    assert_eq!(f.slots.len(), 1);
    assert_eq!(f.slots[&other].engine, "Anthropic");
    assert_eq!(store::options(&f.db, &f.p)["backend"], "auto");
    assert_eq!(store::options(&f.db, &f.p)["temperature"], 0.7);
    assert!(f.gate.is_none());
    assert!(f.submit(&args).is_err());
    Ok(())
}

#[test]
fn stale_request_never_revokes_another_connection() -> Result<()> {
    let mut f = Fixture::new()?;
    let original = f.args.clone();
    for (field, wrong) in [
        ("consent", json!(false)),
        ("disconnect", json!(false)),
        ("active", json!(false)),
        ("project", json!(new_id())),
        ("chat", json!(new_id())),
        ("connection", json!(new_id())),
        ("ticket", json!(new_id())),
        ("backend", json!("Vulkan9")),
    ] {
        let mut args = original.clone();
        args[field] = wrong;
        assert!(f.submit(&args).is_err());
        f.unchanged();
    }
    f.slots.get_mut(&f.p).unwrap().pending = true;
    assert!(f.submit(&original).is_err());
    f.slots.get_mut(&f.p).unwrap().pending = false;
    f.unchanged();
    set(&f.db, "project", &json!(new_id()))?;
    assert!(f.submit(&original).is_err());
    set(&f.db, "project", &json!(f.p))?;
    f.unchanged();
    let mut cfg = options();
    cfg["context"] = json!(2048);
    set(&f.db, &format!("options:{}", f.p), &cfg)?;
    assert!(f.submit(&original).is_err());
    set(&f.db, &format!("options:{}", f.p), &options())?;
    f.unchanged();
    set(&f.db, CACHE, &Value::Null)?;
    assert!(f.submit(&original).is_err());
    set(&f.db, CACHE, &inventory()["advice"])?;
    f.unchanged();
    set(&f.db, "profile", &json!({"energy":"fast"}))?;
    assert!(f.submit(&original).is_err());
    set(
        &f.db,
        "profile",
        &json!({"locale":"en","energy":"balanced"}),
    )?;
    f.unchanged();
    f.db.execute("DELETE FROM models", [])?;
    assert!(f.submit(&original).is_err());
    f.unchanged();
    f.db.execute("INSERT INTO models VALUES(?,4096)", [MODEL])?;
    f.gate.as_mut().unwrap().expires = Instant::now();
    assert!(f.submit(&original).is_err());
    f.unchanged();
    Ok(())
}

#[test]
fn in_flight_jobs_and_a_failed_commit_leave_the_session_and_config_intact() -> Result<()> {
    let mut f = Fixture::new()?;
    let args = f.args.clone();
    for state in ["running", "starting", "queued", "paused"] {
        f.db.execute(
            "INSERT INTO jobs VALUES(?,?,?)",
            params![
                &f.p,
                state,
                json!({"connection":args["connection"]}).to_string()
            ],
        )?;
        assert!(f.submit(&args).is_err());
        f.unchanged();
        assert_eq!(
            f.db.query_row("SELECT status FROM jobs", [], |row| row.get::<_, String>(0))?,
            state
        );
        f.db.execute("DELETE FROM jobs", [])?;
    }
    // A deferred constraint lets the UPDATE succeed and rejects COMMIT.
    f.db.execute_batch("CREATE TABLE parent(id INTEGER PRIMARY KEY);
        CREATE TABLE child(fk INTEGER REFERENCES parent(id) DEFERRABLE INITIALLY DEFERRED);
        CREATE TRIGGER fail_at_commit AFTER UPDATE ON settings BEGIN INSERT INTO child VALUES(1); END;")?;
    let error = f.submit(&args).unwrap_err();
    assert!(error.to_string().contains("FOREIGN KEY"), "{error}");
    f.unchanged();
    f.db.execute_batch("DROP TRIGGER fail_at_commit;")?;
    f.submit(&args)?;
    assert!(f.slots.is_empty());
    Ok(())
}

#[test]
fn no_service_is_not_permission_to_disconnect_a_later_service() -> Result<()> {
    let mut f = Fixture::new()?;
    let mut args = f.args.clone();
    args["connection"] = Value::Null;
    args["active"] = json!(false);
    args["disconnect"] = json!(false);
    args["backend"] = json!("Vulkan0");
    assert!(f.submit(&args).is_err());
    f.unchanged();
    f.slots.clear();
    let original = f.args.clone();
    assert!(f.submit(&original).is_err());
    f.submit(&args)?;
    assert_eq!(store::options(&f.db, &f.p)["backend"], "Vulkan0");
    Ok(())
}

#[test]
fn only_comparable_available_devices_can_name_an_automatic_winner() -> Result<()> {
    let data = inventory();
    let auto = |d: &Value| -> Result<Option<String>> {
        Ok(Inventory::issue("fixture", &options(), "balanced", CACHE.into(), d, 4)?.automatic)
    };
    assert_eq!(auto(&data)?.as_deref(), Some("CUDA0"));
    let stored = |d: &Value| verified_advice(&options(), &d["advice"], &d["adapters"], 4, None);
    assert_eq!(stored(&data).as_deref(), Some("CUDA0"));
    let mut absent = data.clone();
    absent["advice"] = Value::Null;
    assert_eq!(auto(&absent)?.as_deref(), Some("CPU"));
    let mut missing = data.clone();
    missing["items"] = json!([{"id":"CPU"}]);
    assert!(auto(&missing)?.is_none());
    for (path, value) in [
        ("/advice/rows/1", sample("CUDA0", 300)),
        ("/advice/rows/0", json!({"id":"CPU","error":"test"})),
        ("/advice/rows/1/elapsed", json!(1.0)),
        ("/advice/rows/1/runs/0/estimated", json!(true)),
        ("/advice/rows/1/runs/0/model", json!("other")),
        ("/advice/best", json!("CPU")),
        ("/advice/threads", json!(8)),
        ("/advice/context", json!(8192)),
        ("/advice/hardware/adapters", json!([])),
    ] {
        let mut changed = data.clone();
        *changed.pointer_mut(path).unwrap() = value;
        assert!(auto(&changed)?.is_none(), "{path}");
        assert!(stored(&changed).is_none(), "{path}");
    }
    Ok(())
}
