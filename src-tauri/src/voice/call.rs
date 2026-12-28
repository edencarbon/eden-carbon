//! A call can consume only the latest local recognition, once. The durable job
//! marker restricts retries. The capability lives only in this process, is
//! pinned to a single worker, and is consumed just before local inference.
use super::*;
use crate::{
    connectors::{chat_options, digest},
    jobs::Active,
    managed::LocalModel,
    store::validate_options,
    util::{DbQuery, ensure_chat},
};
use rusqlite::{Connection, Transaction};
use std::sync::{MutexGuard, atomic::AtomicU8};
use zeroize::{Zeroize, Zeroizing};

mod deadline;
mod queue;
mod revocation;
pub(crate) use deadline::TurnDeadline;
pub(super) use queue::QueueClock;
#[cfg(test)]
mod tests;
#[cfg(test)]
pub(crate) use tests::fixture as isolated_voice_fixture;

const DRAFT: &str = "Invia o svuota la bozza e gli allegati prima della chiamata";
const TARGET: &str = "Scegli un modello GGUF locale o Basalt avviato da EDEN";
const MANAGED_BUSY: &str = "Basalt è occupato. Attendi prima di riprovare.";
const CALL_BUDGET: &str = "Token insufficienti per avviare la chiamata. Aumenta il budget della chat o riduci il limite di risposta.";
const CALL_CONTEXT: &str = "La chiamata supera il contesto attivo di Basalt. Riduci il limite di risposta o aumenta il contesto di Basalt.";
const RECOGNIZED: Duration = Duration::from_secs(15);
const QUEUED: Duration = Duration::from_secs(120);

#[derive(Clone, PartialEq, Eq)]
enum Target {
    Gguf(String),
    Basalt {
        model: String,
        connection: String,
        generation: String,
        port: u16,
        pid: u32,
    },
}

impl Target {
    fn basalt(link: &Value, live: &LocalModel) -> Result<Self> {
        ensure!(
            link["active"] == true
                && link["pending"] == false
                && link["cloud"] == false
                && link["managed"] == true
                && link["engine"] == "Basalt"
                && link["model"] == live.id
                && link["port"] == live.port
                && live.port != 0
                && live.pid != 0
                && !live.generation.is_empty()
                && !live.token.is_empty()
                && !live.id.is_empty(),
            TARGET
        );
        Ok(Self::Basalt {
            model: live.id.clone(),
            connection: id(link, "id")?.into(),
            generation: live.generation.clone(),
            port: live.port,
            pid: live.pid,
        })
    }

    fn accepts(&self, a: &Value) -> bool {
        match self {
            Self::Gguf(model) => a["model"] == *model && a["connection"].is_null(),
            Self::Basalt {
                model, connection, ..
            } => a["model"] == *model && a["connection"] == *connection,
        }
    }

    // Called only after call_target has validated the options and live link.
    // Reject impossible first turns before issuing microphone permission.
    // This does not reserve tokens or replace the full checks for each turn.
    fn check_first_turn(
        &self,
        db: &Connection,
        chat: &str,
        opts: &Value,
        link: &Value,
    ) -> Result<()> {
        let (used, _) = crate::connectors::chat_usage(db, chat)?;
        match self {
            Self::Basalt { .. } => {
                // Same accounting as connectors::preflight. A nonempty
                // transcript takes at least one UTF-8 byte. validate_options
                // already guarantees room for this in the requested context.
                let min =
                    crate::connectors::reserve("Basalt", "x", opts, used).context(CALL_BUDGET)?;
                ensure!(
                    min <= link["residentContext"].as_u64().unwrap_or(0),
                    CALL_CONTEXT
                );
            }
            Self::Gguf(_) => {
                // Leave at least one token for the spoken input. Only the
                // loaded model can price the real template and chat history.
                let limit = opts["limit"].as_u64().context(DENIED)?;
                let budget = opts["budget"].as_u64().context(DENIED)?;
                ensure!(used.saturating_add(limit) < budget, CALL_BUDGET);
            }
        }
        Ok(())
    }

    fn matches_transport(&self, managed: Option<(&str, &LocalModel)>) -> bool {
        match (self, managed) {
            (Self::Gguf(_), None) => true,
            (
                Self::Basalt {
                    model,
                    connection,
                    generation,
                    port,
                    pid,
                },
                Some((id, live)),
            ) => {
                id == connection
                    && live.id == *model
                    && live.port == *port
                    && live.pid == *pid
                    && live.generation == *generation
            }
            _ => false,
        }
    }
}

