//! Pure checks. No Service, WSL, model, credentials, files or sockets.
use super::*;
use crate::noca::session::Session;

const OWNER: &str = "11111111111111111111111111111111";
const PROJECT: &str = "22222222222222222222222222222222";
const OTHER: &str = "33333333333333333333333333333333";

fn saved() -> Value {
    json!({"port":8081,"planning":"fixture/plan:1","general":"fixture/vision:2"})
}

fn ready() -> Result<Session> {
    let mut session = Session::default();
    session.claim(OWNER)?;
    session.opened(OWNER)?;
    let args = saved();
    for method in ["noca.routes", "noca.models"] {
        let step = session.prepare(OWNER, method, &args, &args)?;
        session.success(OWNER, step)?;
    }
    Ok(session)
}

#[test]
fn ipc_permits_only_a_freshly_reviewed_native_destination() {
    let preview = "noca.capabilities.preview";
    let run = "noca.capabilities.run";
    let cancel = "noca.capabilities.cancel";
    let valid = json!({"project":PROJECT,"chat":OTHER,"consent":true,"ticket":OWNER});
    assert!(matches!(
        parse(preview, &json!({"project":PROJECT})),
        Ok(Request::Preview)
    ));
    assert!(matches!(parse(run, &valid), Ok(Request::Run(OWNER))));
    assert!(matches!(
        parse(cancel, &json!({"ticket":OWNER})),
        Ok(Request::Cancel(OWNER))
    ));
    assert!(parse(preview, &valid).is_err());
    assert!(parse(run, &json!({"project":PROJECT,"ticket":OWNER})).is_err());
    assert!(parse(cancel, &valid).is_err());
    assert!(parse(cancel, &json!({"project":{"url":"invalid"},"ticket":OWNER})).is_err());
    for name in [
        "url",
        "port",
        "planning",
        "general",
        "prompt",
        "token",
        "authorization",
        "headers",
        "messages",
        "tools",
        "file",
        "args",
        "image",
        "maxTokens",
    ] {
        let mut bad = valid.clone();
        bad[name] = json!("anything");
        assert!(parse(run, &bad).is_err());
    }
    for (field, value) in [
        ("consent", json!(false)),
        ("consent", json!(1)),
        ("consent", json!("true")),
        ("ticket", json!(format!(" {OWNER}"))),
        ("project", Value::Null),
        ("chat", json!({"extra":true})),
    ] {
        let mut bad = valid.clone();
        bad[field] = value;
        assert!(parse(run, &bad).is_err());
    }
}

#[test]
fn no_review_survives_expiry_replacement_project_change_or_replay() -> Result<()> {
    let mut trial = Trial::default();
    let route = routes(&saved())?;
    let old = trial.preview(PROJECT, &route)?;
    let next = trial.preview(PROJECT, &route)?;
    assert_eq!(next["requests"], 3);
    assert_eq!(next["maxTokens"], 136);
    assert_eq!(next["timeoutSeconds"], 90);
    assert_eq!(next["port"], 8081);
    assert_eq!(next["planning"], route[1]);
    assert_eq!(next["general"], route[2]);
    assert!(next["expires"].as_i64().unwrap() > now());
    assert!(!trial.cancel(string(&old, "ticket")));
    assert!(
        trial
            .start(string(&old, "ticket"), PROJECT, &route)
            .is_err()
    );
    trial.review.as_mut().unwrap().expires = now() - 1;
    assert!(
        trial
            .start(string(&next, "ticket"), PROJECT, &route)
            .is_err()
    );
    let other = trial.preview(PROJECT, &route)?;
    assert!(
        trial
            .start(string(&other, "ticket"), OTHER, &route)
            .is_err()
    );
    for (i, changed) in [(0, "8181"), (1, "other"), (2, "other")] {
        let mut swapped = route.clone();
        swapped[i] = changed.to_string();
        let data = trial.preview(PROJECT, &route)?;
        assert!(
            trial
                .start(string(&data, "ticket"), PROJECT, &swapped)
                .is_err()
        );
        assert!(
            trial
                .start(string(&data, "ticket"), PROJECT, &route)
                .is_err()
        );
    }
    let discard = trial.preview(PROJECT, &route)?;
    assert!(trial.cancel(string(&discard, "ticket")));
    assert!(
        trial
            .start(string(&discard, "ticket"), PROJECT, &route)
            .is_err()
    );
    let grant = trial.preview(PROJECT, &route)?;
    let ticket = string(&grant, "ticket");
    trial.start(ticket, PROJECT, &route)?;
    assert!(trial.preview(PROJECT, &route).is_err());
    assert!(trial.start(ticket, PROJECT, &route).is_err());
    assert!(!trial.cancel(OTHER));
    assert!(trial.running(ticket));
    assert!(trial.cancel(ticket));
    assert!(!trial.running(ticket));
    assert!(!trial.cancel(ticket));
    let late = trial.finish(ticket, [Outcome::Pass; 3]);
    assert_eq!(late["status"], "cancelled");
    assert_eq!(late["generalVision"], "cancelled");
    assert!(trial.start(ticket, PROJECT, &route).is_err());
    assert!(!trial.running(ticket));
    Ok(())
}

