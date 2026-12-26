//! One bounded single-threaded executor per team. Dropping that executor
//! closes its own HTTP drivers without interrupting unrelated Basalt clients.
use super::{
    Current, Flight, Issue, Plan,
    history::{self, Outcome},
};
use crate::{Service, managed, util::string};
use anyhow::{Result, ensure};
use futures_util::{StreamExt, stream::FuturesUnordered};
use rusqlite::Connection;
use serde_json::Value;
use std::{
    sync::{Arc, atomic::Ordering::SeqCst},
    time::Duration,
};

const MAX_JSON: usize = 256 * 1024;
const MAX_TEXT: usize = 32 * 1024;

fn count(v: &Value) -> Option<u64> {
    v.as_u64().filter(|n| *n <= 100_000_000)
}

pub(super) fn decode(v: &Value) -> Outcome {
    let choice = &v["choices"][0];
    let message = &choice["message"];
    let reason = string(choice, "finish_reason");
    let mut result = Outcome {
        input: count(&v["usage"]["prompt_tokens"]),
        output: count(&v["usage"]["completion_tokens"]),
        ..Outcome::default()
    };
    let text = string(message, "content");
    if v["error"].is_null()
        && v["choices"]
            .as_array()
            .is_some_and(|items| items.len() == 1)
        && (message["role"].is_null() || message["role"] == "assistant")
        && (message["tool_calls"].is_null()
            || message["tool_calls"].as_array().is_some_and(Vec::is_empty))
        && message["function_call"].is_null()
        && matches!(reason, "stop" | "length")
        && !text.trim().is_empty()
        && text.len() <= MAX_TEXT
        && !text.contains('\0')
    {
        result.text = text.to_owned();
        result.partial = reason == "length";
    }
    result
}

async fn send(current: Current, body: Value) -> Result<Outcome> {
    let mut response = managed::post(&current.0, &body).await?;
    drop(current);
    ensure!(
        response.status().as_u16() == 200
            && response
                .content_length()
                .is_none_or(|n| n <= MAX_JSON as u64),
        Issue::Local
    );
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        ensure!(chunk.len() <= MAX_JSON - data.len(), Issue::Local);
        data.extend_from_slice(&chunk);
    }
    Ok(decode(&serde_json::from_slice(&data)?))
}

fn checked(s: &Service, db: &Connection, run: &Flight) -> Result<Current> {
    ensure!(
        !run.cancelled.load(SeqCst) && run.scope.check(db)? == run.ceiling,
        Issue::Offline
    );
    let (model, target) = s.parallel_target(&run.scope.project)?;
    ensure!(
        target == run.target && !run.cancelled.load(SeqCst),
        Issue::Offline
    );
    Ok(model)
}

async fn member(s: &Service, run: &Flight, plan: &Plan, idx: usize) -> Result<(usize, Outcome)> {
    let body = plan.request(idx);
    let current = {
        let db = s.conn()?;
        let current = checked(s, &db, run)?;
        history::begin(&db, &run.scope.project, &run.id, idx)?;
        current
    };
    ensure!(!run.cancelled.load(SeqCst), Issue::Offline);
    // A missing usage receipt keeps the entire conservative reservation.
    // Timeout ends the team and its executor, without scheduling replacements.
    let answer = tokio::time::timeout(Duration::from_secs(600), send(current, body))
        .await
        .map_err(|_| Issue::Local)?
        .unwrap_or_default();
    Ok((idx, answer))
}

pub(super) async fn supervise<F>(
    run: &Flight,
    plan: &Plan,
    mut task: impl FnMut(usize) -> F,
    mut monitor_session: impl FnMut() -> Result<()>,
    mut persist: impl FnMut(usize, &Outcome) -> Result<()>,
) -> Result<()>
where
    F: std::future::Future<Output = Result<(usize, Outcome)>>,
{
    let mut pending = FuturesUnordered::new();
    let mut next = 0;
    let mut monitor = tokio::time::interval(Duration::from_millis(150));
    monitor.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    loop {
        ensure!(!run.cancelled.load(SeqCst), Issue::Offline);
        while pending.len() < plan.concurrency && next < plan.agents.len() {
            pending.push(task(next));
            next += 1;
        }
        if pending.is_empty() {
            return Ok(());
        }
        let (index, mut answer) = tokio::select! {
            biased;
            _ = run.wake.notified() => return Err(Issue::Offline.into()),
            _ = monitor.tick() => {
                monitor_session()?;
                continue;
            }
            result = pending.next() => result.ok_or(Issue::Local)??,
        };
        let exceeded = answer.exceeded(plan.agents[index].reserved, plan.limit);
        if exceeded {
            // Account for actual server-reported usage, but reject this output.
            answer.text.clear();
            answer.partial = false;
        }
        ensure!(!run.cancelled.load(SeqCst), Issue::Offline);
        persist(index, &answer)?;
        ensure!(!exceeded, Issue::Budget);
    }
}

async fn execute(s: &Service, run: &Flight, plan: &Plan) -> Result<()> {
    supervise(
        run,
        plan,
        |idx| member(s, run, plan, idx),
        || {
            let (_, target) = s.parallel_target(&run.scope.project)?;
            ensure!(target == run.target, Issue::Offline);
            Ok(())
        },
        |index, answer| {
            let db = s.conn()?;
            checked(s, &db, run)?;
            history::record(&db, &run.scope.project, &run.id, index, answer)
        },
    )
    .await
}

fn drive(s: &Service, run: &Flight, plan: &Plan) -> Result<()> {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    rt.block_on(async {
        tokio::time::timeout(Duration::from_secs(1800), execute(s, run, plan))
            .await
            .map_err(|_| Issue::Local)?
    })
}

struct Cleanup<'a> {
    service: &'a Service,
    run: &'a Flight,
    fallback: &'static str,
}

impl Drop for Cleanup<'_> {
    fn drop(&mut self) {
        // Already terminal runs are untouched. On process loss, init() performs
        // the same reconciliation for the remaining rows before any new work.
        if let Ok(db) = self.service.conn() {
            let state = if self.run.cancelled.load(SeqCst) {
                "cancelled"
            } else {
                self.fallback
            };
            let _ = history::finish(&db, &self.run.scope.project, &self.run.id, state);
        }
        self.service.parallel.release(self.run);
    }
}

pub(super) fn launch(service: &Arc<Service>, run: Arc<Flight>, plan: Plan) -> Result<()> {
    let s = service.clone();
    let task = run.clone();
    let thread = std::thread::Builder::new()
        .name("eden-parallel".into())
        .spawn(move || {
            let mut end = Cleanup {
                service: &s,
                run: &task,
                fallback: "interrupted",
            };
            if let Err(error) = drive(&s, &task, &plan) {
                end.fallback = match error.downcast_ref::<Issue>() {
                    Some(Issue::Offline | Issue::Scope) => "cancelled",
                    _ => "failed",
                };
            }
        });
    if thread.is_err() {
        drop(Cleanup {
            service,
            run: &run,
            fallback: "interrupted",
        });
        return Err(Issue::Local.into());
    }
    Ok(())
}
