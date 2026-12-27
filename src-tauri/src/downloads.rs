//! Device-local transfer queue. Queue position and concurrency gates are separate
//! from the database, so changing a limit never waits for a network operation.
use crate::{Service, util::*};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use std::collections::VecDeque;
use std::sync::{
    Condvar, Mutex,
    atomic::{AtomicU8, Ordering::SeqCst},
};
use std::time::Duration;

mod history;
pub(crate) use history::init_history;

#[derive(Default)]
struct Schedule {
    waiting: VecDeque<String>,
    running: usize,
    ids: Vec<String>,
    limits: Value,
}
#[derive(Default)]
pub struct Scheduler {
    inner: Mutex<Schedule>,
    changed: Condvar,
}
pub struct Permit<'a> {
    queue: &'a Scheduler,
    mid: String,
}
impl Drop for Permit<'_> {
    fn drop(&mut self) {
        let mut state = self.queue.inner.lock().unwrap();
        state.running = state.running.saturating_sub(1);
        state.ids.retain(|i| i != &self.mid);
        self.queue.changed.notify_all();
    }
}
impl Scheduler {
    pub fn configure(&self, v: Value) {
        self.inner.lock().unwrap().limits = v;
        self.changed.notify_all()
    }
    pub fn view(&self) -> Value {
        let state = self.inner.lock().unwrap();
        json!({"waiting":state.waiting,"active":state.ids,"settings":state.limits})
    }
    pub fn enqueue(&self, id: &str) {
        let mut state = self.inner.lock().unwrap();
        state.waiting.push_back(id.to_owned());
        self.changed.notify_all()
    }
    // Called only if the worker could not be created.
    pub(crate) fn withdraw(&self, id: &str) {
        self.inner
            .lock()
            .unwrap()
            .waiting
            .retain(|pending| pending != id);
        self.changed.notify_all();
    }
    pub fn reorder(&self, id: &str, forward: bool) -> Result<Value> {
        let mut state = self.inner.lock().unwrap();
        let i = state
            .waiting
            .iter()
            .position(|k| k == id)
            .context("Il download non è più in attesa")?;
        let j = if forward {
            i.saturating_sub(1)
        } else {
            (i + 1).min(state.waiting.len() - 1)
        };
        state.waiting.swap(i, j);
        self.changed.notify_all();
        Ok(Value::Null)
    }
    pub fn per_slot_cap(&self) -> u64 {
        let state = self.inner.lock().unwrap();
        let cap = state.limits["mbps"].as_u64().unwrap_or(0).min(10000);
        cap * if state.limits["binary"] == true {
            1 << 20
        } else {
            1_000_000
        } / state.running.max(1) as u64
    }
    pub fn defer_inference(&self) -> bool {
        self.inner.lock().unwrap().limits["defer"] == true
    }
    fn acquire(
        &self,
        mid: &str,
        can_wait: impl Fn() -> bool,
        computing: impl Fn() -> bool,
    ) -> Result<Permit<'_>> {
        let mut state = self.inner.lock().unwrap();
        loop {
            if !can_wait() {
                state.waiting.retain(|x| x != mid);
                self.changed.notify_all();
                anyhow::bail!("Trasferimento fermato");
            }
            let max = state.limits["parallel"].as_u64().unwrap_or(1).clamp(1, 4) as usize;
            if state.waiting.front().is_some_and(|x| x == mid)
                && state.running < max
                && !(state.limits["defer"] == true && computing())
            {
                state.waiting.pop_front();
                state.running += 1;
                state.ids.push(mid.to_owned());
                return Ok(Permit {
                    queue: self,
                    mid: mid.into(),
                });
            }
            state = self
                .changed
                .wait_timeout(state, Duration::from_millis(120))
                .unwrap()
                .0;
        }
    }
}
pub fn validate(v: &Value) -> Result<()> {
    ensure!(
        v["parallel"].as_u64().is_some_and(|n| (1..=4).contains(&n))
            && v["mbps"].as_u64().is_some_and(|n| n <= 10000)
            && v["defer"].is_boolean()
            && v["binary"].is_boolean(),
        "Controlla i limiti di download"
    );
    Ok(())
}
impl Service {
    pub fn reserve_download(&self, mid: &str, flag: &AtomicU8, local: bool) -> Result<Permit<'_>> {
        self.downloads.acquire(
            mid,
            || !self.transfer_stopped(flag, local),
            || self.active.lock().unwrap().is_some(),
        )
    }
    pub fn transfer_metrics(&self, mid: &str, network: u64, flushed: u64) {
        if network > 0 || flushed > 0 {
            self.emit(json!({"kind":"traffic","time":now(),"id":mid,"received":network,"flushed":flushed}));
        }
    }
    pub fn transfer_idle(&self, flag: &AtomicU8) -> bool {
        self.transfer_stopped(flag, false)
    }

    // A verified local recovery already has all bytes. It shares the queue
    // limits and stop signals but must also work in offline mode.
    pub(crate) fn transfer_stopped(&self, flag: &AtomicU8, local: bool) -> bool {
        if self.closing.load(SeqCst)
            || self.emergency.load(SeqCst)
            || (local && self.paused.load(SeqCst))
            || (!local && self.offline.load(SeqCst))
        {
            let _ = flag.compare_exchange(0, 1, SeqCst, SeqCst);
        }
        flag.load(SeqCst) != 0
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ordering_caps_and_stops() {
        let q = Scheduler::default();
        let v = json!({"parallel":2,"mbps":4,"defer":false,"binary":true});
        validate(&v).unwrap();
        q.configure(v);
        q.enqueue("one");
        q.enqueue("two");
        q.enqueue("three");
        q.reorder("two", true).unwrap();
        assert_eq!(q.view()["waiting"][0], "two");
        let a = q.acquire("two", || true, || false).unwrap();
        let b = q.acquire("one", || true, || false).unwrap();
        assert_eq!(q.per_slot_cap(), 2 << 20);
        assert!(q.acquire("three", || false, || false).is_err());
        drop(a);
        drop(b);
        assert_eq!(q.view()["waiting"], json!([]));
        assert_eq!(q.view()["active"], json!([]));
        assert!(validate(&json!({"parallel":0})).is_err());
    }
}
