//! Analysis accepts one reviewed, flattened RGB8 still. No file names,
//! capture devices, chat history, URLs or action instructions enter it.
//! Separate setup commands deal only with pinned data and one-use reviews.
use crate::{
    Service,
    runtime::memory::{HEADROOM, has_room},
    util::{ensure_chat, hash, new_id, now, setting, string},
};
use anyhow::{Context, Result, bail, ensure};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::sync::atomic::Ordering::SeqCst;
use std::time::{Duration, Instant};
use zeroize::Zeroizing;

mod draft;
mod omni;
pub(crate) use omni::{DIGEST as DETECTOR_ID, check_detector_receipt};
mod session;
mod setup;
#[cfg(test)]
mod tests;

use session::Approval;
pub(crate) use session::Workspace;

const EDGE: u32 = 1440;
const PIXELS: u32 = 1_440_000;
const LIFETIME: Duration = Duration::from_secs(120);
const DENIED: &str = "Autorizzazione per l’immagine scaduta";
const INVALID: &str = "Impossibile preparare questa immagine per la visione.";
const UNAVAILABLE: &str = "Impossibile verificare i componenti di visione.";
const FAILED: &str =
    "Analisi interrotta. Verifica i componenti e la memoria disponibile prima di riprovare.";
const BAD_RESULT: &str = "Risultato visivo non valido. Rivedi l’immagine e riprova.";
const BUSY: &str = "Attendi la fine dell’operazione in corso";

/// Valid only for the current call under the installation and inference lanes.
/// Engine implementations must check cancellation while working and stop owned
/// children before returning. Never store, re-route or retry the input.
pub(crate) struct Input<'a> {
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) rgb: &'a [u8],
    pub(crate) sha256: &'a str,
    pub(crate) language: &'a str,
    pub(crate) prompt: &'a str,
    pub(crate) deadline: Instant,
    pub(crate) cancelled: &'a dyn Fn() -> bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Engine {
    Qwen,
    Omni,
}
impl Engine {
    fn name(self) -> &'static str {
        match self {
            Self::Qwen => "qwen",
            Self::Omni => "omni",
        }
    }

    fn ready(self, app: &Service, cancelled: &dyn Fn() -> bool) -> Result<()> {
        ensure!(!cancelled(), FAILED);
        match self {
            Self::Qwen => crate::qwenvision::ready(app),
            Self::Omni => omni::ready(app, cancelled),
        }
        .map_err(|_| anyhow::anyhow!(UNAVAILABLE))?;
        ensure!(!cancelled(), FAILED);
        Ok(())
    }
}

fn hex(field: &str, len: usize) -> bool {
    field.len() == len
        && field
            .bytes()
            .all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f'))
}

fn key<'a>(a: &'a Value, field: &str) -> Result<&'a str> {
    let v = string(a, field);
    ensure!(hex(v, 32), DENIED);
    Ok(v)
}

fn fields(a: &Value, extras: &[&str]) -> Result<()> {
    let map = a.as_object().context(INVALID)?;
    ensure!(
        map.len() == 2 + extras.len()
            && map.contains_key("project")
            && map.contains_key("chat")
            && extras.iter().all(|k| map.contains_key(*k)),
        INVALID
    );
    Ok(())
}

fn plain(text: &str) -> bool {
    !text.chars().any(|c| {
        (c.is_control() && !matches!(c, '\r' | '\n' | '\t'))
            || matches!(c, '\u{061c}' | '\u{200b}' | '\u{200e}' | '\u{200f}'
                | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}')
    })
}

fn scope(db: &Connection, p: &str, ch: &str, language: Option<&str>) -> Result<()> {
    ensure_chat(db, p, ch)?;
    ensure!(
        setting(db, "project") == p && setting(db, &format!("chat:{p}")) == ch,
        DENIED
    );
    if let Some(expected) = language {
        let profile = setting(db, "profile");
        let current = match string(&profile, "locale") {
            "" => "en",
            lang => lang,
        };
        ensure!(current == expected, DENIED);
    }
    Ok(())
}

fn validated_text(text: String) -> Result<String> {
    ensure!(
        !text.trim().is_empty() && text.encode_utf16().count() <= 32_000 && plain(&text),
        BAD_RESULT
    );
    Ok(text)
}

impl Service {
    fn vision_blocked(&self) -> bool {
        self.closing.load(SeqCst) || self.paused.load(SeqCst) || self.emergency.load(SeqCst)
    }

