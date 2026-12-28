//! Stop the worker immediately if registered. Otherwise retire its exact
//! queue entry, without acquiring the database from inside a session lock.
use super::*;

// Keep only opaque identifiers. The pending user message is already part
// of chat history and is never edited by cancellation.
pub(crate) struct Pending {
    project: String,
    chat: String,
    job: String,
    message: String,
    user: String,
}

// A single call cannot enqueue another turn until this one is terminal.
// The handle survives dropping the Session, including explicit revoke.
#[derive(Clone, Default)]
pub(super) struct Retired(Arc<Mutex<Option<Pending>>>);

impl Retired {
    pub(super) fn cancel(&self, chat: &str, turn: Turn) {
        if let Some(worker) = &turn.worker {
            worker.flag.store(2, SeqCst);
        } else {
            *self.0.lock().unwrap() = Some(Pending::receipt(chat, &turn));
        }
    }

    fn take(self) -> Option<Pending> {
        self.0.lock().unwrap().take()
    }
}

impl Workspace {
    pub(crate) fn revoke_call(&self) -> Option<Pending> {
        self.revoke_call_if(|_, _| true)
    }

    pub(crate) fn revoke_call_if(
        &self,
        matches: impl FnOnce(&str, &str) -> bool,
    ) -> Option<Pending> {
        let mut current = self.session.lock().unwrap();
        self.epoch.fetch_add(1, SeqCst);
        let session = current.take_if(|s| {
            s.call
                .as_ref()
                .is_some_and(|call| matches(&s.project, &call.chat))
        })?;
        let retired = session.call.as_ref()?.retired.clone();
        drop(session); // Session::drop cancels the recording and the active turn.
        drop(current);
        retired.take()
    }
}

impl Service {
    // Let Workspace::stop perform its own token and sequence checks. A stale
    // stop produces no receipt. Also drain if waiting for the audio failed.
    pub(in crate::voice) fn with_voice_cleanup(
        &self,
        action: impl FnOnce() -> Result<Value>,
    ) -> Result<Value> {
        let retired = self
            .voice
            .session
            .lock()
            .unwrap()
            .as_ref()
            .and_then(|s| s.call.as_ref())
            .map(|call| call.retired.clone());
        let result = action();
        if let Some(pending) = retired.and_then(Retired::take) {
            pending.finish(self)?;
        }
        result
    }
}

impl Pending {
    pub(super) fn receipt(chat: &str, turn: &Turn) -> Self {
        Self {
            project: turn.project.clone(),
            chat: chat.into(),
            job: turn.id.clone(),
            message: string(&turn.spec, "message").into(),
            user: string(&turn.spec, "user").into(),
        }
    }

    pub(crate) fn cancel_in(self, tx: &Transaction<'_>) -> Result<bool> {
        // A worker may already have claimed the job without registering yet.
        // In that case register_voice_turn will deny it and the worker owns
        // the terminal status. Never overwrite a completed or unrelated row.
        if !tx.has_row(
            "SELECT 1 FROM jobs WHERE id=?1 AND project=?2 AND chat=?3
             AND kind='chat' AND status='queued' AND attempt=0
             AND CASE WHEN json_valid(spec) THEN
                  json_type(spec,'$.voiceCall')='true'
                  AND json_extract(spec,'$.message')=?4
                  AND json_extract(spec,'$.user')=?5
                 ELSE 0 END",
            [
                &self.job,
                &self.project,
                &self.chat,
                &self.message,
                &self.user,
            ],
        )? {
            return Ok(false);
        }
        tx.execute(
            "UPDATE messages SET status='cancelled'
             WHERE id=? AND chat=? AND role='assistant' AND status='queued'",
            [&self.message, &self.chat],
        )?;
        crate::jobs::record(tx, &self.job, "cancelled", "Chiamata interrotta")?;
        Ok(true)
    }

    pub(crate) fn finish(self, app: &Service) -> Result<()> {
        let changed = {
            let mut db = app.conn()?;
            let tx = db.transaction()?;
            let changed = self.cancel_in(&tx)?;
            tx.commit()?;
            changed
        };
        if changed {
            app.emit(json!({"kind":"refresh"}));
        }
        Ok(())
    }
}
