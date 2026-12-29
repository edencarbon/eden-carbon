//! tests/coordinator-plan.mjs reconstructs this exact reviewed draft from
//! the synthetic goal via the real recommender, handoff and form serializer.
use super::{
    cpu_probe::{Trial, exercise},
    *,
};

const PLAN: &str = include_str!("../../../../tests/fixtures/coordinator-plan.json");
const ROLES: [&str; 3] = ["A02", "A05", "A06"];

fn review(trial: &Trial) -> Result<Value> {
    let mut request: Value = serde_json::from_str(PLAN)?;
    ensure!(request.get("note") == Some(&Value::Null) && request["saveNote"] == false);
    ensure!(request.as_object().is_some_and(|fields| fields.len() == 4));
    request["project"] = json!(trial.project);
    // Some small models elaborate on the task instead of answering in a word.
    // Reserve room for a complete turn, keeping the shared 2048-token budget.
    let mut settings = trial.snapshot()?["settings"].clone();
    settings["limit"] = json!(192);
    // Use the ordinary balanced temperature, with the fixture's fixed seed.
    // Greedy decoding can repeat the same unfinished list on small models.
    settings["temperature"] = json!(0.55);
    settings["instructions"] = json!(
        "Compare only the colors of the samples. Your entire response should be a single color word."
    );
    trial.app.store(
        "options",
        &json!({"project":trial.project,"value":settings}),
    )?;
    ensure!(trial.app.dispatch("routine.start", &request).is_err());
    let preview = trial.app.dispatch("routine.preview", &request)?;
    ensure!(preview["goal"] == request["goal"] && preview["budget"] == 2048);
    ensure!(preview["note"].is_null() && preview["saveNote"] == false);
    let steps = preview["steps"].as_array().context("Missing plan")?;
    ensure!(steps.len() == ROLES.len());
    for (i, step) in steps.iter().enumerate() {
        ensure!(step["agent"] == ROLES[i] && step["task"] == request["steps"][i]["task"]);
        ensure!(step["model"] == trial.model && step["context"] == 1024 && step["limit"] == 192);
    }
    trial.idle()?;
    request["ticket"] = preview["ticket"].clone();
    request["digest"] = preview["digest"].clone();
    request["consent"] = json!(true);
    Ok(request)
}

#[test]
#[ignore = "Reviewed coordinator plan on one approved local GGUF, one CPU thread"]
fn reviewed_coordinator_plan_cpu() -> Result<()> {
    exercise(|trial| {
        let request = review(trial)?;
        let mut run = trial.app.dispatch("routine.start", &request)?;
        run["project"] = json!(trial.project);
        ensure!(trial.app.dispatch("routine.start", &request).is_err());
        let mut spent = 0u64;
        let mut sources = Vec::new();
        for (i, role) in ROLES.into_iter().enumerate() {
            // The normal worker queues a successor only after completing its predecessor.
            let current = details(&trial.app, &run)?;
            let job = id(&current["steps"][i], "job")?;
            let row = trial
                .wait(job, "routine", "done")
                .with_context(|| format!("Stage {role}"))?;
            let spec = &row["spec"];
            ensure!(row["parent"] == run["id"] && spec["agent"] == role);
            ensure!(spec["routineIndex"] == i as u64 && spec["spent"] == spent);
            ensure!(spec["settings"]["budget"] == 2048 - spent);
            ensure!(spec.get("prompt").is_none() && spec.get("frozen").is_none());
            // The public snapshot redacts prompts. Read only the temporary job.
            let prompt: String = trial.app.conn()?.query_row(
                "SELECT json_extract(spec,'$.prompt') FROM jobs WHERE project=? AND id=?",
                params![trial.project, job],
                |row| row.get(0),
            )?;
            let task = string(&request["steps"][i], "task");
            let input = format!("{}\n\n{task}", string(&request, "goal"));
            ensure!(prompt == connectors::reference_prompt(&input, &sources));
            let output = &row["result"]["text"];
            let detail = details(&trial.app, &run)?;
            ensure!(detail["steps"][i]["text"] == *output);
            sources = vec![json!({"name":format!("Step {}", i + 1),"text":output})];
            spent += row["result"]["metrics"]["total"]
                .as_u64()
                .context("Usage")?;
            ensure!(spent <= 2048);
        }
        let result = details(&trial.app, &run)?;
        ensure!(result["status"] == "done" && result["used"] == spent);
        ensure!(result["noteId"].is_null() && result["saveNote"] == false);
        trial.reopen()?;
        // A selected answer must survive reopening without a server or a replay.
        let project = json!({"project":trial.project});
        let list = trial.app.dispatch("routine.list", &project)?;
        ensure!(list.as_array().is_some_and(|runs| runs.len() == 1));
        ensure!(list[0]["id"] == run["id"]);
        let summary = list[0]["steps"].as_array().context("Missing summary")?;
        ensure!(summary.len() == ROLES.len());
        for step in summary {
            ensure!(step["text"] == "" && step.get("system").is_none());
        }
        ensure!(details(&trial.app, &run)? == result);
        ensure!(trial.app.dispatch("routine.start", &request).is_err());
        let view = trial.snapshot()?;
        let jobs = view["jobs"].as_array().context("Missing jobs")?;
        ensure!(jobs.len() == ROLES.len());
        for job in jobs {
            ensure!(job["parent"] == run["id"] && job["status"] == "done" && job["attempt"] == 1);
        }
        let notes = view["notes"].as_array().context("Missing notes")?;
        ensure!(notes.len() == 1 && notes[0]["id"] == trial.input["note"] && notes[0]["rev"] == 1);
        ensure!(trial.app.runtime.status().is_null());
        Ok(())
    })
}

