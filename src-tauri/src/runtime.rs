//! Single-tenant local inference. Rust owns the only child process and authenticates
//! every inference request on loopback. A Windows Job Object also covers abrupt exit.
pub(crate) mod memory;
mod release;
mod startup;
mod voice;

use crate::{Service, devices, jobs::stream::Thinking, util::*};
use anyhow::{Context, Result, bail, ensure};
use reqwest::blocking::Client;
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader},
    os::windows::{
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
        process::CommandExt,
    },
    path::{Path, PathBuf},
    process::{Child, Stdio},
    sync::{
        Mutex, MutexGuard,
        atomic::{AtomicU8, Ordering::Acquire},
    },
    time::{Duration, Instant},
};
use windows_sys::Win32::System::{JobObjects::*, Threading::WaitForSingleObject};

pub(crate) fn child_group(child: &Child) -> Result<OwnedHandle> {
    // SAFETY: the unnamed job is created here, the child handle is borrowed
    // while Child is alive, and OwnedHandle closes the job exactly once.
    unsafe {
        let raw = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        ensure!(!raw.is_null(), "Impossibile creare il gruppo di processi");
        let owned = OwnedHandle::from_raw_handle(raw);
        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        ensure!(
            SetInformationJobObject(
                raw,
                JobObjectExtendedLimitInformation,
                (&info as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                std::mem::size_of_val(&info) as u32
            ) != 0
                && AssignProcessToJobObject(raw, child.as_raw_handle()) != 0,
            "Protezione del processo di inferenza non disponibile"
        );
        Ok(owned)
    }
}
pub fn verify_engine(dir: &Path) -> Result<()> {
    verify_engine_while(dir, &|| true)
}

fn verify_engine_while(dir: &Path, running: &dyn Fn() -> bool) -> Result<()> {
    let manifest: Value = serde_json::from_str(include_str!("../engine.lock.json"))?;
    let list = manifest["files"].as_object().context("Manifest assente")?;
    for (name, expected) in list {
        ensure!(running(), "Verifica interrotta");
        let file = dir.join(name);
        checked_file(&file)?;
        ensure!(
            file_hash_while(&file, running)? == *expected,
            "Integrità del motore non valida. Ripara EDEN Carbon dall’installer"
        );
    }
    for entry in std::fs::read_dir(dir)? {
        ensure!(running(), "Verifica interrotta");
        let name = entry?.file_name().to_string_lossy().to_string();
        ensure!(
            !name.to_lowercase().ends_with(".dll") || list.contains_key(&name),
            "Libreria non riconosciuta nella cartella del motore"
        );
    }
    ensure!(running(), "Verifica interrotta");
    Ok(())
}

#[test]
fn engine_hash_cancellation_aborts_a_read_without_skipping_integrity_on_retry() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let manifest: Value = serde_json::from_str(include_str!("../engine.lock.json"))?;
    let first = manifest["files"]
        .as_object()
        .and_then(|files| files.keys().next())
        .context("empty fixture manifest")?;
    std::fs::write(dir.path().join(first), b"synthetic mismatched bytes")?;
    // One check before opening, one before reading and a stop before EOF.
    // A non-interruptible hash would instead reach the mismatch below.
    let polls = std::cell::Cell::new(0);
    let cancelled = verify_engine_while(dir.path(), &|| {
        polls.set(polls.get() + 1);
        polls.get() < 3
    });
    assert_eq!(cancelled.unwrap_err().to_string(), "Verifica interrotta");
    assert!(
        verify_engine(dir.path())
            .unwrap_err()
            .to_string()
            .starts_with("Integrità del motore non valida")
    );
    Ok(())
}
#[derive(Clone)]
struct Endpoint {
    backend: String,
    url: String,
    key: String,
    client: Client,
}

const REQUEST_LIMIT: Duration = Duration::from_secs(1200);
type VoiceRequest<'a> = Option<&'a crate::voice::TurnDeadline>;

