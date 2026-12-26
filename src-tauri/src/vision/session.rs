use super::*;
use std::sync::{Arc, Mutex, atomic::AtomicBool};

#[derive(Clone, PartialEq, Eq)]
pub(super) struct Approval {
    pub(super) engine: Engine,
    pub(super) width: u32,
    pub(super) height: u32,
    pub(super) language: String,
    pub(super) digest: String,
    window: bool,
    prompt_hash: String,
}

impl Approval {
    pub(super) fn parse(a: &Value, analysis: bool) -> Result<Self> {
        if analysis {
            fields(
                a,
                &[
                    "engine", "width", "height", "source", "language", "prompt", "sha256",
                    "consent", "session", "rgb",
                ],
            )?;
        } else {
            fields(
                a,
                &[
                    "engine", "width", "height", "source", "language", "prompt", "sha256",
                    "consent", "reviewed",
                ],
            )?;
            ensure!(a["reviewed"] == true, DENIED);
        }
        ensure!(a["consent"] == true, DENIED);
        let engine = match string(a, "engine") {
            "qwen" => Engine::Qwen,
            "omni" => Engine::Omni,
            _ => bail!(INVALID),
        };
        let window = match string(a, "source") {
            "file" => false,
            "window" => true,
            _ => bail!(INVALID),
        };
        let size = |name: &str| {
            a[name]
                .as_u64()
                .and_then(|n| u32::try_from(n).ok())
                .filter(|n| (2..=EDGE).contains(n))
                .context(INVALID)
        };
        let (width, height) = (size("width")?, size("height")?);
        ensure!(width * height <= PIXELS, INVALID);
        let language = string(a, "language");
        ensure!(
            matches!(language, "en" | "it" | "fr" | "de" | "es"),
            INVALID
        );
        let digest = string(a, "sha256");
        ensure!(hex(digest, 64), INVALID);
        let prompt = a["prompt"].as_str().context(INVALID)?;
        ensure!(
            prompt.len() <= 2000 && plain(prompt) && (engine == Engine::Qwen || prompt.is_empty()),
            INVALID
        );
        // Retain a fingerprint of the exact approved question, never its text.
        Ok(Self {
            engine,
            width,
            height,
            window,
            language: language.into(),
            digest: digest.into(),
            prompt_hash: hash(prompt.as_bytes()),
        })
    }

    pub(super) fn byte_len(&self) -> usize {
        (self.width * self.height * 3) as usize
    }

    pub(super) fn decode(&self, encoded: &str) -> Result<Zeroizing<Vec<u8>>> {
        let bytes = self.byte_len();
        // RGB8 always contains complete three-byte groups. No padding, data
        // URL, whitespace, excess bytes or non-canonical pixel count accepted.
        ensure!(encoded.len() == bytes / 3 * 4, INVALID);
        let mut frame = Zeroizing::new(vec![0u8; bytes]);
        ensure!(
            STANDARD.decode_slice(encoded, frame.as_mut_slice()).ok() == Some(bytes),
            INVALID
        );
        ensure!(hash(frame.as_slice()) == self.digest, DENIED);
        Ok(frame)
    }
}

#[derive(Clone)]
pub(super) struct Grant {
    pub(super) token: String,
    pub(super) approval: Approval,
    pub(super) deadline: Instant,
    ends_ms: i64,
    revoked: Arc<AtomicBool>,
}
impl Grant {
    pub(super) fn cancelled(&self) -> bool {
        self.revoked.load(SeqCst) || Instant::now() >= self.deadline || now() >= self.ends_ms
    }

    pub(super) fn matches_request(&self, a: &Value) -> Result<()> {
        ensure!(!self.cancelled(), DENIED);
        ensure!(Approval::parse(a, true)? == self.approval, DENIED);
        Ok(())
    }

    #[cfg(test)]
    pub(super) fn expire(&mut self, wall: bool) {
        if wall {
            self.ends_ms = now()
        } else {
            self.deadline = Instant::now()
        }
    }
}