// Only the app's normal guide supplies the vocabulary. The synthetic user
// prompt carries no expected tool, arguments, references or prior example.
#[test]
#[ignore = "One local model suggestion in a fresh offline CPU chat. No tool execution."]
fn model_tool_cpu() -> Result<()> {
    // Exercise two real, independent model choices, skipping the UI shortcuts.
    probe_choice("Is the NOCA service running here?", "noca_status")?;
    probe_choice("I would like to see my installed models.", "models")
}

fn probe_choice(question: &str, expected: &str) -> Result<()> {
    exercise(|trial| {
        trial.idle()?;
        let before = trial.snapshot()?;
        let chat = id(&before, "chat")?;
        ensure!(before["settings"]["task"] == "Chat" && before["profile"]["locale"] == "en");
        let sent = trial.app.dispatch(
            "chat.send",
            &json!({
                "project":trial.project, "chat":chat, "text":question, "refs":[], "edenTools":true
            }),
        )?;
        let job = id(&sent, "id")?;
        // Trial::wait is for non-chat jobs. Chat keeps the reply on the
        // assistant message instead of duplicating it in the job result.
        let until = Instant::now() + Duration::from_secs(55);
        loop {
            ensure!(Instant::now() < until, "Tool selection timed out");
            ensure!(trial.app.offline.load(SeqCst) && trial.app.hardware.get().is_none());
            let state: String = trial.app.conn()?.query_row(
                "SELECT status FROM jobs WHERE project=? AND id=? AND kind='chat'",
                params![trial.project, job],
                |row| row.get(0),
            )?;
            match state.as_str() {
                "done" if trial.app.active.lock().unwrap().is_none() => break,
                "queued" | "running" | "done" => thread::sleep(Duration::from_millis(40)),
                _ => bail!("Tool selection chat ended in state {state}"),
            }
        }
        trial.events(job, &["queued", "running", "done"])?;
        let view = trial.app.dispatch("snapshot", &json!({}))?;
        ensure!(view["project"] == trial.project && view["chat"] == chat);
        ensure!(view["profile"]["offline"] == true && view["transfers"] == json!([]));
        let jobs = view["jobs"].as_array().context("Missing chat job")?;
        ensure!(jobs.len() == 1 && jobs[0]["id"] == job && jobs[0]["attempt"] == 1);
        let spec = &jobs[0]["spec"];
        ensure!(spec["connection"].is_null() && spec["refs"] == json!([]));
        let messages = view["messages"].as_array().context("Missing chat")?;
        ensure!(messages.len() == 2 && messages[0]["role"] == "user");
        ensure!(messages[0]["text"] == question && messages[0]["meta"]["refs"] == json!([]));
        let answer = &messages[1];
        ensure!(answer["role"] == "assistant" && answer["status"] == "done");
        ensure!(answer["id"] == sent["message"] && answer["id"] == spec["message"]);
        let metrics = &jobs[0]["result"]["metrics"];
        ensure!(metrics["model"] == trial.model && metrics["backend"] == "CPU");
        let live = trial.app.runtime.status();
        ensure!(live["threads"] == 1 && live["model"] == trial.model && live["backend"] == "CPU");
        ensure!(metrics["total"].as_u64().is_some_and(|n| n > 0));
        ensure!(spec["edenTools"] == true);
        let suggested = string(&answer["meta"], "edenTool");
        let recorded = string(metrics, "edenTool");
        let text = string(answer, "text").trim();
        ensure!(
            suggested == expected
                && recorded == expected
                && text.chars().any(char::is_alphabetic)
                && !text.starts_with("EDEN:")
                && text != expected,
            "Expected {expected}, finish {:?}, message tool {:?}, job tool {:?}, synthetic reply {:?}",
            cut(string(metrics, "finish"), 24),
            cut(suggested, 48),
            cut(recorded, 48),
            cut(text, 160)
        );
        Ok(())
    })
}