fn generation_lane(lane: &Mutex<()>, voice_call: bool) -> Result<MutexGuard<'_, ()>> {
    // A voice timer may interrupt only its own server. Waiting for someone
    // else's lane would pin the job worker even after consent was revoked.
    if voice_call {
        return lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Motore occupato"));
    }
    Ok(lane.lock().unwrap())
}

#[test]
fn voice_generation_fails_while_another_job_keeps_the_lane() -> Result<()> {
    let lane = Mutex::new(());
    let other = generation_lane(&lane, false)?;
    let error = std::thread::scope(|scope| {
        let (send, receive) = std::sync::mpsc::sync_channel(1);
        let held = &lane;
        scope.spawn(move || {
            let error = generation_lane(held, true).err().map(|e| e.to_string());
            let _ = send.send(error);
        });
        // Even a regression to a blocking lock cannot hang the test suite.
        let result = receive.recv_timeout(Duration::from_secs(3));
        drop(other);
        result
    })?;
    assert_eq!(error.as_deref(), Some("Motore occupato"));
    drop(generation_lane(&lane, true)?);
    drop(generation_lane(&lane, false)?);
    Ok(())
}

fn call_timeout(end: Option<Instant>, now: Instant) -> Result<Option<Duration>> {
    let Some(end) = end else { return Ok(None) };
    let left = end.saturating_duration_since(now);
    ensure!(!left.is_zero(), "Sessione vocale scaduta");
    Ok(Some(left.min(REQUEST_LIMIT)))
}

#[test]
fn voice_http_timeout_spends_one_budget_and_leaves_other_jobs_alone() -> Result<()> {
    let now = Instant::now();
    let end = now + Duration::from_secs(3);
    let later = now + Duration::from_millis(2900);
    assert_eq!(call_timeout(None, now)?, None);
    assert_eq!(call_timeout(Some(end), now)?, Some(Duration::from_secs(3)));
    assert_eq!(
        call_timeout(Some(end), later)?,
        Some(Duration::from_millis(100))
    );
    assert!(call_timeout(Some(end), end).is_err());
    assert!(call_timeout(Some(now), end).is_err());
    assert_eq!(
        call_timeout(Some(end + REQUEST_LIMIT), now)?,
        Some(REQUEST_LIMIT)
    );
    Ok(())
}

impl Endpoint {
    fn post(
        &self,
        path: &str,
        data: &Value,
        call: VoiceRequest<'_>,
        admit: impl FnOnce() -> Result<()>,
    ) -> Result<reqwest::blocking::Response> {
        let mut request = self
            .client
            .post(format!("{}{path}", self.url))
            .bearer_auth(&self.key)
            .json(data);
        // Keep all bytes local until serialization and admission are complete.
        // Preparatory requests spend only the remaining time to start. An
        // admitted completion can read until the original session ends.
        admit()?;
        let end = call
            .map(|turn| match path {
                "/apply-template" | "/tokenize" => turn.before_preparation(),
                "/v1/chat/completions" => turn.before_send(),
                _ => bail!("Chiamata interrotta"),
            })
            .transpose()?;
        if let Some(timeout) = call_timeout(end, Instant::now())? {
            request = request.timeout(timeout);
        }
        if let Some(turn) = call {
            ensure!(turn.flag.load(Acquire) == 0, "Chiamata interrotta");
        }
        let r = request
            .send()
            .map_err(|_| anyhow::anyhow!("Motore locale disconnesso o tempo scaduto"))?;
        match r.status().as_u16() {
            200 => Ok(r),
            400 | 413 => {
                bail!("Il modello ha rifiutato il testo. Riduci il contesto o gli allegati")
            }
            401 | 403 => bail!("Sessione locale scaduta. Riavvia il motore"),
            503 => bail!("Il motore non è ancora pronto"),
            _ => bail!("Errore del motore locale ({})", r.status().as_u16()),
        }
    }
    fn count(&self, msgs: &[Value], call: VoiceRequest<'_>) -> Result<u64> {
        let tm: Value = self
            .post(
                "/apply-template",
                &json!({"messages":msgs}),
                call,
                || Ok(()),
            )?
            .json()?;
        ensure!(
            tm["prompt"].is_string(),
            "Il modello non ha un template chat valido"
        );
        let tok: Value = self
            .post(
                "/tokenize",
                &json!({"content":tm["prompt"],"add_special":true,"parse_special":true}),
                call,
                || Ok(()),
            )?
            .json()?;
        Ok(tok["tokens"]
            .as_array()
            .context("Tokenizer non disponibile")?
            .len() as u64)
    }
}
struct Resident {
    child: Child,
    group: Option<OwnedHandle>,
    endpoint: Endpoint,
    model: String,
    generation: String,
    context: u64,
    threads: usize,
    touched: Instant,
}
fn stop_child(child: &mut Child) {
    if child.try_wait().is_ok_and(|status| status.is_some()) {
        return;
    }
    let _ = child.kill();
    // SAFETY: this Child owns the same process handle throughout the bounded
    // wait. A failed termination must never hold a job or timer indefinitely.
    unsafe {
        WaitForSingleObject(child.as_raw_handle(), 2000);
    }
}

