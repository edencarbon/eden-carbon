//! Report progress on the existing system heartbeat. The launch owns its
//! progress, so a failed, cancelled or completed launch cannot leave it behind.
use super::{Plan, Workspace};
use serde_json::{Value, json};
use std::time::Instant;

pub(super) struct Pending {
    pub generation: String,
    pub plan: Plan,
    since: Instant,
    phase: Phase,
}

#[derive(Clone, Copy)]
pub(super) enum Phase {
    Runtime,
    Model { done: u64, total: u64 },
    Loading,
    Connecting,
}

impl Pending {
    pub(super) fn new(generation: String, plan: Plan) -> Self {
        Self {
            generation,
            plan,
            since: Instant::now(),
            phase: Phase::Runtime,
        }
    }
}

impl Workspace {
    pub(super) fn set_phase(&self, generation: &str, phase: Phase) {
        let mut slot = self.inner.lock().unwrap();
        if !slot.stopping
            && let Some(pending) = slot.pending.as_mut().filter(|p| p.generation == generation)
        {
            pending.phase = phase;
        }
    }

    pub(crate) fn startup(&self) -> Option<Value> {
        let (phase, elapsed) = {
            let slot = self.inner.lock().unwrap();
            if slot.stopping {
                return None;
            }
            let pending = slot.pending.as_ref()?;
            (pending.phase, pending.since.elapsed().as_millis() as u64)
        };
        // Only the model read has a meaningful denominator. Loading depends
        // on the device and on the server and has no observable percentage.
        let mut sample = match phase {
            Phase::Runtime => json!({"phase":"runtime"}),
            Phase::Model { done, total } => json!({"phase":"model","done":done,"total":total}),
            Phase::Loading => json!({"phase":"loading"}),
            Phase::Connecting => json!({"phase":"connecting"}),
        };
        sample["elapsedMs"] = elapsed.into();
        Some(sample)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn samples_are_ephemeral_and_scoped_to_the_current_launch() {
        let space = Workspace::default();
        space.test_pending_voice_start();
        let id = || {
            space
                .inner
                .lock()
                .unwrap()
                .pending
                .as_ref()
                .unwrap()
                .generation
                .clone()
        };
        let previous = id();
        space.test_pending_voice_start();
        let current = id();
        space.set_phase(&previous, Phase::Connecting);
        assert_eq!(space.startup().unwrap()["phase"], "runtime");
        space.set_phase(
            &current,
            Phase::Model {
                done: 9_000_000_001,
                total: 59_000_000_000,
            },
        );
        let progress = space.startup().unwrap();
        assert_eq!(progress["phase"], "model");
        assert_eq!(progress["done"], 9_000_000_001_u64);
        assert_eq!(progress["total"], 59_000_000_000_u64);
        assert_eq!(progress.as_object().unwrap().len(), 4);
        for (phase, name) in [
            (Phase::Loading, "loading"),
            (Phase::Connecting, "connecting"),
        ] {
            space.set_phase(&current, phase);
            let sample = space.startup().unwrap();
            assert_eq!(sample["phase"], name);
            assert!(sample["elapsedMs"].is_u64());
            assert_eq!(sample.as_object().unwrap().len(), 2);
        }
        space.inner.lock().unwrap().pending = None;
        space.set_phase(&current, Phase::Connecting);
        assert!(space.startup().is_none());
    }
}
