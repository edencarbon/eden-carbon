//! Consent-scoped local speech. Only raw mono PCM crosses the native boundary.
//! Speech itself writes no audio or tokens. A consented call can submit
//! a recognized turn to this profile's ordinary local chat history.
use crate::{
    Service,
    util::{ensure_project, id, new_id, setting, string},
};
use anyhow::{Context, Result, bail, ensure};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, AtomicU64, Ordering::SeqCst},
};
use std::time::{Duration, Instant};

mod call;
mod engines;
mod gate;
mod kokoro;
mod sapi;
#[cfg(test)]
mod tests;
mod whisper;
mod worker;

pub(crate) use call::TurnDeadline;

pub(crate) fn whisper_repair_hint(root: &std::path::Path) -> Option<&'static str> {
    whisper::repair_hint(root)
}

#[cfg(test)]
pub(crate) use call::isolated_voice_fixture;

const DENIED: &str = "Autorizza una nuova sessione vocale";
const CANCELLED: &str = "Attività vocale interrotta";
const MISSING: &str = "Motore vocale non disponibile";
const INVALID: &str = "Audio non valido per la dettatura";
const MAX_CAPTURE: usize = 30 * sapi::BYTES_PER_SEC;
const SESSION: Duration = Duration::from_secs(20 * 60);

#[derive(Default)]
pub(crate) struct Workspace {
    session: Mutex<Option<Session>>,
    queue_clock: call::QueueClock,
    workers: gate::Gate,
    epoch: AtomicU64,
}
struct Session {
    project: String,
    token: String,
    input: bool,
    output: bool,
    end: Instant,
    sequence: u64,
    active: Option<Arc<AtomicBool>>,
    call: Option<call::Permission>,
}
impl Session {
    fn stop(&mut self) {
        if let Some(call) = &mut self.call {
            call.cancel();
        }
        if let Some(flag) = self.active.take() {
            flag.store(true, SeqCst)
        }
    }
}
impl Drop for Session {
    fn drop(&mut self) {
        self.stop()
    }
}
struct Task<'a> {
    app: &'a Service,
    cancel: Arc<AtomicBool>,
    project: &'a str,
    end: Instant,
}
impl Drop for Task<'_> {
    fn drop(&mut self) {
        let mut lock = self.app.voice.session.lock().unwrap();
        if let Some(v) = lock.as_mut().filter(|v| {
            v.active
                .as_ref()
                .is_some_and(|job| Arc::ptr_eq(&self.cancel, job))
        }) {
            v.active = None
        }
    }
}
impl Task<'_> {
    fn check(&self) -> Result<()> {
        ensure!(
            !self.cancel.load(SeqCst)
                && !self.app.closing.load(SeqCst)
                && !self.app.emergency.load(SeqCst)
                && !self.app.paused.load(SeqCst)
                && Instant::now() < self.end,
            CANCELLED
        );
        Ok(())
    }
    fn scope(&self) -> Result<()> {
        self.check()?;
        current(self.app, self.project)
    }
}
fn current(app: &Service, p: &str) -> Result<()> {
    let c = app.conn()?;
    ensure_project(&c, p)?;
    ensure!(
        setting(&c, "project") == p && !app.closing.load(SeqCst) && !app.emergency.load(SeqCst),
        DENIED
    );
    Ok(())
}
fn sequence(a: &Value) -> Result<u64> {
    a["sequence"]
        .as_u64()
        .filter(|v| (1..=1_000_000).contains(v))
        .context(DENIED)
}
fn pcm(a: &Value) -> Result<Vec<u8>> {
    let encoded = string(a, "pcm");
    ensure!((1..=MAX_CAPTURE * 4 / 3).contains(&encoded.len()), INVALID);
    let bytes = STANDARD.decode(encoded).context(INVALID)?;
    ensure!(
        (3200..=MAX_CAPTURE).contains(&bytes.len()) && bytes.len().is_multiple_of(2),
        INVALID
    );
    ensure!(
        bytes
            .chunks_exact(2)
            .any(|p| i16::from_le_bytes([p[0], p[1]]).unsigned_abs() > 70),
        "Non ho rilevato la voce"
    );
    Ok(bytes)
}
fn input(a: &Value) -> Result<(&str, i32)> {
    let text = string(a, "text").trim();
    ensure!(
        !text.is_empty() && text.chars().count() <= 380 && !text.contains('\0'),
        "Scegli un testo più breve per la lettura"
    );
    let rate = a["rate"]
        .as_i64()
        .filter(|v| (-4..=4).contains(v))
        .context("Velocità vocale non valida")?;
    Ok((text, rate as i32))
}
fn wave(samples: &[u8]) -> Vec<u8> {
    wave_at(samples, 16_000)
}
fn wave_at(samples: &[u8], hz: u32) -> Vec<u8> {
    let size = samples.len() as u32;
    let mut wav = Vec::with_capacity(samples.len() + 44);
    wav.extend(b"RIFF");
    wav.extend((size + 36).to_le_bytes());
    wav.extend(b"WAVEfmt ");
    wav.extend(16u32.to_le_bytes());
    wav.extend(1u16.to_le_bytes());
    wav.extend(1u16.to_le_bytes());
    wav.extend(hz.to_le_bytes());
    wav.extend((hz * 2).to_le_bytes());
    wav.extend(2u16.to_le_bytes());
    wav.extend(16u16.to_le_bytes());
    wav.extend(b"data");
    wav.extend(size.to_le_bytes());
    wav.extend(samples);
    wav
}
fn matching(a: &Value, mode: &str) -> Result<engines::Engine> {
    let requested = string(a, "engine");
    engines::list()
        .into_iter()
        .find(|e| e.mode == mode && e.id == requested)
        .context(MISSING)
}
fn transcript(language: &str) -> Result<&str> {
    ensure!(
        matches!(language, "it" | "en" | "es" | "de" | "fr"),
        "Scegli una lingua per la dettatura"
    );
    Ok(language)
}
impl Workspace {
    pub(crate) fn ticket(&self) -> u64 {
        self.epoch.load(SeqCst)
    }

