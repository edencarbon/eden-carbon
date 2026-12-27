use super::*;

const ID: &str = "synthetic-session";

fn route() -> Value {
    json!({"port":8081,"planning":"test/plan:1","general":"test/vision:2"})
}

fn open(agent: bool) -> Session {
    let mut s = Session::default();
    s.claim(ID).unwrap();
    s.opened(ID).unwrap();
    if agent {
        ok(&mut s, "noca.agent", &json!({"imageConsent":true}));
    }
    s
}

fn ok(s: &mut Session, method: &str, data: &Value) {
    let step = s.prepare(ID, method, data, &route()).unwrap();
    s.success(ID, step).unwrap();
}

#[test]
fn historical_receipts_cannot_activate_a_router_or_confirm_a_new_agent() {
    let past = json!({"gateway":12,"agent":15,"routes":16,"models":18,"probe":19,
                      "planning":"test/plan:1","general":"test/vision:2","port":8081});
    let missing = with_receipt(past.clone(), &json!({}));
    assert!(missing["agent"].is_null() && missing["gateway"].is_null());
    let bound = with_receipt(past, &json!({"gateway":10}));
    assert_eq!(bound["gateway"], 10);
    assert!(bound["agent"].is_null());
    assert_eq!(bound["planning"], "test/plan:1");
    let mut s = open(false);
    assert!(s.prepare(ID, "noca.models", &route(), &bound).is_err());
    assert!(s.prepare(ID, "noca.probe", &route(), &bound).is_err());
    ok(&mut s, "noca.routes", &route());
    ok(&mut s, "noca.models", &route());
    assert!(s.prepare(ID, "noca.probe", &route(), &bound).is_err());
    assert!(s.prepare(ID, "noca.agent", &json!({}), &bound).is_err());
    ok(&mut s, "noca.agent", &json!({"imageConsent":true}));
    ok(&mut s, "noca.probe", &route());
    assert_eq!(s.view(Some(ID))["probe"], true);
}

#[test]
fn gateway_never_resumes_and_only_its_owner_can_resume_once() {
    let receipt = json!({"agent":150,"gateway":110});
    let mut s = open(false);
    let keys = vec!["8090".to_owned(), "test".to_owned(), "test".to_owned()];
    s.set_managed(ID, keys.clone()).unwrap();
    assert_eq!(s.view(Some(ID))["agent"], false);
    assert!(s.managed_probe(ID, &keys).is_err());
    assert!(s.resume_offer(ID, false, &receipt).is_none());
    assert!(s.resume_offer(ID, true, &json!({"gateway":110})).is_none());
    assert!(s.resume_offer("different", true, &receipt).is_none());
    let ticket = s.resume_offer(ID, true, &receipt).unwrap().to_owned();
    assert!(s.begin_resume(ID, false, &receipt, &ticket).is_err());
    assert!(s.begin_resume(ID, true, &receipt, "stale").is_err());
    s.begin_resume(ID, true, &receipt, &ticket).unwrap();
    assert!(s.begin_resume(ID, true, &receipt, &ticket).is_err());
    assert!(s.managed_probe(ID, &keys).is_err());
    let next = s.resume_offer(ID, true, &receipt).unwrap().to_owned();
    s.begin_resume(ID, true, &receipt, &next).unwrap();
    s.success(ID, Check::Agent).unwrap();
    assert!(s.resume_offer(ID, true, &receipt).is_none());
    assert!(s.managed_probe(ID, &keys).is_ok());
    assert_eq!(s.begin_stop(), Some((ID.to_owned(), true, true)));
    s.stopped(true, true);
    s.claim(ID).unwrap();
    s.opened(ID).unwrap();
    assert!(s.begin_resume(ID, true, &receipt, &next).is_err());
    assert!(!s.agent);
}

