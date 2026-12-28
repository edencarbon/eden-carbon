//! The GGUF server is single-tenant. A blocking tokenizer or completion
//! can't observe a flag until HTTP returns. Bind cancellation to the exact
//! worker only while it owns both the runtime lane and this server.
use super::{Acquire, AtomicU8, Mutex, Result, Runtime, ensure};
use crate::voice::TurnDeadline;
use std::sync::Arc;

#[derive(Default)]
pub(super) struct VoiceIo(Mutex<Option<Arc<AtomicU8>>>);

struct Lease<'a>(&'a Mutex<Option<Arc<AtomicU8>>>);

pub(super) struct BoundCall<'a> {
    _lease: Lease<'a>,
    turn: &'a TurnDeadline,
    runtime: &'a Runtime,
}

impl VoiceIo {
    fn bind(&self, owner: &Arc<AtomicU8>, flag: &AtomicU8) -> Result<Lease<'_>> {
        let mut slot = self.0.lock().unwrap();
        ensure!(
            slot.is_none() && std::ptr::eq(owner.as_ref(), flag) && flag.load(Acquire) == 0,
            "Chiamata interrotta"
        );
        *slot = Some(owner.clone());
        Ok(Lease(&self.0))
    }

    fn detach<T>(&self, owner: &Arc<AtomicU8>, take: impl FnOnce() -> Option<T>) -> Option<T> {
        let slot = self.0.lock().unwrap();
        if owner.load(Acquire) != 0 && slot.as_ref().is_some_and(|s| Arc::ptr_eq(s, owner)) {
            // Select the resident under the lease. Once detached, its drop
            // can only act on those handles, even if a new lease is issued.
            return take();
        }
        None
    }
}

impl Drop for Lease<'_> {
    fn drop(&mut self) {
        self.0.lock().unwrap().take();
    }
}

impl Drop for BoundCall<'_> {
    fn drop(&mut self) {
        // A request timeout may win the race with the watcher. Check once
        // more before the lease drops and another worker acquires the lane.
        if self.turn.check().is_err() {
            self.runtime.interrupt_voice_io(&self.turn.flag);
        }
    }
}

impl Runtime {
    pub(super) fn bind_voice_io<'a>(
        &'a self,
        turn: &'a TurnDeadline,
        flag: &AtomicU8,
    ) -> Result<BoundCall<'a>> {
        turn.check()?;
        let lease = self.voice_io.bind(&turn.flag, flag)?;
        Ok(BoundCall {
            _lease: lease,
            turn,
            runtime: self,
        })
    }

    pub(crate) fn interrupt_voice_io(&self, owner: &Arc<AtomicU8>) {
        let detached = self
            .voice_io
            .detach(owner, || self.child.lock().unwrap().take());
        // Neither the child slot nor the lease mutex spans process shutdown.
        drop(detached);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::Ordering::SeqCst;

    #[test]
    fn no_cancellation_before_binding_after_release_or_against_another_turn() -> Result<()> {
        let slot = VoiceIo::default();
        let old = Arc::new(AtomicU8::new(0));
        let next = Arc::new(AtomicU8::new(0));
        let mut resident = Some("old");
        assert!(slot.bind(&old, &next).is_err());
        {
            let _guard = slot.bind(&old, &old)?;
            assert_eq!(slot.detach(&old, || resident.take()), None);
            assert!(slot.bind(&next, &next).is_err());
            old.store(2, SeqCst);
            assert_eq!(slot.detach(&old, || resident.take()), Some("old"));
            assert_eq!(slot.detach(&old, || resident.take()), None);
        }
        resident = Some("new");
        assert_eq!(slot.detach(&old, || resident.take()), None);
        assert!(slot.bind(&old, &old).is_err());
        let _guard = slot.bind(&next, &next)?;
        assert_eq!(slot.detach(&old, || resident.take()), None);
        assert_eq!(next.load(Acquire), 0);
        assert_eq!(resident, Some("new"));
        Ok(())
    }

    #[test]
    fn late_termination_cannot_consume_the_next_resident_or_hold_the_lease() -> Result<()> {
        let slot = VoiceIo::default();
        let old = Arc::new(AtomicU8::new(0));
        let next = Arc::new(AtomicU8::new(0));
        let mut resident = Some(String::from("first"));
        let detached = {
            let _guard = slot.bind(&old, &old)?;
            old.store(2, SeqCst);
            slot.detach(&old, || resident.take())
        };
        assert_eq!(detached.as_deref(), Some("first"));
        let _guard = slot.bind(&next, &next)?;
        resident = Some(String::from("second"));
        drop(detached);
        assert_eq!(slot.detach(&old, || resident.take()), None);
        assert_eq!(resident.as_deref(), Some("second"));
        assert_eq!(next.load(Acquire), 0);
        Ok(())
    }
}