    pub(crate) fn ipc_ticket(
        &self,
        method: &str,
        args: &Value,
        focused: impl FnOnce() -> bool,
    ) -> Result<Option<u64>, String> {
        // Sample before checking native focus and scheduling work. Stop and
        // revoke must still work when the window is in the background.
        let ticket = (method == "voice.begin").then(|| self.ticket());
        if (ticket.is_some() || method == "voice.call.send") && !focused() {
            let is_call = method == "voice.call.send"
                || args.get("call").is_some()
                || args.get("autoSend").is_some();
            let message = if is_call {
                "Per usare la chiamata torna alla finestra principale"
            } else {
                DENIED
            };
            return Err(message.into());
        }
        Ok(ticket)
    }

    pub(crate) fn revoke_all(&self) {
        let mut current = self.session.lock().unwrap();
        self.epoch.fetch_add(1, SeqCst);
        current.take();
    }
    fn begin(&self, p: &str, a: &Value, ticket: u64) -> Result<Value> {
        ensure!(
            a.get("call").is_none() && a.get("autoSend").is_none(),
            DENIED
        );
        self.issue(p, a, None, ticket)
    }
    fn issue(
        &self,
        p: &str,
        a: &Value,
        call: Option<call::Permission>,
        ticket: u64,
    ) -> Result<Value> {
        let input = a["input"] == true;
        let output = a["output"] == true;
        ensure!(a["consent"] == true && (input || output), DENIED);
        let token = new_id();
        let active = Session {
            project: p.into(),
            token: token.clone(),
            input,
            output,
            end: Instant::now() + SESSION,
            sequence: 0,
            active: None,
            call,
        };
        let mut current = self.session.lock().unwrap();
        // A blur or a newer session can invalidate even a pending read-only
        // request. Compare and publish under the same lock as revocation.
        ensure!(ticket == self.ticket(), DENIED);
        self.epoch.fetch_add(1, SeqCst);
        *current = Some(active);
        Ok(json!({"session":token,"seconds":SESSION.as_secs()}))
    }
    fn stop(&self, p: &str, a: &Value, revoke: bool) -> Result<Value> {
        let mut lock = self.session.lock().unwrap();
        let mut stopping = None;
        if let Some(s) = lock
            .as_mut()
            .filter(|s| s.project == p && s.token == string(a, "session"))
        {
            if revoke {
                stopping = s.active.clone();
                *lock = None
            } else {
                let n = sequence(a)?;
                if n >= s.sequence {
                    s.sequence = n;
                    stopping = s.active.clone();
                    s.stop()
                }
            }
        }
        drop(lock);
        if let Some(flag) = stopping {
            self.workers.released(&flag)?;
        }
        Ok(Value::Null)
    }
    fn start(&self, p: &str, a: &Value, listen: bool) -> Result<(Arc<AtomicBool>, Instant)> {
        let seq = sequence(a)?;
        let mut lock = self.session.lock().unwrap();
        let s = lock
            .as_mut()
            .filter(|s| s.token == string(a, "session") && s.project == p && s.end > Instant::now())
            .context(DENIED)?;
        ensure!(
            a["consent"] == true && seq > s.sequence && if listen { s.input } else { s.output },
            DENIED
        );
        ensure!(s.active.is_none(), "Un’attività vocale è già in corso");
        if let Some(call) = &mut s.call {
            call.start(a)?;
        }
        let cancel = Arc::new(AtomicBool::new(false));
        s.sequence = seq;
        s.active = Some(cancel.clone());
        Ok((cancel, s.end))
    }
}
impl Service {
    pub(crate) fn voice_action(&self, method: &str, a: &Value) -> Result<Value> {
        self.voice_action_at(method, a, self.voice.ticket())
    }

