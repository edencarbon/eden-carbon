//! Two explicit assignments. Hierarchy alone does not grant access to text.
mod meter;
mod soak;

use super::{
    cpu_probe::{Trial, exercise},
    *,
};

fn reviewed(trial: &Trial, request: &Value, expected_prompt: &str) -> Result<(Value, Value)> {
    let preview = trial.app.dispatch("delegation.preview", request)?;
    let spec = &preview["spec"];
    ensure!(spec["settings"]["model"] == trial.model && spec["settings"]["backend"] == "CPU");
    ensure!(spec["settings"]["context"] == 1024 && spec["settings"]["limit"] == 48);
    ensure!(spec["teamRev"] == request["rev"] && spec["step"] == request["step"]);
    ensure!(spec["shared"] == request["shared"] && spec["prompt"] == expected_prompt);
    ensure!(spec["refs"] == json!([]) && spec["connection"].is_null());
    ensure!(preview["system"] == jobs::task_prompt(&spec["settings"]));
    let mut launch = request.clone();
    launch["digest"] = json!(required(&preview, "digest", 128)?);
    ensure!(
        trial.app.dispatch("delegation.start", &launch).is_err(),
        "An assignment started without separate consent"
    );
    launch["consent"] = json!(true);
    Ok((launch, preview))
}

fn complete(trial: &Trial, launch: &Value, preview: &Value) -> Result<Value> {
    let submitted = trial.app.dispatch("delegation.start", launch)?;
    let row = trial.wait(id(&submitted, "id")?, "agent", "done")?;
    ensure!(row["parent"] == launch["id"] && row["priority"] == preview["priority"]);
    ensure!(
        row["spec"] == preview["spec"],
        "The worker received an unreviewed request"
    );
    ensure!(
        trial.app.dispatch("delegation.start", launch).is_err(),
        "Duplicate assignment"
    );
    Ok(row)
}

// Only the general snapshot includes the chat-deletion flag for agent jobs.
fn same_history_job(row: &Value, snapshot: &Value) -> bool {
    let mut expected = snapshot.clone();
    let deleted = expected
        .as_object_mut()
        .and_then(|job| job.remove("chatDeleted"));
    deleted == Some(Value::Bool(false)) && row == &expected
}

fn run(trial: &mut Trial) -> Result<()> {
    let input = trial.input.clone();
    let project = trial.project.clone();
    let reviewer = new_id();
    let writer = new_id();
    // Exactly one root. The parent depends on the child's completed job,
    // but receives its text only after explicit selection and a fresh review.
    let plan = json!({"version":1,"goal":input["goal"],"steps":[
        {"id":reviewer,"parent":"","agent":input["steps"][1]["agent"],
         "task":input["steps"][1]["task"],"priority":8,"needs":[writer]},
        {"id":writer,"parent":reviewer,"agent":input["steps"][0]["agent"],
         "task":input["steps"][0]["task"],"priority":3,"needs":[]}
    ]});
    let team = trial.app.dispatch(
        "object.save",
        &json!({
            "project":project,"kind":"delegation","name":"Synthetic team","data":plan
        }),
    )?;
    let team_id = id(&team, "id")?;
    ensure!(team["rev"] == 1);
    let first = json!({"project":project,"id":team_id,"rev":team["rev"],
        "step":writer,"shared":[],"note":input["note"]});
    let mut second = json!({"project":project,"id":team_id,"rev":team["rev"],
        "step":reviewer,"shared":[]});
    ensure!(
        trial.app.dispatch("delegation.preview", &second).is_err(),
        "A required assignment was missing"
    );
    let source_prompt = connectors::reference_prompt(
        "One word.\n\nSay BLUE.",
        &[json!({"name":"Fixture","text":SOURCE})],
    );
    let (writer_launch, writer_preview) = reviewed(trial, &first, &source_prompt)?;
    ensure!(writer_preview["spec"]["noteSource"] == json!({"id":input["note"],"name":"Fixture"}));
    ensure!(writer_preview["spec"]["agent"] == input["steps"][0]["agent"]);
    trial.idle()?;
    let written = complete(trial, &writer_launch, &writer_preview)?;
    let first_job = id(&written, "id")?;
    let after_first = trial.app.dispatch("delegation.jobs", &second)?;
    ensure!(after_first.as_array().is_some_and(|rows| rows.len() == 1));
    ensure!(after_first[0]["id"] == first_job && after_first[0]["result"] == written["result"]);
    ensure!(after_first[0]["spec"] == json!({"step":writer}));

    // A completed dependency may be left unshared. Choosing it after that
    // preview invalidates the digest and cannot create the second job.
    let base = "One word.\n\nRepeat the word.";
    let private = trial.app.dispatch("delegation.preview", &second)?;
    ensure!(private["spec"]["prompt"] == base && private["spec"]["shared"] == json!([]));
    second["shared"] = json!([first_job]);
    let mut stale = second.clone();
    stale["digest"] = private["digest"].clone();
    stale["consent"] = json!(true);
    ensure!(
        trial.app.dispatch("delegation.start", &stale).is_err(),
        "Stale sharing review"
    );
    let prompt = connectors::reference_prompt(
        base,
        &[json!({
            "name":format!("Job {first_job}"),"text":written["result"]["text"]
        })],
    );
    let (review_launch, review_preview) = reviewed(trial, &second, &prompt)?;
    ensure!(private["digest"] != review_preview["digest"]);
    ensure!(review_preview["spec"]["agent"] == input["steps"][1]["agent"]);
    ensure!(review_preview["spec"]["noteSource"].is_null());
    ensure!(trial.app.dispatch("delegation.jobs", &second)? == after_first);
    let checked = complete(trial, &review_launch, &review_preview)?;
    let second_job = id(&checked, "id")?;
    ensure!(first_job != second_job && checked["spec"]["shared"] == json!([first_job]));

    trial.reopen()?;
    let saved = trial
        .app
        .dispatch("object.read", &json!({"project":project,"id":team_id}))?;
    ensure!(saved["kind"] == "delegation" && saved["rev"] == 1 && saved["data"] == plan);
    let history = trial.app.dispatch("delegation.jobs", &second)?;
    ensure!(history.as_array().is_some_and(|rows| rows.len() == 2));
    ensure!(history[0] == after_first[0] && same_history_job(&history[1], &checked));
    let child_history = trial.app.dispatch("delegation.jobs", &first)?;
    ensure!(same_history_job(&child_history[0], &written));
    ensure!(child_history[1]["id"] == second_job && child_history[1]["result"] == json!({}));
    ensure!(child_history[1]["spec"] == json!({"step":reviewer}));
    trial.events(first_job, &["queued", "running", "done"])?;
    trial.events(second_job, &["queued", "running", "done"])?;
    let source = trial
        .app
        .dispatch("note.read", &json!({"project":project,"id":input["note"]}))?;
    ensure!(source["rev"] == 1 && source["content"] == SOURCE);
    let view = trial.snapshot()?;
    ensure!(view["jobs"].as_array().is_some_and(|rows| rows.len() == 2));
    ensure!(view["notes"].as_array().is_some_and(|rows| rows.len() == 1));
    ensure!(trial.app.runtime.status().is_null());
    Ok(())
}

#[test]
#[ignore = "Two individually reviewed assignments using one approved GGUF and one local CPU thread."]
fn reviewed_team_dependency_cpu() -> Result<()> {
    exercise(run)
}
