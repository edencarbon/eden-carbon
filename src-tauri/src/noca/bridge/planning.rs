//! One reviewed text goal on the existing authenticated Basalt link.
//! No target machine, sandbox task, model tools, attachments or task history.
mod content;
#[cfg(test)]
mod tests;

use super::{
    BRIDGE, BUSY, HEADROOM, Link, Outcome, Service, TTL, Target, has_room, new_id, now, safe_id,
    string,
};
use anyhow::{Context, Result, bail, ensure};
pub(super) use content::{Reply, Request, reply};
use content::{instructions, valid_goal};
use serde_json::{Value, json};
use std::sync::{Arc, TryLockError, atomic::Ordering::SeqCst};
use std::time::{Duration, Instant};
use zeroize::Zeroizing;

const PLAN: &str = "Riapri l’anteprima del piano NOCA.";
const GOAL: &str = "Usa un obiettivo di massimo 1.024 byte senza credenziali.";
const TIME: &str = "Tempo esaurito per il piano NOCA.";
const EMPTY: &str = "Il modello ha esaurito i token senza produrre un piano leggibile.";
const INVALID: &str = "Il modello non ha restituito un piano testuale valido.";
const CANCELLED: &str = "Piano NOCA interrotto.";
const LOW: &str = "Memoria insufficiente per verificare i modelli NOCA.";
const ALIAS: &str = "noca/planning";
const MAX_TOKENS: u32 = 768;
const LIMIT: Duration = Duration::from_secs(30);

enum Action<'a> {
    Preview { goal: &'a str, locale: &'a str },
    Run(&'a str),
    Cancel(&'a str),
}

fn parse<'a>(method: &str, a: &'a Value) -> Result<Action<'a>> {
    let extra: &[&str] = match method {
        "noca.plan.preview" => &["goal", "locale"],
        "noca.plan.run" => &["ticket", "consent"],
        "noca.plan.cancel" => &["ticket"],
        _ => bail!(PLAN),
    };
    ensure!(
        a.as_object()
            .context(PLAN)?
            .keys()
            .all(|k| matches!(k.as_str(), "project" | "chat") || extra.contains(&k.as_str())),
        PLAN
    );
    ensure!(
        a["chat"].is_null() || a["chat"] == "" || safe_id(string(a, "chat")),
        PLAN
    );
    let id = string(a, "ticket");
    if method == "noca.plan.cancel" {
        ensure!(
            safe_id(id)
                && (a["project"].is_null() || a["project"] == "" || safe_id(string(a, "project"))),
            PLAN
        );
        return Ok(Action::Cancel(id));
    }
    ensure!(safe_id(string(a, "project")), PLAN);
    if method == "noca.plan.preview" {
        let goal = string(a, "goal");
        let locale = string(a, "locale");
        ensure!(valid_goal(goal), GOAL);
        ensure!(instructions(locale).is_some(), PLAN);
        return Ok(Action::Preview { goal, locale });
    }
    ensure!(safe_id(id) && a["consent"] == true, PLAN);
    Ok(Action::Run(id))
}

// The gate belongs to one Link. It cannot be reused by its successor, even
// on the same host, model and port. Its contents are never part of status.
#[derive(Default)]
pub(super) struct Gate {
    pending: Option<Review>,
    active: Option<(String, bool)>,
}

struct Review {
    ticket: String,
    issued: Instant,
    expires: i64,
    project: String,
    chat: String,
    locale: String,
    instructions: &'static str,
    goal: Zeroizing<String>,
}

impl Review {
    fn new(a: &Value, goal: &str, locale: &str) -> Result<Self> {
        ensure!(valid_goal(goal), GOAL);
        Ok(Self {
            ticket: new_id(),
            issued: Instant::now(),
            expires: now() + TTL.as_millis() as i64,
            project: string(a, "project").to_owned(),
            chat: string(a, "chat").to_owned(),
            locale: locale.to_owned(),
            instructions: instructions(locale).context(PLAN)?,
            goal: Zeroizing::new(goal.to_owned()),
        })
    }

    fn view(&self, target: &Target, borrow: bool) -> Value {
        json!({
            "ticket":self.ticket,"expires":self.expires,"goal":self.goal.as_str(),
            "locale":self.locale,"instructions":self.instructions,"alias":ALIAS,
            "model":target.model,"port":target.port,"borrow":borrow,
            "maxTokens":MAX_TOKENS,"timeoutSeconds":LIMIT.as_secs()
        })
    }
}

impl Gate {
    pub(super) fn clear(&mut self) {
        self.pending = None;
        self.active = None;
    }

    fn store(&mut self, review: Review) -> Result<()> {
        ensure!(self.active.is_none(), BUSY);
        self.pending = Some(review);
        Ok(())
    }

    fn take(&mut self, ticket: &str, a: &Value) -> Result<Review> {
        ensure!(
            self.pending.as_ref().is_some_and(|p| p.ticket == ticket),
            PLAN
        );
        let review = self.pending.take().context(PLAN)?;
        ensure!(
            self.active.is_none()
                && review.project == string(a, "project")
                && review.chat == string(a, "chat")
                && review.issued.elapsed() < TTL
                && now() < review.expires,
            PLAN
        );
        self.active = Some((review.ticket.clone(), true));
        Ok(review)
    }