    pub(crate) fn vision_action(
        self: &std::sync::Arc<Self>,
        method: &str,
        a: &Value,
    ) -> Result<Value> {
        // Setup accepts only a reviewed download selection. It shares no
        // input, execution or approval token with the image-analysis flow.
        if method == "vision.setupQueue" {
            return self.queue_vision_setup(a);
        }
        let p = key(a, "project")?;
        let ch = key(a, "chat")?;
        // Cleanup is intentionally idempotent and available after scope changes.
        if method == "vision.revoke" {
            fields(a, &["session"])?;
            self.vision.revoke(p, ch, key(a, "session")?);
            return Ok(Value::Null);
        }
        ensure!(!self.vision_blocked(), FAILED);
        match method {
            "vision.draft" => self.save_vision_draft(p, ch, a),
            "vision.setupInfo" => {
                fields(a, &[])?;
                self.vision_setup_info(p, ch)
            }
            "vision.inventory" => {
                fields(a, &[])?;
                scope(&*self.conn()?, p, ch, None)?;
                let _installation = self
                    .installation
                    .lane
                    .try_lock()
                    .map_err(|_| anyhow::anyhow!(BUSY))?;
                let engines = [Engine::Qwen, Engine::Omni].map(|engine| {
                    let ready = engine.ready(self, &|| self.vision_blocked()).is_ok();
                    json!({"id":engine.name(),"ready":ready,"edge":EDGE,"pixels":PIXELS})
                });
                scope(&*self.conn()?, p, ch, None)?;
                ensure!(!self.vision_blocked(), FAILED);
                Ok(json!({"engines":engines}))
            }
            "vision.begin" => {
                let approval = Approval::parse(a, false)?;
                let _installation = self
                    .installation
                    .lane
                    .try_lock()
                    .map_err(|_| anyhow::anyhow!(BUSY))?;
                let grant = {
                    let db = self.conn()?;
                    scope(&db, p, ch, Some(&approval.language))?;
                    self.vision
                        .prepare(p, ch, approval, || self.vision_blocked())?
                };
                // Slow checks run outside the DB and workspace locks. The grant
                // is not usable until the very same authorization is published.
                let result = (|| -> Result<Value> {
                    grant
                        .approval
                        .engine
                        .ready(self, &|| grant.cancelled() || self.vision_blocked())?;
                    let db = self.conn()?;
                    scope(&db, p, ch, Some(&grant.approval.language))?;
                    self.vision.publish(&grant, || self.vision_blocked())
                })();
                if result.is_err() {
                    self.vision.revoke(p, ch, &grant.token);
                }
                result
            }
            "vision.analyze" => {
                let token = key(a, "session")?;
                // Consume before decoding, checking the engine or acquiring the
                // compute lane. A mismatched frame can never reuse a permit.
                let grant = self.vision.claim(p, ch, token)?;
                let result = (|| -> Result<Value> {
                    grant.matches_request(a)?;
                    let approved = &grant.approval;
                    let cancelled = || grant.cancelled() || self.vision_blocked();
                    ensure!(!cancelled(), FAILED);
                    scope(&*self.conn()?, p, ch, Some(&approved.language))?;
                    let _installation = self
                        .installation
                        .lane
                        .try_lock()
                        .map_err(|_| anyhow::anyhow!(BUSY))?;
                    let _compute = self
                        .runtime
                        .lane
                        .try_lock()
                        .map_err(|_| anyhow::anyhow!(BUSY))?;
                    let start = Instant::now();
                    ensure!(has_room(HEADROOM + approved.byte_len() as u64)?, FAILED);
                    let rgb = approved.decode(string(a, "rgb"))?;
                    ensure!(!cancelled(), FAILED);
                    let input = Input {
                        width: approved.width,
                        height: approved.height,
                        rgb: rgb.as_slice(),
                        sha256: &approved.digest,
                        language: &approved.language,
                        prompt: string(a, "prompt"),
                        deadline: grant.deadline,
                        cancelled: &cancelled,
                    };
                    let (text, items) = match approved.engine {
                        Engine::Qwen => {
                            let text = crate::qwenvision::analyze(self, input)
                                .map_err(|_| anyhow::anyhow!(FAILED))?;
                            (validated_text(text)?, Vec::new())
                        }
                        Engine::Omni => {
                            omni::analyze(self, input).map_err(|_| anyhow::anyhow!(FAILED))?
                        }
                    };
                    drop(rgb);
                    ensure!(!cancelled(), FAILED);
                    let mut reply = json!({
                        "engine":approved.engine.name(), "sha256":approved.digest,
                        "text":text, "items":items, "elapsed":start.elapsed().as_millis() as u64
                    });
                    let db = self.conn()?;
                    scope(&db, p, ch, Some(&approved.language))?;
                    self.vision
                        .complete_output(&grant, &mut reply, || self.vision_blocked())?;
                    Ok(reply)
                })();
                self.vision.revoke(p, ch, token);
                result
            }
            _ => bail!(DENIED),
        }
    }
}
