//! Independent, explicitly reviewed roles on a single EDEN-owned Basalt.
//! Never attach history, project instructions, tools or a fallback endpoint.
mod history;
mod plan;
#[cfg(test)]
mod tests;
mod worker;

use crate::{
    Service,
    managed::LocalModel,
    store,
    util::{ensure_chat, id, new_id, now, setting, string},
};
use anyhow::{Result, bail, ensure};
pub(crate) use history::init;
use plan::{Plan, Target};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::{
    fmt,
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicBool, Ordering::SeqCst},
    },
    time::{Duration, Instant},
};
use tokio::sync::Notify;
use zeroize::Zeroize;

const VALIDITY: Duration = Duration::from_secs(120);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Issue {
    Scope,
    Plan,
    Budget,
    Offline,
    Busy,
    Review,
    Missing,
    Local,
}

impl fmt::Display for Issue {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Scope => "PT-SCOPE · Project or chat changed",
            Self::Plan => "PT-PLAN · Check the roles, limits and concurrency",
            Self::Budget => "PT-BUDGET · Check the context and team budget",
            Self::Offline => "PT-OFFLINE · Managed Basalt is unavailable",
            Self::Busy => "PT-BUSY · A team is already running",
            Self::Review => "PT-REVIEW · Review the team again",
            Self::Missing => "PT-MISSING · Team run unavailable",
            Self::Local => "PT-LOCAL · Local team operation failed",
        })
    }
}
impl std::error::Error for Issue {}
fn safe(error: anyhow::Error) -> anyhow::Error {
    error
        .downcast_ref::<Issue>()
        .copied()
        .unwrap_or(Issue::Local)
        .into()
}

#[derive(Clone, PartialEq, Eq)]
struct Scope {
    project: String,
    chat: String,
}
impl Scope {
    fn read(a: &Value) -> Result<Self> {
        let project = id(a, "project").map_err(|_| Issue::Scope)?;
        let chat = id(a, "chat").map_err(|_| Issue::Scope)?;
        ensure!(a["project"] == project && a["chat"] == chat, Issue::Scope);
        Ok(Self {
            project: project.into(),
            chat: chat.into(),
        })
    }
    fn check(&self, db: &Connection) -> Result<u64> {
        let p = self.project.as_str();
        ensure_chat(db, p, &self.chat).map_err(|_| Issue::Scope)?;
        ensure!(
            setting(db, "project") == p && setting(db, &format!("chat:{p}")) == self.chat,
            Issue::Scope
        );
        Ok(store::options(db, p)["budget"].as_u64().unwrap_or(0))
    }
}

struct Current(LocalModel);
impl Drop for Current {
    fn drop(&mut self) {
        self.0.token.zeroize();
    }
}

struct Approval {
    ticket: String,
    scope: Scope,
    target: Target,
    fingerprint: String,
    ceiling: u64,
    epoch: u64,
    issued: Instant,
    at: i64,
}
impl Approval {
    fn fresh(&self) -> bool {
        self.issued.elapsed() < VALIDITY
            && (0..VALIDITY.as_millis() as i64).contains(&now().saturating_sub(self.at))
    }

    fn valid(&self, target: &Target, plan: &Plan, ceiling: u64, epoch: u64) -> Result<()> {
        ensure!(
            self.epoch == epoch
                && self.ceiling == ceiling
                && &self.target == target
                && self.fingerprint == plan.digest()?
                && self.fresh(),
            Issue::Review
        );
        Ok(())
    }
}

struct Flight {
    scope: Scope,
    id: String,
    target: Target,
    ceiling: u64,
    cancelled: AtomicBool,
    wake: Notify,
}
impl Flight {
    fn cancel(&self) {
        self.cancelled.store(true, SeqCst);
        self.wake.notify_one();
    }
}

#[derive(Default)]
struct Slots {
    epoch: u64,
    pending: Option<Approval>,
    active: Option<Arc<Flight>>,
}
impl Slots {
    fn consume(&mut self, scope: &Scope, a: &Value) -> Result<Approval> {
        let ticket = string(a, "ticket");
        ensure!(
            self.pending
                .as_ref()
                .is_some_and(|p| p.scope == *scope && p.ticket == ticket),
            Issue::Review
        );
        let pending = self.pending.take().ok_or(Issue::Review)?;
        ensure!(a["consent"] == true, Issue::Review);
        Ok(pending)
    }
    fn revoke(&mut self, matches: impl Fn(&Scope) -> bool) {
        // An approval being checked can no longer become an active flight.
        self.epoch = self.epoch.wrapping_add(1);
        if self.pending.as_ref().is_some_and(|p| matches(&p.scope)) {
            self.pending = None;
        } else if let Some(other) = self.pending.as_mut() {
            other.epoch = self.epoch;
        }
        if let Some(run) = self.active.as_ref().filter(|r| matches(&r.scope)) {
            run.cancel();
        }
    }
}