struct Caption {
    text: Zeroizing<String>,
    expires: Instant,
}

struct Turn {
    id: String,
    project: String,
    spec: Value,
    digest: String,
    expires: Instant,
    worker: Option<Arc<TurnDeadline>>,
}

pub(super) struct Permission {
    chat: String,
    target: Target,
    caption: Option<Caption>,
    turn: Option<Turn>,
    retired: revocation::Retired,
}

impl Permission {
    pub(super) fn start(&mut self, a: &Value) -> Result<()> {
        ensure!(a["chat"] == self.chat && self.turn.is_none(), DENIED);
        // Even a failed next capture or switching to playback supersedes any
        // earlier transcript. No fallback to a previous utterance.
        self.caption = None;
        Ok(())
    }

    pub(super) fn cancel(&mut self) {
        self.caption = None;
        if let Some(turn) = self.turn.take() {
            self.retired.cancel(&self.chat, turn);
        }
    }
}

fn fields(a: &Value, expected: &[&str]) -> Result<()> {
    let object = a.as_object().context(DENIED)?;
    ensure!(
        object.len() == expected.len()
            && expected.iter().all(|k| object.contains_key(*k))
            && a["consent"] == true,
        DENIED
    );
    Ok(())
}

fn idle(db: &Connection, ch: &str) -> Result<()> {
    ensure!(
        !db.has_row(
            "SELECT 1 FROM jobs WHERE status IN ('queued','starting','running','paused')
             AND (chat=?1 OR (kind='chat' AND json_extract(spec,'$.voiceCall')=1))",
            [ch],
        )?,
        "Questa chat ha già una richiesta attiva"
    );
    Ok(())
}

fn task_owner<'a>(
    lock: &'a mut Option<Session>,
    a: &Value,
    task: &Task<'_>,
) -> Result<&'a mut Session> {
    task.check()?;
    let owner = lock.as_mut().context(DENIED)?;
    ensure!(
        owner.token == string(a, "session")
            && owner.project == task.project
            && owner.sequence == sequence(a)?
            && owner.end > Instant::now()
            && owner
                .active
                .as_ref()
                .is_some_and(|job| Arc::ptr_eq(job, &task.cancel)),
        DENIED
    );
    Ok(owner)
}

impl Workspace {
    pub(crate) fn release_turn(&self, job: &str) {
        let mut lock = self.session.lock().unwrap();
        if let Some(call) = lock.as_mut().and_then(|s| s.call.as_mut())
            && call.turn.as_ref().is_some_and(|t| t.id == job)
        {
            call.turn = None;
            self.queue_clock.disarm(job);
        }
    }

    pub(super) fn remember(&self, a: &Value, task: &Task<'_>, text: &str) -> Result<()> {
        let mut lock = self.session.lock().unwrap();
        let owner = task_owner(&mut lock, a, task)?;
        if let Some(call) = &mut owner.call {
            let text = text.trim();
            ensure!(
                !text.is_empty()
                    && !text.contains('\0')
                    && text.len() <= 16_384
                    && a["chat"] == call.chat
                    && call.caption.is_none()
                    && call.turn.is_none(),
                DENIED
            );
            call.caption = Some(Caption {
                text: Zeroizing::new(text.to_owned()),
                expires: owner.end.min(Instant::now() + RECOGNIZED),
            });
        }
        Ok(())
    }
}

// Hold the session only for the existing short SQLite transaction. Always
// acquire the DB before the session. No process startup, decoding or network
// request occurs while either is held.
pub(crate) struct TurnPermit<'a> {
    guard: MutexGuard<'a, Option<Session>>,
    pub(crate) body: Value,
    expires: Instant,
}

impl Drop for TurnPermit<'_> {
    fn drop(&mut self) {
        if let Some(Value::String(text)) = self.body.get_mut("text") {
            text.zeroize();
        }
    }
}

