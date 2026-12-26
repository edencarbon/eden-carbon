//! Synthetic values only. These tests never open a model, file, process or socket.
use super::*;

const TEXT: &str = "Come verificare leggibilità e contrasto?";
const MODEL: &str = "fixture/plan:1";

fn scope() -> Value {
    json!({"project":new_id(),"chat":new_id()})
}

#[test]
fn accepts_only_a_reviewed_goal_and_no_execution_payload() {
    let a = scope();
    let mut preview = a.clone();
    preview["goal"] = json!(TEXT);
    for locale in ["it", "en", "es", "de", "fr"] {
        preview["locale"] = json!(locale);
        assert!(matches!(
            parse("noca.plan.preview", &preview),
            Ok(Action::Preview { .. })
        ));
    }
    preview["locale"] = json!("invalid");
    assert!(parse("noca.plan.preview", &preview).is_err());
    preview["locale"] = json!("it");
    let run = json!({"project":a["project"],"ticket":new_id(),"consent":true});
    assert!(matches!(parse("noca.plan.run", &run), Ok(Action::Run(_))));
    assert!(parse("noca.plan.cancel", &run).is_err());
    for name in [
        "model",
        "host",
        "port",
        "messages",
        "key",
        "tools",
        "tool_choice",
        "command",
        "image",
        "path",
        "maxTokens",
    ] {
        let mut bad = preview.clone();
        bad[name] = Value::Null;
        assert!(parse("noca.plan.preview", &bad).is_err());
        let mut bad = run.clone();
        bad[name] = Value::Null;
        assert!(parse("noca.plan.run", &bad).is_err());
    }
    for (field, value) in [
        ("consent", json!(false)),
        ("goal", json!(TEXT)),
        ("ticket", json!("bad")),
        ("locale", json!("it")),
    ] {
        let mut bad = run.clone();
        bad[field] = value;
        assert!(parse("noca.plan.run", &bad).is_err());
    }
    assert!(valid_goal(&"é".repeat(512)));
    assert!(!valid_goal(&"é".repeat(513)));
    for goal in [
        "",
        " ",
        " padded",
        "x\u{202e}y",
        "x\u{0}y",
        "bearer abcdef1234",
        "api_key: synthetic",
        "https://fixture:synthetic@example.invalid",
        "password=test",
    ] {
        assert!(!valid_goal(goal));
    }
}

#[test]
fn one_connection_one_review_one_attempt() -> Result<()> {
    let a = scope();
    let mut gate = Gate::default();
    let mut expired = Review::new(&a, TEXT, "it")?;
    let ticket = expired.ticket.clone();
    expired.expires = now();
    gate.store(expired)?;
    assert!(gate.take(&ticket, &a).is_err());
    for key in ["project", "chat"] {
        let current = Review::new(&a, TEXT, "it")?;
        let ticket = current.ticket.clone();
        gate.store(current)?;
        let mut changed = a.clone();
        changed[key] = json!(new_id());
        assert!(gate.take(&ticket, &changed).is_err());
        assert!(gate.take(&ticket, &a).is_err());
    }
    let old = Review::new(&a, TEXT, "it")?;
    let old_id = old.ticket.clone();
    gate.store(old)?;
    let next = Review::new(&a, TEXT, "it")?;
    let id = next.ticket.clone();
    gate.store(next)?;
    assert!(!gate.cancel(&old_id));
    assert!(Gate::default().take(&id, &a).is_err());
    let approved = gate.take(&id, &a)?;
    assert_eq!(approved.goal.as_str(), TEXT);
    assert!(gate.running(&id));
    assert!(gate.take(&id, &a).is_err());
    assert!(gate.store(Review::new(&a, TEXT, "it")?).is_err());
    assert!(gate.cancel(&id));
    assert!(!gate.cancel(&id));
    assert!(!gate.finish(&id));
    assert!(gate.take(&id, &a).is_err());
    for revoke in [true, false] {
        let latest = Review::new(&a, TEXT, "it")?;
        let ticket = latest.ticket.clone();
        gate.store(latest)?;
        if revoke {
            assert!(gate.cancel(&ticket));
        } else {
            gate.take(&ticket, &a)?;
            assert!(gate.finish(&ticket));
            assert!(!gate.finish(&ticket));
        }
        assert!(gate.take(&ticket, &a).is_err());
    }
    gate.store(Review::new(&a, TEXT, "it")?)?;
    gate.clear();
    assert!(gate.pending.is_none());
    Ok(())
}

