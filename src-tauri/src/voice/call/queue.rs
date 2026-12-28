//! The serial worker can be occupied by another chat for longer than the
//! admission window. Keep one replaceable deadline for the entire profile.
//! Neither a webview refresh nor a running inference is required to expire it.
use super::{Arc, Instant, Result, SeqCst, Service, Turn, json, revocation::Pending};
use std::sync::OnceLock;
use tokio::sync::watch;

type Alarm = Option<(String, Instant)>;

#[derive(Default)]
pub(in crate::voice) struct QueueClock(OnceLock<watch::Sender<Alarm>>);

impl QueueClock {
    pub(super) fn attach(&self) -> Option<watch::Receiver<Alarm>> {
        let (send, receive) = watch::channel(None);
        self.0.set(send).ok()?;
        Some(receive)
    }

    pub(super) fn arm(&self, turn: &Turn) {
        if let Some(send) = self.0.get() {
            let _ = send.send_replace(Some((turn.id.clone(), turn.expires)));
        }
    }

    pub(super) fn disarm(&self, job: &str) {
        if let Some(send) = self.0.get() {
            send.send_if_modified(|alarm| alarm.take_if(|(id, _)| id.as_str() == job).is_some());
        }
    }
}

impl Service {
    pub(crate) fn observe_voice_queue(self: &Arc<Self>) {
        let Some(mut receive) = self.voice.queue_clock.attach() else {
            return;
        };
        let app = Arc::downgrade(self);
        drop(tauri::async_runtime::spawn(async move {
            let mut changed = receive.changed().await;
            while changed.is_ok() {
                // Never hold a watch reference over an await or a session lock.
                let alarm = receive.borrow_and_update().clone();
                if let Some((job, due)) = alarm {
                    if let Ok(next) = tokio::time::timeout_at(due.into(), receive.changed()).await {
                        changed = next;
                        continue;
                    }
                    let weak = app.clone();
                    let _ = tauri::async_runtime::spawn_blocking(move || {
                        let Some(service) = weak.upgrade() else {
                            return;
                        };
                        if service.closing.load(SeqCst) {
                            return;
                        }
                        match service.expire_queued_voice_turn(&job, due, Instant::now()) {
                            Ok(true) => service.emit(json!({"kind":"refresh"})),
                            Ok(false) => {}
                            Err(_) => service.emit(json!({
                                "kind":"error","message":"Archivio bloccato. Riapri EDEN Carbon"
                            })),
                        }
                    })
                    .await;
                }
                changed = receive.changed().await;
            }
        }));
    }

    pub(super) fn expire_queued_voice_turn(
        &self,
        job: &str,
        due: Instant,
        now: Instant,
    ) -> Result<bool> {
        if now < due {
            return Ok(false);
        }
        let receipt = {
            let session = self.voice.session.lock().unwrap();
            let Some(call) = session.as_ref().and_then(|s| s.call.as_ref()) else {
                return Ok(false);
            };
            let Some(turn) = call
                .turn
                .as_ref()
                .filter(|turn| turn.id == job && turn.expires == due && turn.worker.is_none())
            else {
                return Ok(false);
            };
            Pending::receipt(&call.chat, turn)
        };
        // The worker can claim the job between the locks. Its registration
        // will reject an expired turn. Only cancel a still-unclaimed receipt.
        let mut db = self.conn()?;
        let tx = db.transaction()?;
        let cancelled = receipt.cancel_in(&tx)?;
        tx.commit()?;
        if cancelled {
            self.voice.release_turn(job);
        }
        Ok(cancelled)
    }
}
