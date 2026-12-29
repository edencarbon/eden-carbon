#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![recursion_limit = "256"]
mod arena;
mod backup;
mod benchmark;
mod agent_delete;
mod chat_delete;
mod components;
mod connectors;
mod context;
mod daily;
mod delegation;
mod desktop;
mod devices;
mod downloads;
mod extensions;
mod flows;
mod generation;
mod gguf;
mod hardware;
mod hub;
mod jobs;
mod library;
mod local_cpu;
mod loopback;
mod managed;
mod mcp;
mod media;
mod models;
mod noca;
mod notices;
mod parallel;
mod profiles;
mod projects;
mod qwenvision;
mod recall;
mod remote;
mod research;
mod routines;
mod runtime;
mod startup;
#[cfg(test)]
#[path = "tests/startup_reopen.rs"]
mod startup_reopen;
mod storage;
mod store;
mod studio;
#[cfg(test)]
mod tests;
mod updates;
mod util;
mod vault;
mod vision;
mod voice;
use anyhow::{Context, Result, bail, ensure};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    fs::{self, File},
    path::PathBuf,
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicBool, AtomicU8, Ordering::SeqCst},
        mpsc::{SyncSender, sync_channel},
    },
};
use tauri::{Emitter, Manager};
use util::*;

type EmitterFn = Box<dyn Fn(Value) + Send + Sync>;

#[derive(Debug)]
struct ProfileInUse;

impl std::fmt::Display for ProfileInUse {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Archivio già aperto in un’altra finestra di EDEN Carbon")
    }
}

fn lock_profile(lock: &File) -> Result<()> {
    match fs2::FileExt::try_lock_exclusive(lock) {
        Ok(()) => Ok(()),
        Err(e) if e.raw_os_error() == fs2::lock_contended_error().raw_os_error() => {
            Err(anyhow::Error::new(e).context(ProfileInUse))
        }
        Err(e) => Err(e).context("Impossibile bloccare l’archivio di EDEN Carbon"),
    }
}

