//! Synthetic state and a fake target only. No UI, Win32, timers or input.
use super::*;

const PROJECT: &str = "11111111111111111111111111111111";
const CHAT: &str = "22222222222222222222222222222222";
const SESSION: &str = "33333333333333333333333333333333";
const KEY: &str = "44444444444444444444444444444444";
const DISPLAY: &str = "5555555555555555555555555555555555555555555555555555555555555555";

fn request() -> Value {
    json!({"project":PROJECT,"chat":CHAT,"display":DISPLAY,"session":SESSION,
        "target":KEY,"consent":true,"action":"left"})
}
fn issue(owner: &Workspace, managed: bool) {
    let (target, shape) = managed::fixture();
    let options = managed.then(|| Options(BTreeMap::from([(KEY.into(), shape)])));
    let state = &owner.window_actions;
    let list = Lease {
        owner: PROJECT.into(),
        chat: CHAT.into(),
        display: DISPLAY.into(),
        session: SESSION.into(),
        created: Instant::now(),
        windows: vec![(KEY.into(), target)],
    };
    state
        .publish(owner, state.version().unwrap(), options, list)
        .unwrap();
}

#[test]
fn accepts_only_named_window_operations_and_never_raw_input() {
    for name in ["focus", "maximize", "restore", "left", "right"] {
        let mut a = request();
        a["action"] = json!(name);
        assert!(Action::parse(&a).is_ok());
    }
    for (field, invalid) in [
        ("action", json!("close")),
        ("action", json!("Left")),
        ("action", json!(["left", "right"])),
        ("action", json!("key")),
        ("consent", json!(false)),
        ("session", json!("x")),
        ("target", json!(format!(" {KEY}"))),
        ("display", json!(1)),
        ("project", json!("A".repeat(32))),
    ] {
        let mut a = request();
        a[field] = invalid;
        assert!(Action::parse(&a).is_err());
    }
    for key in [
        "hwnd", "pid", "title", "path", "x", "y", "key", "keys", "text", "click", "agent", "event",
        "slot", "ticket", "control", "approved", "force", "retry", "command", "manage",
    ] {
        let mut a = request();
        a[key] = json!(true);
        assert!(Action::parse(&a).is_err());
    }
}

#[test]
fn names_only_discards_both_kinds_of_authority() {
    let owner = Workspace::default();
    let state = &owner.window_actions;
    for managed in [false, true] {
        let stale = state.version().unwrap();
        issue(&owner, managed);
        assert!(state.names_only(&owner, stale).is_err());
        assert!(owner.windows.lock().unwrap().is_some());
        state.names_only(&owner, state.version().unwrap()).unwrap();
        assert!(owner.windows.lock().unwrap().is_none());
        assert!(state.claim(&owner, PROJECT, CHAT, &request()).is_err());
        assert!(
            state
                .manual(&owner, PROJECT, CHAT, DISPLAY, SESSION, KEY)
                .is_err()
        );
    }
}

#[test]
fn switching_and_management_are_non_interchangeable() {
    let owner = Workspace::default();
    let state = &owner.window_actions;
    issue(&owner, false);
    assert!(state.claim(&owner, PROJECT, CHAT, &request()).is_err());
    assert!(
        state
            .manual(&owner, PROJECT, CHAT, DISPLAY, SESSION, KEY)
            .is_ok()
    );
    issue(&owner, true);
    assert!(
        state
            .manual(&owner, PROJECT, CHAT, DISPLAY, SESSION, KEY)
            .is_err()
    );
    let mut invalid = request();
    invalid["action"] = json!("restore");
    assert!(state.claim(&owner, PROJECT, CHAT, &invalid).is_err());
    assert!(state.claim(&owner, PROJECT, CHAT, &request()).is_err());
    assert!(
        state
            .manual(&owner, PROJECT, CHAT, DISPLAY, SESSION, KEY)
            .is_err()
    );
    issue(&owner, true);
    let mut forged = request();
    forged["approved"] = json!(true);
    assert!(state.claim(&owner, PROJECT, CHAT, &forged).is_err());
    assert!(state.claim(&owner, PROJECT, CHAT, &request()).is_err());
}

