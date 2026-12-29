//! Windows-only, one operation per reviewed window list. No Linux, model,
//! queue, automation plan or capture permission is a Windows permission.
use super::{
    BLOCKED, Display, Lease, Service, TTL, WebviewWindow, Workspace, displays, fields,
    focus::{
        self,
        managed::{self, Review},
    },
    foreground, scope,
};
use crate::util::{now, setting, string};
use anyhow::{Context, Result, bail, ensure};
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, VecDeque};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, AtomicU8, Ordering::SeqCst},
};
use std::time::{Duration, Instant};

mod dialog;
pub(super) mod notepad;
#[cfg(test)]
mod tests;

const REVIEW: Duration = Duration::from_secs(15);
const EVENTS: usize = 16;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Action {
    Focus,
    Maximize,
    Restore,
    Left,
    Right,
}

impl Action {
    fn parse(a: &Value) -> Result<Self> {
        fields(a, &["display", "session", "target", "action", "consent"])?;
        for (field, n) in [
            ("project", 32),
            ("chat", 32),
            ("display", 64),
            ("session", 32),
            ("target", 32),
        ] {
            let raw = string(a, field);
            ensure!(
                raw.len() == n
                    && raw
                        .bytes()
                        .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()),
                BLOCKED
            );
        }
        Ok(match string(a, "action") {
            "focus" => Self::Focus,
            "maximize" => Self::Maximize,
            "restore" => Self::Restore,
            "left" => Self::Left,
            "right" => Self::Right,
            _ => bail!(BLOCKED),
        })
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
enum Status {
    Applied,
    Cancelled,
    Expired,
    Revoked,
    Unconfirmed,
}

#[derive(Serialize)]
struct Record {
    at: i64,
    action: Action,
    status: Status,
}

#[derive(Default)]
pub(super) struct Options(BTreeMap<String, Review>);

impl Options {
    pub(super) fn for_targets(targets: &[(String, focus::Target)], screen: &Display) -> Self {
        let mut options = Self::default();
        for (key, target) in targets {
            if managed::unique(target, targets.iter().map(|(_, t)| t))
                && let Some(review) = managed::inspect(target, screen)
            {
                options.0.insert(key.clone(), review);
            }
        }
        options
    }