impl TurnPermit<'_> {
    pub(crate) fn commit(
        mut self,
        app: &Service,
        tx: Transaction<'_>,
        job: &str,
        spec: &Value,
    ) -> Result<()> {
        let s = self.guard.as_mut().context(DENIED)?;
        let call = s.call.as_mut().context(DENIED)?;
        app.check_destination(&tx, &s.project, call)?;
        ensure!(Instant::now() < self.expires && call.turn.is_none(), DENIED);
        let turn = Turn {
            id: job.into(),
            project: s.project.clone(),
            spec: spec.clone(),
            digest: string(&self.body, "digest").into(),
            expires: s.end.min(Instant::now() + QUEUED),
            worker: None,
        };
        tx.commit()?;
        app.voice.queue_clock.arm(&turn);
        call.turn = Some(turn);
        Ok(())
    }
}

impl Service {
    fn call_target(
        &self,
        db: &Connection,
        p: &str,
        ch: &str,
        opts: &Value,
        link: &Value,
    ) -> Result<Target> {
        ensure!(
            !self.closing.load(SeqCst)
                && !self.emergency.load(SeqCst)
                && !self.paused.load(SeqCst)
                && setting(db, "project") == p
                && setting(db, &format!("chat:{p}")) == ch,
            DENIED
        );
        ensure_chat(db, p, ch)?;
        ensure!(
            db.has_row(
                "SELECT 1 FROM chats WHERE project=? AND id=? AND draft='' AND refs='[]'",
                [p, ch]
            )?,
            DRAFT
        );
        validate_options(opts)?;
        if link["active"] == true {
            ensure!(link["managed"] == true, TARGET);
            let (live, ..) = self.managed_team_info(p)?;
            return Target::basalt(link, &live);
        }
        ensure!(
            link.is_null() || link["active"] == false && link["pending"] == false,
            TARGET
        );
        // A managed launch holds the engine before it publishes a link.
        // Never allow an apparent GGUF fallback in that interval.
        ensure!(!self.managed.busy(), MANAGED_BUSY);
        crate::store::service_choice::require_local_choice(db, p)?;
        let model = crate::models::digest_id(string(opts, "model"))?;
        ensure!(
            db.has_row(
                "SELECT 1 FROM models WHERE id=? AND context>=?",
                rusqlite::params![model, opts["context"].as_i64().context(TARGET)?]
            )?,
            TARGET
        );
        Ok(Target::Gguf(model.into()))
    }

    fn check_destination(&self, db: &Connection, p: &str, call: &Permission) -> Result<()> {
        let link = self.connection_info(p);
        let target = self.call_target(db, p, &call.chat, &chat_options(db, p, &link), &link)?;
        ensure!(call.target == target, TARGET);
        Ok(())
    }

    pub(super) fn begin_call(&self, p: &str, a: &Value, ticket: u64) -> Result<Value> {
        fields(
            a,
            &[
                "project",
                "chat",
                "consent",
                "call",
                "autoSend",
                "input",
                "output",
                "connection",
                "model",
            ],
        )?;
        ensure!(
            a["input"] == true && a["output"] == true && a["call"] == true && a["autoSend"] == true,
            DENIED
        );
        let db = self.conn()?;
        let ch = id(a, "chat")?;
        idle(&db, ch)?;
        let link = self.connection_info(p);
        let opts = chat_options(&db, p, &link);
        let target = self.call_target(&db, p, ch, &opts, &link)?;
        ensure!(target.accepts(a), TARGET);
        target.check_first_turn(&db, ch, &opts, &link)?;
        self.voice.issue(
            p,
            a,
            Some(Permission {
                chat: ch.into(),
                target,
                caption: None,
                turn: None,
                retired: Default::default(),
            }),
            ticket,
        )
    }

    pub(super) fn check_call_scope(&self, a: &Value, task: &Task<'_>) -> Result<()> {
        let db = self.conn()?;
        let mut lock = self.voice.session.lock().unwrap();
        if let Some(call) = &task_owner(&mut lock, a, task)?.call {
            self.check_destination(&db, task.project, call)?;
        }
        Ok(())
    }

