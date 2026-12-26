//! These tests use no sockets, user certificates, model files or server
//! threads. The default Gate contains no listener.
use super::*;
use sessions::{Action, Fault, Pair, Phase, Propose};
use transport::Gate;

const IP: Ipv4Addr = Ipv4Addr::new(192, 168, 2, 12);
const OTHER: Ipv4Addr = Ipv4Addr::new(192, 168, 2, 13);

fn host() -> Host {
    Host::new("x", SocketAddrV4::new(IP, 8443), Arc::new(Gate::default()))
}

fn pair(code: &str, scopes: Vec<Scope>) -> Action {
    Action::Pair(Pair {
        label: "Phone 01".into(),
        code: code.into(),
        scopes,
    })
}

fn enroll(host: &mut Host, log: &mut Log, scopes: Vec<Scope>) -> (String, String) {
    let response = host.invite(log).unwrap();
    let code = string(&response, "code");
    let auth = host.api(IP, "", pair(code, scopes), None, log).unwrap();
    (string(&auth, "id").into(), string(&auth, "token").into())
}

fn ask(kind: Kind, text: &str) -> Action {
    Action::Propose(Propose {
        kind,
        text: text.into(),
    })
}

#[test]
fn nothing_is_listening_by_default_and_stale_openings_are_revoked() {
    let mut state = State::default();
    assert_eq!(
        state.snapshot("x", true),
        json!({"running":false,"expires":null,"pending":0})
    );
    state.opening = Some(("x".into(), new_id()));
    state.stop(Some("other"), "stop");
    assert!(state.opening.is_some());
    state.stop(None, "stop");
    assert!(state.opening.is_none());
    state.host = Some(host());
    assert_eq!(state.snapshot("other", false)["running"], false);
    state.stop(Some("x"), "stop");
    assert!(state.host.is_none());
    assert_eq!(state.snapshot("other", false)["audit"], json!([]));
}

#[test]
fn only_private_ipv4_literals_and_matching_peer_classes_are_allowed() {
    for ip in [
        "127.0.0.1",
        "10.1.2.3",
        "172.16.0.1",
        "172.31.0.2",
        "192.168.10.11",
    ] {
        assert!(host::address(&json!({"ip":ip,"port":8443})).is_ok());
    }
    for ip in [
        "127.0.0.2",
        "0.0.0.0",
        "localhost",
        "[::1]",
        "example.invalid",
        "169.254.12.3",
        "172.15.0.1",
        "172.32.0.1",
        "203.0.113.1",
        "192.168.0.1:8080",
    ] {
        assert!(host::address(&json!({"ip":ip,"port":8443})).is_err());
    }
    for port in [0, 443, 1023, 65536] {
        assert!(host::address(&json!({"ip":"127.0.0.1","port":port})).is_err());
    }
    assert!(transport::peer_allowed(IP, OTHER));
    assert!(!transport::peer_allowed(Ipv4Addr::LOCALHOST, IP));
    assert!(!transport::peer_allowed(IP, Ipv4Addr::new(203, 0, 113, 2)));
}

#[test]
fn the_host_requires_explicit_acknowledgement_and_no_payload_paths() {
    let mut a =
        json!({"project":new_id(),"ip":"127.0.0.1","port":8443,"password":"test","consent":true});
    assert!(keys("remote.start", &a).is_err());
    a["keyNotice"] = json!(true);
    assert!(keys("remote.start", &a).is_ok());
    a["path"] = json!("not-used");
    assert!(keys("remote.start", &a).is_err());
    assert!(keys("remote.decide", &json!({"allow":true})).is_err());
    assert!(keys("remote.reply", &json!({"allow":true,"reviewed":false})).is_err());
    assert!(keys("remote.unknown", &json!({})).is_err());
}

#[test]
fn pairing_is_one_time_reviewed_peer_bound_and_revocable() {
    let mut h = host();
    let mut log = Log::default();
    let invitation = h.invite(&mut log).unwrap();
    let code = string(&invitation, "code");
    assert_eq!(code.len(), 32);
    h.summary = json!({"running":1,"queued":2,"paused":false});
    let result = h
        .api(IP, "", pair(code, vec![Scope::Status]), None, &mut log)
        .unwrap();
    let token = string(&result, "token");
    let id = string(&result, "id");
    assert_eq!(token.len(), 64);
    assert_ne!(id, code);
    assert_eq!(
        h.api(IP, "", pair(code, vec![Scope::Chat]), None, &mut log),
        Err(Fault::Auth)
    );
    assert_eq!(
        h.api(OTHER, token, Action::State, None, &mut log),
        Err(Fault::Auth)
    );
    assert_eq!(
        h.api(IP, id, Action::State, None, &mut log),
        Err(Fault::Auth)
    );
    let pending = h.api(IP, token, Action::State, None, &mut log).unwrap();
    assert_eq!(pending["state"], "pending");
    assert!(pending["summary"].is_null());
    assert_eq!(pending["scopes"], json!([]));
    assert_eq!(
        h.api(IP, token, ask(Kind::Pause, ""), None, &mut log),
        Err(Fault::Forbidden)
    );
    assert!(
        h.approve_device(id, true, vec![Scope::Chat], &mut log)
            .is_err()
    );
    h.approve_device(id, true, vec![Scope::Status], &mut log)
        .unwrap();
    assert!(
        h.approve_device(id, true, vec![Scope::Status], &mut log)
            .is_err()
    );
    let view = h.api(IP, token, Action::State, None, &mut log).unwrap();
    assert_eq!(view["summary"]["queued"], 2);
    assert_eq!(
        h.api(IP, token, ask(Kind::Chat, "private"), None, &mut log),
        Err(Fault::Forbidden)
    );
    let records = format!("{}{}", h.snapshot(), log.view("x"));
    assert!(!records.contains(token) && !records.contains(code) && !records.contains("private"));
    h.revoke(id, &mut log);
    assert_eq!(
        h.api(IP, token, Action::State, None, &mut log),
        Err(Fault::Auth)
    );
}