    pub(super) fn verbs(&self, key: &str) -> Vec<Action> {
        self.0.get(key).map(Review::verbs).unwrap_or_default()
    }
}

// One atomic decision between cancellation and the one non-retryable call.
// LEAVING denotes the commit point. Revocation is never advertised as undo.
const PENDING: u8 = 0;
const REVOKED: u8 = 1;
const EXPIRED: u8 = 2;
const CANCELLED: u8 = 3;
const LEAVING: u8 = 4;
const APPROVED: u8 = 5;
struct Permit {
    deadline: Instant,
    phase: AtomicU8,
    modal: AtomicBool,
}
impl Permit {
    fn new(listed: Instant, start: Instant) -> Self {
        Self {
            deadline: (listed + TTL).min(start + REVIEW),
            phase: AtomicU8::new(PENDING),
            modal: AtomicBool::new(false),
        }
    }
    fn transition(&self, phase: u8) -> bool {
        self.phase
            .try_update(SeqCst, SeqCst, |old| match (old, phase) {
                (PENDING, APPROVED)
                | (APPROVED, LEAVING)
                | (PENDING | APPROVED, CANCELLED | REVOKED | EXPIRED) => Some(phase),
                _ => None,
            })
            .is_ok()
    }
    fn revoke(&self) {
        self.transition(REVOKED);
    }
    fn pending(&self) -> bool {
        if Instant::now() >= self.deadline {
            self.transition(EXPIRED);
        }
        matches!(self.phase.load(SeqCst), PENDING | APPROVED)
    }
    fn stopped(&self) -> Status {
        match self.phase.load(SeqCst) {
            CANCELLED => Status::Cancelled,
            EXPIRED => Status::Expired,
            _ => Status::Revoked,
        }
    }
    fn approve(&self) -> bool {
        self.pending() && self.transition(APPROVED)
    }
    fn commit(&self) -> bool {
        self.pending() && self.transition(LEAVING)
    }
}

struct Pending {
    permit: Arc<Permit>,
    project: String,
    chat: String,
    session: String,
    audit_epoch: u64,
}

#[derive(Default)]
struct Gate {
    version: u64,
    book: Option<(String, Options)>,
    note: Option<notepad::Ticket>,
    pending: Option<Pending>,
    audit_epoch: u64,
    owner: Option<(String, String)>,
    history: VecDeque<Record>,
}
impl Gate {
    fn revoke(&mut self) {
        self.version = self.version.wrapping_add(1);
        self.book = None;
        self.note = None;
        if let Some(active) = &self.pending {
            active.permit.revoke();
        }
    }
    fn record(&mut self, p: &str, ch: &str, record: Record) {
        if !self.matches(p, ch) {
            self.history.clear();
            self.owner = Some((p.into(), ch.into()));
        }
        self.history.push_front(record);
        self.history.truncate(EVENTS);
    }
    fn matches(&self, p: &str, ch: &str) -> bool {
        self.owner
            .as_ref()
            .is_some_and(|(project, chat)| project == p && chat == ch)
    }
}

#[derive(Default)]
pub(in crate::desktop) struct State(Mutex<Gate>);
impl State {
    pub(in crate::desktop) fn clear(&self, owner: &Workspace) {
        let mut gate = self.0.lock().unwrap();
        owner.windows.lock().unwrap().take();
        gate.revoke();
        gate.history.clear();
        gate.owner = None;
        gate.audit_epoch = gate.audit_epoch.wrapping_add(1);
    }
    pub(in crate::desktop) fn blur(&self, owner: &Workspace) {
        let mut gate = self.0.lock().unwrap();
        // Our owned native confirmation necessarily takes focus. Its own
        // WM_ACTIVATE / WTS notifications revoke on a real switch away.
        if gate
            .pending
            .as_ref()
            .is_some_and(|p| p.permit.modal.load(SeqCst))
        {
            return;
        }
        if gate.book.is_some() {
            owner.windows.lock().unwrap().take();
        }
        gate.revoke();
    }
    pub(super) fn release(&self, owner: &Workspace, p: &str, ch: &str, session: &str) {
        let mut gate = self.0.lock().unwrap();
        if gate
            .note
            .as_ref()
            .is_some_and(|t| t.matches(p, ch, session))
        {
            gate.note = None;
        }
        if let Some(active) = &gate.pending
            && active.project == p
            && active.chat == ch
            && active.session == session
        {
            active.permit.revoke();
        }
        let mut list = owner.windows.lock().unwrap();
        if list
            .as_ref()
            .is_some_and(|l| l.owner == p && l.chat == ch && l.session == session)
        {
            list.take();
            if gate.book.as_ref().is_some_and(|(key, _)| key == session) {
                gate.book = None;
            }
        }
    }
    pub(super) fn manual(
        &self,
        owner: &Workspace,
        p: &str,
        ch: &str,
        display: &str,
        session: &str,
        key: &str,
    ) -> Result<focus::Target> {
        let gate = self.0.lock().unwrap();
        // A management list can never downgrade to the old manual switcher.
        ensure!(
            gate.pending.is_none() && gate.book.as_ref().is_none_or(|(id, _)| id != session),
            BLOCKED
        );
        owner.take_target(p, ch, display, session, key)
    }
    pub(super) fn audit(&self, p: &str, ch: &str) -> Value {
        let gate = self.0.lock().unwrap();
        if gate.matches(p, ch) {
            json!(gate.history)
        } else {
            json!([])
        }
    }
    pub(super) fn version(&self) -> Result<u64> {
        let gate = self.0.lock().unwrap();
        ensure!(gate.pending.is_none(), BLOCKED);
        Ok(gate.version)
    }
    // Never lock in reverse order. Database (if needed), then gate, then
    // window list. No lock is held during confirmation or native dispatch.
    pub(super) fn names_only(&self, owner: &Workspace, version: u64) -> Result<()> {
        let mut gate = self.0.lock().unwrap();
        ensure!(version == gate.version && gate.pending.is_none(), BLOCKED);
        // The returned row keys are only for display. Invalidate older lists
        // and never retain targets for either switching or arrangement.
        gate.revoke();
        owner.windows.lock().unwrap().take();
        Ok(())
    }

