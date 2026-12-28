//! Disposable profiles only. The first FIFO item has no worker and is never
//! released. No HTTP client, model download, inference or installer can start.
use super::*;
use crate::{
    qwenvision::{PROJECTOR_ID, TEXT_ID},
    util::{DbQuery, set},
};
use std::fs;

struct Fixture {
    s: Arc<Service>,
    scope: Value,
    _tmp: tempfile::TempDir,
}

impl Drop for Fixture {
    fn drop(&mut self) {
        self.s.offline.store(true, SeqCst);
        self.s.close();
        self.s.wait_for_worker_exit(Duration::from_secs(5));
    }
}

impl Fixture {
    fn new() -> Result<Self> {
        let tmp = tempfile::tempdir()?;
        let root = tmp.path().join("Data");
        fs::create_dir(&root)?;
        {
            let db = crate::store::init(&root)?;
            let mut profile = setting(&db, "profile");
            profile["gpuMonitor"] = false.into();
            profile["offline"] = false.into();
            set(&db, "profile", &profile)?;
        }
        let s = Service::open(root, tmp.path().join("unused"), true, Box::new(|_| {}))?;
        s.downloads.enqueue("barrier");
        let project = setting(&*s.conn()?, "project");
        let chat = setting(&*s.conn()?, &format!("chat:{}", project.as_str().unwrap()));
        Ok(Self {
            s,
            scope: json!({"project":project,"chat":chat}),
            _tmp: tmp,
        })
    }
    fn info(&self) -> Result<Value> {
        self.s.dispatch("vision.setupInfo", &self.scope)
    }
    fn request(&self, info: &Value, index: usize) -> Value {
        let group = &info["groups"][index];
        let files = group["files"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|v| v["state"] == "missing");
        let bytes = files
            .clone()
            .map(|f| f["bytes"].as_u64().unwrap())
            .sum::<u64>();
        let ids = files.map(|f| string(f, "id")).collect::<Vec<_>>();
        json!({"project":self.scope["project"], "chat":self.scope["chat"],"profile":info["profile"],
            "ticket":group["ticket"],"engine":group["engine"],"revision":group["revision"],
            "files":ids,"bytes":bytes,"consent":true,"accepted":true})
    }
    fn queue(&self, args: &Value) -> Result<Value> {
        self.s.dispatch("vision.setupQueue", args)
    }
    fn stopped(&self) -> Result<()> {
        self.s.offline.store(true, SeqCst);
        let start = Instant::now();
        while !self.s.transfers.lock().unwrap().is_empty() {
            ensure!(
                start.elapsed() < Duration::from_secs(5),
                "Queue did not close"
            );
            std::thread::sleep(Duration::from_millis(10));
        }
        Ok(())
    }
}

