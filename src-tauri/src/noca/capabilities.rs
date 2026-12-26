//! Single-use, synthetic checks of the *upstream* model service. These are
//! independent of the sandbox/router's built-in response. No agent actions.
mod child;
#[cfg(test)]
mod tests;

use super::{Instance, Service, routes, safe_id};
use crate::{
    runtime::memory::{HEADROOM, has_room},
    util::{ensure_project, new_id, now, setting, string},
};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use std::{
    fmt,
    sync::{TryLockError, atomic::Ordering::SeqCst},
    time::{Duration, Instant},
};

const INVALID: &str = "Richiesta di verifica NOCA non valida.";
const READY: &str = "Verifica gli ID dei modelli NOCA nella sessione attuale.";
const STALE: &str = "Riapri l’anteprima di verifica dei modelli NOCA.";
const STOPPED: &str = "Riprendi EDEN e abilita le connessioni per verificare i modelli NOCA.";
const BUSY: &str = "Attendi la fine dell’operazione in corso";
const LOW: &str = "Memoria insufficiente per verificare i modelli NOCA.";
const TTL: Duration = Duration::from_secs(120);
const PER_CALL: Duration = Duration::from_secs(30);
const TOTAL: Duration = Duration::from_secs(90);

#[derive(Clone, Copy)]
enum Request<'a> {
    Preview,
    Run(&'a str),
    Cancel(&'a str),
}

fn parse<'a>(method: &str, a: &'a Value) -> Result<Request<'a>> {
    let extra: &[&str] = match method {
        "noca.capabilities.preview" => &[],
        "noca.capabilities.run" => &["ticket", "consent"],
        "noca.capabilities.cancel" => &["ticket"],
        _ => bail!(INVALID),
    };
    let fields = a.as_object().context(INVALID)?;
    // client.ts injects project and chat. Neither enters Linux or a request.
    ensure!(
        fields
            .keys()
            .all(|k| { matches!(k.as_str(), "project" | "chat") || extra.contains(&k.as_str()) }),
        INVALID
    );
    ensure!(
        a["chat"].is_null() || a["chat"] == "" || safe_id(string(a, "chat")),
        INVALID
    );
    let ticket = string(a, "ticket");
    if method == "noca.capabilities.cancel" {
        ensure!(
            a["project"].is_null() || a["project"] == "" || safe_id(string(a, "project")),
            INVALID
        );
        ensure!(safe_id(ticket), INVALID);
        return Ok(Request::Cancel(ticket));
    }
    ensure!(safe_id(string(a, "project")), INVALID);
    if method == "noca.capabilities.preview" {
        return Ok(Request::Preview);
    }
    ensure!(safe_id(ticket) && a["consent"] == true, INVALID);
    Ok(Request::Run(ticket))
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Outcome {
    Pass,
    Mismatch,
    Rejected,
    Invalid,
    Unavailable,
    Timeout,
    Cancelled,
    Skipped,
}

impl Outcome {
    fn name(self) -> &'static str {
        match self {
            Self::Pass => "pass",
            Self::Mismatch => "mismatch",
            Self::Rejected => "rejected",
            Self::Invalid => "invalid",
            Self::Unavailable => "unavailable",
            Self::Timeout => "timeout",
            Self::Cancelled => "cancelled",
            Self::Skipped => "skipped",
        }
    }

    fn may_continue(self) -> bool {
        matches!(self, Self::Pass | Self::Mismatch | Self::Rejected)
    }
}

type Results = [Outcome; 3];

fn report(out: Results) -> Value {
    let status = if out.contains(&Outcome::Cancelled) {
        "cancelled"
    } else if out.contains(&Outcome::Timeout) {
        "timeout"
    } else if out == [Outcome::Pass; 3] {
        "complete"
    } else if out.contains(&Outcome::Pass) {
        "partial"
    } else {
        "failed"
    };
    json!({
        "status":status, "planningTool":out[0].name(),
        "generalTool":out[1].name(), "generalVision":out[2].name()
    })
}

struct Review {
    ticket: String,
    project: String,
    route: Vec<String>,
    issued: Instant,
    expires: i64,
}

struct Running {
    ticket: String,
    cancelled: bool,
}

