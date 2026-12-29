//! Manual team under a bounded workload, including a real partial response.
//! Only the test emitter is gated. The worker, dispatch, recovery, model,
//! job statuses and token counts all come from the normal service.
use super::super::continuity::{ARMED, STREAMING, stream_gate};
use super::*;

const ROOT: usize = 4;
const ACTIVE: usize = 5;
const WAITING: usize = 6;
const BLOCKED: usize = 7;

fn team(trial: &Trial) -> Result<Value> {
    let owner = trial.app.dispatch(
        "object.save",
        &json!({
            "project":trial.project,"kind":"agent","name":"Coordinator",
            "data":{"instructions":INSTRUCTION,"model":trial.model}
        }),
    )?;
    // Five dependent jobs, leaf to coordinator. Two side jobs depend on
    // the second result. The eighth step must never inherit partial text.
    let keys: Vec<_> = (0..=BLOCKED).map(|_| new_id()).collect();
    let mut steps = vec![];
    for (i, need) in [
        None,
        Some(0usize),
        Some(1),
        Some(2),
        Some(3),
        Some(1),
        Some(1),
        Some(ACTIVE),
    ]
    .iter()
    .enumerate()
    {
        let parent = match i {
            ROOT => "",
            BLOCKED => &keys[ACTIVE],
            ACTIVE | WAITING => &keys[ROOT],
            _ => &keys[i + 1],
        };
        let role = &trial.input["steps"][i % 2];
        let agent = if i == ROOT {
            &owner["id"]
        } else {
            &role["agent"]
        };
        let priority = match i {
            ROOT | WAITING => 8,
            ACTIVE => 3,
            _ => 5,
        };
        let needs: Vec<_> = need.iter().map(|n| &keys[*n]).collect();
        steps.push(
            json!({"id":keys[i],"parent":parent,"agent":agent,"task":role["task"],
            "priority":priority,"needs":needs}),
        );
    }
    let mut doc = json!({
        "kind":"delegation","name":"Synthetic serial team","project":trial.project,
        "data":{"version":1,"goal":trial.input["goal"],"steps":steps}
    });
    let saved = trial.app.dispatch("object.save", &doc)?;
    ensure!(saved["rev"] == 1);
    doc["id"] = json!(id(&saved, "id")?);
    doc["rev"] = saved["rev"].clone();
    Ok(doc)
}

fn request(doc: &Value, index: usize) -> Value {
    json!({"project":doc["project"],"id":doc["id"],"rev":doc["rev"],
        "step":doc["data"]["steps"][index]["id"],"shared":[]})
}

fn base(doc: &Value, index: usize) -> String {
    format!(
        "{}\n\n{}",
        string(&doc["data"], "goal"),
        string(&doc["data"]["steps"][index], "task")
    )
}

fn next(trial: &Trial, doc: &Value, finished: &mut Vec<Value>) -> Result<()> {
    let index = finished.len();
    let mut req = request(doc, index);
    let text = base(doc, index);
    let source = if let Some(previous) = finished.last() {
        let private = trial.app.dispatch("delegation.preview", &req)?;
        ensure!(private["spec"]["prompt"] == text && private["spec"]["shared"] == json!([]));
        let job = id(previous, "id")?;
        req["shared"] = json!([job]);
        let mut stale = req.clone();
        stale["consent"] = json!(true);
        stale["digest"] = private["digest"].clone();
        ensure!(
            trial.app.dispatch("delegation.start", &stale).is_err(),
            "Changed sharing was accepted"
        );
        json!({"name":format!("Job {job}"),"text":previous["result"]["text"]})
    } else {
        req["note"] = trial.input["note"].clone();
        json!({"name":"Fixture","text":SOURCE})
    };
    let expected = connectors::reference_prompt(&text, &[source]);
    let (launch, preview) = reviewed(trial, &req, &expected)?;
    let step = &doc["data"]["steps"][index];
    ensure!(preview["spec"]["agent"] == step["agent"] && preview["priority"] == step["priority"]);
    ensure!(preview["spec"]["noteSource"].is_null() == (index != 0));
    let row = complete(trial, &launch, &preview)?;
    ensure!(finished.iter().all(|other| other["id"] != row["id"]));
    finished.push(row);
    Ok(())
}