impl Drop for Resident {
    fn drop(&mut self) {
        // Close our KILL_ON_JOB_CLOSE handle before waiting for this child.
        drop(self.group.take());
        stop_child(&mut self.child);
    }
}
#[derive(Default)]
pub struct Runtime {
    pub lane: Mutex<()>,
    pub(crate) choices: crate::connectors::device::Choices,
    child: Mutex<Option<Resident>>,
    voice_io: voice::VoiceIo,
}
impl Runtime {
    // Called only while owning the inference lane. Stop our own server if
    // the host reserve disappears during a load or an active response.
    fn guard_host(&self) -> Result<()> {
        memory::admit_reuse().inspect_err(|_| self.unload())
    }

    pub fn unload(&self) {
        let dead = self.child.lock().unwrap().take();
        drop(dead);
    }
    pub fn status(&self) -> Value {
        let mut guard = self.child.lock().unwrap();
        if let Some(r) = guard.as_mut() {
            if r.child.try_wait().ok().flatten().is_some() {
                *guard = None;
            } else {
                return json!({
                    "backend":r.endpoint.backend, "model":r.model, "generation":r.generation,
                    "context":r.context, "threads":r.threads, "pid":r.child.id(),
                    "idle":r.touched.elapsed().as_secs()
                });
            }
        }
        Value::Null
    }
    pub fn idle(&self) {
        if let Ok(_lock) = self.lane.try_lock() {
            let mut slot = self.child.lock().unwrap();
            if slot
                .as_ref()
                .is_some_and(|r| r.touched.elapsed() > Duration::from_secs(900))
            {
                *slot = None;
            }
        }
    }
    pub fn is_loaded(&self, mid: &str) -> bool {
        self.child
            .lock()
            .unwrap()
            .as_ref()
            .is_some_and(|r| r.model == mid)
    }
    fn launch(
        &self,
        service: &Service,
        options: &Value,
        path: &Path,
        mid: &str,
        context: u64,
        threads: usize,
        active: &dyn Fn() -> bool,
    ) -> Result<Endpoint> {
        // A manual load has no job flag of its own. Respect global stop and
        // shutdown during library verification as well as model hashing.
        let running =
            &|| active() && !service.emergency.load(Acquire) && !service.closing.load(Acquire);
        ensure!(running(), "Caricamento interrotto");
        let dir = &service.engine_dir;
        ensure!(
            !service.managed.busy(),
            "Ferma Basalt prima di caricare un altro modello"
        );
        let selected = service.resolved_backend(options);
        if let Some(live) = self.child.lock().unwrap().as_mut() {
            if live.model == mid
                && live.endpoint.backend == selected
                && live.context == context
                && live.threads == threads
                && live.child.try_wait()?.is_none()
            {
                memory::admit_reuse()?;
                ensure!(running(), "Caricamento interrotto");
                live.touched = Instant::now();
                return Ok(live.endpoint.clone());
            }
        }
        verify_engine_while(dir, running)?;
        let device = service.backend(options, running)?;
        ensure!(running(), "Caricamento interrotto");
        // Re-resolve after taking the runtime lane and keep the handles
        // pinned until the child has actually opened the model.
        let target = service.registered_model(mid)?;
        ensure!(
            target.path() == path,
            "Verifica la posizione del modello in Archiviazione."
        );
        checked_file(path)?;
        ensure!(
            file_hash_while(path, running)? == mid,
            "La copia del modello è cambiata. Verifica il file nel Model Hub"
        );
        ensure!(running(), "Caricamento interrotto");
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0))?;
        let port = listener.local_addr()?.port();
        let endpoint = Endpoint {
            backend: device.id.clone(),
            url: format!("http://127.0.0.1:{port}"),
            key: format!("{}{}", new_id(), new_id()),
            client: Client::builder()
                .no_proxy()
                .redirect(reqwest::redirect::Policy::none())
                .connect_timeout(Duration::from_millis(800))
                .timeout(REQUEST_LIMIT)
                .build()?,
        };
        let mut c = devices::local_command(dir);
        device.configure(&mut c)?;
        device.args(&mut c);
        c.env("LLAMA_API_KEY", &endpoint.key)
            .creation_flags(0x08000000)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        c.arg("-m").arg(path).args([
            "--host",
            "127.0.0.1",
            "--port",
            &port.to_string(),
            "--offline",
            "--no-webui",
            "--no-agent",
            "--no-slots",
            "--no-ui-mcp-proxy",
            "--no-mmproj",
            "--alias",
            "eden",
            "--parallel",
            "1",
            "--ctx-size",
            &context.to_string(),
            "--threads",
            &threads.to_string(),
            "--threads-batch",
            &threads.to_string(),
            "--cache-ram",
            "0",
            "--no-warmup",
            "--cors-origins",
            "localhost",
            "--log-disable",
        ]);
        // Both callers hold runtime.lane. A queued job may have waited since
        // check_model, and a context/backend/thread change restarts the server
        // even for the same digest. Reject before disturbing the resident.
        memory::admit_load(target.path().metadata()?.len(), context)?;
        ensure!(running(), "Caricamento interrotto");
        self.unload();
        ensure!(running(), "Caricamento interrotto");
        drop(listener);
        let mut child = c.spawn().context(
            "Avvio di llama.cpp fallito. Controlla Componenti e il runtime Visual C++ x64",
        )?;
        let group = match child_group(&child) {
            Ok(g) => g,
            Err(e) => {
                stop_child(&mut child);
                return Err(e);
            }
        };
        let generation = new_id();
        *self.child.lock().unwrap() = Some(Resident {
            child,
            group: Some(group),
            endpoint: endpoint.clone(),
            model: mid.into(),
            generation: generation.clone(),
            context,
            threads,
            touched: Instant::now(),
        });
        // A failed probe must not turn a half-started server into a cache hit.
        // The inference lane is still held throughout validation and cleanup.
        startup::finish(
            &self.child,
            |r| r.generation == generation,
            || self.wait_until_ready(&endpoint, &generation, running),
        )?;
        Ok(endpoint)
    }
}
pub struct Inference<'a> {
    pub settings: &'a Value,
    pub messages: Vec<Value>,
    pub flag: &'a AtomicU8,
    pub previous: u64,
    pub model_path: PathBuf,
}
pub struct Generation {
    pub text: String,
    pub metrics: Value,
}