// Dropped by the live session on stop/loss or *before* changing a route
// or checking the model directory again. Nothing is stored in nocaSetup.
#[derive(Default)]
pub(super) struct Trial {
    review: Option<Review>,
    active: Option<Running>,
    last: Option<Results>,
}

impl fmt::Debug for Trial {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Trial")
            .field("testing", &self.active.is_some())
            .finish_non_exhaustive()
    }
}

impl Trial {
    pub(super) fn status(&self, live: &mut Value) {
        live["testing"] = json!(self.active.is_some());
        live["capabilities"] = self.last.map(report).unwrap_or(Value::Null);
    }

    fn preview(&mut self, project: &str, route: &[String]) -> Result<Value> {
        ensure!(self.active.is_none(), BUSY);
        // Input is always the canonical triple returned by routes().
        let [port, planning, general] = route else {
            bail!(INVALID)
        };
        let port = port.parse::<u16>().context(INVALID)?;
        let review = Review {
            ticket: new_id(),
            project: project.to_owned(),
            route: route.to_vec(),
            issued: Instant::now(),
            expires: now() + TTL.as_millis() as i64,
        };
        let view = json!({
            "ticket":review.ticket, "expires":review.expires, "port":port,
            "planning":planning, "general":general, "requests":3,
            "maxTokens":if port==8090 {3*192}else{136}, "timeoutSeconds":TOTAL.as_secs()
        });
        self.review = Some(review);
        Ok(view)
    }

    fn start(&mut self, ticket: &str, project: &str, route: &[String]) -> Result<()> {
        ensure!(self.active.is_none(), BUSY);
        ensure!(
            self.review.as_ref().is_some_and(|r| r.ticket == ticket),
            STALE
        );
        let review = self.review.take().context(STALE)?;
        ensure!(
            review.project == project
                && review.route.as_slice() == route
                && review.issued.elapsed() < TTL
                && now() < review.expires,
            STALE
        );
        self.last = None;
        self.active = Some(Running {
            ticket: review.ticket,
            cancelled: false,
        });
        Ok(())
    }

    fn cancel(&mut self, ticket: &str) -> bool {
        if self.review.as_ref().is_some_and(|r| r.ticket == ticket) {
            self.review = None;
            return true;
        }
        if let Some(run) = &mut self.active {
            if run.ticket == ticket && !run.cancelled {
                run.cancelled = true;
                return true;
            }
        }
        false
    }

    fn running(&self, ticket: &str) -> bool {
        self.active
            .as_ref()
            .is_some_and(|r| r.ticket == ticket && !r.cancelled)
    }

    fn finish(&mut self, ticket: &str, mut out: Results) -> Value {
        if !self.active.as_ref().is_some_and(|r| r.ticket == ticket) {
            return report([Outcome::Cancelled, Outcome::Skipped, Outcome::Skipped]);
        }
        if !self.running(ticket) && !out.contains(&Outcome::Cancelled) {
            // A cancellation won the race with publication of the final result.
            let i = out
                .iter()
                .rposition(|v| *v != Outcome::Skipped)
                .unwrap_or(0);
            out[i] = Outcome::Cancelled;
        }
        self.active = None;
        self.last = Some(out);
        report(out)
    }
}

// One subprocess and at most one POST per slot. Never batch the calls in
// Linux, retry, follow redirects, or start a later slot after cancellation.
fn sequence(mut attempt: impl FnMut(usize) -> Outcome) -> Results {
    let mut out = [Outcome::Skipped; 3];
    for (i, slot) in out.iter_mut().enumerate() {
        *slot = attempt(i);
        if !slot.may_continue() {
            break;
        }
    }
    out
}

impl Service {
    fn capability_scope(&self, project: &str) -> Result<Vec<String>> {
        ensure!(
            self.noca.stops.load(SeqCst) == 0
                && !self.emergency.load(SeqCst)
                && !self.closing.load(SeqCst)
                && !self.paused.load(SeqCst)
                && !self.offline.load(SeqCst),
            STOPPED
        );
        // A preferences change may hold the DB while requesting a stop.
        // Tolerate a short snapshot read but never wait indefinitely here.
        let start = Instant::now();
        let db = loop {
            match self.db.try_lock() {
                Ok(db) => break db,
                Err(TryLockError::WouldBlock)
                    if start.elapsed() < Duration::from_millis(100)
                        && self.noca.stops.load(SeqCst) == 0 =>
                {
                    std::thread::sleep(Duration::from_millis(5));
                }
                _ => bail!(BUSY),
            }
        };
        ensure_project(&db, project)?;
        ensure!(setting(&db, "project") == project, STALE);
        ensure!(setting(&db, "profile")["offline"] != true, STOPPED);
        let saved = setting(&db, "nocaSetup");
        drop(db);
        if let Some(link) = self.noca_bridge_link() {
            ensure!(link.connected(self), READY);
            return Ok(link.route());
        }
        routes(&saved).context(READY)
    }

