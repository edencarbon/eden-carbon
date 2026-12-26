//! Consent-scoped local speech. Only raw mono PCM crosses the native boundary.
//! No audio files, persistent tokens or transcripts are created here.
use crate::{
    Service,
    util::{ensure_project, id, new_id, setting, string},
};
use anyhow::{Context, Result, bail, ensure};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, Ordering::SeqCst},
};
use std::time::{Duration, Instant};

mod engines;
mod sapi;
#[cfg(test)]
mod tests;
mod whisper;

const DENIED: &str = "Autorizza una nuova sessione vocale";
const CANCELLED: &str = "Attività vocale interrotta";
const MISSING: &str = "Motore vocale non disponibile";
const INVALID: &str = "Audio non valido per la dettatura";
const MAX_CAPTURE: usize = 30 * sapi::BYTES_PER_SEC;
const SESSION: Duration = Duration::from_secs(20 * 60);

#[derive(Default)]
pub(crate) struct Workspace {
    session: Mutex<Option<Session>>,
}
struct Session {
    project: String,
    token: String,
    input: bool,
    output: bool,
    end: Instant,
    sequence: u64,
    active: Option<Arc<AtomicBool>>,
}
impl Session {
    fn stop(&mut self) {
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
    let size = samples.len() as u32;
    let mut wav = Vec::with_capacity(samples.len() + 44);
    wav.extend(b"RIFF");
    wav.extend((size + 36).to_le_bytes());
    wav.extend(b"WAVEfmt ");
    wav.extend(16u32.to_le_bytes());
    wav.extend(1u16.to_le_bytes());
    wav.extend(1u16.to_le_bytes());
    wav.extend(16_000u32.to_le_bytes());
    wav.extend(32_000u32.to_le_bytes());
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
    pub(crate) fn revoke_all(&self) {
        self.session.lock().unwrap().take();
    }
    fn begin(&self, p: &str, a: &Value) -> Result<Value> {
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
        };
        *self.session.lock().unwrap() = Some(active);
        Ok(json!({"session":token,"seconds":SESSION.as_secs()}))
    }
    fn stop(&self, p: &str, a: &Value, revoke: bool) -> Result<Value> {
        let mut lock = self.session.lock().unwrap();
        if let Some(s) = lock
            .as_mut()
            .filter(|s| s.project == p && s.token == string(a, "session"))
        {
            if revoke {
                *lock = None
            } else {
                let n = sequence(a)?;
                if n >= s.sequence {
                    s.sequence = n;
                    s.stop()
                }
            }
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
        let cancel = Arc::new(AtomicBool::new(false));
        s.sequence = seq;
        s.active = Some(cancel.clone());
        Ok((cancel, s.end))
    }
}
impl Service {
    pub(crate) fn voice_action(&self, method: &str, a: &Value) -> Result<Value> {
        let p = id(a, "project")?;
        if matches!(method, "voice.stop" | "voice.revoke") {
            return self.voice.stop(p, a, method == "voice.revoke");
        }
        current(self, p)?;
        ensure!(
            method == "voice.inventory" || !self.paused.load(SeqCst),
            DENIED
        );
        match method {
            "voice.inventory" => {
                let engines: Vec<Value> = engines::list()
                    .iter()
                    .map(engines::Engine::public)
                    .collect();
                return Ok(json!({"engines":engines,"whisper":whisper::available(self)}));
            }
            "voice.begin" => return self.voice.begin(p, a),
            "voice.synthesize" | "voice.recognize" => {}
            _ => bail!("Operazione non disponibile"),
        }
        let now = Instant::now();
        let listen = method == "voice.recognize";
        let (cancel, end) = self.voice.start(p, a, listen)?;
        let task = Task {
            app: self,
            cancel,
            project: p,
            end,
        };
        let check = || task.check();
        let output = if listen {
            let mut samples = pcm(a)?;
            let duration = samples.len() * 1000 / sapi::BYTES_PER_SEC;
            let value = if string(a, "engine") == "whisper" {
                let lang = transcript(string(a, "language"))?;
                whisper::decode(&task, &wave(&samples), lang)
            } else {
                let engine = matching(a, "dictation")?;
                // Additional silence lets SAPI end the last utterance before EOF.
                samples.resize(samples.len() + sapi::BYTES_PER_SEC, 0);
                sapi::with_com(|| sapi::recognize(&engine, &samples, &check))
                    .context("Dettatura locale non disponibile per questa lingua")
            };
            samples.fill(0);
            task.scope()?;
            let text = value?;
            ensure!(
                !text.trim().is_empty() && text.len() <= 16_384,
                "Non ho riconosciuto una frase"
            );
            json!({"text":text.trim(),"duration":duration,"elapsed":now.elapsed().as_millis()})
        } else {
            let (text, rate) = input(a)?;
            let engine = matching(a, "voice")?;
            let result = sapi::with_com(|| sapi::synthesize(&engine, text, rate, &check));
            task.scope()?;
            let mut pcm = result.context("Lettura non disponibile con questa voce")?;
            let wav = wave(&pcm);
            let duration = pcm.len() * 1000 / sapi::BYTES_PER_SEC;
            pcm.fill(0);
            json!({"wav":STANDARD.encode(wav),"duration":duration,"elapsed":now.elapsed().as_millis()})
        };
        task.check()?;
        Ok(output)
    }
}