struct Service {
    root: PathBuf,
    engine_dir: PathBuf,
    portable: bool,
    startup_fallback: AtomicBool,
    personal_count: std::sync::atomic::AtomicUsize,
    db: Mutex<Connection>,
    _lock: File,
    runtime: runtime::Runtime,
    managed: managed::Workspace,
    parallel: parallel::Workspace,
    recall: recall::Workspace,
    emergency: AtomicBool,
    paused: AtomicBool,
    offline: AtomicBool,
    closing: AtomicBool,
    active: Mutex<Option<jobs::Active>>,
    hub_files: Mutex<std::collections::VecDeque<Value>>,
    connections: Mutex<HashMap<String, connectors::ConnectionInfo>>,
    transfers: Mutex<HashMap<String, Arc<AtomicU8>>>,
    downloads: downloads::Scheduler,
    installation: components::Installation,
    noca: noca::Workspace,
    checking_updates: Mutex<()>,
    backup: backup::Storage,
    storage: storage::Review,
    relocate: storage::relocate::Workspace,
    generation: generation::Workspace,
    media: media::Workspace,
    managed_media: media::question::Workspace,
    voice: voice::Workspace,
    desktop: desktop::Workspace,
    vision: vision::Workspace,
    remote: remote::Workspace,
    routines: routines::Workspace,
    flow_review: flows::Review,
    research: research::Workspace,
    mcp: mcp::Workspace,
    vault: vault::Vault,
    import: Mutex<Option<models::Import>>,
    wakeup: SyncSender<()>,
    worker_exit: Mutex<Option<std::sync::mpsc::Receiver<()>>>,
    emit_fn: EmitterFn,
    parent_window: Mutex<Option<tauri::WebviewWindow>>,
    system: Mutex<sysinfo::System>,
    gpu_monitor: AtomicBool,
    suspend_gpu_monitor: bool,
    light_launch: bool,
    hardware: std::sync::OnceLock<hardware::Hardware>,
}
impl Service {
    fn open(
        root: PathBuf,
        engine_dir: PathBuf,
        portable: bool,
        emit_fn: EmitterFn,
    ) -> Result<Arc<Service>> {
        let launch = startup::Launch::current()?;
        fs::create_dir_all(&root)?;
        let lock = File::options()
            .create(true)
            .read(true)
            .write(true)
            .truncate(false)
            .open(root.join(".session"))?;
        lock_profile(&lock)?;
        let db = store::init(&root)?;
        parallel::init(&db)?;
        recall::init(&db)?;
        let profile = setting(&db, "profile");
        let offline = profile["offline"] == true;
        let (wakeup, rx) = sync_channel(1);
        let (exited, worker_exit) = sync_channel(1);
        let s = Arc::new(Service {
            root,
            engine_dir,
            portable,
            startup_fallback: false.into(),
            personal_count: 0.into(),
            db: Mutex::new(db),
            _lock: lock,
            runtime: Default::default(),
            managed: Default::default(),
            parallel: Default::default(),
            recall: Default::default(),
            emergency: false.into(),
            paused: false.into(),
            offline: offline.into(),
            closing: false.into(),
            active: Mutex::new(None),
            transfers: Default::default(),
            connections: Default::default(),
            hub_files: Default::default(),
            downloads: Default::default(),
            installation: Default::default(),
            noca: Default::default(),
            checking_updates: Mutex::new(()),
            backup: Default::default(),
            storage: Default::default(),
            relocate: Default::default(),
            generation: Default::default(),
            media: Default::default(),
            managed_media: Default::default(),
            voice: Default::default(),
            desktop: Default::default(),
            vision: Default::default(),
            remote: Default::default(),
            routines: Default::default(),
            flow_review: Default::default(),
            research: Default::default(),
            mcp: Default::default(),
            vault: Default::default(),
            import: Mutex::new(None),
            wakeup,
            worker_exit: Mutex::new(Some(worker_exit)),
            emit_fn,
            parent_window: Mutex::new(None),
            system: Mutex::new(sysinfo::System::new()?),
            gpu_monitor: (profile["gpuMonitor"] != false).into(),
            suspend_gpu_monitor: launch.suspend_gpu,
            light_launch: launch.light,
            hardware: Default::default(),
        });
        s.downloads
            .configure(setting(&*s.conn()?, "downloadSettings"));
        s.worker(rx, exited);
        Ok(s)
    }
    fn file_dialog(&self) -> rfd::FileDialog {
        let picker = rfd::FileDialog::new();
        if let Some(parent) = self.parent_window.lock().unwrap().as_ref() {
            picker.set_parent(parent)
        } else {
            picker
        }
    }
    fn conn(&self) -> Result<MutexGuard<'_, Connection>> {
        self.db
            .lock()
            .map_err(|_| anyhow::anyhow!("Archivio bloccato. Riapri EDEN Carbon"))
    }
    fn emit(&self, v: Value) {
        (self.emit_fn)(v)
    }
    fn wake(&self) {
        let _ = self.wakeup.try_send(());
    }
    fn stop_network_tools(&self) {
        self.remote.revoke_all();
        self.generation.revoke_all();
        self.mcp.revoke_all();
        self.research.stop();
    }
    fn end_tool_sessions(&self) {
        self.close_virtual_desktops();
        self.revoke_tool_access();
    }
    // Pausing the queue revokes all access without dropping the supervisor
    // that owns the temporary files on a running Linux desktop.
    fn revoke_tool_access(&self) {
        self.revoke_virtual_views();
        self.relocate.revoke();
        self.routines.revoke_all();
        self.flow_review.revoke();
        self.stop_network_tools();
        self.voice.revoke_all();
        self.desktop.revoke_all();
        self.vision.revoke_all();
        self.parallel.revoke_all();
        self.recall.stop();
        self.managed_media.revoke_all();
        self.cancel_managed_start();
    }
    // An idle worker can upgrade its Weak reference on wake, even during
    // shutdown. Wait for its last possible use of the service, without
    // releasing the archive lock or blocking indefinitely on a busy job.
    fn wait_for_worker_exit(&self, timeout: std::time::Duration) -> bool {
        let mut exit = self.worker_exit.lock().unwrap();
        let Some(rx) = exit.as_ref() else {
            return true;
        };
        if rx.recv_timeout(timeout).is_err() {
            return false;
        }
        *exit = None;
        true
    }
    fn close(&self) {
        self.closing.store(true, SeqCst);
        self.desktop.clear_windows();
        // Release this guard before touching any other service or worker lock.
        self.connections
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clear();
        self.end_tool_sessions();
        self.parent_window.lock().unwrap().take();
        self.paused.store(true, SeqCst);
        let idle = if let Some(run) = self.active.lock().unwrap().as_ref() {
            run.flag.store(1, SeqCst);
            false
        } else {
            true
        };
        for flag in self.transfers.lock().unwrap().values() {
            flag.store(1, SeqCst);
        }
        self.runtime.unload();
        let _ = self.stop_managed();
        self.stop_owned_noca();
        self.wake();
        if idle {
            let _ = self.wait_for_worker_exit(std::time::Duration::from_millis(250));
        }
    }
    fn system_status(&self) -> Result<Value> {
        let mut sys = self.system.lock().unwrap();
        sys.refresh_memory();
        let first = sys.cpus().is_empty();
        sys.refresh_cpu_usage();
        let monitor = !self.suspend_gpu_monitor && self.gpu_monitor.load(SeqCst);
        // Avoid initializing DXGI and NVML at all when periodic readings are off.
        // User-initiated engine discovery and benchmarks remain independent.
        let machine = monitor.then(|| self.machine());
        let data = json!({"at":now(),"total":sys.total_memory(),"available":sys.available_memory(),
          "used":sys.used_memory(),"cpu":if first {None}else{Some(sys.global_cpu_usage())},"cores":sys.cpus().len(),"threads":self.threads(),"threadProfiles":runtime::thread_profiles(),
          "diskFree":fs2::available_space(&self.root).ok(),"diskTotal":fs2::total_space(&self.root).ok(),
          "engine":self.runtime.status(),"portable":self.portable,"gpu":machine.and_then(hardware::Hardware::sample),
          "adapters":machine.map(|m|m.adapters.as_slice()).unwrap_or_default(),
          "gpuMonitor":monitor,"gpuMonitorSuspended":self.suspend_gpu_monitor,
          "engineAvailable":self.engine_dir.join("llama-server.exe").is_file(),
          "version":env!("CARGO_PKG_VERSION"),"runtime":"llama.cpp b13665","os":sysinfo::System::long_os_version().ok(),
          "webview":tauri::webview_version().ok()});
        Ok(data)
    }
    fn dispatch(self: &Arc<Self>, method: &str, a: &Value) -> Result<Value> {
        ensure!(!self.closing.load(SeqCst), "Chiusura in corso");
        match method {
            "snapshot" => self.snapshot(),
            "chat.history" => self.chat_history(a),
            "profiles.list" | "profiles.open" | "profiles.discover" | "profiles.startup" => {
                let result = self.profiles_action(method, a)?;
                if method == "profiles.startup" {
                    self.startup_fallback.store(false, SeqCst);
                }
                Ok(result)
            }
            "daily.read" | "daily.configure" | "daily.run" => self.daily_action(method, a),
            "context.read" | "context.source" | "context.revoke" | "context.enable" => {
                self.context_action(method, a)
            }
            "research.preview" | "research.run" | "research.cancel" => {
                self.research_action(method, a)
            }
            "voice.inventory" | "voice.begin" | "voice.synthesize" | "voice.recognize"
            | "voice.call.send" | "voice.stop" | "voice.revoke" => self.voice_action(method, a),
            m if m.starts_with("desktop.") => self.desktop_action(m, a),
            m if m.starts_with("vision.") => self.vision_action(m, a),
            m if m.starts_with("parallel.") => self.parallel_action(m, a),
            m if m.starts_with("recall.") => self.recall_action(m, a),
            m if m.starts_with("managed.media.") => self.managed_media_action(m, a),
            m if m.starts_with("extension.") => self.extension_action(m, a),
            m if m.starts_with("generation.") => self.generation_action(m, a),
            m if m.starts_with("comfypack.") => self.comfypack_action(m, a),
            m if m.starts_with("weightkit.") => self.weightkit_action(m, a),
            m if m.starts_with("mcp.") => self.mcp_call(m, a),
            "routine.preview" | "routine.start" | "routine.list" | "routine.stop" => {
                self.routine(method, a)
            }
            "delegation.jobs" | "delegation.preview" | "delegation.start" => {
                self.delegation(method, a)
            }
            m if m.starts_with("remote.") => self.remote_action(m, a),
            "about.notices" => notices::installed(),
            "media.import" | "media.render" | "media.cancel" | "media.progress" | "media.close"
            | "media.preview" | "media.captions" => self.media_action(method, a),
            "studio.save" | "studio.draft" | "studio.recover" => self.studio(method, a),
            m if m.starts_with("storage.move") => self.move_models(m, a),
            "storage.scan" | "storage.duplicates" | "storage.preview" | "storage.clean" => {
                self.storage_action(method, a)
            }
            "vault.preview" | "vault.copy" | "vault.cancel" | "vault.export" | "vault.report" => {
                self.vault_action(method, a)
            }
            "space.inspect" | "space.bin" | "space.trash" | "space.restore" | "space.purge" => {
                self.space_management(method, a)
            }
            "project.trash" | "project.restore" | "project.purge" | "project.bin"
            | "project.archive" => self.project_management(method, a),
            "backup.list" | "backup.plan" | "backup.save" | "backup.check" | "backup.restore"
            | "backup.open" | "backup.cancel" => self.backup_action(method, a),
            "update.check" | "update.open" | "update.dismiss" | "update.auto" => {
                self.update_action(method, a)
            }
            "noca.status"
            | "noca.screens.status"
            | "noca.screens.prepare"
            | "noca.screens.start"
            | "noca.screens.stop"
            | "noca.screens.stopAll"
            | "noca.screens.open"
            | "noca.screens.frame"
            | "noca.screens.arm"
            | "noca.screens.disarm"
            | "noca.screens.input"
            | "noca.screens.close"
            | "noca.setup"
            | "noca.start"
            | "noca.agent"
            | "noca.routes"
            | "noca.probe"
            | "noca.models"
            | "noca.stop"
            | "noca.windows"
            | "noca.capabilities.preview"
            | "noca.capabilities.run"
            | "noca.capabilities.cancel"
            | "noca.plan.preview"
            | "noca.plan.run"
            | "noca.plan.cancel"
            | "noca.basalt.preview"
            | "noca.basalt.connect"
            | "noca.basalt.cancel" => self.noca_action(method, a),
            "component.status" | "component.install" | "component.import" | "component.stop"
            | "component.verify" | "component.remove" | "component.folder" => {
                self.component_action(method, a)
            }
            "managed.status" | "managed.start" | "managed.attach" | "managed.stop"
            | "managed.autostart" | "managed.unload" => self.managed_action(method, a),
            "connection.models"
            | "connection.use"
            | "connection.test"
            | "connection.disable"
            | "connection.preview"
            | "connection.activity"
            | "connection.saved"
            | "connection.remember"
            | "connection.forget" => self.connector_action(method, a),
            "engine.select" => self.select_device(a),
            "benchmark.start" => self.start_benchmark(a),
            "benchmark.service" => self.start_service_benchmark(a),
            "engine.devices" | "cuda.import" | "cuda.install" | "cuda.remove" => {
                self.device_action(method, a)
            }
            "system" => {
                let mut status = self.system_status()?;
                runtime::memory::describe(&mut status, a);
                if let Some(startup) = self.managed.startup() {
                    status["managedStartup"] = startup;
                }
                Ok(status)
            }
            "engine.verify" => {
                runtime::verify_engine(&self.engine_dir)?;
                use std::os::windows::process::CommandExt;
                let output = std::process::Command::new(self.engine_dir.join("llama-server.exe"))
                    .current_dir(&self.engine_dir)
                    .arg("--version")
                    .creation_flags(0x08000000)
                    .output()?;
                ensure!(
                    output.status.success(),
                    "Verifica il runtime Microsoft Visual C++ x64"
                );
                let info = format!(
                    "{}{}",
                    String::from_utf8_lossy(&output.stdout),
                    String::from_utf8_lossy(&output.stderr)
                );
                ensure!(info.contains("13665"), "Versione del motore non prevista");
                Ok(json!({"version":info.lines().next().unwrap_or("b13665")}))
            }
            "engine.unload" => self.release_engine(a),
            "engine.load" => {
                let p = id(a, "project")?;
                let opts = {
                    let c = self.conn()?;
                    ensure_project(&c, p)?;
                    store::options(&c, p)
                };
                self.load_model(&opts, &AtomicU8::new(0))?;
                Ok(self.runtime.status())
            }
            "arena.preview" | "arena.start" | "arena.get" | "arena.rate" | "arena.reveal"
            | "arena.cancel" => self.arena(method, a),
            "chat.send" => self.send(a),
            "chat.acceptLocal" => self.accept_local(a),
            "job.create" => self.create_job(a),
            "flow.validate" | "flow.prepare" | "flow.submit" | "flow.discard" | "flow.commit" => {
                self.flow(method, a)
            }
            "global" | "job.action" | "job.events" => self.job_action(method, a),
            "download.clearHistory" => self.clear_download_history(a),
            "download.move" => self
                .downloads
                .reorder(models::digest_id(string(a, "id"))?, a["up"] == true),
            "download.remove"
            | "download.verify"
            | "download.folder"
            | "download.location"
            | "download.recheck"
            | "hub.files"
            | "hub.search"
            | "model.pick"
            | "model.import"
            | "model.verify"
            | "model.inventory"
            | "model.recover"
            | "model.restorePackage"
            | "model.use"
            | "model.removalCheck"
            | "model.unpinPreset"
            | "model.remove"
            | "download.start"
            | "download.resume"
            | "download.pause"
            | "download.cancel" => self.model_action(method, a),
            "note.read"
            | "note.properties"
            | "note.matches"
            | "note.save"
            | "note.links"
            | "note.toggle"
            | "note.reindex"
            | "note.rename.preview"
            | "note.history"
            | "references"
            | "asset.add"
            | "search" => self.library(method, a),
            "export.text" => {
                let (name, ext) = match string(a, "format") {
                    "json" => ("EDEN", "json"),
                    "md" => ("EDEN", "md"),
                    "csv" => ("EDEN", "csv"),
                    "canvas" => ("EDEN", "canvas"),
                    _ => bail!("Formato non disponibile"),
                };
                // Validate the actual payload. Markdown indentation and final
                // newlines in an exported answer belong to the document.
                let body = string(a, "text");
                ensure!(
                    body.len() <= 16_000_000 && !body.trim().is_empty() && !body.contains('\0'),
                    "Campo text mancante o troppo lungo"
                );
                let dest = self
                    .file_dialog()
                    .set_title("Esporta una copia")
                    .add_filter("Documento", &[ext])
                    .set_file_name(format!("{name}.{ext}"))
                    .save_file();
                if let Some(path) = dest {
                    ensure!(
                        path.extension()
                            .and_then(|v| v.to_str())
                            .is_some_and(|s| s.eq_ignore_ascii_case(ext)),
                        "Estensione non valida"
                    );
                    atomic(&path, body.as_bytes())?;
                    return Ok(json!(true));
                }
                Ok(json!(false))
            }
            "open.folder" => {
                let dir = match string(a, "area") {
                    "project" => {
                        let c = self.conn()?;
                        let p = id(a, "project")?;
                        ensure_project(&c, p)?;
                        store::project_path(&self.root, &c, p)?
                    }
                    "models" => directory(&self.root, "Modelli")?,
                    _ => bail!("Cartella non disponibile"),
                };
                let win = std::env::var_os("SystemRoot").context("Esplora file non disponibile")?;
                std::process::Command::new(PathBuf::from(win).join("explorer.exe"))
                    .arg(dir)
                    .spawn()?;
                Ok(Value::Null)
            }
            _ => self.store(method, a),
        }
    }
}
#[tauri::command]
async fn call(
    window: tauri::WebviewWindow,
    service: tauri::State<'_, Arc<Service>>,
    method: String,
    args: Value,
) -> Result<Value, String> {
    // The local main webview may request a native review. It can never
    // return an approval. Cancellation remains available while unfocused.
    if method.starts_with("desktop.screens.")
        && (window.label() != "main"
            || matches!(
                method.as_str(),
                "desktop.screens.window"
                    | "desktop.screens.notepad"
                    | "desktop.screens.notepad.prepare"
            ) && (!window.is_visible().unwrap_or(false)
                || window.is_minimized().unwrap_or(true)
                || !window.is_focused().unwrap_or(false)))
    {
        return Err("Torna in EDEN e aggiorna le finestre disponibili.".into());
    }
    let ticket = service.voice.ipc_ticket(&method, &args, || {
        window.label() == "main"
            && window.is_visible().unwrap_or(false)
            && !window.is_minimized().unwrap_or(true)
            && window.is_focused().unwrap_or(false)
    })?;
    if matches!(
        method.as_str(),
        "noca.screens.input" | "noca.screens.arm" | "noca.screens.open" | "noca.screens.frame"
    ) && (!window.is_visible().unwrap_or(false)
        || window.is_minimized().unwrap_or(true)
        || matches!(method.as_str(), "noca.screens.input" | "noca.screens.arm")
            && !window.is_focused().unwrap_or(false))
    {
        return Err("Sessione dei desktop Linux non disponibile.".into());
    }
    let s = service.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut args = args;
        let result = if let Some(ticket) = ticket {
            s.voice_action_at(&method, &args, ticket)
        } else {
            s.dispatch(&method, &args)
        };
        if method.starts_with("voice.")
            || matches!(
                method.as_str(),
                "vision.draft" | "vision.revoke" | "vision.analyze"
            )
        {
            for key in ["pcm", "session", "text"] {
                if let Some(Value::String(value)) = args.get_mut(key) {
                    zeroize::Zeroize::zeroize(value);
                }
            }
        }
        if matches!(
            method.as_str(),
            "vision.begin" | "vision.analyze" | "managed.media.ask" | "noca.plan.preview"
        ) {
            for key in ["rgb", "prompt", "goal"] {
                if let Some(Value::String(value)) = args.get_mut(key) {
                    zeroize::Zeroize::zeroize(value);
                }
            }
        }
        if method == "noca.screens.input"
            && let Some(Value::String(text)) = args
                .get_mut("event")
                .and_then(|event| event.get_mut("text"))
        {
            zeroize::Zeroize::zeroize(text);
        }
        if method == "remote.start"
            && let Some(Value::String(password)) = args.get_mut("password")
        {
            zeroize::Zeroize::zeroize(password);
        }
        if matches!(method.as_str(), "connection.models" | "connection.test")
            && let Some(Value::String(key)) = args.get_mut("key")
        {
            zeroize::Zeroize::zeroize(key);
        }
        result.map_err(|e| {
            let msg = e.to_string();
            if msg.contains(":\\") || msg.contains("https://") || msg.contains("http://") {
                "Operazione non riuscita. Verifica file, componenti e permessi.".into()
            } else {
                cut(&msg, 500)
            }
        })
    })
    .await
    .map_err(|_| "Operazione interrotta. Riapri EDEN Carbon".to_owned())?
}
// A simultaneous double-click may reach the lock before the first window
// has finished placement. Only reuse a tagged window of this installation.
// Passive starts must never foreground a window or show a dialog.
fn duplicate_launch(
    strict: bool,
    fallback: bool,
    mut activate: impl FnMut() -> bool,
    mut wait: impl FnMut(),
) -> (i32, Option<&'static str>) {
    if strict {
        return (1, None);
    }
    for attempt in 0..=5 {
        if attempt != 0 {
            wait();
        }
        if activate() {
            let warning = fallback.then_some(
                "Il profilo di avvio non è disponibile. È aperto il profilo standard. Usa «Cambia profilo» per scegliere il profilo di avvio.",
            );
            return (0, warning);
        }
    }
    let message = if fallback {
        "Il profilo di avvio non è disponibile e il profilo standard è già in uso. Passa alla finestra di EDEN Carbon aperta e scegli «Cambia profilo»."
    } else {
        "Il profilo è già in uso in un’altra finestra di EDEN Carbon. Passa a quella finestra oppure chiudila e riprova."
    };
    (1, Some(message))
}