// Keep terminal evidence separate from the provider parser. An ordinary
// usage trailer may repeat "stop", but cannot erase a previous refusal,
// truncation or contradictory terminal event. Retain the text and all usage.
#[derive(Default)]
pub(crate) struct TurnEnd {
    terminal: bool,
    blocked: bool,
}

impl TurnEnd {
    pub(crate) fn observe(&mut self, choice: &Value, finish: &str, text: bool, refusal: bool) {
        self.blocked |= refusal
            || !choice["delta"]["refusal"].is_null()
            || !choice["message"]["refusal"].is_null()
            || (!choice["finish_reason"].is_null() && choice["finish_reason"] != "stop")
            || (self.terminal && text)
            || (!finish.is_empty() && finish != "stop");
        self.terminal |= !finish.is_empty();
    }

    pub(crate) fn finish<'a>(&self, reason: &'a str) -> &'a str {
        if self.blocked && reason == "stop" {
            "other"
        } else {
            reason
        }
    }
}

// Try the optional instructions with the entire conversation first. A failed
// or oversized candidate cannot consume a turn of history. Only the original
// prompt may trigger the normal pruning policy. The final flag controls which
// replies can become proposals, independently of the initial request.
fn select_prompt(
    messages: &mut Vec<Value>,
    optional_system: Option<String>,
    context: u64,
    limit: u64,
    remaining: u64,
    guard: impl Fn() -> Result<()>,
    mut count: impl FnMut(&[Value]) -> Result<u64>,
) -> Result<(u64, usize, bool)> {
    let fits = |n: u64| n.saturating_add(limit).saturating_add(8) <= context;
    let affordable = |n: u64| n.saturating_add(limit) <= remaining;
    if let Some(system) = optional_system
        && messages.first().is_some_and(|m| m["role"] == "system")
    {
        guard()?;
        let original = std::mem::replace(&mut messages[0]["content"], Value::String(system));
        if let Ok(n) = count(messages)
            && fits(n)
            && affordable(n)
        {
            return Ok((n, 0, true));
        }
        messages[0]["content"] = original;
    }
    guard()?;
    let mut n = count(messages)?;
    let mut skipped = 0usize;
    if !fits(n) {
        // The full transcript can span many more turns than the current
        // model. Find the longest fitting suffix without a pair of local
        // template/tokenizer requests for every single omitted exchange.
        // Each candidate retains the same system and final user message.
        let mut low = 1usize;
        let mut high = messages.len().saturating_sub(2) / 2;
        while low <= high {
            guard()?;
            let mid = low + (high - low) / 2;
            let offset = mid * 2;
            messages.swap(0, offset);
            let candidate = count(&messages[offset..]);
            messages.swap(0, offset);
            let size = candidate?;
            if fits(size) {
                skipped = offset;
                n = size;
                high = mid - 1;
            } else {
                low = mid + 1;
            }
        }
        ensure!(
            skipped != 0,
            "Contesto insufficiente. Riduci allegati o risposta massima, oppure aumenta la finestra"
        );
    }
    ensure!(
        affordable(n),
        "Budget insufficiente. Aumenta il budget o riduci la risposta massima"
    );
    if skipped > 0 {
        messages.drain(1..=skipped);
    }
    Ok((n, skipped, false))
}