#[derive(PartialEq, Eq)]
enum Phase {
    Preparing,
    Ready,
    Running,
}

struct Session {
    grant: Grant,
    project: String,
    chat: String,
    phase: Phase,
}

impl Drop for Session {
    fn drop(&mut self) {
        self.grant.revoked.store(true, SeqCst);
    }
}

impl Session {
    fn matches(&self, p: &str, ch: &str, token: &str) -> bool {
        self.project == p && self.chat == ch && self.grant.token == token
    }

    fn allows(&self, grant: &Grant, phase: Phase) -> bool {
        self.phase == phase
            && Arc::ptr_eq(&self.grant.revoked, &grant.revoked)
            && !self.grant.cancelled()
            && !grant.cancelled()
    }
}

#[derive(Default)]
pub(crate) struct Workspace(Mutex<Option<Session>>);

impl Workspace {
    pub(crate) fn revoke_all(&self) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).take();
    }

    // Only the DB -> session order is allowed. No worker holds the session
    // lock during a file read, inference, child wait, or a call to the DB.
    pub(crate) fn select_chat(&self, p: &str, ch: &str) {
        let mut slot = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if slot
            .as_ref()
            .is_some_and(|s| s.project == p && s.chat != ch)
        {
            slot.take();
        }
    }

    pub(super) fn revoke(&self, p: &str, ch: &str, token: &str) {
        let mut slot = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if slot.as_ref().is_some_and(|s| s.matches(p, ch, token)) {
            slot.take();
        }
    }

    pub(super) fn prepare(
        &self,
        p: &str,
        ch: &str,
        approval: Approval,
        blocked: impl FnOnce() -> bool,
    ) -> Result<Grant> {
        let mut slot = self.0.lock().map_err(|_| anyhow::anyhow!(FAILED))?;
        ensure!(!blocked(), FAILED);
        ensure!(
            !slot
                .as_ref()
                .is_some_and(|s| s.phase == Phase::Running && !s.grant.cancelled()),
            BUSY
        );
        let grant = Grant {
            token: new_id(),
            approval,
            revoked: Arc::default(),
            deadline: Instant::now() + LIFETIME,
            ends_ms: now() + LIFETIME.as_millis() as i64,
        };
        *slot = Some(Session {
            project: p.into(),
            chat: ch.into(),
            phase: Phase::Preparing,
            grant: grant.clone(),
        });
        Ok(grant)
    }

    pub(super) fn publish(&self, grant: &Grant, blocked: impl FnOnce() -> bool) -> Result<Value> {
        let mut slot = self.0.lock().map_err(|_| anyhow::anyhow!(FAILED))?;
        let current = slot
            .as_mut()
            .filter(|s| s.allows(grant, Phase::Preparing))
            .context(DENIED)?;
        ensure!(!blocked(), FAILED);
        current.phase = Phase::Ready;
        // The UI subtracts the entire begin round trip from this fixed budget.
        // The native deadline started before the component checks above.
        Ok(json!({"session":grant.token, "expiresIn":LIFETIME.as_secs()}))
    }

    pub(super) fn claim(&self, p: &str, ch: &str, token: &str) -> Result<Grant> {
        let mut slot = self.0.lock().map_err(|_| anyhow::anyhow!(FAILED))?;
        let current = slot
            .as_mut()
            .filter(|s| s.matches(p, ch, token) && s.phase == Phase::Ready && !s.grant.cancelled())
            .context(DENIED)?;
        current.phase = Phase::Running;
        Ok(current.grant.clone())
    }

    pub(super) fn complete(&self, grant: &Grant, blocked: impl FnOnce() -> bool) -> Result<()> {
        let mut slot = self.0.lock().map_err(|_| anyhow::anyhow!(FAILED))?;
        ensure!(
            slot.as_ref()
                .is_some_and(|s| s.allows(grant, Phase::Running))
                && !blocked(),
            FAILED
        );
        slot.take();
        Ok(())
    }
}