    fn cancel(&mut self, ticket: &str) -> bool {
        if self.pending.as_ref().is_some_and(|p| p.ticket == ticket) {
            self.pending = None;
            return true;
        }
        if let Some((id, enabled)) = &mut self.active {
            if id == ticket && *enabled {
                *enabled = false;
                return true;
            }
        }
        false
    }

    fn running(&self, ticket: &str) -> bool {
        self.active
            .as_ref()
            .is_some_and(|(id, enabled)| id == ticket && *enabled)
    }

    fn finish(&mut self, ticket: &str) -> bool {
        let valid = self.running(ticket);
        if self.active.as_ref().is_some_and(|(id, _)| id == ticket) {
            self.active = None;
        }
        valid
    }
}

impl Service {
    fn check_plan_scope(&self, link: &Link, project: &str, chat: &str) -> Result<()> {
        // Keep DB, session and wire locks independent. A snapshot read may
        // overlap this operation. Never wait indefinitely for the database.
        let start = Instant::now();
        loop {
            ensure!(
                self.noca.stops.load(SeqCst) == 0
                    && !self.emergency.load(SeqCst)
                    && !self.closing.load(SeqCst)
                    && !self.paused.load(SeqCst)
                    && !self.offline.load(SeqCst),
                CANCELLED
            );
            match self.db.try_lock() {
                Ok(db) => {
                    use crate::util::{ensure_chat, ensure_project, setting};
                    ensure_project(&db, project).context(PLAN)?;
                    ensure!(
                        setting(&db, "project") == project
                            && setting(&db, "profile")["offline"] != true,
                        PLAN
                    );
                    if !chat.is_empty() {
                        ensure_chat(&db, project, chat).context(PLAN)?;
                    }
                    break;
                }
                Err(TryLockError::WouldBlock) if start.elapsed() < Duration::from_millis(100) => {
                    std::thread::sleep(Duration::from_millis(5));
                }
                _ => bail!(BUSY),
            }
        }
        ensure!(link.connected(self), BRIDGE);
        let mut tracked = self.noca.tracked.lock().unwrap();
        tracked.refresh();
        ensure!(
            tracked
                .lease
                .as_ref()
                .is_some_and(|l| l.managed && l.borrowed == link.borrowed)
                && tracked
                    .bridge
                    .as_ref()
                    .is_some_and(|b| Arc::ptr_eq(&b.plans, &link.plans))
                && tracked
                    .session
                    .owner()
                    .is_some_and(|id| tracked.session.verified(id, &link.route())),
            BRIDGE
        );
        Ok(())
    }

    pub(in crate::noca) fn noca_plan_action(&self, method: &str, a: &Value) -> Result<Value> {
        let action = parse(method, a)?;
        let link = self.noca_bridge_link();
        if let Action::Cancel(ticket) = action {
            // Distinct from stop and from capability cancellation. Always
            // allow an old window to revoke a grant after a project switch.
            let cancelled = link.is_some_and(|b| b.plans.lock().unwrap().cancel(ticket));
            return Ok(json!({"cancelled":cancelled}));
        }
        let link = link.context(BRIDGE)?;
        match action {
            Action::Preview { goal, locale } => {
                let _operation = self
                    .noca
                    .operation
                    .try_lock()
                    .map_err(|_| anyhow::anyhow!(BUSY))?;
                let review = Review::new(a, goal, locale)?;
                self.check_plan_scope(&link, &review.project, &review.chat)?;
                let view = review.view(&link.target, link.borrowed);
                link.plans.lock().unwrap().store(review)?;
                Ok(view)
            }
            Action::Run(ticket) => {
                // Consume before other admissions, including failed attempts.
                let review = link.plans.lock().unwrap().take(ticket, a)?;
                let result = self.run_local_plan(&link, &review);
                let still_active = link.plans.lock().unwrap().finish(ticket);
                ensure!(still_active, CANCELLED);
                result
            }
            Action::Cancel(_) => unreachable!(),
        }
    }

    fn run_local_plan(&self, link: &Link, review: &Review) -> Result<Value> {
        let _operation = self
            .noca
            .operation
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        self.check_plan_scope(link, &review.project, &review.chat)?;
        let _step = self.begin_installer("NOCA").context(BUSY)?;
        let _compute = self
            .runtime
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        ensure!(has_room(HEADROOM).unwrap_or(false), LOW);
        let allowed = || {
            let active = link.plans.lock().unwrap().running(&review.ticket);
            active
                && self.check_noca().is_ok()
                && self
                    .check_plan_scope(link, &review.project, &review.chat)
                    .is_ok()
                && has_room(HEADROOM).unwrap_or(false)
        };
        let request = Request::new(&link.target.model, review)?;
        let start = Instant::now();
        let reply = {
            let mut wire = link.wire.try_lock().map_err(|_| anyhow::anyhow!(BUSY))?;
            wire.plan(self, &link.target, &request, start + LIMIT, &allowed)
        };
        let response = reply.map_err(|out| {
            anyhow::anyhow!(match out {
                Outcome::Cancelled => CANCELLED,
                Outcome::Timeout => TIME,
                Outcome::Mismatch => EMPTY,
                Outcome::Unavailable => BRIDGE,
                _ => INVALID,
            })
        })?;
        ensure!(allowed(), CANCELLED);
        ensure!(start.elapsed() < LIMIT, TIME);
        Ok(json!({
            "text":response.text,"truncated":response.truncated,"alias":ALIAS,
            "model":link.target.model,"port":link.target.port,"elapsedMs":start.elapsed().as_millis() as u64
        }))
    }
}