#[test]
fn preview_is_offline_exact_and_never_arms_analysis() -> Result<()> {
    let f = Fixture::new()?;
    f.s.offline.store(true, SeqCst);
    let home = f.s.root.join("Modelli");
    let before = home.exists();
    let info = f.info()?;
    assert_eq!(info["groups"].as_array().unwrap().len(), 2);
    let q = &info["groups"][0];
    assert_eq!(q["engine"], "qwen");
    assert_eq!(q["revision"], "1cd86afb9a95c410a6038ab3b40d8b578c892266");
    assert_eq!(q["license"], "apache-2.0");
    assert_eq!(q["files"][0]["external"], false);
    assert_eq!(q["files"][1]["external"], true);
    assert_eq!(q["files"][0]["id"], TEXT_ID);
    assert_eq!(q["files"][1]["id"], PROJECTOR_ID);
    assert_eq!(f.request(&info, 0)["bytes"], 3_333_461_920u64);
    let hud = &info["groups"][1];
    assert_eq!(hud["engine"], "omni");
    assert_eq!(hud["revision"], "fb003f610597ceb7acf111fe29c8289e4e3ee8e7");
    assert_eq!(hud["license"], "other");
    assert_eq!(hud["files"][0]["id"], DETECTOR_ID);
    assert_eq!(hud["files"][0]["bytes"], 116_430_055);
    assert_eq!(hud["files"][0]["file"], "icon_detect/model.onnx");
    assert_eq!(hud["files"][0]["container"], "ONNX");
    assert!(string(hud, "licensePage").ends_with("/icon_detect/LICENSE"));
    assert!(hex(string(hud, "ticket"), 32) && hex(string(q, "ticket"), 32));
    assert_ne!(q["ticket"], hud["ticket"]);
    assert_eq!(home.exists(), before);
    assert!(!home.join("Pacchetti").exists());
    let mut unexpected = f.scope.clone();
    unexpected["source"] = json!("screen");
    assert!(f.s.dispatch("vision.setupInfo", &unexpected).is_err());
    let forged = json!({"project":f.scope["project"],"chat":f.scope["chat"],"session":q["ticket"]});
    assert!(f.s.dispatch("vision.analyze", &forged).is_err());
    let req = f.request(&info, 0);
    f.s.offline.store(false, SeqCst);
    assert_eq!(f.queue(&req).unwrap_err().to_string(), OFFLINE);
    assert!(f.queue(&req).is_err());
    assert!(!f.s.conn()?.has_row("SELECT 1 FROM transfers", [])?);
    Ok(())
}

#[test]
fn only_the_exact_confirmed_selection_can_spend_a_grant_once() -> Result<()> {
    let f = Fixture::new()?;
    for (field, bad) in [
        ("consent", json!(false)),
        ("accepted", json!("true")),
        ("profile", json!(new_id())),
        ("project", json!(new_id())),
        ("chat", json!(new_id())),
        ("engine", json!("omni")),
        ("files", json!([PROJECTOR_ID, TEXT_ID])),
        ("files", json!([TEXT_ID, TEXT_ID])),
        ("files", json!([TEXT_ID])),
        ("files", json!([])),
        ("bytes", json!(1)),
        ("revision", json!("main")),
        ("path", json!("elsewhere")),
        ("url", json!("foreign")),
    ] {
        let info = f.info()?;
        let req = f.request(&info, 0);
        let mut wrong = req.clone();
        wrong[field] = bad;
        assert!(f.queue(&wrong).is_err(), "{field}");
        assert!(f.queue(&req).is_err(), "Replay after bad {field}");
        assert!(
            f.queue(&f.request(&info, 1)).is_err(),
            "Sibling after bad {field}"
        );
    }
    for wall in [true, false] {
        let req = f.request(&f.info()?, 0);
        {
            let mut slot = f.s.vision.setup.0.lock().unwrap();
            let grant = &mut slot.tickets[0];
            if wall {
                grant.ends_ms = now();
            } else {
                grant.deadline = Instant::now();
            }
        }
        assert!(f.queue(&req).is_err());
    }
    let previous = f.request(&f.info()?, 1);
    let live = f.request(&f.info()?, 1);
    assert!(f.queue(&previous).is_err());
    f.s.vision.revoke_all();
    assert!(f.queue(&live).is_err());
    let chat = f.request(&f.info()?, 0);
    f.s.vision
        .select_chat(string(&f.scope, "project"), &new_id());
    assert!(f.queue(&chat).is_err());
    for flag in [&f.s.paused, &f.s.emergency, &f.s.offline] {
        let req = f.request(&f.info()?, 1);
        flag.store(true, SeqCst);
        assert!(f.queue(&req).is_err());
        flag.store(false, SeqCst);
        assert!(f.queue(&req).is_err());
    }
    assert_eq!(f.s.downloads.view()["waiting"], json!(["barrier"]));
    assert!(!f.s.conn()?.has_row("SELECT 1 FROM transfers", [])?);
    Ok(())
}

