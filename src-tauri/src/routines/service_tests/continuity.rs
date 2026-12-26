//! Explicit single-fixture chat probe. All text is synthetic. No prompt,
//! generated answer, stream fragment, excerpt or token is printed.
use super::*;

const CAPACITY: u64 = 512;
const LIMIT: u64 = 16;
const BUDGET: u64 = 4096;
const FOREIGN: &str = "OTHER-WORKSPACE-ONLY-QA-9376";
const START: &str = "Summarize the attached note in three words.";
const LONG: &str = "Contesto insufficiente";
pub(super) const ARMED: u8 = 1;
pub(super) const STREAMING: u8 = 2;
const TIMED_OUT: u8 = 3;

struct Probe {
    app: Session,
    engine: PathBuf,
    project: String,
    model: String,
    gate: Arc<AtomicU8>,
    deadline: Instant,
}

// The service emits chunks synchronously. Hold only the first nonempty
// callback of the one armed turn until the ordinary cancel handler returns.
// The worker still generates real tokens and stores its own terminal state.
pub(super) fn stream_gate(gate: Arc<AtomicU8>) -> crate::EmitterFn {
    Box::new(move |event| {
        if event["kind"] != "chunk"
            || string(&event, "text").is_empty()
            || gate
                .compare_exchange(ARMED, STREAMING, SeqCst, SeqCst)
                .is_err()
        {
            return;
        }
        let limit = Instant::now() + Duration::from_secs(4);
        while gate.load(SeqCst) == STREAMING && Instant::now() < limit {
            thread::sleep(Duration::from_millis(5));
        }
        let _ = gate.compare_exchange(STREAMING, TIMED_OUT, SeqCst, SeqCst);
    })
}

fn list<'a>(view: &'a Value, key: &str) -> Result<&'a [Value]> {
    Ok(view[key]
        .as_array()
        .context("Missing list in fixture")?
        .as_slice())
}
fn active_chat(view: &Value) -> Result<&Value> {
    list(view, "chats")?
        .iter()
        .find(|row| row["id"] == view["chat"])
        .context("Missing active chat")
}
fn last(view: &Value) -> Result<&Value> {
    list(view, "messages")?.last().context("Missing reply")
}
fn accounting(view: &Value, model: &str) -> Result<()> {
    let mut total = 0;
    let mut estimated = false;
    for row in list(view, "messages")? {
        if row["role"] != "assistant" {
            continue;
        }
        let meta = &row["meta"];
        if row["status"] != "done" {
            ensure!(matches!(string(row, "status"), "cancelled" | "error"));
            ensure!(meta["total"].is_null() && meta["budgetTokens"].is_null());
            continue;
        }
        ensure!(meta["backend"] == "CPU" && meta["model"] == model && meta["context"] == CAPACITY);
        ensure!(meta.get("cloud").is_none() && meta.get("external").is_none());
        let used = meta["total"].as_u64().context("Missing local usage")?;
        let prompt = meta["prompt"].as_u64().context("Missing prompt count")?;
        ensure!(prompt > 0 && prompt <= used && used <= CAPACITY);
        if meta["estimated"] == false {
            let output = meta["output"].as_u64().context("Missing output count")?;
            ensure!((1..=LIMIT).contains(&output) && used == prompt + output);
        } else {
            ensure!(meta["estimated"] == true);
            estimated = true;
        }
        total += used;
    }
    ensure!(total <= BUDGET && view["usage"] == total && view["usageEstimated"] == estimated);
    Ok(())
}

impl Probe {
    fn check(&self) -> Result<()> {
        ensure!(
            Instant::now() < self.deadline,
            "Chat probe exceeded 60 seconds"
        );
        ensure!(self.app.offline.load(SeqCst) && self.app.hardware.get().is_none());
        let status = self.app.runtime.status();
        if !status.is_null() {
            ensure!(
                status["backend"] == "CPU"
                    && status["model"] == self.model
                    && status["threads"] == 1
                    && status["context"] == CAPACITY
            );
        }
        Ok(())
    }

