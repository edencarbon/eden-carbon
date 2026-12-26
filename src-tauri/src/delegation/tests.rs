use super::*;

fn example() -> Value {
    let lead = new_id();
    let writer = new_id();
    let review = new_id();
    json!({"version":1,"goal":"Synthetic exercise","steps":[
        {"id":lead,"parent":"","agent":"A01","task":"Summarise","needs":[writer,review],"priority":5},
        {"id":writer,"parent":lead,"agent":"A02","task":"Draft","needs":[],"priority":3},
        {"id":review,"parent":lead,"agent":"A05","task":"Check","needs":[writer],"priority":8}
    ]})
}

#[test]
fn hierarchy_and_dependencies_are_separate_acyclic_graphs() -> Result<()> {
    let good = example();
    validate(&good)?;
    let steps = &good["steps"];
    for (index, key, value) in [
        (0, "needs", json!([steps[0]["id"]])),
        (1, "needs", json!([steps[2]["id"]])),
        (2, "needs", json!([steps[1]["id"], steps[1]["id"]])),
        (1, "parent", json!("")),
        (1, "parent", json!(new_id())),
        (1, "id", steps[0]["id"].clone()),
        (1, "priority", json!(10)),
        (1, "agent", json!("A07")),
        (1, "task", json!("  ")),
        (1, "consent", json!(true)),
        (0, "shared", json!([new_id()])),
    ] {
        let mut bad = good.clone();
        bad["steps"][index as usize][key] = value;
        assert!(validate(&bad).is_err(), "{key}");
    }
    let mut cycle = good.clone();
    cycle["steps"][1]["parent"] = steps[2]["id"].clone();
    cycle["steps"][2]["parent"] = steps[1]["id"].clone();
    assert!(validate(&cycle).is_err());
    Ok(())
}

fn fixture() -> Result<(Connection, Value)> {
    let db = Connection::open_in_memory()?;
    db.execute_batch(include_str!("../schema.sql"))?;
    db.execute("INSERT INTO spaces VALUES('space','QA','book',0)", [])?;
    for project in ["p", "other"] {
        db.execute(
            "INSERT INTO projects(id,name,space,created,modified) VALUES(?1,?1,'space',0,0)",
            [project],
        )?;
    }
    let plan = example();
    db.execute(
        "INSERT INTO objects VALUES('team','p','delegation','Team',?,1,0)",
        [plan.to_string()],
    )?;
    Ok((db, plan))
}

fn completed(db: &Connection, team: &str, step: &Step, text: &str) -> Result<String> {
    let spec = json!({"step":step.id,"agent":step.agent,"prompt":"Private prior prompt"});
    let id = jobs::queue(
        db,
        "p",
        None,
        "agent",
        "Test",
        &spec,
        "done",
        step.priority,
        Some(team),
    )?;
    db.execute(
        "UPDATE jobs SET result=? WHERE id=?",
        params![json!({"text":text}).to_string(), id],
    )?;
    Ok(id)
}

#[test]
fn custom_profiles_are_local_to_the_project_and_do_not_grant_tools() -> Result<()> {
    let (db, _) = fixture()?;
    let agent = new_id();
    set(&db, "defaultModel", &json!("project-default"))?;
    let custom = json!({
        "instructions":"Write clearly.",
        "model":"different-local-model",
        "connection":"ignored",
        "tools":["ignored"],
        "budget":999999
    });
    db.execute(
        "INSERT INTO objects VALUES(?,'p','agent','Writer',?,1,0)",
        params![agent, custom.to_string()],
    )?;
    let (name, settings) = profile(&db, "p", &agent)?;
    assert_eq!(name, "Writer");
    assert_eq!(settings["model"], "different-local-model");
    assert!(jobs::task_prompt(&settings).contains("Write clearly."));
    assert!(settings["connection"].is_null());
    assert!(settings["tools"].is_null());
    assert_eq!(settings["budget"], store::options(&db, "p")["budget"]);
    assert!(profile(&db, "other", &agent).is_err());
    assert_eq!(profile(&db, "p", "A01")?.1["model"], "project-default");
    Ok(())
}

#[test]
fn only_selected_direct_completed_results_cross_the_boundary() -> Result<()> {
    let (db, data) = fixture()?;
    let plan = Plan::from(&data)?;
    let (lead, writer, review) = (&plan.steps[0], &plan.steps[1], &plan.steps[2]);
    let a = completed(&db, "team", writer, "Included")?;
    assert!(results(&db, "p", "team", lead, &json!([])).is_err());
    let b = completed(&db, "team", review, "Excluded")?;
    let other = completed(&db, "another", review, "Other team")?;
    let inspect = |ids: Value| results(&db, "p", "team", lead, &ids);
    assert!(inspect(json!([]))?.is_empty());
    let docs = inspect(json!([a]))?;
    assert_eq!(docs.len(), 1);
    assert_eq!(docs[0]["text"], "Included");
    for invalid in [json!([a, a]), json!([other]), json!([new_id()]), json!({})] {
        assert!(inspect(invalid).is_err());
    }
    assert!(results(&db, "other", "team", lead, &json!([a])).is_err());
    assert!(results(&db, "p", "team", writer, &json!([])).is_err());
    for state in ["error", "interrupted", "running", "paused", "cancelled"] {
        db.execute("UPDATE jobs SET status=? WHERE id=?", params![state, b])?;
        assert!(inspect(json!([a])).is_err(), "{state}");
    }
    Ok(())
}