    fn capability_running(&self, owner: &str, ticket: &str, route: &[String]) -> bool {
        if self.check_noca().is_err()
            || self.paused.load(SeqCst)
            || !has_room(HEADROOM).unwrap_or(false)
        {
            return false;
        }
        let mut tracked = self.noca.tracked.lock().unwrap();
        tracked.refresh();
        tracked.session.verified(owner, route) && tracked.session.trial.running(ticket)
    }

    pub(super) fn noca_capability_action(&self, method: &str, a: &Value) -> Result<Value> {
        let request = parse(method, a)?;
        if let Request::Cancel(ticket) = request {
            // No operation, database or installer lock for a stop. A switch of
            // project must not prevent revocation of the previous review.
            let mut tracked = self.noca.tracked.lock().unwrap();
            return Ok(json!({"cancelled":tracked.session.trial.cancel(ticket)}));
        }
        let _operation = self
            .noca
            .operation
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        let result = self.capability_work(request, string(a, "project"));
        if let (Err(_), Request::Run(ticket)) = (&result, request) {
            // A failed admission cannot be replayed after the busy lane,
            // wrong project or low-memory condition has gone away.
            self.noca
                .tracked
                .lock()
                .unwrap()
                .session
                .trial
                .cancel(ticket);
        }
        result
    }

    fn capability_work(&self, request: Request<'_>, project: &str) -> Result<Value> {
        let route = self.capability_scope(project)?;
        let inst = Instance::locate(self, false)?.context(READY)?;
        ensure!(
            inst.registered()? && inst.receipt()?["gateway"].is_number(),
            READY
        );
        let ticket = {
            let mut tracked = self.noca.tracked.lock().unwrap();
            tracked.refresh();
            ensure!(tracked.session.verified(&inst.id, &route), READY);
            match request {
                Request::Preview => return tracked.session.trial.preview(project, &route),
                Request::Run(ticket) => ticket,
                Request::Cancel(_) => unreachable!(),
            }
        };

        // Same installer/compute gates as image generation. No model unload,
        // queue insertion, implicit gateway start or server configuration.
        let _step = self.begin_installer("NOCA")?;
        let _compute = self
            .runtime
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        self.check_noca()?;
        ensure!(has_room(HEADROOM)?, LOW);
        let same_route = || self.capability_scope(project).is_ok_and(|r| r == route);
        ensure!(same_route(), STALE);
        {
            let mut tracked = self.noca.tracked.lock().unwrap();
            tracked.refresh();
            ensure!(tracked.session.verified(&inst.id, &route), READY);
            tracked.session.trial.start(ticket, project, &route)?;
        }
        // From here every path closes the volatile trial, including failures.
        let until = Instant::now() + TOTAL;
        let running = || self.capability_running(&inst.id, ticket, &route);
        let out = sequence(|i| {
            if !running() || !same_route() {
                return Outcome::Cancelled;
            }
            if Instant::now() >= until {
                return Outcome::Timeout;
            }
            let end = until.min(Instant::now() + PER_CALL);
            let result = if route[0] == "8090" {
                match self.noca_bridge_link() {
                    Some(link) => link.attempt(self, i, end, &running),
                    None => Outcome::Cancelled,
                }
            } else {
                child::attempt(&inst, &route, i, end, &running)
            };
            if !running() {
                Outcome::Cancelled
            } else if result == Outcome::Timeout || Instant::now() >= end {
                Outcome::Timeout
            } else if result.may_continue() && !same_route() {
                Outcome::Cancelled
            } else {
                result
            }
        });
        let mut tracked = self.noca.tracked.lock().unwrap();
        tracked.refresh();
        Ok(tracked.session.trial.finish(ticket, out))
    }
}