#[test]
fn release_is_bound_to_the_exact_scope_and_operates_during_confirmation() {
    let owner = Workspace::default();
    let state = &owner.window_actions;
    issue(&owner, true);
    state.release(&owner, PROJECT, KEY, SESSION);
    let active = state.claim(&owner, PROJECT, CHAT, &request()).unwrap();
    assert!(state.version().is_err());
    assert!(state.claim(&owner, PROJECT, CHAT, &request()).is_err());
    assert!(!active.permit.commit());
    state.release(&owner, PROJECT, CHAT, KEY);
    state.release(&owner, KEY, CHAT, SESSION);
    assert!(active.permit.approve());
    state.release(&owner, PROJECT, CHAT, SESSION);
    assert!(!active.permit.commit());
    assert!(!active.permit.approve());
    assert_eq!(active.permit.stopped(), Status::Revoked);
    state.finish(&active.permit, Action::Left, Status::Revoked);
    assert!(state.version().is_ok());
    assert!(state.claim(&owner, PROJECT, CHAT, &request()).is_err());
}

#[test]
fn cancellation_and_expiry_cannot_be_undone() {
    let now = Instant::now();
    for gate in [Permit::new(now - TTL, now), Permit::new(now, now - REVIEW)] {
        assert!(!gate.approve());
        assert_eq!(gate.stopped(), Status::Expired);
        assert!(!gate.commit());
    }
    let gate = Permit::new(now, now);
    assert!(gate.transition(CANCELLED));
    assert!(!gate.approve());
    assert!(!gate.commit());
    assert_eq!(gate.stopped(), Status::Cancelled);
}

#[test]
fn only_one_contender_can_consume_a_native_approval() {
    let now = Instant::now();
    let permit = Permit::new(now, now);
    assert!(!permit.commit());
    assert!(permit.approve());
    assert!(!permit.approve());
    let count = std::thread::scope(|s| {
        let left = s.spawn(|| permit.commit());
        let right = s.spawn(|| permit.commit());
        usize::from(left.join().unwrap()) + usize::from(right.join().unwrap())
    });
    assert_eq!(count, 1);
    permit.revoke();
    assert!(!permit.commit() && !permit.approve());
}

#[test]
fn switch_pause_or_blur_cancel_an_already_extracted_target() {
    let changes: [fn(&Workspace); 3] = [
        |s| s.select_chat(PROJECT, KEY),
        Workspace::revoke_all,
        Workspace::window_blur,
    ];
    for change in changes {
        let ws = Workspace::default();
        issue(&ws, true);
        let req = ws
            .window_actions
            .claim(&ws, PROJECT, CHAT, &request())
            .unwrap();
        assert!(req.permit.approve());
        change(&ws);
        assert!(!req.permit.commit());
        assert_eq!(req.permit.stopped(), Status::Revoked);
        ws.window_actions
            .finish(&req.permit, Action::Left, Status::Revoked);
        assert_eq!(ws.window_actions.audit(PROJECT, KEY), json!([]));
    }
}

#[test]
fn event_history_stays_bounded_private_and_clears_on_scope_change() {
    let ws = Workspace::default();
    for _ in 0..EVENTS + 2 {
        issue(&ws, true);
        let req = ws
            .window_actions
            .claim(&ws, PROJECT, CHAT, &request())
            .unwrap();
        req.permit.transition(CANCELLED);
        ws.window_actions
            .finish(&req.permit, req.action, Status::Cancelled);
    }
    let history = ws.window_actions.audit(PROJECT, CHAT);
    assert_eq!(history.as_array().unwrap().len(), EVENTS);
    for row in history.as_array().unwrap() {
        assert_eq!(row.as_object().unwrap().len(), 3);
        assert!(row["at"].is_i64() && row["action"] == "left" && row["status"] == "cancelled");
    }
    assert_eq!(ws.window_actions.audit(KEY, CHAT), json!([]));
    issue(&ws, true);
    let req = ws
        .window_actions
        .claim(&ws, PROJECT, CHAT, &request())
        .unwrap();
    ws.revoke_all();
    ws.window_actions
        .finish(&req.permit, req.action, Status::Revoked);
    assert_eq!(ws.window_actions.audit(PROJECT, CHAT), json!([]));
}
