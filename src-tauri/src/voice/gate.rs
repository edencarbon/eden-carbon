//! An IPC stop must acknowledge release of the native audio/engine locks.
//! No session or database lock is held while a cancelled worker winds down.
use super::{Arc, AtomicBool, CANCELLED, Duration, Mutex, Result, SeqCst, ensure};
use std::sync::Condvar;

#[derive(Default)]
pub(super) struct Gate {
    active: Mutex<Option<Arc<AtomicBool>>>,
    changed: Condvar,
}
pub(super) struct Permit<'a>(&'a Gate);
const LIMIT: Duration = Duration::from_secs(3);
const BUSY: &str = "Un’attività vocale è già in corso";

impl Gate {
    pub(super) fn acquire(&self, flag: &Arc<AtomicBool>) -> Result<Permit<'_>> {
        let active = self.active.lock().unwrap();
        // A blur or project switch may have cancelled the old session without
        // a synchronous stop. Wait only for that already cancelled worker.
        let (mut slot, _) = self
            .changed
            .wait_timeout_while(active, LIMIT, |a| {
                a.as_ref().is_some_and(|f| f.load(SeqCst)) && !flag.load(SeqCst)
            })
            .unwrap();
        ensure!(!flag.load(SeqCst), CANCELLED);
        ensure!(slot.is_none(), BUSY);
        *slot = Some(flag.clone());
        Ok(Permit(self))
    }

    pub(super) fn released(&self, flag: &Arc<AtomicBool>) -> Result<()> {
        let active = self.active.lock().unwrap();
        let same = |a: &Option<Arc<AtomicBool>>| a.as_ref().is_some_and(|f| Arc::ptr_eq(f, flag));
        let (slot, _) = self
            .changed
            .wait_timeout_while(active, LIMIT, |a| same(a))
            .unwrap();
        ensure!(!same(&slot), BUSY);
        Ok(())
    }
}

impl Drop for Permit<'_> {
    fn drop(&mut self) {
        self.0.active.lock().unwrap().take();
        self.0.changed.notify_all();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stop_waits_for_release_and_a_stale_stop_ignores_the_successor() -> Result<()> {
        let gate = Gate::default();
        let current = Arc::new(AtomicBool::new(false));
        let next = Arc::new(AtomicBool::new(false));
        let guard = gate.acquire(&current)?;
        assert!(gate.acquire(&next).is_err());
        current.store(true, SeqCst);
        let done = AtomicBool::new(false);
        std::thread::scope(|ctx| -> Result<()> {
            let waiting = ctx.spawn(|| -> Result<()> {
                gate.released(&current)?;
                assert!(done.load(SeqCst));
                Ok(())
            });
            done.store(true, SeqCst);
            drop(guard);
            let _new = gate.acquire(&next)?;
            waiting.join().unwrap()?;
            gate.released(&current)?;
            Ok(())
        })?;
        // A stop before the worker enters the gate can't start a new process.
        assert!(gate.acquire(&current).is_err());
        Ok(())
    }
}