fn revise(trial: &Trial, doc: &mut Value) -> Result<()> {
    let (mut old, _) = reviewed(trial, &request(doc, 2), &base(doc, 2))?;
    let mut rewritten = doc.clone();
    rewritten["data"]["steps"][0]["task"] = json!("Replace assigned work.");
    ensure!(trial.app.dispatch("object.save", &rewritten).is_err());
    // Editing an unassigned step is legal. Neither a stale revision nor a
    // new revision paired with the old digest can authorize the changed job.
    doc["data"]["steps"][2]["priority"] = json!(8);
    let saved = trial.app.dispatch("object.save", doc)?;
    ensure!(saved["id"] == doc["id"] && saved["rev"] == 2);
    doc["rev"] = saved["rev"].clone();
    ensure!(trial.app.dispatch("delegation.start", &old).is_err());
    old["rev"] = saved["rev"].clone();
    ensure!(trial.app.dispatch("delegation.start", &old).is_err());
    let fresh = trial.app.dispatch("delegation.preview", &request(doc, 2))?;
    ensure!(fresh["digest"] != old["digest"] && fresh["priority"] == 8);
    ensure!(
        trial.snapshot()?["jobs"]
            .as_array()
            .is_some_and(|rows| rows.len() == 2)
    );
    Ok(())
}

fn row<'a>(view: &'a Value, job: &str, status: &str, attempt: u64) -> Result<&'a Value> {
    let found = view["jobs"]
        .as_array()
        .context("Missing jobs")?
        .iter()
        .find(|item| item["id"] == job)
        .context("Fixture job missing")?;
    ensure!(
        found["status"] == status && found["attempt"] == attempt,
        "Unexpected job state or attempt"
    );
    Ok(found)
}

// This never attaches to a product profile. The original, temporary
// Session is closed first so only one worker can own the database.
fn reopen(trial: &mut Trial) -> Result<Arc<AtomicU8>> {
    let root = trial.app.root.clone();
    let engine = trial.app.engine_dir.clone();
    let gate = Arc::new(AtomicU8::new(0));
    trial.app.shutdown()?;
    trial.app = Session(Some(Service::open(
        root,
        engine,
        true,
        stream_gate(gate.clone()),
    )?));
    let view = trial.snapshot()?;
    ensure!(view["paused"] == false && view["stopped"] == false);
    ensure!(trial.app.active.lock().unwrap().is_none() && trial.app.runtime.status().is_null());
    ensure!(view["settings"]["model"] == trial.model && view["settings"]["backend"] == "CPU");
    Ok(gate)
}

// A bounded pause on a synchronous, nonempty chunk makes a stop on even
// the fastest model deterministic. Release it on every early return too.
struct Stream<'a>(&'a AtomicU8);

impl Drop for Stream<'_> {
    fn drop(&mut self) {
        self.0.store(0, SeqCst);
    }
}

impl<'a> Stream<'a> {
    fn arm(gate: &'a AtomicU8) -> Result<Self> {
        ensure!(gate.compare_exchange(0, ARMED, SeqCst, SeqCst).is_ok());
        Ok(Self(gate))
    }

    fn wait(&self, trial: &Trial, job: &str, attempt: u64) -> Result<()> {
        while self.0.load(SeqCst) == ARMED {
            let view = trial.snapshot()?;
            ensure!(view["paused"] == false && view["stopped"] == false);
            ensure!(
                view["jobs"]
                    .as_array()
                    .is_some_and(|rows| rows.iter().any(|entry| {
                        entry["id"] == job
                            && matches!(string(entry, "status"), "queued" | "running")
                    })),
                "Job ended before a live chunk"
            );
            thread::sleep(Duration::from_millis(60));
        }
        ensure!(
            self.0.load(SeqCst) == STREAMING,
            "Timed out waiting for a live chunk"
        );
        ensure!(
            trial
                .app
                .active
                .lock()
                .unwrap()
                .as_ref()
                .is_some_and(|a| a.id == job)
        );
        let status = trial.app.runtime.status();
        ensure!(
            status["model"] == trial.model
                && status["backend"] == "CPU"
                && status["threads"] == 1
                && status["context"] == 1024
        );
        row(&trial.snapshot()?, job, "running", attempt)?;
        Ok(())
    }