fn main() {
    // Invalid secondary requests must never fall back to a normal launch.
    let Ok(mut launch) = startup::Launch::current() else {
        std::process::exit(1);
    };
    let strict = launch.secondary;
    let result = tauri::Builder::default()
        .setup(move |app| {
            let portable = false;
            let original = app.path().app_local_data_dir()?;
            let mut base = original.clone();
            let mut args = std::env::args_os().skip(1).peekable();
            let create = args.peek().is_some_and(|a| a == "--new-isolated-profile");
            let explicit = create || args.peek().is_some_and(|a| a == "--profile-id");
            if !launch.accepts(explicit) {
                return Err("Missing isolated profile".into());
            }
            let window = app
                .get_webview_window("main")
                .context("Missing main window")?;
            startup::check_light_display(&window, launch)?;
            if launch.standard && !launch.inherited_light {
                profiles::verify_standard(&original)?;
            }
            // Only a direct Light command resolves the verified default.
            // Light descendants use the explicit profile or restored copy.
            let mut fallback = false;
            if launch.uses_light_default() {
                base = profiles::light_root(&original)?;
            } else if !launch.inherited_light && args.peek().is_none() {
                match profiles::startup_root(&original) {
                    Ok(Some(personal)) => base = personal,
                    Ok(None) => {}
                    Err(_) => {
                        fallback = true;
                        launch.manual = true;
                    }
                }
            }
            if explicit {
                args.next();
                let id = args
                    .next()
                    .and_then(|a| a.into_string().ok())
                    .unwrap_or_default();
                let profile = uuid::Uuid::parse_str(&id)?;
                base = base.join("Profili").join(profile.simple().to_string());
            }
            let isolated = base != original;
            let restored = args.peek().is_some_and(|a| a == "--restore-id");
            if restored {
                args.next();
                let id = args
                    .next()
                    .and_then(|v| v.into_string().ok())
                    .unwrap_or_default();
                base = backup::verified_copy(&base, &id)?;
            }
            let pinned_target = if launch.inherited_light {
                Some(profiles::pin_light_target(&original, &base, restored)?)
            } else if isolated && !restored {
                Some(profiles::pin_named(&original, &base, create)?)
            } else {
                None
            };
            let root = base.join("Dati");
            let engine = app.path().resource_dir()?.join("engine");
            let h = app.handle().clone();
            let s = match Service::open(
                root.clone(),
                engine,
                portable,
                Box::new(move |v| {
                    let _ = h.emit("carbon", v);
                }),
            ) {
                Ok(service) => service,
                Err(e) if e.is::<ProfileInUse>() => {
                    if launch.light {
                        // The normal instance may have won the race since
                        // light_root checked its lock. Never activate it.
                        return Err(
                            "Il profilo è già aperto. Chiudi la sua finestra prima dell’avvio leggero."
                                .into(),
                        );
                    }
                    let (code, warning) = duplicate_launch(
                        strict,
                        fallback,
                        || profiles::activate(&root),
                        || std::thread::sleep(std::time::Duration::from_millis(100)),
                    );
                    if let Some(message) = warning {
                        rfd::MessageDialog::new()
                            .set_level(rfd::MessageLevel::Warning)
                            .set_title("EDEN Carbon")
                            .set_description(message)
                            .show();
                    }
                    std::process::exit(code);
                }
                Err(e) => return Err(e.into()),
            };
            drop(pinned_target);
            s.startup_fallback.store(fallback, SeqCst);
            if !isolated && !restored {
                s.personal_count
                    .store(profiles::personal_count(&original), SeqCst);
            }
            if restored {
                window.set_title("EDEN Carbon · Restored copy")?;
            } else if isolated && !launch.light {
                let _ = profiles::enroll(&original, &s.root, &*s.conn()?);
            }
            *s.parent_window.lock().unwrap() = Some(window.clone());
            s.observe_voice_queue();
            app.manage(s);
            if let Err(error) = startup::show(&window, isolated, launch) {
                if strict {
                    app.state::<Arc<Service>>().close();
                    std::process::exit(1);
                }
                return Err(error.into());
            }
            // Advertising a hidden window earlier could allow the next
            // launch to show it during strict secondary placement.
            profiles::tag(&window, &root);
            if !restored && !launch.manual {
                app.state::<Arc<Service>>().inner().managed_at_open();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![call])
        .on_window_event(|w, e| {
            if w.label() == "main"
                && let Some(s) = w.try_state::<Arc<Service>>()
            {
                match e {
                    tauri::WindowEvent::Focused(false) => {
                        // Drop consent now. A busy SQLite writer must not
                        // stall the window's event loop on a focus change.
                        if let Some(turn) = s.voice.revoke_call() {
                            let service = Arc::clone(s.inner());
                            drop(tauri::async_runtime::spawn_blocking(move || {
                                if turn.finish(&service).is_err() {
                                    service.emit(json!({"kind":"error","message":"Archivio bloccato. Riapri EDEN Carbon"}));
                                }
                            }));
                        }
                        s.desktop.window_blur();
                    }
                    tauri::WindowEvent::CloseRequested { .. } => s.desktop.clear_windows(),
                    _ => {}
                }
            }
            if let tauri::WindowEvent::Destroyed = e {
                if let Some(service) = w.try_state::<Arc<Service>>() {
                    service.close();
                }
            }
        })
        .run(tauri::generate_context!());
    if let Err(e) = result {
        if strict {
            std::process::exit(1);
        }
        rfd::MessageDialog::new().set_level(rfd::MessageLevel::Error).set_title("EDEN Carbon").set_description(format!("Avvio non riuscito. Controlla se l’app è già aperta e verifica i permessi di scrittura.\n{e}")).show();
    }
}