#[test]
fn assignment_locks_are_scoped_and_old_jobs_survive_snapshot_limit() -> Result<()> {
    let (db, data) = fixture()?;
    let plan = load(&db, "p", "team", &json!(1))?;
    assert!(load(&db, "other", "team", &json!(1)).is_err());
    assert!(load(&db, "p", "team", &json!(2)).is_err());
    let writer = &plan.steps[1];
    let run = completed(&db, "team", writer, "Draft")?;
    let mut changed = data.clone();
    changed["steps"][2]["task"] = json!("Further checks");
    check_save(&db, "p", "team", &changed)?;
    changed["goal"] = json!("Changed");
    assert!(check_save(&db, "p", "team", &changed).is_err());
    let mut reassigned = data.clone();
    reassigned["steps"][1]["agent"] = json!("A03");
    assert!(check_save(&db, "p", "team", &reassigned).is_err());
    check_save(&db, "p", "copy", &reassigned)?;
    for _ in 0..151 {
        jobs::queue(
            &db,
            "p",
            None,
            "agent",
            "Standalone",
            &json!({}),
            "draft",
            5,
            None,
        )?;
    }
    let old = history(&db, "p", "team", writer)?;
    assert_eq!(old.as_array().unwrap().len(), 1);
    assert_eq!(old[0]["id"], run);
    assert_eq!(old[0]["spec"]["prompt"], "Private prior prompt");
    let dependency = history(&db, "p", "team", &plan.steps[2])?;
    assert!(dependency[0]["spec"]["prompt"].is_null());
    assert_eq!(dependency[0]["result"]["text"], "Draft");
    assert_eq!(history(&db, "other", "team", writer)?, json!([]));
    assert!(db.has_row("SELECT 1 FROM events WHERE job=? AND status='done'", [run])?);
    Ok(())
}

#[test]
fn native_preview_checks_consent_revision_and_selected_local_model() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = Service::open(
        dir.path().join("QA"),
        dir.path().join("engine"),
        false,
        Box::new(|_| {}),
    )?;
    let p = app.snapshot()?["project"].clone();
    let data = example();
    let team = app.store(
        "object.save",
        &json!({"project":p, "name":"Test","kind":"delegation","data":data}),
    )?;
    let mut req =
        json!({"project":p,"id":team["id"],"rev":1,"step":data["steps"][1]["id"],"shared":[]});
    assert!(app.dispatch("delegation.preview", &req).is_err());
    {
        // Model metadata only. No weights, inference, or external endpoint.
        let db = app.conn()?;
        db.execute(
            "INSERT INTO models(id,name,bytes,source,installed) VALUES('sample','Test',8,'test',1)",
            [],
        )?;
        set(&db, "defaultModel", &json!("sample"))?;
    }
    let preview = app.dispatch("delegation.preview", &req)?;
    assert_eq!(preview["spec"]["settings"]["model"], "sample");
    assert_eq!(preview["spec"]["refs"], json!([]));
    assert!(preview["spec"]["connection"].is_null());
    req["digest"] = preview["digest"].clone();
    assert!(app.dispatch("delegation.start", &req).is_err());
    req["consent"] = json!(true);
    // Dispatch acquires the service lock. Release each fixture update first.
    app.conn()?
        .execute("UPDATE models SET context=1024 WHERE id='sample'", [])?;
    assert!(app.dispatch("delegation.preview", &req).is_err());
    assert!(app.dispatch("delegation.start", &req).is_err());
    app.conn()?
        .execute("UPDATE models SET context=4096 WHERE id='sample'", [])?;
    app.paused.store(true, SeqCst);
    assert!(app.dispatch("delegation.start", &req).is_err());
    app.paused.store(false, SeqCst);
    req["digest"] = json!("stale");
    assert!(app.dispatch("delegation.start", &req).is_err());
    req["rev"] = json!(2);
    assert!(app.dispatch("delegation.preview", &req).is_err());
    req["rev"] = json!(1);
    let mut note =
        app.save_note(&json!({"project":p, "title":"Source", "content":"Original body"}))?;
    req["note"] = note["id"].clone();
    let reviewed = app.dispatch("delegation.preview", &req)?;
    assert!(string(&reviewed["spec"], "prompt").contains("Original body"));
    req["digest"] = reviewed["digest"].clone();
    note["project"] = p.clone();
    note["content"] = json!("Edited before approval");
    app.save_note(&note)?;
    assert!(app.dispatch("delegation.start", &req).is_err());
    assert_eq!(app.snapshot()?["jobs"], json!([]));

    // The synthetic model has an intentionally invalid GGUF identifier, so
    // the local worker cannot launch an engine. Only the queue is tested.
    let final_preview = app.dispatch("delegation.preview", &req)?;
    req["digest"] = final_preview["digest"].clone();
    let run = app.dispatch("delegation.start", &req)?;
    assert!(app.dispatch("delegation.start", &req).is_err());
    let log = app.dispatch("delegation.jobs", &req)?;
    assert_eq!(log.as_array().unwrap().len(), 1);
    assert_eq!(log[0]["id"], run["id"]);
    assert_eq!(log[0]["parent"], team["id"]);
    assert_eq!(log[0]["spec"], final_preview["spec"]);
    assert!(string(&log[0]["spec"], "prompt").contains("Edited before approval"));
    app.close();
    Ok(())
}