    fn view(&self) -> Result<Value> {
        self.check()?;
        ensure!(self.app.threads() == 1);
        let view = self.app.dispatch("snapshot", &json!({}))?;
        let opts = &view["settings"];
        ensure!(view["project"] == self.project && view["profile"]["offline"] == true);
        ensure!(view["connection"]["active"] != true && list(&view, "transfers")?.is_empty());
        ensure!(
            opts["task"] == "Sintesi" && opts["backend"] == "CPU" && opts["model"] == self.model
        );
        ensure!(opts["limit"] == LIMIT && opts["context"] == CAPACITY && opts["budget"] == BUDGET);
        ensure!(
            !view.to_string().contains(FOREIGN),
            "Out-of-project content in snapshot"
        );
        accounting(&view, &self.model)?;
        Ok(view)
    }

    fn reopen(&mut self, before: &Value) -> Result<Value> {
        self.check()?;
        let root = self.app.root.clone();
        self.app.shutdown()?;
        // Do not write a profile on reopen. Confirm both the offline and
        // single-thread settings were persisted before allowing another turn.
        self.app = Session(Some(Service::open(
            root,
            self.engine.clone(),
            true,
            stream_gate(self.gate.clone()),
        )?));
        let after = self.view()?;
        ensure!(self.app.runtime.status().is_null());
        for key in [
            "project",
            "chat",
            "settings",
            "messages",
            "usage",
            "usageEstimated",
            "contextSummary",
        ] {
            ensure!(
                after[key] == before[key],
                "Unexpected change on reopen: {key}"
            );
        }
        ensure!(active_chat(&after)? == active_chat(before)?);
        ensure!(list(&after, "jobs")?.len() == list(before, "jobs")?.len());
        Ok(after)
    }

    fn await_turn(&self, job: &str, want: &str) -> Result<()> {
        loop {
            self.check()?;
            ensure!(!self.app.emergency.load(SeqCst) && !self.app.paused.load(SeqCst));
            let state: String = self.app.conn()?.query_row(
                "SELECT status FROM jobs WHERE project=? AND id=? AND kind='chat'",
                params![self.project, job],
                |r| r.get(0),
            )?;
            if state == want {
                if self.app.active.lock().unwrap().is_none() {
                    break;
                }
            } else if !matches!(state.as_str(), "queued" | "running") {
                bail!("Unexpected local turn state: {state}");
            }
            thread::sleep(Duration::from_millis(30));
        }
        let events = self
            .app
            .dispatch("job.events", &json!({"project":self.project,"id":job}))?;
        ensure!(events.as_array().is_some_and(|rows| rows.len() == 3
            && rows[0]["status"] == "queued"
            && rows[1]["status"] == "running"
            && rows[2]["status"] == want));
        Ok(())
    }

    fn cancel(&self, job: &str) -> Result<()> {
        while self.gate.load(SeqCst) == ARMED {
            self.check()?;
            let state: String =
                self.app
                    .conn()?
                    .query_row("SELECT status FROM jobs WHERE id=?", [job], |r| r.get(0))?;
            ensure!(
                matches!(state.as_str(), "queued" | "running"),
                "Stream ended before cancellation"
            );
            thread::sleep(Duration::from_millis(5));
        }
        ensure!(
            self.gate.load(SeqCst) == STREAMING,
            "No live stream to cancel"
        );
        let stopped = self.app.dispatch(
            "job.action",
            &json!({
                "project":self.project,"id":job,"action":"cancel"
            }),
        );
        let prior = self.gate.swap(0, SeqCst);
        stopped?;
        ensure!(prior == STREAMING, "Missed first stream fragment");
        Ok(())
    }

