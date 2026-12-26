//! Opt-in proof of a real tokenizer denial, manual funding, two dependent
//! answers and durable counts. Reuses all of the existing CPU fixture guards.
use super::*;

fn state(trial: &Trial, job: &str, target: &str, attempt: u64) -> Result<Value> {
    loop {
        let view = trial.snapshot()?;
        ensure!(view["paused"] == false && view["stopped"] == false);
        let row = view["jobs"]
            .as_array()
            .context("Missing jobs")?
            .iter()
            .find(|row| row["id"] == job)
            .context("Missing assignment")?;
        if row["status"] == target {
            if trial.app.active.lock().unwrap().is_none() {
                let resident = trial.app.runtime.status();
                ensure!(
                    resident["backend"] == "CPU"
                        && resident["threads"] == 1
                        && resident["context"] == 1024
                        && resident["model"] == trial.model
                );
                ensure!(row["attempt"] == attempt);
                return Ok(row.clone());
            }
        } else {
            ensure!(
                matches!(string(row, "status"), "queued" | "running"),
                "Unexpected state"
            );
        }
        thread::sleep(Duration::from_millis(60));
    }
}

fn metered(trial: &mut Trial) -> Result<()> {
    let source = new_id();
    let lead = new_id();
    let mut doc = json!({
        "project":trial.project,"kind":"delegation","name":"Synthetic metered team",
        "data":{"version":1,"goal":"One word.","teamBudget":48,"steps":[
            {"id":source,"agent":trial.input["steps"][0]["agent"],"task":"Say BLUE.",
             "priority":5,"parent":lead,"needs":[]},
            {"id":lead,"agent":trial.input["steps"][1]["agent"],"task":"Repeat the word.",
             "priority":8,"parent":"","needs":[source]}
        ]}
    });
    let team = trial.app.dispatch("object.save", &doc)?;
    doc["id"] = team["id"].clone();
    doc["rev"] = team["rev"].clone();
    let mut first = json!({"project":trial.project,"id":team["id"],"rev":1,
        "step":source,"shared":[],"usage":true});
    // A reply limit of 48 cannot fit in 48 together with nonempty input.
    ensure!(trial.app.dispatch("delegation.preview", &first).is_err());
    trial.idle()?;
    doc["data"]["teamBudget"] = json!(49);
    let revised = trial.app.dispatch("object.save", &doc)?;
    first["rev"] = revised["rev"].clone();
    doc["rev"] = revised["rev"].clone();
    let (send, preview) = reviewed(trial, &first, "One word.\n\nSay BLUE.")?;
    ensure!(preview["spec"]["teamReserve"] == 49);
    let started = trial.app.dispatch("delegation.start", &send)?;
    let job = id(&started, "id")?;
    let denied = state(trial, job, "paused", 1)?;
    ensure!(denied["result"]["error"] == crate::delegation::budget::SHORT);
    ensure!(denied["result"]["text"].is_null() && denied["result"]["metrics"].is_null());
    let usage = trial.app.dispatch("delegation.jobs", &first)?;
    ensure!(usage["budget"]["remaining"] == 49 && usage["budget"]["used"] == 0);
    let retry = json!({"project":trial.project,"id":job,"action":"resume"});
    ensure!(trial.app.dispatch("job.action", &retry).is_err());
    let mut second = first.clone();
    second["step"] = json!(lead);
    ensure!(trial.app.dispatch("delegation.preview", &second).is_err());

    // Raising the team ceiling changes nothing about the frozen assignment
    // and does not enqueue a retry. The ordinary resume command does that.
    doc["data"]["teamBudget"] = json!(2048);
    let funded = trial.app.dispatch("object.save", &doc)?;
    second["rev"] = funded["rev"].clone();
    ensure!(trial.app.dispatch("delegation.start", &send).is_err());
    trial.events(job, &["queued", "running", "paused"])?;
    trial.app.dispatch("job.action", &retry)?;
    let done = state(trial, job, "done", 2)?;
    ensure!(done["spec"] == preview["spec"], "Changed frozen input");
    trial.events(
        job,
        &["queued", "running", "paused", "queued", "running", "done"],
    )?;
    let text = required(&done["result"], "text", 2_000_000)?;
    second["shared"] = json!([job]);
    let expected = connectors::reference_prompt(
        "One word.\n\nRepeat the word.",
        &[json!({"name":format!("Job {job}"),"text":text})],
    );
    let (review, preview) = reviewed(trial, &second, &expected)?;
    let checked = complete(trial, &review, &preview)?;
    let mut input = 0u64;
    let mut output = 0u64;
    for answer in [&done, &checked] {
        let m = &answer["result"]["metrics"];
        ensure!(
            m["model"] == trial.model && m["estimated"] == false,
            "This probe requires two measured local receipts"
        );
        let p = m["prompt"].as_u64().context("Missing input")?;
        let o = m["output"].as_u64().context("Missing output")?;
        ensure!(p > 0 && (1..=48).contains(&o) && m["total"] == p + o);
        input += p;
        output += o;
    }
    let final_view = trial.app.dispatch("delegation.jobs", &second)?;
    let b = &final_view["budget"];
    ensure!(
        b["reserved"] == 0
            && b["withheld"] == 0
            && b["input"] == input
            && b["output"] == output
            && b["used"] == input + output
            && b["remaining"] == 2048 - input - output
    );
    trial.reopen()?;
    let restored = trial.app.dispatch("delegation.jobs", &second)?;
    ensure!(restored["budget"] == *b);
    ensure!(
        restored["jobs"]
            .as_array()
            .is_some_and(|rows| rows.len() == 2)
    );
    Ok(())
}

#[test]
#[ignore = "Explicit CPU team budgeting proof with a single approved GGUF and one local thread."]
fn shared_team_budget_cpu() -> Result<()> {
    ensure!(
        std::env::var("EDEN_TEAM_BUDGET_TEST").as_deref() == Ok("1"),
        "Set EDEN_TEAM_BUDGET_TEST=1 only for this explicit test"
    );
    exercise(metered)
}