#[test]
fn long_local_conversations_preserve_the_longest_fitting_complete_suffix() -> Result<()> {
    let mut rows = vec![json!({"role":"system","content":"task"})];
    for i in 0..180 {
        rows.push(json!({"role":"user","content":format!("q{i}")}));
        rows.push(json!({"role":"assistant","content":format!("a{i}")}));
    }
    rows.push(json!({"role":"user","content":"current"}));
    let full = rows.clone();
    let mut queries = 0;
    let outcome = select_prompt(
        &mut rows,
        None,
        1024,
        216,
        1024,
        || Ok(()),
        |candidate| {
            queries += 1;
            assert_eq!(candidate[0], full[0]);
            assert_eq!(candidate[1..], full[full.len() + 1 - candidate.len()..]);
            Ok(candidate.len() as u64 * 10)
        },
    )?;
    assert_eq!(outcome, (800, 282, false));
    assert!(queries <= 10);
    assert_eq!(rows[1]["content"], "q141");
    assert_eq!(rows[rows.len() - 2]["content"], "a179");
    assert_eq!(rows.last().unwrap()["content"], "current");

    // On cancellation or tokenizer errors no intermediate window survives.
    let mut cancelled = full.clone();
    let stopped = select_prompt(
        &mut cancelled,
        None,
        1024,
        216,
        1024,
        || Ok(()),
        |candidate| {
            ensure!(candidate.len() == full.len(), "stopped");
            Ok(1200)
        },
    );
    assert_eq!(stopped.unwrap_err().to_string(), "stopped");
    assert_eq!(cancelled, full);
    Ok(())
}