    fn turn(&self, before: &Value, text: &str, refs: &Value, want: &str) -> Result<Value> {
        self.check()?;
        let chat = id(before, "chat")?;
        if want == "cancelled" {
            ensure!(self.gate.swap(ARMED, SeqCst) == 0);
        }
        let sent = self.app.dispatch(
            "chat.send",
            &json!({
                "project":self.project,"chat":chat,"text":text,"refs":refs
            }),
        )?;
        let job = id(&sent, "id")?;
        if want == "cancelled" {
            self.cancel(job)?
        }
        self.await_turn(job, want)?;
        let after = self.view()?;
        let old = list(before, "messages")?;
        let rows = list(&after, "messages")?;
        ensure!(after["chat"] == chat && rows.len() == old.len() + 2 && &rows[..old.len()] == old);
        let user = &rows[old.len()];
        let reply = &rows[old.len() + 1];
        ensure!(user["role"] == "user" && user["text"] == text && user["status"] == "done");
        ensure!(user["meta"]["refs"] == *refs);
        ensure!(
            reply["role"] == "assistant"
                && reply["id"] == sent["message"]
                && reply["status"] == want
        );
        let jobs = list(&after, "jobs")?;
        ensure!(jobs.len() == list(before, "jobs")?.len() + 1);
        let item = jobs
            .iter()
            .find(|row| row["id"] == job)
            .context("Chat job missing")?;
        ensure!(item["status"] == want && item["attempt"] == 1);
        let spec = &item["spec"];
        ensure!(spec["settings"] == after["settings"] && spec["connection"].is_null());
        ensure!(
            spec["message"] == reply["id"] && spec["user"] == user["id"] && spec["refs"] == *refs
        );
        if want == "done" {
            ensure!(!self.app.runtime.status().is_null());
            required(reply, "text", 2_000_000)?;
            ensure!(reply["meta"] == item["result"]["metrics"]);
        } else {
            ensure!(before["usage"] == after["usage"]);
            if before["contextSummary"].is_null() {
                ensure!(after["contextSummary"].is_null());
            } else {
                ensure!(after["contextSummary"]["through"] == before["contextSummary"]["through"]);
                ensure!(after["contextSummary"]["tailJob"] == job);
            }
            if want == "error" {
                ensure!(string(&reply["meta"], "reason").starts_with(LONG));
                ensure!(string(&item["result"], "error").starts_with(LONG));
            } else {
                ensure!(self.app.runtime.status().is_null());
            }
        }
        Ok(after)
    }
}

fn source_scope(probe: &Probe) -> Result<(Value, Value)> {
    let app = &probe.app;
    let here = probe.view()?;
    let other = list(&here, "projects")?
        .iter()
        .find(|row| row["id"] != probe.project)
        .context("Missing second synthetic project")?;
    let other_id = id(other, "id")?;
    app.dispatch("project.select", &json!({"project":other_id}))?;
    let there = app.dispatch("snapshot", &json!({}))?;
    let foreign = app.dispatch(
        "note.save",
        &json!({
            "project":other_id,"title":"Fixture","content":FOREIGN
        }),
    )?;
    app.dispatch(
        "draft",
        &json!({
            "project":other_id,"chat":there["chat"],"text":FOREIGN,"refs":[]
        }),
    )?;
    app.dispatch("project.select", &json!({"project":probe.project}))?;
    // Same title, different project. Only a scoped ID can identify the source.
    let note = app.dispatch(
        "note.save",
        &json!({
            "project":probe.project,"title":"Fixture","content":"Synthetic QA. The sky is blue."
        }),
    )?;
    let refs = json!([{"id":note["id"],"type":"note","name":"Fixture"}]);
    app.dispatch(
        "draft",
        &json!({
            "project":probe.project,"chat":here["chat"],"text":START,"refs":refs
        }),
    )?;
    let draft = probe.view()?;
    ensure!(active_chat(&draft)?["draft"] == START && active_chat(&draft)?["refs"] == refs);
    for rejected in [
        json!({"id":foreign["id"],"type":"note","name":"Fixture"}),
        json!({"id":there["chat"],"type":"chat","name":"Fixture"}),
    ] {
        ensure!(
            app.dispatch(
                "chat.send",
                &json!({
                    "project":probe.project,"chat":here["chat"],"text":START,"refs":[rejected]
                })
            )
            .is_err(),
            "Out-of-project reference accepted"
        );
        let unchanged = probe.view()?;
        ensure!(active_chat(&unchanged)? == active_chat(&draft)?);
        ensure!(unchanged["messages"] == json!([]) && unchanged["jobs"] == json!([]));
        ensure!(app.runtime.status().is_null());
    }
    Ok((draft, refs))
}