#[test]
fn only_live_ids_authorize_checks_and_no_result_survives_loss_or_retry() -> Result<()> {
    let cfg = saved();
    let route = routes(&cfg)?;
    let mut s = Session::default();
    assert!(!s.verified(OWNER, &route));
    s.claim(OWNER)?;
    s.opened(OWNER)?;
    let agent = s.prepare(OWNER, "noca.agent", &json!({"imageConsent":true}), &cfg)?;
    s.success(OWNER, agent)?;
    let apply = s.prepare(OWNER, "noca.routes", &cfg, &cfg)?;
    s.success(OWNER, apply)?;
    let fixed = s.prepare(OWNER, "noca.probe", &cfg, &cfg)?;
    s.success(OWNER, fixed)?;
    assert!(!s.verified(OWNER, &route));
    let mut s = ready()?;
    assert!(s.verified(OWNER, &route));
    assert!(!s.verified(OTHER, &route));
    assert_eq!(s.view(Some(OWNER))["probe"], false);
    let review = s.trial.preview(PROJECT, &route)?;
    s.trial.start(string(&review, "ticket"), PROJECT, &route)?;
    let mut live = json!({});
    s.trial.status(&mut live);
    assert_eq!(live, json!({"testing":true,"capabilities":null}));
    let answer = s
        .trial
        .finish(string(&review, "ticket"), [Outcome::Pass; 3]);
    assert_eq!(
        answer,
        json!({"status":"complete","planningTool":"pass",
                              "generalTool":"pass","generalVision":"pass"})
    );
    s.trial.status(&mut live);
    assert_eq!(live["capabilities"], answer);
    assert_eq!(live["testing"], false);
    let _failed = s.prepare(OWNER, "noca.models", &cfg, &cfg)?;
    s.trial.status(&mut live);
    assert!(live["capabilities"].is_null());
    for action in ["noca.routes", "noca.models", "stop", "loss"] {
        let mut s = ready()?;
        let old = s.trial.preview(PROJECT, &route)?;
        match action {
            "stop" => {
                s.begin_stop();
            }
            "loss" => s.observe(false),
            method => {
                let _pending = s.prepare(OWNER, method, &cfg, &cfg)?;
            }
        }
        assert!(!s.verified(OWNER, &route));
        assert!(
            s.trial
                .start(string(&old, "ticket"), PROJECT, &route)
                .is_err()
        );
    }
    Ok(())
}

#[test]
fn the_three_checks_are_ordered_serial_and_fail_closed() {
    use Outcome::*;
    for cause in [Invalid, Cancelled, Unavailable, Timeout] {
        let mut calls = vec![];
        let out = sequence(|i| {
            calls.push(i);
            if i == 0 { Pass } else { cause }
        });
        assert_eq!(out, [Pass, cause, Skipped]);
        assert_eq!(calls, [0, 1]);
    }
    assert_eq!(report([Rejected, Rejected, Mismatch])["status"], "failed");
    assert_eq!(report([Pass, Timeout, Skipped])["status"], "timeout");
    let partial = sequence(|i| [Mismatch, Rejected, Pass][i]);
    assert_eq!(report(partial)["status"], "partial");
    assert_eq!(report(partial)["generalVision"], "pass");
}

#[test]
fn process_output_is_only_an_exact_nonce_and_an_allowlisted_status() {
    let ok = format!("{OWNER} pass\n");
    assert_eq!(child::decode(ok.as_bytes(), OWNER), Outcome::Pass);
    assert_eq!(child::decode(ok.as_bytes(), OTHER), Outcome::Unavailable);
    for suffix in [
        " pass",
        " pass\nextra",
        " info\n",
        " pass\n pass\n",
        " pass \n",
    ] {
        assert_eq!(
            child::decode(format!("{OWNER}{suffix}").as_bytes(), OWNER),
            Outcome::Unavailable
        );
    }
}
