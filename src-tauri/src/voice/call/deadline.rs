//! The queue and preparatory requests spend one admission budget. Only
//! an admitted response may continue until the end of the call. The timer
//! never needs the session, a database connection or the runtime lane.
use super::{Active, AtomicU8, CANCELLED, DENIED, Instant, Result, SeqCst, ensure};
use std::{
    sync::{
        Arc, Mutex,
        mpsc::{self, Receiver, RecvTimeoutError},
    },
    thread,
    time::Duration,
};

const EXPIRED: &str = "Sessione vocale scaduta";

fn cancel(flag: &AtomicU8) {
    // Preserve an existing pause or cancellation.
    let _ = flag.compare_exchange(0, 2, SeqCst, SeqCst);
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Phase {
    Preparing,
    Authorized,
    Admitted,
    Expired,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Event {
    Observe,
    Prepare,
    Authorize,
    Dispatch,
}

#[derive(Debug)]
pub(crate) struct TurnDeadline {
    pub(crate) flag: Arc<AtomicU8>,
    start_by: Instant,
    end: Instant,
    phase: Mutex<Phase>,
}

impl TurnDeadline {
    pub(super) fn new(flag: Arc<AtomicU8>, start_by: Instant, end: Instant) -> Self {
        Self {
            flag,
            start_by: start_by.min(end),
            end,
            phase: Mutex::new(Phase::Preparing),
        }
    }

    // Sample the clock *inside* the same small critical section as the
    // one-shot transition. A wake scheduled before admission cannot cancel
    // a response merely because the old deadline has now passed.
    fn advance(&self, event: Event, clock: impl FnOnce() -> Instant) -> Result<Instant> {
        let mut phase = self.phase.lock().unwrap();
        let now = clock();
        if *phase == Phase::Expired
            || now >= self.end
            || (now >= self.start_by && *phase != Phase::Admitted)
        {
            *phase = Phase::Expired;
            cancel(&self.flag);
            anyhow::bail!(EXPIRED);
        }
        ensure!(self.flag.load(SeqCst) == 0, CANCELLED);
        match event {
            Event::Observe => {}
            Event::Prepare => ensure!(*phase == Phase::Preparing, DENIED),
            Event::Authorize => {
                ensure!(*phase == Phase::Preparing, DENIED);
                *phase = Phase::Authorized;
            }
            Event::Dispatch => {
                ensure!(*phase == Phase::Authorized, DENIED);
                *phase = Phase::Admitted;
            }
        }
        Ok(if *phase == Phase::Admitted {
            self.end
        } else {
            self.start_by
        })
    }

    pub(crate) fn check(&self) -> Result<Instant> {
        self.advance(Event::Observe, Instant::now)
    }

    pub(crate) fn before_preparation(&self) -> Result<Instant> {
        self.advance(Event::Prepare, Instant::now)
    }

    pub(super) fn authorize(&self) -> Result<()> {
        self.advance(Event::Authorize, Instant::now).map(|_| ())
    }

    // Only the last pre-send check uses Dispatch. Never call it while
    // reading an admitted response, which has the full session remainder.
    pub(crate) fn before_send(&self) -> Result<Instant> {
        self.advance(Event::Dispatch, Instant::now)
    }
}

fn watch(turn: &TurnDeadline, done: Receiver<()>) -> bool {
    loop {
        let Ok(end) = turn.check() else {
            return true;
        };
        let left = end.saturating_duration_since(Instant::now());
        match done.recv_timeout(left.min(Duration::from_millis(60))) {
            Err(RecvTimeoutError::Timeout) => continue,
            Ok(()) | Err(RecvTimeoutError::Disconnected) => return false,
        }
    }
}

impl Active {
    pub(crate) fn with_voice_deadline<T>(
        &self,
        turn: &TurnDeadline,
        interrupt: impl FnOnce() + Send,
        work: impl FnOnce() -> Result<T>,
    ) -> Result<T> {
        ensure!(Arc::ptr_eq(&self.flag, &turn.flag), DENIED);
        turn.check()?;
        let flag = self.flag.as_ref();
        let result = thread::scope(|scope| {
            // Closing the only sender wakes the timer on any early return,
            // including unwinding. The scope cannot leave a detached timer.
            let (done, wait) = mpsc::sync_channel(0);
            let timer = thread::Builder::new()
                .name("eden-call-deadline".into())
                .stack_size(256 * 1024)
                .spawn_scoped(scope, move || {
                    if watch(turn, wait) {
                        interrupt();
                    }
                })
                .map_err(|_| {
                    cancel(flag);
                    anyhow::anyhow!(CANCELLED)
                })?;
            let result = turn.check().and_then(|_| work());
            drop(done);
            timer.join().map_err(|_| {
                cancel(flag);
                anyhow::anyhow!(CANCELLED)
            })?;
            result
        });
        // Even a final frame containing no text can arrive after expiry.
        // Keep any transport error so usage accounting remains available.
        let current = turn.check();
        let value = result?;
        current?;
        Ok(value)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn turn() -> Active {
        Active {
            id: "synthetic".into(),
            project: "fixture".into(),
            flag: Arc::new(0.into()),
        }
    }

    fn deadline(active: &Active, end: Instant) -> TurnDeadline {
        TurnDeadline::new(active.flag.clone(), end, end)
    }

    #[test]
    fn a_silent_load_expires_before_binding_even_with_a_long_session() {
        let active = turn();
        let limit = Instant::now();
        let end = limit + Duration::from_secs(1080);
        let clock = TurnDeadline::new(active.flag.clone(), limit, end);
        let (done, wait) = mpsc::sync_channel(0);
        drop(done);
        assert!(watch(&clock, wait));
        assert_eq!(active.flag.load(SeqCst), 2);
        assert!(clock.before_send().is_err());
        assert!(clock.authorize().is_err());
    }

    #[test]
    fn time_in_queue_and_tokenizer_share_a_single_absolute_limit() -> Result<()> {
        let from = Instant::now();
        let limit = from + Duration::from_secs(120);
        let end = from + Duration::from_secs(1200);
        let late = limit + Duration::from_secs(1);
        // A slow launch can finish after the deadline before the timer
        // thread runs. Even its very first templating POST must be denied.
        let slow = turn();
        let clock = TurnDeadline::new(slow.flag.clone(), limit, end);
        assert!(clock.advance(Event::Prepare, || late).is_err());
        assert_eq!(slow.flag.load(SeqCst), 2);
        for event in [Event::Observe, Event::Prepare, Event::Authorize] {
            let active = turn();
            let clock = TurnDeadline::new(active.flag.clone(), limit, end);
            let ready = from + Duration::from_secs(119);
            assert_eq!(clock.advance(Event::Prepare, || ready)?, limit);
            // A timer wake, a second tokenizer POST or admission at exactly
            // 120 seconds must all stop the same turn, even without polling.
            assert!(clock.advance(event, || limit).is_err());
            assert_eq!(active.flag.load(SeqCst), 2);
            assert!(clock.advance(Event::Authorize, || late).is_err());
            assert!(clock.advance(Event::Dispatch, || late).is_err());
        }
        Ok(())
    }

    #[test]
    fn admission_wins_before_the_cutoff_and_the_old_timer_cannot_stop_a_reply() -> Result<()> {
        let active = turn();
        let from = Instant::now();
        let limit = from + Duration::from_secs(120);
        let end = from + Duration::from_secs(1200);
        let clock = TurnDeadline::new(active.flag.clone(), limit, end);
        let ready = limit - Duration::from_millis(1);
        assert_eq!(clock.advance(Event::Observe, || ready)?, limit);
        assert!(clock.advance(Event::Dispatch, || ready).is_err());
        assert_eq!(clock.advance(Event::Prepare, || ready)?, limit);
        assert_eq!(clock.advance(Event::Authorize, || ready)?, limit);
        assert!(clock.advance(Event::Prepare, || ready).is_err());
        assert_eq!(clock.advance(Event::Dispatch, || ready)?, end);
        assert_eq!(clock.advance(Event::Observe, || limit)?, end);
        let later = limit + Duration::from_secs(1);
        assert_eq!(clock.advance(Event::Observe, || later)?, end);
        assert!(clock.advance(Event::Authorize, || later).is_err());
        assert!(clock.advance(Event::Dispatch, || later).is_err());
        assert_eq!(active.flag.load(SeqCst), 0);
        assert!(clock.advance(Event::Observe, || end).is_err());
        assert_eq!(active.flag.load(SeqCst), 2);
        Ok(())
    }

    #[test]
    fn no_late_dispatch_after_authorization_and_no_extension_of_short_calls() -> Result<()> {
        let from = Instant::now();
        let early = from + Duration::from_secs(1);
        let late = from + Duration::from_secs(120);
        for (start, end) in [(early, late), (late, early)] {
            let active = turn();
            let clock = TurnDeadline::new(active.flag.clone(), start, end);
            assert_eq!(clock.advance(Event::Observe, || from)?, early);
            assert_eq!(clock.advance(Event::Authorize, || from)?, early);
            assert_eq!(clock.advance(Event::Observe, || from)?, early);
            assert!(clock.advance(Event::Authorize, || from).is_err());
            assert!(clock.advance(Event::Dispatch, || early).is_err());
            assert_eq!(active.flag.load(SeqCst), 2);
        }
        Ok(())
    }

    #[test]
    fn a_mismatched_clock_cannot_cancel_or_start_another_worker() {
        let other = turn();
        let active = turn();
        let clock = deadline(&other, Instant::now());
        let result: Result<()> =
            active.with_voice_deadline(&clock, || unreachable!(), || unreachable!());
        assert!(result.is_err());
        assert_eq!(other.flag.load(SeqCst), 0);
        assert_eq!(active.flag.load(SeqCst), 0);
    }

    #[test]
    fn idle_deadline_only_signals_its_own_flag_and_preserves_a_pause() {
        let next = turn();
        for state in [0, 1, 2] {
            let active = turn();
            active.flag.store(state, SeqCst);
            let (_connected, wait) = mpsc::sync_channel(0);
            // Already due, without sleeping or producing a single delta.
            assert!(watch(&deadline(&active, Instant::now()), wait));
            assert_eq!(active.flag.load(SeqCst), if state == 0 { 2 } else { state });
            assert_eq!(next.flag.load(SeqCst), 0);
        }
    }

    #[test]
    fn expired_turn_cannot_start_and_silent_final_frame_cannot_override_a_stop() {
        let expired = turn();
        let result: Result<()> = expired.with_voice_deadline(
            &deadline(&expired, Instant::now()),
            || unreachable!(),
            || unreachable!(),
        );
        assert!(result.is_err());
        assert_eq!(expired.flag.load(SeqCst), 2);
        let current = turn();
        let result = current.with_voice_deadline(
            &deadline(&current, Instant::now() + Duration::from_secs(5)),
            || {},
            || {
                current.flag.store(2, SeqCst);
                Ok("late frame")
            },
        );
        assert!(result.is_err());
        assert_eq!(current.flag.load(SeqCst), 2);
    }

    #[test]
    fn normal_completion_and_early_error_disarm_and_join_before_returning() -> Result<()> {
        let active = turn();
        let end = Instant::now() + Duration::from_secs(5);
        let clock = deadline(&active, end);
        let error = active.with_voice_deadline::<()>(
            &clock,
            || unreachable!(),
            || anyhow::bail!("synthetic"),
        );
        assert_eq!(error.unwrap_err().to_string(), "synthetic");
        assert_eq!(active.flag.load(SeqCst), 0);
        assert_eq!(
            active.with_voice_deadline(&clock, || unreachable!(), || Ok(42))?,
            42
        );
        assert_eq!(active.flag.load(SeqCst), 0);
        // A disarmed waiter exits without consuming its future deadline.
        let (done, wait) = mpsc::sync_channel(0);
        drop(done);
        assert!(!watch(&clock, wait));
        assert_eq!(active.flag.load(SeqCst), 0);
        Ok(())
    }

    #[test]
    fn revocation_interrupts_a_silent_wait_without_a_delta_or_renderer() {
        let active = turn();
        let (wake, wait) = mpsc::sync_channel(1);
        let mut interrupted = false;
        let result = active.with_voice_deadline(
            &deadline(&active, Instant::now() + Duration::from_secs(30)),
            move || {
                let _ = wake.send(());
            },
            || {
                active.flag.store(2, SeqCst);
                interrupted = wait.recv_timeout(Duration::from_secs(3)).is_ok();
                Ok(())
            },
        );
        assert!(interrupted);
        assert!(result.is_err());
        assert_eq!(active.flag.load(SeqCst), 2);
    }
}
