use super::*;

#[test]
fn pause_rejects_new_generation_requests_but_not_cleanup() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = Service::open(
        dir.path().join("archive"),
        dir.path().join("empty-engine"),
        false,
        Box::new(|_| {}),
    )?;
    app.paused.store(true, SeqCst);
    let project = setting(&*app.conn()?, "project");
    let request = new_id();
    // An invalid port, unused ticket and absent result make it impossible to
    // reach a picker, a codec or a server even if admission regresses.
    for (method, mut args) in [
        ("generation.inspect", json!({"port":0,"recipe":"sd15.1"})),
        ("generation.run", json!({"reviewed":true,"ticket":new_id()})),
        (
            "generation.save",
            json!({"result":new_id(),"edit":false,"format":"png"}),
        ),
    ] {
        args["request"] = json!(request);
        args["project"] = project.clone();
        args["consent"] = json!(true);
        assert_eq!(
            app.generation_action(method, &args)
                .unwrap_err()
                .to_string(),
            STOPPED
        );
    }
    app.generation_action(
        "generation.cancel",
        &json!({"project":project,"request":request}),
    )?;
    app.generation_action(
        "generation.close",
        &json!({"project":project,"ticket":new_id()}),
    )?;
    assert_eq!(
        app.generation_action("generation.catalog", &json!({}))?,
        catalog()
    );
    app.closing.store(true, SeqCst);
    app.wake();
    assert!(app.wait_for_worker_exit(Duration::from_secs(3)));
    Ok(())
}

#[test]
fn allowed_inputs_exclude_host_paths_workflows_and_missing_approvals() {
    let inspect = json!({"recipe":"sd15.1", "port":8188, "request":new_id(),
        "project":new_id(), "chat":new_id(), "consent":true});
    assert!(validate_keys("generation.inspect", &inspect).is_ok());
    for field in [
        "url",
        "host",
        "model",
        "directory",
        "path",
        "workflow",
        "node",
    ] {
        let mut bad = inspect.clone();
        bad[field] = json!("value");
        assert!(validate_keys("generation.inspect", &bad).is_err());
    }
    for bad in [
        json!("8188"),
        json!(0),
        json!(1023),
        json!(65536),
        json!(-1),
        json!(8080.5),
    ] {
        assert!(port(&json!({"port":bad})).is_err());
    }
    assert_eq!(port(&inspect).unwrap(), 8188);
    assert!(validate_keys("generation.run", &json!({"consent":true})).is_err());
    assert!(validate_keys("generation.run", &json!({"reviewed":true})).is_err());
    assert!(validate_keys("generation.save", &json!({"consent":"true"})).is_err());
    assert!(validate_keys("generation.execute", &json!({})).is_err());
}

#[test]
fn defaults_select_only_the_pinned_core_graphs() {
    let data = catalog();
    assert_eq!(data["recipes"].as_array().unwrap().len(), 2);
    for (index, recipe) in [Recipe::Image, Recipe::Video].into_iter().enumerate() {
        let entry = &data["recipes"][index];
        let mut options = entry["defaults"].clone();
        options["prompt"] = json!("A paper boat");
        options["seed"] = json!(u32::MAX);
        let parsed = Options::parse(recipe, &options).unwrap();
        let job = Job::new("x", "y");
        let graph = recipe.graph(&parsed, &job.id);
        let graph = graph.as_object().unwrap();
        assert_eq!(graph.len(), if recipe == Recipe::Video { 10 } else { 7 });
        assert_eq!(graph["9"]["class_type"], "SaveImage");
        assert_eq!(
            graph["9"]["inputs"]["filename_prefix"],
            recipes::prefix(&job.id)
        );
        assert_eq!(graph["5"]["inputs"]["text"], "A paper boat");
        assert_eq!(graph["7"]["inputs"]["seed"], u32::MAX);
        for weight in recipe.weights() {
            assert!(weight.name.ends_with(".safetensors"));
            assert_eq!(weight.sha256.len(), 64);
            assert!(weight.sha256.bytes().all(|n| n.is_ascii_hexdigit()));
            let present = graph.values().any(|node| {
                node["inputs"]
                    .as_object()
                    .unwrap()
                    .values()
                    .any(|val| val == weight.name)
            });
            assert!(present);
        }
        for size in entry["sizes"].as_array().unwrap() {
            for frames in entry["frames"].as_array().unwrap() {
                options["width"] = size[0].clone();
                options["height"] = size[1].clone();
                options["frames"] = frames.clone();
                assert!(Options::parse(recipe, &options).is_ok());
            }
        }
    }
}