#[test]
fn local_guide_never_displaces_history_or_breaks_a_valid_request() -> Result<()> {
    let turns = vec![
        json!({"role":"system","content":"original"}),
        json!({"role":"user","content":"first"}),
        json!({"role":"assistant","content":"answer"}),
        json!({"role":"user","content":"next"}),
    ];
    // Synthetic exact template sizes. Reserve 512 output tokens plus the
    // eight-token context margin, which is not part of the chat budget.
    for (context, remaining, guided) in [
        (1220, 1212, true),
        (1219, 1212, false),
        (1220, 1211, false),
        (1024, 912, false),
    ] {
        let mut rows = turns.clone();
        let mut counts = 0;
        let selected = select_prompt(
            &mut rows,
            Some("guide".into()),
            context,
            512,
            remaining,
            || Ok(()),
            |rows| {
                counts += 1;
                Ok(if rows[0]["content"] == "guide" {
                    700
                } else {
                    400
                })
            },
        )?;
        assert_eq!(selected, (if guided { 700 } else { 400 }, 0, guided));
        assert_eq!(counts, if guided { 1 } else { 2 });
        assert_eq!(&rows[1..], &turns[1..]);
        assert_eq!(
            rows[0]["content"],
            if guided { "guide" } else { "original" }
        );
    }
    let mut rows = turns.clone();
    let selected = select_prompt(
        &mut rows,
        Some("guide".into()),
        1024,
        512,
        1024,
        || Ok(()),
        |rows| {
            ensure!(
                rows[0]["content"] == "original",
                "synthetic template refusal"
            );
            Ok(if rows.len() == 4 { 600 } else { 320 })
        },
    )?;
    assert_eq!(selected, (320, 2, false));
    assert_eq!(rows, vec![turns[0].clone(), turns[3].clone()]);
    // Never prune history to avoid a budget error, and never retry a guard.
    let mut rows = turns.clone();
    let rejected = select_prompt(
        &mut rows,
        Some("guide".into()),
        1024,
        512,
        911,
        || Ok(()),
        |_| Ok(400),
    );
    assert!(rejected.is_err());
    assert_eq!(rows, turns);
    let cancelled = select_prompt(
        &mut rows,
        Some("guide".into()),
        1024,
        512,
        1024,
        || bail!("cancelled"),
        |_| panic!("count after cancellation"),
    );
    assert_eq!(cancelled.unwrap_err().to_string(), "cancelled");
    assert_eq!(rows, turns);
    Ok(())
}

fn available_threads() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1)
}
fn thread_budget(mode: &str, n: usize) -> usize {
    let n = n.max(1);
    match mode {
        "eco" => (n / 4).max(1),
        "fast" => n,
        _ => (n / 2).max(1),
    }
}
pub fn thread_profiles() -> Value {
    let n = available_threads();
    json!({"available":n,"eco":thread_budget("eco",n),"balanced":thread_budget("balanced",n),"fast":thread_budget("fast",n)})
}
#[test]
fn profiles_scale_to_the_processor() {
    for n in [1, 2, 3, 7, 8, 16, 24, 32, 64, 96, 128, 256] {
        let eco = thread_budget("eco", n);
        let normal = thread_budget("balanced", n);
        assert!(eco >= 1 && eco <= normal && normal <= n);
        assert_eq!(thread_budget("fast", n), n);
    }
    assert_eq!(thread_budget("eco", 64), 16);
    assert_eq!(thread_budget("balanced", 64), 32);
}
impl Service {
    pub fn threads(&self) -> usize {
        let mode = self
            .conn()
            .ok()
            .map(|c| setting(&c, "profile"))
            .unwrap_or_default();
        #[cfg(test)]
        if mode["testSingleCpuThread"] == true {
            return 1;
        }
        thread_budget(string(&mode, "energy"), available_threads())
    }
    pub fn check_model(&self, v: &Value) -> Result<PathBuf> {
        crate::store::validate_options(v)?;
        let mid =
            required(v, "model", 64).context("Scegli un modello dal Model Hub per iniziare")?;
        let ctx = v["context"].as_u64().unwrap();
        let bytes: u64 = self
            .conn()?
            .query_row(
                "SELECT bytes FROM models WHERE id=? AND context>=?",
                params![mid, ctx as i64],
                |r| r.get::<_, i64>(0),
            )
            .context("Modello o contesto non disponibile. Controlla il Model Hub")?
            as u64;
        // Early feedback only. Runtime::launch checks again under the lane.
        if !self.runtime.is_loaded(mid) {
            memory::admit_load(bytes, ctx)?;
        }
        Ok(self.registered_model(mid)?.path().to_owned())
    }
    pub fn load_model(&self, v: &Value, flag: &AtomicU8) -> Result<()> {
        let _admission = self.relocate.admit()?;
        let path = self.check_model(v)?;
        let mid = string(v, "model");
        let _lane = self
            .runtime
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Motore impegnato"))?;
        ensure!(!self.emergency.load(Acquire), "Arresto globale attivo");
        self.runtime.launch(
            self,
            v,
            &path,
            mid,
            v["context"].as_u64().unwrap(),
            self.threads(),
            &|| flag.load(Acquire) == 0,
        )?;
        Ok(())
    }
    pub fn generate(
        &self,
        run: Inference,
        delta: impl FnMut(&str, &str) -> Result<()>,
    ) -> Result<Generation> {
        self.generate_checked(run, None, None, Thinking::default(), delta, |_, _| Ok(()))
            .map(|(generated, _)| generated)
    }