    pub(crate) fn claim_voice_turn(
        &self,
        tx: &Connection,
        a: &Value,
        opts: &Value,
        link: &Value,
    ) -> Result<TurnPermit<'_>> {
        fields(
            a,
            &[
                "project",
                "chat",
                "session",
                "sequence",
                "consent",
                "model",
                "connection",
            ],
        )?;
        let p = id(a, "project")?;
        let ch = id(a, "chat")?;
        let n = sequence(a)?;
        idle(tx, ch)?;
        let mut guard = self.voice.session.lock().unwrap();
        let s = guard.as_mut().context(DENIED)?;
        ensure!(
            s.token == string(a, "session")
                && s.project == p
                && s.end > Instant::now()
                && s.input
                && s.output
                && s.active.is_none()
                && n == s.sequence + 1,
            DENIED
        );
        let call = s.call.as_mut().context(DENIED)?;
        ensure!(call.chat == ch && call.turn.is_none(), DENIED);
        let caption = call.caption.take().context(DENIED)?;
        s.sequence = n;
        ensure!(caption.expires > Instant::now(), DENIED);
        let target = self.call_target(tx, p, ch, opts, link)?;
        ensure!(call.target == target && target.accepts(a), TARGET);
        let text = caption.text.as_str();
        let body = json!({
            "text": text, "refs": [], "history": false, "consent": true,
            "connection": a["connection"], "digest": digest(text, opts)
        });
        Ok(TurnPermit {
            guard,
            body,
            expires: caption.expires,
        })
    }

    pub(crate) fn register_voice_turn(
        &self,
        job: &Value,
        active: &Active,
    ) -> Result<Arc<TurnDeadline>> {
        let db = self.conn()?;
        let mut lock = self.voice.session.lock().unwrap();
        let s = lock.as_mut().context(DENIED)?;
        let p = active.project.as_str();
        let spec = &job["spec"];
        let call = s.call.as_mut().context(DENIED)?;
        ensure!(
            s.project == p
                && job["project"] == p
                && job["chat"] == call.chat
                && job["kind"] == "chat"
                && job["id"] == active.id
                && job["attempt"] == 0
                && spec["voiceCall"] == true
                && spec["refs"] == json!([])
                && spec["history"] != true
                && spec["settings"] == chat_options(&db, p, &self.connection_info(p))
                && active.flag.load(SeqCst) == 0,
            DENIED
        );
        self.check_destination(&db, p, call)?;
        let turn = call.turn.as_mut().context(DENIED)?;
        ensure!(
            turn.id == active.id
                && turn.spec == *spec
                && turn.worker.is_none()
                && turn.expires > Instant::now()
                && s.end > Instant::now(),
            DENIED
        );
        let text: String = db.query_row(
            "SELECT text FROM messages WHERE chat=? AND id=? AND role='user' AND status='done'",
            [call.chat.as_str(), string(spec, "user")],
            |row| row.get(0),
        )?;
        ensure!(turn.digest == digest(&text, &spec["settings"]), DENIED);
        // Registration may have spent most of the admission budget already.
        // Reuse the receipt's absolute deadline and keep the session end too.
        let worker = Arc::new(TurnDeadline::new(active.flag.clone(), turn.expires, s.end));
        worker.check()?;
        turn.worker = Some(worker.clone());
        self.voice.queue_clock.disarm(&turn.id);
        Ok(worker)
    }

    // Re-check the process generation, exact worker and bytes at the real
    // request boundary, after waiting for the runtime, tokenization and budget.
    pub(crate) fn authorize_voice_inference(
        &self,
        p: &str,
        flag: &AtomicU8,
        managed: Option<(&str, &LocalModel)>,
        text: &str,
        settings: &Value,
    ) -> Result<Arc<TurnDeadline>> {
        let db = self.conn()?;
        let mut lock = self.voice.session.lock().unwrap();
        let s = lock.as_mut().context(DENIED)?;
        let call = s.call.as_mut().context(DENIED)?;
        ensure!(
            s.project == p && call.target.matches_transport(managed),
            TARGET
        );
        self.check_destination(&db, p, call)?;
        let turn = call.turn.as_ref().context(DENIED)?;
        let worker = turn.worker.as_ref().context(DENIED)?;
        ensure!(
            std::ptr::eq(worker.flag.as_ref(), flag)
                && turn.spec["settings"] == *settings
                && chat_options(&db, p, &self.connection_info(p)) == *settings
                && turn.digest == digest(text, settings)
                && s.end > Instant::now()
                && turn.expires > Instant::now()
                && flag.load(SeqCst) == 0,
            DENIED
        );
        worker.authorize()?;
        Ok(worker.clone())
    }
}