#[test]
fn plan_request_contains_only_two_text_messages_and_no_scope_or_secret() -> Result<()> {
    let a = scope();
    let target =
        super::super::target::identity(MODEL, 8082, 12, &new_id(), "synthetic-credential")?;
    let grant = Review::new(&a, TEXT, "it")?;
    let shown = grant.view(&target, true);
    let req = Request::new(MODEL, &grant)?;
    let body = req.body();
    assert_eq!(shown["alias"], "noca/planning");
    assert_eq!(shown["maxTokens"], 768);
    assert_eq!(shown["timeoutSeconds"], 30);
    assert_eq!(shown["borrow"], true);
    assert_eq!(body["model"], shown["model"]);
    assert_eq!(body["max_tokens"], shown["maxTokens"]);
    assert_eq!(body["reasoning_effort"], "none");
    assert_eq!(body["reasoning_budget"], 0);
    assert_eq!(body["stream"], false);
    assert_eq!(body["user"], req.nonce());
    assert_eq!(
        body["messages"],
        json!([
            {"role":"system","content":shown["instructions"]},
            {"role":"user","content":shown["goal"]}
        ])
    );
    assert_eq!(body.as_object().unwrap().len(), 9);
    for field in [
        "tools",
        "tool_choice",
        "image",
        "path",
        "attachments",
        "command",
    ] {
        assert!(body.get(field).is_none());
    }
    for hidden in [
        string(&a, "project"),
        string(&a, "chat"),
        grant.ticket.as_str(),
        "synthetic-credential",
    ] {
        assert!(!body.to_string().contains(hidden));
    }
    Ok(())
}

fn answer() -> Value {
    json!({"model":MODEL,"choices":[{"index":0,"finish_reason":"stop",
        "message":{"role":"assistant","content":"1. Review contrast.","reasoning":"STRIP"}}]})
}

#[test]
fn no_tools_hidden_text_or_false_completion() {
    let result = |value: &Value| reply(value.to_string().as_bytes(), MODEL);
    let mut data = answer();
    let valid = result(&data).unwrap();
    assert!(!valid.truncated);
    assert!(!valid.projection(MODEL).to_string().contains("STRIP"));
    data["choices"][0]["finish_reason"] = json!("length");
    let partial = result(&data).unwrap();
    assert!(partial.truncated);
    assert_eq!(
        partial.projection(MODEL)["choices"][0]["finish_reason"],
        "length"
    );
    data["choices"][0]["message"]["content"] = Value::Null;
    assert!(matches!(result(&data), Err(Outcome::Mismatch)));
    for bad in [
        json!({"tool_calls":[{}]}),
        json!({"function_call":{}}),
        json!({"refusal":"No"}),
        json!({"role":"tool"}),
        json!({"content":"<think>private</think>"}),
        json!({"content":"api_key: synthetic"}),
        json!({"content":"x".repeat(6145)}),
        json!({"content":[{"type":"image_url"}]}),
    ] {
        let mut value = answer();
        let fields = value["choices"][0]["message"].as_object_mut().unwrap();
        fields.extend(bad.as_object().unwrap().clone());
        assert!(result(&value).is_err());
    }
    let mut data = answer();
    data["choices"][0]["finish_reason"] = json!("tool_calls");
    assert!(result(&data).is_err());
    assert!(reply(answer().to_string().as_bytes(), "changed").is_err());
    assert!(reply(b"{}", MODEL).is_err());
}