#[derive(Default)]
pub(crate) struct Workspace {
    inner: Mutex<Slots>,
}
impl Workspace {
    // No DB, managed or connection lock may be acquired while holding this.
    fn lock(&self) -> MutexGuard<'_, Slots> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub(crate) fn revoke_all(&self) {
        self.lock().revoke(|_| true);
    }
    pub(crate) fn uses_generation(&self, generation: &str) -> bool {
        let slots = self.lock();
        slots
            .active
            .as_ref()
            .is_some_and(|run| run.target.generation == generation)
            || slots
                .pending
                .as_ref()
                .is_some_and(|review| review.target.generation == generation && review.fresh())
    }
    pub(crate) fn revoke_project(&self, p: &str) {
        self.lock().revoke(|s| s.project == p);
    }
    pub(crate) fn select_chat(&self, p: &str, ch: &str) {
        self.lock().revoke(|s| s.project == p && s.chat != ch);
    }
    fn release(&self, run: &Flight) {
        let mut slots = self.lock();
        if slots.active.as_ref().is_some_and(|x| x.id == run.id) {
            slots.active = None;
        }
    }
}

impl Service {
    fn parallel_target(&self, p: &str) -> Result<(Current, Target)> {
        let (model, context, parallel, reasoning) =
            self.managed_team_info(p).map_err(|_| Issue::Offline)?;
        let model = Current(model);
        let link = self.connection_info(p);
        ensure!(
            link["active"] == true
                && link["managed"] == true
                && link["model"] == model.0.id
                && (1..=64).contains(&parallel)
                && (1..=store::MAX_CONTEXT).contains(&context)
                && matches!(reasoning.as_str(), "none" | "medium" | "high"),
            Issue::Offline
        );
        let target = Target {
            model: model.0.id.clone(),
            generation: model.0.generation.clone(),
            link: id(&link, "id").map_err(|_| Issue::Offline)?.to_owned(),
            context,
            parallel,
            reasoning,
        };
        Ok((model, target))
    }

    pub(crate) fn parallel_action(self: &Arc<Self>, method: &str, a: &Value) -> Result<Value> {
        self.parallel_checked(method, a).map_err(safe)
    }

    fn parallel_checked(self: &Arc<Self>, method: &str, a: &Value) -> Result<Value> {
        let scope = Scope::read(a)?;
        let p = scope.project.as_str();
        // Serialize decisions and commits with disconnect, selection and edits.
        let db = self.conn()?;
        let ceiling = scope.check(&db)?;
        match method {
            "parallel.state" => {
                plan::exact(a, &["project", "chat"])?;
                let target = self.parallel_target(p).ok().map(|(_, target)| target);
                let active = self
                    .parallel
                    .lock()
                    .active
                    .as_ref()
                    .filter(|r| r.scope.project == p)
                    .map(|r| r.id.clone());
                let history = history::list(&db, p)?;
                Ok(json!({
                    "ready":target.is_some(), "model":target.as_ref().map(|t|&t.model),
                    "context":target.as_ref().map_or(0,|t|t.context),
                    "parallel":target.as_ref().map_or(0,|t|t.parallel),
                    "reasoning":target.as_ref().map_or("",|t|t.reasoning.as_str()),
                    "budget":ceiling, "active":active, "history":history
                }))
            }
            "parallel.read" => {
                plan::exact(a, &["project", "chat", "id"])?;
                history::read(&db, p, id(a, "id").map_err(|_| Issue::Missing)?)
            }
            "parallel.discard" => {
                plan::exact(a, &["project", "chat", "ticket"])?;
                let mut slots = self.parallel.lock();
                if slots
                    .pending
                    .as_ref()
                    .is_some_and(|r| r.scope == scope && r.ticket == string(a, "ticket"))
                {
                    slots.pending = None;
                }
                Ok(Value::Null)
            }
            "parallel.cancel" => {
                plan::exact(a, &["project", "chat", "id"])?;
                let slots = self.parallel.lock();
                let run = slots
                    .active
                    .as_ref()
                    .filter(|r| r.scope.project == p && r.id == string(a, "id"))
                    .ok_or(Issue::Missing)?;
                run.cancel();
                Ok(Value::Null)
            }
            "parallel.review" => {
                let epoch = {
                    let mut slots = self.parallel.lock();
                    ensure!(slots.active.is_none(), Issue::Busy);
                    slots.pending = None;
                    slots.epoch
                };
                let (_, target) = self.parallel_target(p)?;
                let plan = plan::prepare(&scope, a, &target, ceiling, false)?;
                let fingerprint = plan.digest()?;
                let ticket = new_id();
                let mut slots = self.parallel.lock();
                ensure!(
                    slots.epoch == epoch && slots.active.is_none(),
                    Issue::Review
                );
                slots.pending = Some(Approval {
                    ticket: ticket.clone(),
                    scope,
                    target,
                    fingerprint,
                    ceiling,
                    epoch,
                    issued: Instant::now(),
                    at: now(),
                });
                drop(slots);
                Ok(json!({"ticket":ticket,"expiresIn":VALIDITY.as_secs(),"plan":plan}))
            }
            "parallel.start" => {
                let approval = self.parallel.lock().consume(&scope, a)?;
                let (_, target) = self.parallel_target(p)?;
                let plan = plan::prepare(&scope, a, &target, ceiling, true)?;
                let mut slots = self.parallel.lock();
                ensure!(slots.active.is_none(), Issue::Busy);
                approval.valid(&target, &plan, ceiling, slots.epoch)?;
                let flight = Arc::new(Flight {
                    scope,
                    id: new_id(),
                    target,
                    ceiling,
                    cancelled: AtomicBool::new(false),
                    wake: Notify::new(),
                });
                history::insert(&db, &flight.id, &plan)?;
                slots.active = Some(flight.clone());
                drop(slots);
                drop(db);
                worker::launch(self, flight.clone(), plan)?;
                Ok(json!({"id":flight.id}))
            }
            _ => bail!(Issue::Plan),
        }
    }
}