    pub(crate) fn generate_checked(
        &self,
        run: Inference,
        call: VoiceRequest<'_>,
        optional_system: Option<String>,
        mut thinking: Thinking<'_>,
        mut delta: impl FnMut(&str, &str) -> Result<()>,
        admit: impl FnOnce(u64, u64) -> Result<()>,
    ) -> Result<(Generation, bool)> {
        let Inference {
            settings: v,
            mut messages,
            flag,
            previous,
            model_path,
        } = run;
        let begin = Instant::now();
        let ctx = v["context"].as_u64().context("Manca il contesto")?;
        let max = v["limit"].as_u64().context("Manca il limite")?;
        let mid = string(v, "model");
        let _lane = generation_lane(&self.runtime.lane, call.is_some())?;
        ensure!(
            !self.emergency.load(Acquire) && flag.load(Acquire) == 0,
            "Richiesta interrotta"
        );
        let running = || {
            flag.load(Acquire) == 0
                && call.is_none_or(|turn| {
                    std::ptr::eq(turn.flag.as_ref(), flag) && turn.check().is_ok()
                })
        };
        let ep = self
            .runtime
            .launch(self, v, &model_path, mid, ctx, self.threads(), &running)?;
        // The lease must drop before _lane, including on early return.
        // Until launch succeeds, this worker doesn't own the resident.
        let _voice_io = call
            .map(|turn| self.runtime.bind_voice_io(turn, flag))
            .transpose()?;
        let load_ms = begin.elapsed().as_millis() as u64;
        let budget = v["budget"].as_u64().context("Budget assente")?;
        let (prompt, skipped, used_guide) = select_prompt(
            &mut messages,
            optional_system,
            ctx,
            max,
            budget.saturating_sub(previous),
            || {
                ensure!(flag.load(Acquire) == 0, "Richiesta interrotta");
                self.runtime.guard_host()
            },
            |rows| ep.count(rows, call),
        )?;
        // No completion request until the exact templated input and the
        // full response allowance are covered by any shared reservation.
        ensure!(flag.load(Acquire) == 0, "Richiesta interrotta");
        let voice_admit = if call.is_some() {
            Some(admit)
        } else {
            // Preserve ordinary jobs' budget and benchmark boundaries.
            admit(prompt, max)?;
            ensure!(flag.load(Acquire) == 0, "Richiesta interrotta");
            None
        };
        let start = Instant::now();
        let bench = v["measurement"] == true;
        let r = ep.post(
            "/v1/chat/completions",
            &json!({
                "model":"eden","messages":messages,"max_tokens":max,"temperature":v["temperature"],
                "stream":true,"stream_options":{"include_usage":true},"seed":v["seed"].as_i64().unwrap_or(-1),
                "ignore_eos":bench,"cache_prompt":!bench
            }),
            call,
            || {
                if let Some(admit) = voice_admit {
                    admit(prompt, max)?;
                }
                Ok(())
            },
        )?;
        let mut output = String::new();
        let mut first = None;
        let mut usage = Value::Null;
        let mut timings = Value::Null;
        let mut ended = false;
        let mut finish = String::new();
        let mut turn = TurnEnd::default();
        let mut checked = start;
        for line in BufReader::new(r).lines() {
            ensure!(flag.load(Acquire) == 0, "Generazione interrotta");
            if checked.elapsed() >= Duration::from_millis(500) {
                self.runtime.guard_host()?;
                checked = Instant::now();
            }
            let line = line.context("Flusso locale interrotto")?;
            let Some(data) = line.strip_prefix("data:") else {
                continue;
            };
            if data.trim() == "[DONE]" {
                ended = true;
                break;
            }
            let event: Value = serde_json::from_str(data).context("Evento locale non valido")?;
            ensure!(
                event["error"].is_null(),
                "Il motore ha interrotto la risposta"
            );
            if event["usage"].is_object() {
                usage = event["usage"].clone();
            }
            if event["timings"].is_object() {
                timings = event["timings"].clone();
            }
            let choice = &event["choices"][0];
            if let Some(reason) = choice["finish_reason"].as_str() {
                finish = reason.to_string();
            }
            let content = choice["delta"]["content"]
                .as_str()
                .filter(|s| !s.is_empty());
            turn.observe(choice, &finish, content.is_some(), false);
            let elapsed = start.elapsed().as_millis() as u64;
            thinking.observe(&choice["delta"], content, elapsed);
            if let Some(s) = content {
                first.get_or_insert(elapsed);
                output.push_str(s);
                ensure!(output.len() <= 2_000_000, "Risposta troppo lunga");
                delta(s, &output)?;
            }
        }
        const EMPTY: &str = "Risposta vuota o incompleta. Riprova con impostazioni diverse";
        ensure!(ended, "{EMPTY}");
        let finish = turn.finish(&finish);
        if output.trim().is_empty() {
            return Err(thinking.empty_reply(start.elapsed().as_millis() as u64, finish, EMPTY));
        }
        let out_tokens = usage["completion_tokens"].as_u64();
        let total = usage["total_tokens"]
            .as_u64()
            .unwrap_or(prompt + out_tokens.unwrap_or(max));
        let reported = usage["prompt_tokens"].as_u64();
        let estimated =
            reported.is_none() || out_tokens.is_none() || usage["total_tokens"].as_u64().is_none();
        let mut metrics = json!({"model":mid,"prompt":reported.unwrap_or(prompt),"output":out_tokens,"total":total,"estimated":estimated,
            "ttft":first,"loadMs":load_ms,"duration":begin.elapsed().as_millis() as u64,"tps":timings["predicted_per_second"],"prefill":timings["prompt_per_second"],"skipped":skipped,"finish":finish,"context":ctx,"engine":"llama.cpp b13665","backend":ep.backend});
        thinking.record(&mut metrics);
        if let Some(r) = self.runtime.child.lock().unwrap().as_mut() {
            r.touched = Instant::now();
        }
        self.conn()?
            .execute("UPDATE models SET tested=1 WHERE id=?", [mid])?;
        Ok((
            Generation {
                text: output,
                metrics,
            },
            used_guide,
        ))
    }
}
use rusqlite::params;

#[cfg(test)]
impl Runtime {
    pub(crate) fn resident_handle(&self) -> Result<OwnedHandle> {
        use std::os::windows::io::AsHandle;
        let slot = self.child.lock().unwrap();
        let server = slot.as_ref().context("No test server")?;
        Ok(server.child.as_handle().try_clone_to_owned()?)
    }

    pub(crate) fn isolated_adapter_target(&self) -> (u16, String) {
        let lock = self.child.lock().unwrap();
        let ep = &lock.as_ref().unwrap().endpoint;
        (
            ep.url
                .strip_prefix("http://127.0.0.1:")
                .unwrap()
                .parse()
                .unwrap(),
            ep.key.clone(),
        )
    }
}