#[test]
fn invalid_shapes_text_and_unknown_fields_are_rejected() {
    let mut defaults = json!(Recipe::Video.sample());
    defaults["prompt"] = json!("A paper boat");
    for (field, value) in [
        ("prompt", json!("  ")),
        ("prompt", json!("embedding:file")),
        ("prompt", json!("http://example.invalid")),
        ("prompt", json!("x".repeat(701))),
        ("negative", json!("x".repeat(351))),
        ("width", json!(4096)),
        ("frames", json!(32)),
        ("steps", json!(41)),
        ("cfg", json!(5.25)),
        ("seed", json!(4294967296u64)),
        ("seed", json!(-1)),
        ("filename_prefix", json!("x")),
        ("class_type", json!("SaveImage")),
    ] {
        let mut bad = defaults.clone();
        bad[field] = value;
        assert!(Options::parse(Recipe::Video, &bad).is_err(), "{field}");
    }
    assert!(Options::parse(Recipe::Image, &defaults).is_err());
}

#[test]
fn slot_is_exclusive_and_a_cancel_can_overtake_a_request() {
    let state = Workspace::default();
    state.cancel("a", "race");
    assert!(state.begin("a", "race").is_err());
    let first = state.begin("a", "first").unwrap();
    first.job.progress("hash", 7, 42);
    assert_eq!(state.progress("a", "first")["done"], 7);
    assert!(state.progress("b", "first").is_null());
    assert!(state.begin("b", "second").is_err());
    state.cancel("b", "first");
    state.revoke_project("b");
    assert!(first.job.alive().is_ok());
    state.cancel("a", "first");
    assert!(first.job.alive().is_err());
    assert!(!first.job.revoked.load(SeqCst));
    assert!(state.begin("b", "second").is_err());
    drop(first);
    assert!(state.begin("a", "first").is_err());
    let second = state.begin("b", "second").unwrap();
    state.revoke_all();
    assert!(second.job.revoked.load(SeqCst));
    assert!(state.progress("b", "second").is_null());
}

fn sample_frames() -> Frames {
    Frames {
        width: 1,
        height: 1,
        pngs: vec![vec![42]],
    }
}

#[test]
fn old_results_cannot_cross_projects_or_survive_revocation() {
    let state = Workspace::default();
    let a = state.begin("a", "first").unwrap();
    let response = state
        .publish(&a.job, Recipe::Image, sample_frames())
        .unwrap();
    drop(a);
    let token = id(&response, "result").unwrap();
    state.close("b", "", token);
    state.close("a", "", "old");
    assert!(state.frames("a", token).is_ok());
    assert!(state.frames("b", token).is_err());
    let b = state.begin("a", "second").unwrap();
    state.revoke_project("a");
    assert!(state.frames("a", token).is_err());
    assert!(
        state
            .publish(&b.job, Recipe::Image, sample_frames())
            .is_err()
    );
}

#[test]
fn stale_ticket_and_double_submission_do_not_consume_a_new_ticket() {
    let state = Workspace::default();
    let inspect = state.begin("a", "inspect").unwrap();
    let input = Installation::fixture();
    let response = state
        .grant(&inspect.job, Recipe::Video, 8190, input, None)
        .unwrap();
    let ticket = id(&response, "ticket").unwrap();
    drop(inspect);
    let other = state.begin("b", "run").unwrap();
    assert!(state.consume(&other.job, ticket).is_err());
    drop(other);
    let run = state.begin("a", "run").unwrap();
    state.close("a", "stale", "");
    let grant = state.consume(&run.job, ticket).unwrap();
    assert_eq!(grant.recipe, Recipe::Video);
    assert_eq!(grant.port, 8190);
    assert!(state.consume(&run.job, ticket).is_err());
}