#[test]
fn replies_need_matching_host_review_and_are_never_visible_to_another_device() {
    let mut h = host();
    let mut log = Log::default();
    let (a, t) = enroll(&mut h, &mut log, vec![Scope::Chat]);
    let (b, u) = enroll(&mut h, &mut log, vec![Scope::Chat]);
    h.approve_device(&a, true, vec![Scope::Chat], &mut log)
        .unwrap();
    h.approve_device(&b, true, vec![Scope::Chat], &mut log)
        .unwrap();
    let q = h
        .api(IP, &t, ask(Kind::Chat, "new prompt"), None, &mut log)
        .unwrap();
    let id = string(&q, "id");
    assert_eq!(
        h.api(IP, &t, ask(Kind::Chat, "duplicate"), None, &mut log),
        Err(Fault::Busy)
    );
    assert!(h.release(id, "answer", true, &mut log).is_err());
    h.proposal(id).unwrap().1.phase = Phase::Review("answer".into());
    assert!(h.release(id, "changed", true, &mut log).is_err());
    let pending = h.api(IP, &t, Action::State, None, &mut log).unwrap();
    assert!(pending["requests"][0]["reply"].is_null());
    assert!(pending["summary"].is_null());
    assert_eq!(h.snapshot()["proposals"][0]["reply"], "answer");
    h.release(id, "answer", true, &mut log).unwrap();
    let ready = h.api(IP, &t, Action::State, None, &mut log).unwrap();
    assert_eq!(ready["requests"][0]["reply"], "answer");
    assert!(h.release(id, "answer", true, &mut log).is_err());
    let other = h.api(IP, &u, Action::State, None, &mut log).unwrap();
    assert_eq!(other["requests"], json!([]));
    let published = log.view("x").to_string();
    assert!(!published.contains("new prompt") && !published.contains("answer"));
    h.api(IP, &t, Action::Disconnect, None, &mut log).unwrap();
    assert_eq!(
        h.api(IP, &t, Action::State, None, &mut log),
        Err(Fault::Auth)
    );
    assert!(h.api(IP, &u, Action::State, None, &mut log).is_ok());
}

#[test]
fn rejected_or_expired_admission_and_bursts_never_grant_access() {
    let mut h = host();
    let mut log = Log::default();
    let (id, token) = enroll(&mut h, &mut log, vec![Scope::Queue]);
    h.approve_device(&id, false, vec![], &mut log).unwrap();
    assert_eq!(
        h.api(IP, &token, Action::State, None, &mut log),
        Err(Fault::Auth)
    );
    let code = h.invite(&mut log).unwrap();
    h.clear_invite(&mut log);
    assert_eq!(
        h.api(
            IP,
            "",
            pair(string(&code, "code"), vec![Scope::Chat]),
            None,
            &mut log
        ),
        Err(Fault::Auth)
    );
    for _ in 0..3 {
        assert_eq!(
            h.api(IP, "", pair("wrong", vec![Scope::Queue]), None, &mut log),
            Err(Fault::Auth)
        );
    }
    assert_eq!(
        h.api(IP, "", pair("wrong", vec![Scope::Queue]), None, &mut log),
        Err(Fault::Rate)
    );
    for _ in 0..90 {
        assert!(h.accept_peer(OTHER));
    }
    assert!(!h.accept_peer(OTHER));
    h.expires.at = 0;
    assert_eq!(
        h.api(IP, &token, Action::State, None, &mut log),
        Err(Fault::Closed)
    );
}

#[test]
fn a_queue_token_cannot_supply_a_local_job_or_submit_chat() {
    let mut h = host();
    let mut log = Log::default();
    let (id, secret) = enroll(&mut h, &mut log, vec![Scope::Queue]);
    h.approve_device(&id, true, vec![Scope::Queue], &mut log)
        .unwrap();
    assert_eq!(
        h.api(IP, &secret, ask(Kind::Pause, "job"), None, &mut log),
        Err(Fault::Bad)
    );
    assert_eq!(
        h.api(IP, &secret, ask(Kind::Chat, "x"), None, &mut log),
        Err(Fault::Forbidden)
    );
    assert!(
        h.api(IP, &secret, ask(Kind::Pause, ""), None, &mut log)
            .is_ok()
    );
    assert_eq!(h.pending(), 1);
    assert_eq!(h.snapshot()["proposals"][0]["kind"], "pause");
}
