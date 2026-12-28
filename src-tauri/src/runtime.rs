//! Single-tenant local inference. Rust owns the only child process and authenticates
//! every inference request on loopback. A Windows Job Object also covers abrupt exit.
pub(crate) mod memory;
mod release;

use crate::{Service, devices, util::*};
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
        Mutex,
        atomic::{AtomicU8, Ordering::Acquire},
    },
    time::{Duration, Instant},
};
use windows_sys::Win32::System::JobObjects::*;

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
    let manifest: Value = serde_json::from_str(include_str!("../engine.lock.json"))?;
    let list = manifest["files"].as_object().context("Manifest assente")?;
    for (name, expected) in list {
        let file = dir.join(name);
        checked_file(&file)?;
        ensure!(
            file_hash(&file)? == *expected,
            "Integrità del motore non valida. Ripara EDEN Carbon dall’installer"
        );
    }
    for entry in std::fs::read_dir(dir)? {
        let name = entry?.file_name().to_string_lossy().to_string();
        ensure!(
            !name.to_lowercase().ends_with(".dll") || list.contains_key(&name),
            "Libreria non riconosciuta nella cartella del motore"
        );
    }
    Ok(())
}
#[derive(Clone)]
struct Endpoint {
    backend: String,
    url: String,
    key: String,
    client: Client,
}
impl Endpoint {
    fn post(&self, path: &str, data: &Value) -> Result<reqwest::blocking::Response> {
        let r = self
            .client
            .post(format!("{}{path}", self.url))
            .bearer_auth(&self.key)
            .json(data)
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
    fn count(&self, msgs: &[Value]) -> Result<u64> {
        let tm: Value = self
            .post("/apply-template", &json!({"messages":msgs}))?
            .json()?;
        ensure!(
            tm["prompt"].is_string(),
            "Il modello non ha un template chat valido"
        );
        let tok: Value = self
            .post(
                "/tokenize",
                &json!({"content":tm["prompt"],"add_special":true,"parse_special":true}),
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
    _group: OwnedHandle,
    endpoint: Endpoint,
    model: String,
    generation: String,
    context: u64,
    threads: usize,
    touched: Instant,
}
impl Drop for Resident {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
#[derive(Default)]
pub struct Runtime {
    pub lane: Mutex<()>,
    pub(crate) choices: crate::connectors::device::Choices,
    child: Mutex<Option<Resident>>,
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
        flag: &AtomicU8,
    ) -> Result<Endpoint> {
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
                live.touched = Instant::now();
                return Ok(live.endpoint.clone());
            }
        }
        verify_engine(dir)?;
        let device = service.backend(options)?;
        // Re-resolve after taking the runtime lane and keep the handles
        // pinned until the child has actually opened the model.
        let target = service.registered_model(mid)?;
        ensure!(
            target.path() == path,
            "Verifica la posizione del modello in Archiviazione."
        );
        checked_file(path)?;
        ensure!(
            file_hash(path)? == mid,
            "La copia del modello è cambiata. Verifica il file nel Model Hub"
        );
        ensure!(flag.load(Acquire) == 0, "Caricamento interrotto");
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
                .timeout(Duration::from_secs(1200))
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
        ensure!(
            flag.load(Acquire) == 0
                && !service.emergency.load(Acquire)
                && !service.closing.load(Acquire),
            "Caricamento interrotto"
        );
        self.unload();
        drop(listener);
        let mut child = c.spawn().context(
            "Avvio di llama.cpp fallito. Controlla Componenti e il runtime Visual C++ x64",
        )?;
        let group = match child_group(&child) {
            Ok(g) => g,
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(e);
            }
        };
        *self.child.lock().unwrap() = Some(Resident {
            child,
            _group: group,
            endpoint: endpoint.clone(),
            model: mid.into(),
            generation: new_id(),
            context,
            threads,
            touched: Instant::now(),
        });
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(150) {
            self.guard_host()?;
            if flag.load(Acquire) != 0 {
                self.unload();
                bail!("Caricamento interrotto")
            }
            {
                let mut s = self.child.lock().unwrap();
                let r = s.as_mut().context("Motore arrestato")?;
                if let Some(code) = r.child.try_wait()? {
                    *s = None;
                    if code.code() == Some(0xc0000135u32 as i32) {
                        bail!("Manca il runtime Visual C++ x64. Apri Componenti")
                    }
                    bail!(
                        "Caricamento fallito. Verifica compatibilità del GGUF, memoria e runtime in Componenti"
                    );
                }
            }
            if let Ok(res) = endpoint
                .client
                .get(format!("{}/v1/models", endpoint.url))
                .timeout(Duration::from_millis(650))
                .bearer_auth(&endpoint.key)
                .send()
            {
                if res.status().is_success() {
                    let info: Value = res.json()?;
                    if info["data"][0]["id"] == "eden"
                        && self
                            .child
                            .lock()
                            .unwrap()
                            .as_mut()
                            .is_some_and(|x| x.child.try_wait().is_ok_and(|r| r.is_none()))
                    {
                        return Ok(endpoint);
                    }
                }
            }
            std::thread::sleep(Duration::from_millis(85));
        }
        self.unload();
        bail!("Tempo di caricamento superato. Prova un modello più piccolo")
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
            flag,
        )?;
        Ok(())
    }
    pub fn generate(
        &self,
        run: Inference,
        delta: impl FnMut(&str, &str) -> Result<()>,
    ) -> Result<Generation> {
        self.generate_checked(run, delta, |_, _| Ok(()))
    }

    pub(crate) fn generate_checked(
        &self,
        run: Inference,
        mut delta: impl FnMut(&str, &str) -> Result<()>,
        admit: impl FnOnce(u64, u64) -> Result<()>,
    ) -> Result<Generation> {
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
        let _lane = self.runtime.lane.lock().unwrap();
        ensure!(
            !self.emergency.load(Acquire) && flag.load(Acquire) == 0,
            "Richiesta interrotta"
        );
        let ep = self
            .runtime
            .launch(self, v, &model_path, mid, ctx, self.threads(), flag)?;
        let load_ms = begin.elapsed().as_millis() as u64;
        let mut skipped = 0;
        let prompt = loop {
            ensure!(flag.load(Acquire) == 0, "Richiesta interrotta");
            self.runtime.guard_host()?;
            let n = ep.count(&messages)?;
            if n + max + 8 <= ctx {
                break n;
            }
            ensure!(
                messages.len() >= 4,
                "Contesto insufficiente. Riduci allegati o risposta massima, oppure aumenta la finestra"
            );
            messages.drain(1..3);
            skipped += 2;
        };
        let budget = v["budget"].as_u64().context("Budget assente")?;
        ensure!(
            prompt + max + previous <= budget,
            "Budget insufficiente. Aumenta il budget o riduci la risposta massima"
        );
        // No completion request until the exact templated input and the
        // full response allowance are covered by any shared reservation.
        ensure!(flag.load(Acquire) == 0, "Richiesta interrotta");
        admit(prompt, max)?;
        ensure!(flag.load(Acquire) == 0, "Richiesta interrotta");
        let start = Instant::now();
        let bench = v["measurement"] == true;
        let r=ep.post("/v1/chat/completions",&json!({"model":"eden","messages":messages,"max_tokens":max,"temperature":v["temperature"],"stream":true,"stream_options":{"include_usage":true},"seed":v["seed"].as_i64().unwrap_or(-1),"ignore_eos":bench,"cache_prompt":!bench}))?;
        let mut output = String::new();
        let mut first = None;
        let mut usage = Value::Null;
        let mut timings = Value::Null;
        let mut ended = false;
        let mut finish = String::new();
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
            if let Some(s) = choice["delta"]["content"]
                .as_str()
                .filter(|s| !s.is_empty())
            {
                first.get_or_insert_with(|| start.elapsed().as_millis() as u64);
                output.push_str(s);
                ensure!(output.len() <= 2_000_000, "Risposta troppo lunga");
                delta(s, &output)?;
            }
        }
        ensure!(
            ended && !output.trim().is_empty(),
            "Risposta vuota o incompleta. Riprova con impostazioni diverse"
        );
        let out_tokens = usage["completion_tokens"].as_u64();
        let total = usage["total_tokens"]
            .as_u64()
            .unwrap_or(prompt + out_tokens.unwrap_or(max));
        let reported = usage["prompt_tokens"].as_u64();
        let estimated =
            reported.is_none() || out_tokens.is_none() || usage["total_tokens"].as_u64().is_none();
        let metrics = json!({"model":mid,"prompt":reported.unwrap_or(prompt),"output":out_tokens,"total":total,"estimated":estimated,
            "ttft":first,"loadMs":load_ms,"duration":begin.elapsed().as_millis() as u64,"tps":timings["predicted_per_second"],"prefill":timings["prompt_per_second"],"skipped":skipped,"finish":finish,"context":ctx,"engine":"llama.cpp b13665","backend":ep.backend});
        if let Some(r) = self.runtime.child.lock().unwrap().as_mut() {
            r.touched = Instant::now();
        }
        self.conn()?
            .execute("UPDATE models SET tested=1 WHERE id=?", [mid])?;
        Ok(Generation {
            text: output,
            metrics,
        })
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