fn saturated(probe: &Probe) -> Result<Value> {
    let (fresh, refs) = source_scope(probe)?;
    let first = probe.turn(&fresh, START, &refs, "done")?;
    ensure!(first["contextSummary"].is_null() && active_chat(&first)?["draft"] == "");
    // Both supported tokenizers represent the common space-prefixed word
    // compactly. Assert saturation using measured metadata, not word count.
    let padding = " blue".repeat(340);
    let second_prompt = format!("Sample B.{padding}\nSummarize the repeated colour in one word.");
    let third_prompt = format!("Sample C.{padding}\nSummarize this colour list in one word.");
    let second = probe.turn(&first, &second_prompt, &json!([]), "done")?;
    let third = probe.turn(&second, &third_prompt, &json!([]), "done")?;
    let reply = last(&third)?;
    let marker = &third["contextSummary"];
    ensure!(
        reply["meta"]["skipped"] == 4,
        "Old pairs must leave the model window only"
    );
    ensure!(marker["capacity"] == CAPACITY && marker["used"] == reply["meta"]["total"]);
    ensure!(
        marker["used"]
            .as_u64()
            .is_some_and(|n| n * 4 >= CAPACITY * 3 && n <= CAPACITY)
    );
    ensure!(marker["estimated"] == reply["meta"]["estimated"] && marker["through"] == reply["id"]);
    ensure!(marker["project"] == probe.project && marker["chat"] == third["chat"]);
    ensure!(marker["revision"] == 0 && marker["revoked"] == false);
    ensure!(third["usage"].as_u64().is_some_and(|n| n > CAPACITY));
    let excerpt = probe.app.dispatch("context.read", marker)?;
    ensure!(!excerpt.to_string().contains(FOREIGN));
    let pairs = list(&third, "messages")?;
    let items = list(&excerpt, "items")?;
    ensure!(pairs.len() == 6 && items.len() == pairs.len());
    for (message, item) in pairs.iter().zip(items) {
        let body = string(message, "text");
        ensure!(item["id"] == message["id"] && item["role"] == message["role"]);
        ensure!(item["text"] == body.chars().take(480).collect::<String>());
        ensure!(item["truncated"] == (body.chars().count() > 480));
    }
    ensure!(items[4]["truncated"] == true);
    let mut full = marker.clone();
    full["id"] = items[4]["id"].clone();
    full["digest"] = excerpt["digest"].clone();
    ensure!(probe.app.dispatch("context.source", &full)?["text"] == third_prompt);
    full["digest"] = Value::Null;
    ensure!(probe.app.dispatch("context.source", &full).is_err());
    let failed = probe.turn(
        &third,
        &format!("Excluded failed input.{}", " blue".repeat(900)),
        &json!([]),
        "error",
    )?;
    let next = &failed["contextSummary"];
    ensure!(probe.app.dispatch("context.read", marker).is_err());
    let retained = probe.app.dispatch("context.read", next)?;
    ensure!(retained["items"] == excerpt["items"] && retained["digest"] != excerpt["digest"]);
    ensure!(!retained.to_string().contains("Excluded failed input."));
    Ok(failed)
}