    fn interrupt(self, trial: &Trial, action: &str) -> Result<Value> {
        let result = trial.app.dispatch("global", &json!({"action":action}));
        let state = self.0.swap(0, SeqCst);
        result?;
        ensure!(
            state == STREAMING,
            "The callback timed out before the request finished"
        );
        loop {
            let view = trial.snapshot()?;
            ensure!(view["paused"] == true && view["stopped"] == (action == "stop"));
            if trial.app.active.lock().unwrap().is_none() {
                ensure!(trial.app.runtime.status().is_null());
                // Read again after the worker's final transaction has committed.
                return trial.snapshot();
            }
            thread::sleep(Duration::from_millis(20));
        }
    }
}

fn side_jobs(trial: &mut Trial, doc: &Value, gate: &AtomicU8) -> Result<(String, String)> {
    let (active, preview) = reviewed(trial, &request(doc, ACTIVE), &base(doc, ACTIVE))?;
    let (pending, _) = reviewed(trial, &request(doc, 2), &base(doc, 2))?;
    let stream = Stream::arm(gate)?;
    let start = trial.app.dispatch("delegation.start", &active)?;
    let job = id(&start, "id")?;
    stream.wait(trial, job, 1)?;
    let paused = stream.interrupt(trial, "pause")?;
    let saved = row(&paused, job, "paused", 1)?;
    ensure!(saved["spec"] == preview["spec"]);
    trial.events(job, &["queued", "running", "paused"])?;
    ensure!(trial.app.dispatch("delegation.start", &pending).is_err());
    let mut blocked = request(doc, BLOCKED);
    blocked["shared"] = json!([job]);
    ensure!(trial.app.dispatch("delegation.preview", &blocked).is_err());

    // A job-level retry during a global pause only queues work. Closing
    // cleanly with that row pending exercises the startup recovery path
    // without killing a process or injecting synthetic job statuses.
    let retry = json!({"project":trial.project,"id":job,"action":"resume"});
    trial.app.dispatch("job.action", &retry)?;
    let held = trial.snapshot()?;
    ensure!(held["paused"] == true && held["stopped"] == false);
    row(&held, job, "queued", 1)?;
    ensure!(trial.app.active.lock().unwrap().is_none() && trial.app.runtime.status().is_null());
    let gate = reopen(trial)?;
    let restored = trial.snapshot()?;
    let interrupted = row(&restored, job, "interrupted", 1)?;
    ensure!(interrupted["spec"] == saved["spec"] && interrupted["result"] == saved["result"]);
    ensure!(trial.app.dispatch("delegation.start", &active).is_err());
    ensure!(trial.app.dispatch("delegation.preview", &blocked).is_err());

    // Resume exactly the reviewed job. A queued higher-priority job must
    // not open a second inference lane or finish before global stop.
    let (waiting, wait_preview) = reviewed(trial, &request(doc, WAITING), &base(doc, WAITING))?;
    let stream = Stream::arm(&gate)?;
    trial.app.dispatch("job.action", &retry)?;
    stream.wait(trial, job, 2)?;
    let second = trial.app.dispatch("delegation.start", &waiting)?;
    let queued = id(&second, "id")?;
    ensure!(job != queued);
    let loaded = trial.snapshot()?;
    let running = row(&loaded, job, "running", 2)?;
    let waiting_row = row(&loaded, queued, "queued", 0)?;
    ensure!(running["spec"] == preview["spec"] && running["priority"] == 3);
    ensure!(waiting_row["spec"] == wait_preview["spec"] && waiting_row["priority"] == 8);
    let stopped = stream.interrupt(trial, "stop")?;
    row(&stopped, job, "cancelled", 2)?;
    row(&stopped, queued, "cancelled", 0)?;
    ensure!(
        stopped["jobs"]
            .as_array()
            .is_some_and(|rows| rows.len() == 4)
    );
    let (fresh, _) = reviewed(trial, &request(doc, 2), &base(doc, 2))?;
    ensure!(trial.app.dispatch("delegation.start", &fresh).is_err());
    ensure!(trial.app.dispatch("job.action", &retry).is_err());

    trial.app.dispatch("global", &json!({"action":"resume"}))?;
    let ready = trial.snapshot()?;
    ensure!(ready["stopped"] == false && ready["paused"] == false);
    ensure!(ready["jobs"] == stopped["jobs"] && trial.app.runtime.status().is_null());
    for req in [&active, &waiting] {
        ensure!(trial.app.dispatch("delegation.start", req).is_err());
    }
    for id in [job, queued] {
        ensure!(
            trial
                .app
                .dispatch(
                    "job.action",
                    &json!({
                        "project":trial.project,"id":id,"action":"resume"
                    })
                )
                .is_err()
        );
    }
    ensure!(trial.app.dispatch("delegation.preview", &blocked).is_err());
    Ok((job.to_owned(), queued.to_owned()))
}