#[test]
fn changed_destinations_and_receipts_block_the_entire_selection() -> Result<()> {
    let f = Fixture::new()?;
    let [base, projection] = crate::qwenvision::setup_files()?;
    let path = f.s.external_file(&projection)?;
    let partial = path.with_file_name(format!("{PROJECTOR_ID}.part"));
    for slot in [&path, &partial] {
        let req = f.request(&f.info()?, 0);
        fs::write(slot, b"untouched")?;
        assert!(f.queue(&req).is_err());
        assert_eq!(fs::read(slot)?, b"untouched");
        let info = f.info()?;
        assert_eq!(info["groups"][0]["files"][1]["state"], "review");
        assert!(info["groups"][0]["ticket"].is_null());
        fs::remove_file(slot)?;
    }
    let req = f.request(&f.info()?, 0);
    f.s.transfer_update(&base, 0, "cancelled", "", 0.)?;
    assert!(f.queue(&req).is_err());
    f.s.transfer_update(&projection, 0, "removed", "", 0.)?;
    let offer = f.info()?;
    assert_eq!(offer["groups"][0]["files"][1]["state"], "restore");
    assert!(offer["groups"][0]["ticket"].is_string());
    let req = f.request(&offer, 0);
    assert_eq!(req["files"], json!([TEXT_ID]));
    let mut other = projection.clone();
    other["revision"] = json!("e".repeat(40));
    f.s.transfer_update(&other, 0, "removed", "", 0.)?;
    assert!(f.queue(&req).is_err());
    let changed = f.info()?;
    assert!(changed["groups"][0]["ticket"].is_null());
    assert_eq!(changed["groups"][0]["files"][1]["state"], "review");
    assert_eq!(f.s.downloads.view()["waiting"], json!(["barrier"]));
    Ok(())
}

#[test]
fn removed_or_missing_detector_uses_the_existing_restore_path() -> Result<()> {
    let f = Fixture::new()?;
    let detector = omni::setup_file()?;
    for (phase, n) in [("removed", 0), ("done", 116_430_055)] {
        f.s.transfer_update(&detector, n, phase, "", 0.)?;
        let info = f.info()?;
        let hud = &info["groups"][1];
        assert_eq!(hud["files"][0]["state"], "restore");
        assert!(hud["ticket"].is_null());
        let inventory = f.s.dispatch("model.inventory", &f.scope)?;
        assert_eq!(inventory["restoreVision"][0]["id"], DETECTOR_ID);
    }
    assert_eq!(f.s.downloads.view()["waiting"], json!(["barrier"]));
    Ok(())
}

#[test]
fn queued_pair_and_detector_are_ordinary_data_only_behind_a_permanent_barrier() -> Result<()> {
    let f = Fixture::new()?;
    let info = f.info()?;
    let pair = f.request(&info, 0);
    assert_eq!(f.queue(&pair)?, json!({"queued":2}));
    assert!(f.queue(&pair).is_err());
    assert!(f.queue(&f.request(&info, 1)).is_err());
    let next = f.info()?;
    assert_eq!(next["groups"][0]["files"][0]["state"], "busy");
    assert!(next["groups"][0]["ticket"].is_null());
    assert_eq!(f.queue(&f.request(&next, 1))?, json!({"queued":1}));
    assert_eq!(
        f.s.downloads.view()["waiting"],
        json!(["barrier", TEXT_ID, PROJECTOR_ID, DETECTOR_ID])
    );
    for id in [TEXT_ID, PROJECTOR_ID, DETECTOR_ID] {
        let item = f.s.saved_download(id)?;
        assert!(
            item["ticket"].is_null() && item["component"].is_null() && item["weightkit"].is_null()
        );
        assert_eq!(item["external"], id != TEXT_ID);
        assert!(!f.s.download_path(&item)?.exists());
    }
    f.stopped()?;
    assert!(!f.s.conn()?.has_row("SELECT 1 FROM models", [])?);
    Ok(())
}