    pub(crate) fn voice_action_at(&self, method: &str, a: &Value, ticket: u64) -> Result<Value> {
        let p = id(a, "project")?;
        if matches!(method, "voice.stop" | "voice.revoke") {
            return self.with_voice_cleanup(|| self.voice.stop(p, a, method == "voice.revoke"));
        }
        current(self, p)?;
        ensure!(
            method == "voice.inventory" || !self.paused.load(SeqCst),
            DENIED
        );
        match method {
            "voice.inventory" => {
                let mut engines: Vec<Value> = engines::list()
                    .iter()
                    .map(engines::Engine::public)
                    .collect();
                whisper::add_turbo(self, &mut engines);
                kokoro::add(self, &mut engines);
                let mut result = json!({"engines":engines,"whisper":whisper::available(self)});
                if let Some(kind) = whisper::repair_hint(&self.root) {
                    result["whisperRepair"] = json!(kind);
                }
                return Ok(result);
            }
            "voice.begin" if a.get("call").is_some() || a.get("autoSend").is_some() => {
                return self.begin_call(p, a, ticket);
            }
            "voice.begin" => return self.with_voice_cleanup(|| self.voice.begin(p, a, ticket)),
            "voice.call.send" => return self.send_voice_turn(a),
            "voice.synthesize" | "voice.recognize" => {}
            _ => bail!("Operazione non disponibile"),
        }
        let now = Instant::now();
        let listen = method == "voice.recognize";
        let (cancel, end) = self.voice.start(p, a, listen)?;
        let mut task = Task {
            app: self,
            cancel,
            project: p,
            end,
        };
        let _worker = self.voice.workers.acquire(&task.cancel)?;
        self.check_call_scope(a, &task)?;
        let output = if listen {
            let lang = string(a, "language");
            let decoder = whisper::decoder(string(a, "engine"), lang)?;
            let mut samples = zeroize::Zeroizing::new(pcm(a)?);
            let duration = samples.len() * 1000 / sapi::BYTES_PER_SEC;
            let value = if let Some(selected) = decoder {
                task.end = task.end.min(now + selected.timeout());
                let wav = zeroize::Zeroizing::new(wave(&samples));
                whisper::decode(&task, &wav, lang, selected)
            } else {
                let engine = matching(a, "dictation")?;
                // Additional silence lets SAPI end the last utterance before EOF.
                let padded = samples.len() + sapi::BYTES_PER_SEC;
                samples.resize(padded, 0);
                sapi::with_com(|| sapi::recognize(&engine, &samples, &|| task.check()))
                    .context("Dettatura locale non disponibile per questa lingua")
            };
            samples.fill(0);
            task.scope()?;
            let text = zeroize::Zeroizing::new(value?);
            ensure!(
                !text.trim().is_empty() && text.len() <= 16_384,
                "Non ho riconosciuto una frase"
            );
            self.voice.remember(a, &task, text.trim())?;
            json!({"text":text.trim(),"duration":duration,"elapsed":now.elapsed().as_millis()})
        } else {
            let (text, rate) = input(a)?;
            let requested = string(a, "engine");
            let (pcm, hz) = if requested.starts_with("kokoro:") {
                task.end = task.end.min(now + kokoro::TIMEOUT);
                (
                    kokoro::synthesize(&task, requested, text, rate)?,
                    kokoro::HZ,
                )
            } else {
                let engine = matching(a, "voice")?;
                let result =
                    sapi::with_com(|| sapi::synthesize(&engine, text, rate, &|| task.check()));
                task.scope()?;
                (
                    zeroize::Zeroizing::new(
                        result.context("Lettura non disponibile con questa voce")?,
                    ),
                    16_000,
                )
            };
            let wav = zeroize::Zeroizing::new(wave_at(&pcm, hz));
            let duration = pcm.len() * 1000 / (2 * hz as usize);
            json!({"wav":STANDARD.encode(wav.as_slice()),"duration":duration,"elapsed":now.elapsed().as_millis()})
        };
        task.check()?;
        Ok(output)
    }
}