    pub(super) fn publish(
        &self,
        owner: &Workspace,
        version: u64,
        options: Option<Options>,
        list: Lease,
    ) -> Result<()> {
        let mut gate = self.0.lock().unwrap();
        ensure!(version == gate.version && gate.pending.is_none(), BLOCKED);
        gate.version = version.wrapping_add(1);
        gate.note = None;
        gate.book = options.map(|book| (list.session.clone(), book));
        *owner.windows.lock().unwrap() = Some(list);
        Ok(())
    }
    fn claim(&self, owner: &Workspace, p: &str, ch: &str, a: &Value) -> Result<Request> {
        let session = string(a, "session");
        let mut gate = self.0.lock().unwrap();
        ensure!(
            gate.pending.is_none() && gate.book.as_ref().is_some_and(|(key, _)| key == session),
            BLOCKED
        );
        let mut lists = owner.windows.lock().unwrap();
        ensure!(
            lists
                .as_ref()
                .is_some_and(|l| l.owner == p && l.chat == ch && l.session == session),
            BLOCKED
        );
        // Once scoped, even malformed requests and declined reviews consume
        // both the ordinary switching list and its extra window capabilities.
        let list = lists.take().context(BLOCKED)?;
        let (_, mut book) = gate.book.take().context(BLOCKED)?;
        gate.version = gate.version.wrapping_add(1);
        let action = Action::parse(a)?;
        ensure!(list.permits(p, ch, string(a, "display"), session), BLOCKED);
        let key = string(a, "target");
        let reviewed = book.0.remove(key).context(BLOCKED)?;
        ensure!(reviewed.verbs().contains(&action), BLOCKED);
        let target = list
            .windows
            .into_iter()
            .find_map(|(k, t)| (k == key).then_some(t))
            .context(BLOCKED)?;
        let permit = Arc::new(Permit::new(list.created, Instant::now()));
        gate.pending = Some(Pending {
            permit: permit.clone(),
            project: p.into(),
            chat: ch.into(),
            session: session.into(),
            audit_epoch: gate.audit_epoch,
        });
        Ok(Request {
            permit,
            action,
            target,
            reviewed,
            display: list.display,
        })
    }
    fn finish(&self, permit: &Arc<Permit>, action: Action, status: Status) {
        let mut gate = self.0.lock().unwrap();
        if !gate
            .pending
            .as_ref()
            .is_some_and(|p| Arc::ptr_eq(permit, &p.permit))
        {
            return;
        }
        if let Some(p) = gate.pending.take()
            && gate.audit_epoch == p.audit_epoch
        {
            gate.record(
                &p.project,
                &p.chat,
                Record {
                    at: now(),
                    action,
                    status,
                },
            );
        }
    }
}

struct Request {
    permit: Arc<Permit>,
    action: Action,
    target: focus::Target,
    reviewed: Review,
    display: String,
}

impl Request {
    fn verify(&self, s: &Service, window: &WebviewWindow) -> Result<u32> {
        ensure!(self.permit.pending(), BLOCKED);
        s.desktop_live()?;
        ensure!(
            window.label() == "main" && window.is_visible()? && !window.is_minimized()?,
            BLOCKED
        );
        foreground(window)?;
        let current = displays(window)?;
        let (index, selected) = current
            .iter()
            .enumerate()
            .find(|(_, d)| d.key == self.display)
            .context(BLOCKED)?;
        ensure!(
            managed::current(&self.target, selected, &self.reviewed),
            BLOCKED
        );
        Ok(selected.ordinal.unwrap_or(index as u32 + 1))
    }

    fn perform(&self, service: &Service, p: &str, ch: &str) -> Result<Status> {
        let window = service
            .parent_window
            .lock()
            .unwrap()
            .clone()
            .context(BLOCKED)?;
        let locale = {
            let db = service.conn()?;
            scope(&db, p, ch)?;
            string(&setting(&db, "profile"), "locale").to_owned()
        };
        let number = self.verify(service, &window)?;
        dialog::review(
            &window,
            self.permit.clone(),
            self.action,
            &self.target.name,
            number,
            &locale,
        )?;
        if !self.permit.approve() {
            return Ok(self.permit.stopped());
        }
        ensure!(self.verify(service, &window)? == number, BLOCKED);
        foreground(&window)?;
        let completed = managed::apply(&self.target, &self.reviewed, self.action, || {
            let Ok(db) = service.db.try_lock() else {
                return false;
            };
            scope(&db, p, ch).is_ok() && service.desktop_live().is_ok() && self.permit.commit()
        });
        if self.permit.phase.load(SeqCst) != LEAVING {
            self.permit.revoke();
            return Ok(self.permit.stopped());
        }
        Ok(if completed {
            Status::Applied
        } else {
            Status::Unconfirmed
        })
    }
}

pub(super) fn run(service: &Service, a: &Value, p: &str, ch: &str) -> Result<Value> {
    let state = &service.desktop.window_actions;
    let request = state.claim(&service.desktop, p, ch, a)?;
    let status = request.perform(service, p, ch).unwrap_or_else(|_| {
        request.permit.revoke();
        request.permit.stopped()
    });
    state.finish(&request.permit, request.action, status);
    Ok(json!({"action":request.action,"status":status}))
}