fn handoff(probe: &mut Probe, original: &Value) -> Result<Value> {
    let mut toggle = original["contextSummary"].clone();
    ensure!(probe.app.dispatch("context.revoke", &toggle).is_err());
    toggle["consent"] = json!(true);
    probe.app.dispatch("context.revoke", &toggle)?;
    let revoked = probe.view()?;
    ensure!(revoked["contextSummary"]["revoked"] == true);
    let reopened = probe.reopen(&revoked)?;
    let mut enable = reopened["contextSummary"].clone();
    ensure!(probe.app.dispatch("context.read", &enable).is_err());
    enable["consent"] = json!(true);
    probe.app.dispatch("context.enable", &enable)?;
    let resumed = probe.view()?;
    let marker = &resumed["contextSummary"];
    ensure!(marker["revoked"] == false && marker["revision"] == 2);
    ensure!(probe.app.dispatch("context.read", &toggle).is_err());
    let excerpt = probe.app.dispatch("context.read", marker)?;
    let reviewed = list(&resumed, "messages")?
        .iter()
        .find(|row| row["id"] == marker["through"])
        .context("Missing reviewed answer")?;
    let draft = format!(
        "Summarize this earlier reply in one word.\n{}",
        string(reviewed, "text").trim()
    );
    let mut request = json!({
        "project":probe.project,"chat":resumed["chat"],"draft":draft,
        "contextSource":{"through":marker["through"],"revision":marker["revision"],"digest":excerpt["digest"],
        "tailJob":marker["tailJob"]}
    });
    ensure!(
        probe.app.dispatch("chat.new", &request).is_err(),
        "No excerpt consent"
    );
    ensure!(probe.view()?["chat"] == resumed["chat"]);
    request["contextSource"]["consent"] = json!(true);
    let new = probe.app.dispatch("chat.new", &request)?;
    let created = probe.view()?;
    ensure!(created["chat"] == new["id"] && created["chat"] != original["chat"]);
    ensure!(
        active_chat(&created)?["draft"] == draft && active_chat(&created)?["refs"] == json!([])
    );
    ensure!(
        created["usage"] == 0
            && created["messages"] == json!([])
            && created["contextSummary"].is_null()
    );
    ensure!(created["jobs"] == resumed["jobs"]);
    probe.app.dispatch(
        "chat.select",
        &json!({"project":probe.project,"chat":original["chat"]}),
    )?;
    ensure!(
        probe.app.dispatch("chat.new", &request).is_err(),
        "Reused excerpt grant"
    );
    let old = probe.view()?;
    ensure!(old["messages"] == original["messages"] && old["usage"] == original["usage"]);
    ensure!(old["contextSummary"]["revision"] == 3);
    probe.app.dispatch(
        "chat.select",
        &json!({"project":probe.project,"chat":new["id"]}),
    )?;
    let selected = probe.view()?;
    ensure!(probe.app.runtime.status().is_null());
    probe.reopen(&selected)
}

