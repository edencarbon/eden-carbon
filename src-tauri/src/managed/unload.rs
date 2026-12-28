//! A voluntary unload must leave other work and launch preferences intact.
//! Emergency stops and the process watchdog use a separate forced path.
use super::*;
use std::time::Instant;

pub(super) const UNCONFIRMED: &str = "Impossibile confermare l’arresto del modello. Riprova.";
const CONFIRM: &str = "Conferma il modello da scaricare dalla memoria.";
const STALE: &str = "La sessione Basalt è cambiata. Aggiorna lo stato e riprova.";
const IN_USE: &str =
    "Completa o annulla il lavoro del team o l’analisi multimediale prima di liberare la memoria.";

struct Request<'a> {
    project: &'a str,
    chat: &'a str,
    model: &'a str,
    generation: &'a str,
}

impl<'a> Request<'a> {
    fn read(value: &'a Value) -> Result<Self> {
        ensure!(
            value["consent"] == true && value.as_object().is_some_and(|o| o.len() == 5),
            CONFIRM
        );
        let field = |key| -> Result<&'a str> {
            let raw = string(value, key);
            ensure!(id(value, key).ok() == Some(raw), CONFIRM);
            Ok(raw)
        };
        Ok(Self {
            project: field("project")?,
            chat: field("chat")?,
            model: crate::models::digest_id(string(value, "id")).context(CONFIRM)?,
            generation: field("generation")?,
        })
    }
}

impl Slot {
    // A voluntary release is the only state in which a stopping slot still
    // contains a live process. Keep every file and job handle until both the
    // launcher and the CUDA worker have exited, including after a timeout.
    pub(super) fn reap_release(&mut self) -> Result<bool> {
        if !self.stopping {
            return Ok(false);
        }
        let Some(live) = self.live.as_mut() else {
            return Ok(false);
        };
        if !live.released()? {
            return Ok(false);
        }
        // The child's exit is already confirmed, so Drop cannot block here.
        self.live = None;
        self.stopping = false;
        Ok(true)
    }
}

impl Service {
    fn wait_release(&self, generation: &str) -> Result<()> {
        let start = Instant::now();
        loop {
            {
                let mut slot = self.managed.inner.lock().unwrap();
                // The observer or a status read may have reaped this exact job.
                if slot
                    .live
                    .as_ref()
                    .is_none_or(|r| r.model.generation != generation)
                    || slot.reap_release()?
                {
                    return Ok(());
                }
            }
            ensure!(start.elapsed() < Duration::from_secs(5), UNCONFIRMED);
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    pub(super) fn unload_managed(&self, args: &Value) -> Result<Value> {
        let request = Request::read(args)?;
        {
            // NOCA admission precedes the DB. Sending a message, starting a
            // team, picking media and attaching Basalt all take the DB first
            // before their own state, so none can slip past these checks.
            let _operation = self.guard_noca_unload(request.generation)?;
            let db = self.conn()?;
            current(&db, request.project, request.chat).context(STALE)?;
            let mut slot = self.managed.inner.lock().unwrap();
            ensure!(
                !self.closing.load(SeqCst) && !slot.stopping && slot.pending.is_none(),
                STALE
            );
            let live = slot.live.as_mut().context(STALE)?;
            ensure!(
                live.plan.id == request.model
                    && live.model.generation == request.generation
                    && live.child.try_wait().context(STALE)?.is_none(),
                STALE
            );
            ensure!(
                !self.parallel.uses_generation(request.generation)
                    && !self.managed_media.uses_generation(request.generation),
                IN_USE
            );
            self.unlink_idle_managed(&db, request.project, request.generation, || {
                live.begin_release()
            })?;
            slot.stopping = true;
            slot.reason = None;
        }
        // Do not wait while holding the database, NOCA or connection locks.
        let result = self.wait_release(request.generation);
        if !self.closing.load(SeqCst) {
            self.emit(json!({"kind":"refresh"}));
        }
        result?;
        Ok(json!({"unloaded":true}))
    }
}