fn drive(trial: &mut Trial) -> Result<()> {
    trial.idle()?;
    let gate = reopen(trial)?;
    let mut doc = team(trial)?;
    for index in 1..=BLOCKED {
        ensure!(
            trial
                .app
                .dispatch("delegation.preview", &request(&doc, index))
                .is_err()
        );
    }
    trial.idle()?;
    let mut finished = vec![];
    next(trial, &doc, &mut finished)?;
    next(trial, &doc, &mut finished)?;
    revise(trial, &mut doc)?;
    let (active, waiting) = side_jobs(trial, &doc, &gate)?;

    // Only the direct predecessor is eligible for sharing, never an older
    // ancestor, another branch, or text from a partially cancelled attempt.
    let mut third = request(&doc, 2);
    for other in [id(&finished[0], "id")?, active.as_str(), waiting.as_str()] {
        third["shared"] = json!([other]);
        ensure!(trial.app.dispatch("delegation.preview", &third).is_err());
    }
    for _ in 2..=ROOT {
        next(trial, &doc, &mut finished)?;
    }
    ensure!(finished.len() == 5);
    trial.reopen()?;
    let stored = trial.app.dispatch(
        "object.read",
        &json!({
            "project":trial.project,"id":doc["id"]
        }),
    )?;
    ensure!(stored["data"] == doc["data"] && stored["rev"] == 2);
    let view = trial.snapshot()?;
    ensure!(view["jobs"].as_array().is_some_and(|rows| rows.len() == 7));
    ensure!(
        view["notes"]
            .as_array()
            .is_some_and(|notes| notes.len() == 1)
    );
    let note = trial.app.dispatch(
        "note.read",
        &json!({
            "project":trial.project,"id":trial.input["note"]
        }),
    )?;
    ensure!(note["content"] == SOURCE && note["rev"] == 1);
    for prior in &finished {
        let job = id(prior, "id")?;
        ensure!(
            row(&view, job, "done", 1)? == prior,
            "Finished assignment changed on reopen"
        );
        trial.events(job, &["queued", "running", "done"])?;
    }
    row(&view, &active, "cancelled", 2)?;
    row(&view, &waiting, "cancelled", 0)?;
    trial.events(
        &active,
        &[
            "queued",
            "running",
            "paused",
            "queued",
            "interrupted",
            "queued",
            "running",
            "cancelled",
        ],
    )?;
    trial.events(&waiting, &["queued", "cancelled"])?;

    let log = trial
        .app
        .dispatch("delegation.jobs", &request(&doc, ROOT))?;
    let entries = log.as_array().context("Missing coordinator history")?;
    ensure!(entries.len() == 7);
    for item in entries {
        if item["id"] == finished[ROOT]["id"] {
            ensure!(
                super::same_history_job(item, &finished[ROOT]),
                "Coordinator history changed"
            );
        } else {
            ensure!(item["spec"] == json!({"step":item["spec"]["step"]}));
            if item["id"] == finished[ROOT - 1]["id"] {
                ensure!(
                    item["result"] == finished[ROOT - 1]["result"],
                    "Missing direct dependency"
                );
            } else {
                ensure!(
                    item["result"] == json!({}),
                    "Indirect result leaked into history"
                );
            }
        }
    }
    ensure!(trial.app.runtime.status().is_null());
    Ok(())
}

#[test]
#[ignore = "Explicit serial team QA with two live interruptions and one approved offline CPU fixture."]
fn reviewed_team_recovery_cpu() -> Result<()> {
    ensure!(
        std::env::var("EDEN_TEAM_SOAK_TEST").as_deref() == Ok("1"),
        "Set EDEN_TEAM_SOAK_TEST=1 only for this explicit test"
    );
    exercise(drive)
}