fn run(probe: &mut Probe) -> Result<()> {
    let original = saturated(probe)?;
    let fresh = handoff(probe, &original)?;
    let reviewed = string(active_chat(&fresh)?, "draft");
    let initial = probe.turn(&fresh, reviewed, &json!([]), "done")?;
    ensure!(last(&initial)?["meta"]["skipped"] == 0 && initial["contextSummary"].is_null());
    // Valid UI-sized input, far beyond this model window. It must remain
    // recoverable verbatim from chat history even after an engine-side error.
    let long = format!(
        "Synthetic oversized turn.{}\nEnd of synthetic turn.",
        " blue".repeat(900)
    );
    let failed = probe.turn(&initial, &long, &json!([]), "error")?;
    ensure!(failed["messages"][2]["text"] == long && failed["messages"][3]["text"] == "");
    let message = last(&failed)?;
    let job = list(&failed, "jobs")?
        .iter()
        .find(|job| job["spec"]["message"] == message["id"])
        .context("Missing failed turn")?;
    let restore = json!({"project":probe.project, "chat":failed["chat"],"text":long,"refs":[],
        "expectedRecovery":{"job":job["id"], "user":failed["messages"][2]["id"],
           "message":message["id"],"consent":true}});
    probe.app.dispatch("draft", &restore)?;
    ensure!(probe.app.dispatch("draft", &restore).is_err());
    let edited = probe.view()?;
    ensure!(active_chat(&edited)?["draft"] == long);
    ensure!(edited["messages"] == failed["messages"] && edited["jobs"] == failed["jobs"]);
    probe.app.dispatch(
        "draft",
        &json!({"project":probe.project, "chat":failed["chat"],
        "text":"","refs":[]}),
    )?;
    let cancelled = probe.turn(
        &failed,
        "Summarize this sentence. Red birds fly fast.",
        &json!([]),
        "cancelled",
    )?;
    let persisted = probe.reopen(&cancelled)?;
    ensure!(
        persisted["messages"][2]["text"] == long
            && persisted["messages"][5]["status"] == "cancelled"
    );
    let recovered = probe.turn(
        &persisted,
        "Summarize in one word. Snow is white.",
        &json!([]),
        "done",
    )?;
    ensure!(
        last(&recovered)?["meta"]["skipped"] == 0,
        "Failed or cancelled pair reached model input"
    );
    ensure!(recovered["contextSummary"].is_null() && recovered["messages"][2]["text"] == long);
    probe.app.dispatch("global", &json!({"action":"stop"}))?;
    ensure!(probe.app.runtime.status().is_null());
    ensure!(probe.app.dispatch("chat.send",&json!({
        "project":probe.project,"chat":recovered["chat"],"text":"Must stay stopped.","refs":[]
    })).is_err());
    let stopped = probe.view()?;
    ensure!(stopped["stopped"] == true && stopped["messages"] == recovered["messages"]);
    ensure!(stopped["jobs"] == recovered["jobs"]);
    probe.app.dispatch(
        "chat.select",
        &json!({"project":probe.project,"chat":original["chat"]}),
    )?;
    let final_view = probe.view()?;
    ensure!(
        final_view["messages"] == original["messages"] && final_view["usage"] == original["usage"]
    );
    Ok(())
}

#[test]
#[ignore = "Explicit approved GGUF only. One CPU thread, one test process, synthetic chats."]
fn saturated_local_chat_cpu() -> Result<()> {
    ensure!(
        std::env::args_os().any(|a| a == "--exact")
            && std::env::args_os().any(|a| a == "--test-threads=1")
    );
    let (path, model) = approved_gguf()?;
    let temp = tempfile::tempdir()?;
    let engine = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("resources")
        .join("engine");
    let app = Session::open(&temp.path().join("Data"), engine.clone())?;
    ensure!(app.threads() == 1 && app.offline.load(SeqCst) && app.hardware.get().is_none());
    ensure!(
        app.import_model(&path)?["id"] == model,
        "Unexpected test model checksum"
    );
    let project = setting(&*app.conn()?, "project")
        .as_str()
        .context("Missing project")?
        .to_owned();
    let options = json!({
        "model":model,"backend":"CPU","task":"Sintesi","mode":"Diretta",
        "context":CAPACITY,"budget":BUDGET,"limit":LIMIT,"seed":1,
        "temperature":0.0,"instructions":""
    });
    app.dispatch("options", &json!({"project":project,"value":options}))?;
    ensure!(app.resolved_backend(&options) == "CPU");
    let mut probe = Probe {
        app,
        engine,
        project,
        model,
        gate: Arc::new(AtomicU8::new(0)),
        deadline: Instant::now() + Duration::from_secs(60),
    };
    let result = run(&mut probe);
    probe.gate.store(0, SeqCst);
    probe.app.shutdown()?;
    result?;
    ensure!(
        Instant::now() < probe.deadline,
        "Chat probe exceeded 60 seconds"
    );
    temp.close()?;
    Ok(())
}
