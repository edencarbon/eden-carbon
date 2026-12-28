//! Shared only by the opt-in service probes. The regular test suite
//! cannot create a model fixture or start these workers by accident.
use super::*;

mod voice_call;

pub(super) struct Trial {
    pub(super) app: Session,
    pub(super) project: String,
    pub(super) model: String,
    pub(super) input: Value,
    deadline: Instant,
}

pub(super) fn exercise(run: impl FnOnce(&mut Trial) -> Result<()>) -> Result<()> {
    // Require a single selected test in addition to the environment gates in
    // approved_gguf(). Avoid competing with another opt-in inference test.
    ensure!(
        std::env::args_os().any(|arg| arg == "--exact")
            && std::env::args_os().any(|arg| arg == "--test-threads=1"),
        "Run one exact ignored test with --exact --test-threads=1"
    );
    let (path, model) = approved_gguf()?;
    let temp = tempfile::tempdir()?;
    let engine = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("resources")
        .join("engine");
    let app = Session::open(&temp.path().join("Data"), engine)?;
    ensure!(app.threads() == 1 && app.offline.load(SeqCst));
    ensure!(app.hardware.get().is_none() && app.runtime.status().is_null());
    let imported = app.import_model(&path)?;
    ensure!(imported["id"] == model, "Unexpected test model checksum");
    let input = setup(&app, &model)?;
    let project = id(&input, "project")?.to_owned();
    let options = crate::store::options(&*app.conn()?, &project);
    ensure!(options["model"] == model && options["backend"] == "CPU");
    ensure!(app.resolved_backend(&options) == "CPU");
    ensure!(options["context"] == 1024 && options["budget"] == 2048 && options["limit"] == 48);

    let mut trial = Trial {
        app,
        project,
        model,
        input,
        deadline: Instant::now() + Duration::from_secs(60),
    };
    let result = run(&mut trial);
    // Session::drop also covers early setup failures and assertion unwinds.
    // For ordinary errors and timeouts, verify teardown before returning.
    trial.app.shutdown()?;
    result?;
    trial.in_time()?;
    temp.close()?;
    Ok(())
}

impl Trial {
    fn in_time(&self) -> Result<()> {
        ensure!(
            Instant::now() < self.deadline,
            "CPU probe exceeded 60 seconds"
        );
        Ok(())
    }

    pub(super) fn snapshot(&self) -> Result<Value> {
        self.in_time()?;
        ensure!(self.app.offline.load(SeqCst) && self.app.threads() == 1);
        ensure!(
            self.app.hardware.get().is_none(),
            "Unexpected hardware inventory"
        );
        let view = self.app.dispatch("snapshot", &json!({}))?;
        ensure!(view["project"] == self.project && view["profile"]["offline"] == true);
        ensure!(view["transfers"] == json!([]) && view["messages"] == json!([]));
        ensure!(
            view["models"]
                .as_array()
                .is_some_and(|models| models.len() == 1 && models[0]["id"] == self.model)
        );
        Ok(view)
    }

    pub(super) fn idle(&self) -> Result<()> {
        let view = self.snapshot()?;
        ensure!(
            view["jobs"] == json!([]),
            "A job was created without authorization"
        );
        ensure!(self.app.runtime.status().is_null());
        Ok(())
    }

    fn resident(&self, required: bool) -> Result<()> {
        let status = self.app.runtime.status();
        if required || !status.is_null() {
            ensure!(
                status["backend"] == "CPU"
                    && status["threads"] == 1
                    && status["model"] == self.model
                    && status["context"] == 1024,
                "Unexpected resident server"
            );
        }
        Ok(())
    }

    pub(super) fn events(&self, job: &str, states: &[&str]) -> Result<()> {
        let events = self
            .app
            .dispatch("job.events", &json!({"project":self.project,"id":job}))?;
        let records = events.as_array().context("Missing job events")?;
        ensure!(
            records.len() == states.len()
                && records
                    .iter()
                    .zip(states)
                    .all(|(event, state)| event["status"] == *state),
            "Unexpected job transitions"
        );
        Ok(())
    }