#[test]
fn restart_and_partial_route_writes_invalidate_the_correct_checks() {
    let mut s = open(true);
    ok(&mut s, "noca.routes", &route());
    ok(&mut s, "noca.probe", &Value::Null);
    assert!(s.probe && !s.models);
    ok(&mut s, "noca.models", &route());
    let mut changed = route();
    changed["port"] = json!(9091);
    for method in ["noca.models", "noca.probe"] {
        assert!(s.prepare(ID, method, &changed, &route()).is_err());
        assert!(s.prepare(ID, method, &changed, &changed).is_err());
    }
    assert!(
        s.prepare(ID, "noca.probe", &json!({"port":8081}), &route())
            .is_err()
    );
    // Simulate an operator that failed between writing provider and aliases.
    let _failed = s.prepare(ID, "noca.routes", &changed, &route()).unwrap();
    assert!(s.route.is_none() && !s.models && !s.probe);
    assert!(s.prepare(ID, "noca.models", &route(), &route()).is_err());
    ok(&mut s, "noca.routes", &route());
    assert_eq!(s.begin_stop(), Some((ID.to_owned(), true, true)));
    s.stopped(true, true);
    assert!(s.begin_stop().is_none());
    s.claim(ID).unwrap();
    s.opened(ID).unwrap();
    assert!(!s.agent && s.route.is_none() && !s.probe && !s.models);
    assert!(s.prepare(ID, "noca.probe", &Value::Null, &route()).is_err());
}

#[test]
fn loss_and_unconfirmed_stop_keep_ownership_and_reject_late_results() {
    let mut s = open(true);
    let late = s.prepare(ID, "noca.routes", &route(), &route()).unwrap();
    s.observe(false);
    assert_eq!(s.view(Some(ID))["phase"], "lost");
    assert!(!s.active(ID));
    assert!(s.success(ID, late).is_err());
    assert_eq!(s.begin_stop(), Some((ID.to_owned(), false, false)));
    s.stopped(false, false);
    assert_eq!(s.view(Some(ID))["phase"], "unconfirmed");
    assert_eq!(s.owner(), Some(ID));
    assert!(s.claim(ID).is_err());
    assert!(s.claim("different").is_err());
    assert_eq!(s.begin_stop(), Some((ID.to_owned(), false, false)));
    s.stopped(true, false);
    assert!(s.owner().is_none());
    assert_eq!(s.view(Some(ID))["phase"], "forced");
}

#[test]
fn stop_during_start_and_mismatched_instances_never_show_ready() {
    let mut s = Session::default();
    s.claim(ID).unwrap();
    assert!(s.opened("different").is_err());
    assert_eq!(s.view(Some(ID))["phase"], "starting");
    assert_eq!(s.begin_stop(), Some((ID.to_owned(), false, false)));
    assert!(s.opened(ID).is_err());
    s.stopped(true, true);
    let mut s = open(true);
    ok(&mut s, "noca.routes", &route());
    assert!(
        s.prepare("different", "noca.probe", &route(), &route())
            .is_err()
    );
    for id in [Some("different"), None] {
        let v = s.view(id);
        assert_eq!(v["phase"], "unconfirmed");
        assert_eq!(v["routes"], false);
        assert_eq!(v["agent"], false);
    }
}

#[test]
fn checks_are_independent_and_retry_clears_the_previous_success() {
    let mut s = open(true);
    for method in ["noca.routes", "noca.models", "noca.probe"] {
        ok(&mut s, method, &route());
    }
    assert!(s.models && s.probe);
    let _failed = s.prepare(ID, "noca.models", &route(), &route()).unwrap();
    assert!(s.probe && !s.models);
    let _failed = s.prepare(ID, "noca.probe", &route(), &route()).unwrap();
    assert!(!s.probe && s.route.is_some());
}

#[test]
fn both_roles_and_port_bounds_have_native_validation() {
    for key in ["planning", "general"] {
        for name in ["", "a..b", "-x", "test x", "xé", &"a".repeat(161)] {
            let mut cfg = route();
            cfg[key] = json!(name);
            assert!(routes(&cfg).is_err());
        }
    }
    let name = "a".repeat(160);
    for (port, valid) in [
        (1023, false),
        (1024, true),
        (8080, false),
        (8081, true),
        (8090, false),
        (65535, true),
        (65536, false),
    ] {
        let input = json!({"port":port,"planning":name,"general":name});
        assert_eq!(routes(&input).is_ok(), valid);
    }
}