    pub(super) fn wait(&self, job: &str, kind: &str, target: &str) -> Result<Value> {
        loop {
            self.in_time()?;
            self.resident(false)?;
            ensure!(self.app.offline.load(SeqCst) && self.app.hardware.get().is_none());
            ensure!(!self.app.emergency.load(SeqCst) && !self.app.paused.load(SeqCst));
            // Poll only the synthetic row. Release the database lock before
            // touching the active slot or requesting any IPC snapshot.
            let state: String = self.app.conn()?.query_row(
                "SELECT status FROM jobs WHERE project=? AND id=? AND kind=?",
                params![self.project, job, kind],
                |row| row.get(0),
            )?;
            if state == target {
                if self.app.active.lock().unwrap().is_none() {
                    break;
                }
            } else if !matches!(state.as_str(), "queued" | "running") {
                // The fixtures use a private, synthetic workspace. Include the
                // sanitized event so failures can be diagnosed without a dump.
                let info: String = self.app.conn()?.query_row(
                    "SELECT info FROM events WHERE job=? AND status=? ORDER BY rowid DESC LIMIT 1",
                    params![job,state],
                    |row| row.get(0),
                ).unwrap_or_default();
                bail!("Local {kind} job ended in state {state}. {info}");
            }
            thread::sleep(Duration::from_millis(40));
        }
        self.resident(true)?;
        let view = self.snapshot()?;
        let row = view["jobs"]
            .as_array()
            .context("Missing jobs")?
            .iter()
            .find(|row| row["id"] == job)
            .context("Job missing from snapshot")?;
        ensure!(row["kind"] == kind && row["status"] == target && row["attempt"] == 1);
        let spec = &row["spec"];
        ensure!(spec["settings"]["model"] == self.model && spec["settings"]["backend"] == "CPU");
        ensure!(spec["connection"].is_null());
        let metrics = &row["result"]["metrics"];
        ensure!(
            metrics["model"] == self.model
                && metrics["backend"] == "CPU"
                && metrics["context"] == 1024
                && metrics["skipped"] == 0
        );
        let used = metrics["total"].as_u64().context("Missing usage")?;
        ensure!((1..=2048).contains(&used));
        if metrics["estimated"] == false {
            let prompt = metrics["prompt"].as_u64().context("Missing prompt count")?;
            let generated = metrics["output"].as_u64().context("Missing output count")?;
            let limit = row["spec"]["settings"]["limit"]
                .as_u64()
                .context("Missing approved limit")?;
            ensure!((1..=192).contains(&limit));
            ensure!(prompt > 0 && (1..=limit).contains(&generated) && used == prompt + generated);
        } else {
            ensure!(metrics["estimated"] == true, "Unlabelled token estimate");
        }
        required(&row["result"], "text", 2_000_000)?;
        self.events(job, &["queued", "running", target])?;
        Ok(row.clone())
    }

    pub(super) fn reopen(&mut self) -> Result<()> {
        self.in_time()?;
        self.resident(true)?;
        self.app.dispatch("global", &json!({"action":"stop"}))?;
        let stopped = self.snapshot()?;
        ensure!(stopped["stopped"] == true && stopped["paused"] == true);
        ensure!(self.app.runtime.status().is_null() && self.app.active.lock().unwrap().is_none());
        let root = self.app.root.clone();
        self.app.shutdown()?;
        // No engine exists at this path. Reopening durable records must not
        // replay a queued model request or require an active server.
        self.app = Session::open(&root, root.join("NoEngine"))?;
        let view = self.snapshot()?;
        ensure!(view["stopped"] == false && view["paused"] == false);
        ensure!(self.app.runtime.status().is_null());
        Ok(())
    }
}

// Set EDEN_ROUTINE_CPU_TEST=1 and point EDEN_TEST_MODEL at an approved local
// fixture. Select only this test with --ignored --exact --test-threads=1.
#[test]
#[ignore = "Two sequential loads of the same approved GGUF on one CPU thread"]
fn release_resident_cpu() -> Result<()> {
    use std::os::windows::io::{AsRawHandle, OwnedHandle};
    use std::sync::atomic::AtomicU8;
    use windows_sys::Win32::{
        Foundation::{WAIT_OBJECT_0, WAIT_TIMEOUT},
        System::Threading::WaitForSingleObject,
    };

    fn signal(process: &OwnedHandle) -> u32 {
        // SAFETY: the live duplicate refers to the original child even if
        // its PID is recycled. No process enumeration or GPU probe is used.
        unsafe { WaitForSingleObject(process.as_raw_handle(), 0) }
    }

    exercise(|trial| {
        trial.idle()?;
        let app = &trial.app;
        let scope = json!({"project":trial.project});
        let load = || app.dispatch("engine.load", &scope);
        let release = |args: &Value| app.dispatch("engine.unload", args);
        let first = load()?;
        trial.resident(true)?;
        let child = app.runtime.resident_handle()?;
        ensure!(signal(&child) == WAIT_TIMEOUT);
        let mut target = json!({
            "project":trial.project, "chat":trial.snapshot()?["chat"],
            "model":trial.model, "generation":id(&first, "generation")?
        });
        ensure!(load()?["generation"] == first["generation"]);
        {
            let _lane = app.runtime.lane.lock().unwrap();
            ensure!(release(&target).is_err());
        }
        // Exercise the gap between a job's stages, when the lane is free.
        *app.active.lock().unwrap() = Some(crate::jobs::Active {
            id: crate::util::new_id(),
            project: trial.project.clone(),
            flag: Arc::new(AtomicU8::new(0)),
        });
        let blocked = release(&target);
        *app.active.lock().unwrap() = None;
        ensure!(blocked.is_err());
        let mut wrong = target.clone();
        wrong["model"] = json!(FAKE);
        ensure!(release(&wrong).is_err());
        ensure!(signal(&child) == WAIT_TIMEOUT && app.runtime.is_loaded(&trial.model));
        ensure!(release(&target)?.is_null());
        ensure!(signal(&child) == WAIT_OBJECT_0 && !app.runtime.is_loaded(&trial.model));
        trial.idle()?;
        ensure!(release(&target).is_err());
        ensure!(release(&scope)?.is_null());

        // A stale click must not stop even a reload of the exact same file.
        let second = load()?;
        trial.resident(true)?;
        let another = app.runtime.resident_handle()?;
        ensure!(first["generation"] != second["generation"]);
        ensure!(release(&target).is_err() && signal(&another) == WAIT_TIMEOUT);
        target["generation"] = second["generation"].clone();
        ensure!(release(&target)?.is_null() && signal(&another) == WAIT_OBJECT_0);
        trial.idle()
    })
}
