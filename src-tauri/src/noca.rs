//! Optional NVIDIA NOCA operator. This module has no target-registration or arbitrary command API.
mod bridge;
mod capabilities;
mod screens;
mod session;
use super::{
    Service,
    components::{group, pin},
    hardware::system_dir,
    util::*,
};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use session::{Check, Session, with_receipt};
use std::{
    fs::{self, File},
    io::Read,
    os::windows::{fs::MetadataExt, process::CommandExt},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        Mutex,
        atomic::{AtomicUsize, Ordering::SeqCst},
    },
    time::{Duration, Instant},
};
use winreg::{
    RegKey,
    enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE},
};
const PREPARE: &str = include_str!("../scripts/prepare.sh");
const DEPS: &str = include_str!("../scripts/deps.sh");
const UNPACK: &str = include_str!("../scripts/unpack.sh");
const OPERATOR: &str = include_str!("../scripts/operator.sh");
const NOCA_VERSION: &str = "0.0.2";
const IMAGE: &str = "b72c5ddfa7b297011f1c03fcdd43031c3ace462cb6cf85ee9b65a001ecd6596f";
const LXSS: &str = r"Software\Microsoft\Windows\CurrentVersion\Lxss";
#[derive(Default)]
pub(crate) struct Workspace {
    // The operation lock never blocks a passive status read. A stop request
    // also revokes a long-running operation before waiting for this lock.
    operation: Mutex<()>,
    stops: AtomicUsize,
    tracked: Mutex<Tracked>,
    screens: screens::Desk,
    bridge_review: Mutex<Option<bridge::Review>>,
}

#[derive(Default)]
struct Tracked {
    session: Session,
    keeper: Option<Child>,
    lease: Option<bridge::Lease>,
    bridge: Option<bridge::Link>,
}

impl Tracked {
    fn refresh(&mut self) {
        let alive = self
            .keeper
            .as_mut()
            .is_some_and(|c| matches!(c.try_wait(), Ok(None)));
        self.session.observe(alive);
    }

    fn release(&mut self) {
        if let Some(mut child) = self.keeper.take() {
            drop(child.stdin.take());
            std::thread::spawn(move || {
                let _ = child.wait();
            });
        }
    }
}

struct Instance {
    root: PathBuf,
    id: String,
}
fn safe_id(id: &str) -> bool {
    id.len() == 32
        && id
            .bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}
fn host_status() -> Value {
    let h = RegKey::predef(HKEY_LOCAL_MACHINE);
    let exists = |s: &str| h.open_subkey(s).is_ok();
    let service = |n: &str| exists(&format!(r"SYSTEM\CurrentControlSet\Services\{n}"));
    let pending = exists(
        r"SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending",
    );
    let file = system_dir().is_some_and(|p| p.join("wsl.exe").is_file());
    let service_wsl = service("WslService") || service("LxssManager");
    let compute = service("vmcompute");
    #[cfg(target_arch = "x86_64")]
    let hypervisor = std::arch::x86_64::__cpuid(1).ecx & (1 << 31) != 0;
    #[cfg(not(target_arch = "x86_64"))]
    let hypervisor = false;
    let ready = file && service_wsl && compute && hypervisor;
    json!({"wsl":file&&service_wsl,"file":file,"compute":compute,"hypervisor":hypervisor,"pending":pending&&!ready,"ready":ready})
}
fn confirm_windows(a: &Value) -> Result<Value> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    let state = host_status();
    ensure!(
        a["consent"] == true && state["pending"] != true,
        "Controlla i prerequisiti e il riavvio richiesto"
    );
    let (binary, args) = match string(a, "feature") {
        "platform" if state["compute"] != true => (
            "Dism.exe",
            "/Online /Enable-Feature /FeatureName:VirtualMachinePlatform /NoRestart",
        ),
        "wsl" if state["wsl"] != true && state["file"] == true => {
            ("wsl.exe", "--install --no-distribution")
        }
        "features" => ("OptionalFeatures.exe", ""),
        _ => bail!("Prerequisito già presente o non disponibile"),
    };
    let sys = system_dir().context("Windows non disponibile")?;
    let program = sys.join(binary);
    checked_file(&program)?;
    let wide = |p: &std::ffi::OsStr| p.encode_wide().chain([0]).collect::<Vec<_>>();
    let exe = wide(program.as_os_str());
    let params = wide(std::ffi::OsStr::new(args));
    let dir = wide(sys.as_os_str());
    let verb = wide(std::ffi::OsStr::new("runas"));
    // SAFETY: NUL-terminated system paths and fixed arguments remain alive through this call.
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            exe.as_ptr(),
            params.as_ptr(),
            dir.as_ptr(),
            1,
        )
    };
    ensure!(
        (result as isize) > 32,
        "Richiesta a Windows annullata o rifiutata"
    );
    Ok(json!({"requested":true}))
}
fn routes(a: &Value) -> Result<Vec<String>> {
    let port = a["port"].as_u64().unwrap_or_default();
    ensure!(
        (1024..=65535).contains(&port) && !matches!(port, 8080 | 8090),
        "Scegli una porta da 1024 a 65535. Le porte 8080 e 8090 sono riservate."
    );
    let mut args = vec![port.to_string()];
    for key in ["planning", "general"] {
        let text = required(a, key, 160)?;
        ensure!(
            text.as_bytes()[0].is_ascii_alphanumeric()
                && text
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"._:/-".contains(&c))
                && !text.contains(".."),
            "Nome modello non valido"
        );
        args.push(text.to_string())
    }
    Ok(args)
}
fn dir_only(path: &Path) -> Result<()> {
    let meta = fs::symlink_metadata(path)?;
    ensure!(
        meta.is_dir() && meta.file_attributes() & 0x400 == 0,
        "Cartella NOCA non sicura"
    );
    Ok(())
}
impl Instance {
    fn locate(service: &Service, create: bool) -> Result<Option<Self>> {
        let borrowed = service
            .noca
            .tracked
            .lock()
            .unwrap()
            .lease
            .as_ref()
            .is_some_and(|l| l.borrowed);
        if borrowed {
            ensure!(!create, bridge::STOP_FIRST);
            return Self::borrowed(service);
        }
        let base = service.root.parent().context("Profilo non disponibile")?;
        Self::at_base(base, create)
    }

    fn at_base(base: &Path, create: bool) -> Result<Option<Self>> {
        let root = base.join("NOCA");
        if !root.try_exists()? && !create {
            return Ok(None);
        }
        dir_only(base)?;
        if create {
            directory(base, "NOCA")?;
        } else {
            dir_only(&root)?;
        }
        let marker = root.join("instance.id");
        if !marker.try_exists()? {
            ensure!(
                create && fs::read_dir(&root)?.next().is_none(),
                "Cartella NOCA non riconosciuta. Nessuna modifica applicata"
            );
            atomic(&marker, new_id().as_bytes())?;
        }
        checked_file(&marker)?;
        ensure!(marker.metadata()?.len() == 32, "Identità WSL non valida");
        let id = fs::read_to_string(marker)?;
        ensure!(safe_id(&id), "Identità WSL non valida");
        Ok(Some(Self { root, id }))
    }
    fn name(&self) -> String {
        format!("EDEN-NOCA-{}", self.id)
    }
    fn path(&self) -> PathBuf {
        self.root.join("Linux")
    }
    // Record only the component version and past checks. Credentials and model
    // routes never leave their own stores. This file cannot start a distribution.
    fn receipt(&self) -> Result<Value> {
        let p = self.root.join("installation.json");
        let mut state = json!({});
        if !p.try_exists()? {
            return Ok(state);
        }
        checked_file(&p)?;
        ensure!(p.metadata()?.len() <= 2048, "Registro NOCA non valido");
        let doc = parse(&fs::read_to_string(p)?);
        if doc["schema"] != 1 || doc["instanceId"] != self.id || doc["version"] != NOCA_VERSION {
            return Ok(state);
        }
        for field in ["gateway", "agent"] {
            if field == "agent" && (doc["image"] != IMAGE || state["gateway"].is_null()) {
                continue;
            }
            if let Some(t) = doc[field]
                .as_i64()
                .filter(|n| (1..=now() + 60000).contains(n))
            {
                state[field] = json!(t);
            }
        }
        Ok(state)
    }
    fn save_receipt(&self, record: &Value) -> Result<()> {
        let doc = json!({"schema":1,"version":NOCA_VERSION,"image":IMAGE,"instanceId":self.id,
            "gateway":record["gateway"],"agent":record["agent"]});
        atomic(
            &self.root.join("installation.json"),
            &serde_json::to_vec(&doc)?,
        )
    }
    fn record(&self, s: &Service) -> Result<Value> {
        let saved = setting(&*s.conn()?, "nocaSetup");
        Ok(with_receipt(saved, &self.receipt()?))
    }
    fn registered(&self) -> Result<bool> {
        let lxss = match RegKey::predef(HKEY_CURRENT_USER).open_subkey(LXSS) {
            Ok(k) => k,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
            Err(e) => return Err(e.into()),
        };
        let mut found = false;
        for sub in lxss.enum_keys() {
            let distro = lxss.open_subkey(sub?)?;
            let label = distro
                .get_value::<String, _>("DistributionName")
                .unwrap_or_default();
            if !label.eq_ignore_ascii_case(&self.name()) {
                continue;
            }
            let version = distro.get_value::<u32, _>("Version")?;
            let path = PathBuf::from(distro.get_value::<String, _>("BasePath")?);
            dir_only(&self.path())?;
            ensure!(
                !found && version == 2 && fs::canonicalize(path)? == fs::canonicalize(self.path())?,
                "Ambiente WSL non gestito da EDEN"
            );
            found = true
        }
        Ok(found)
    }
    fn command(&self) -> Result<Command> {
        let sys = system_dir().context("Windows non disponibile")?;
        let exe = sys.join("wsl.exe");
        checked_file(&exe)?;
        let mut c = Command::new(exe);
        c.current_dir(&self.root)
            .env_remove("WSLENV")
            .env_remove("WSL_DISTRO_NAME")
            .creation_flags(0x08000000)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        Ok(c)
    }
    fn terminate(&self) -> Result<()> {
        if !self.registered()? {
            return Ok(());
        }
        let mut c = self.command()?;
        let mut child = c
            .args(["--terminate", &self.name()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()?;
        let start = Instant::now();
        loop {
            if let Some(status) = child.try_wait()? {
                ensure!(status.success(), "Arresto WSL non confermato");
                return Ok(());
            }
            if start.elapsed() > Duration::from_secs(22) {
                let _ = child.kill();
                let _ = child.wait();
                bail!("Arresto WSL non confermato")
            }
            std::thread::sleep(Duration::from_millis(100))
        }
    }
    fn run(
        &self,
        s: &Service,
        mut cmd: Command,
        tag: &str,
        stage: &str,
        seconds: u64,
    ) -> Result<()> {
        s.check_noca()?;
        s.install_stage(stage);
        let mut child = cmd.spawn().context("Avvio di WSL2 non riuscito")?;
        // Never persist raw command output, registry identities, keyring or model logs.
        fn tail(mut pipe: impl Read + Send + 'static) -> std::thread::JoinHandle<Vec<u8>> {
            std::thread::spawn(move || {
                let mut out = Vec::new();
                let mut buf = [0; 4096];
                while let Ok(n) = pipe.read(&mut buf) {
                    if n == 0 {
                        break;
                    }
                    out.extend_from_slice(&buf[..n]);
                    if out.len() > 8192 {
                        out.drain(..out.len() - 8192);
                    }
                }
                out
            })
        }
        let out = tail(child.stdout.take().unwrap());
        let err = tail(child.stderr.take().unwrap());
        let start = Instant::now();
        let status = loop {
            if let Some(status) = child.try_wait()? {
                break status;
            }
            if start.elapsed() > Duration::from_secs(seconds) || s.check_noca().is_err() {
                let _ = child.kill();
                let _ = child.wait();
                if tag.is_empty() {
                    // Import happens before a Linux session is claimed.
                    // Only terminate the newly imported, registered instance.
                    let _ = self.terminate();
                } else {
                    let _ = s.stop_locked_noca(false);
                }
                bail!("NOCA · {stage} · operazione interrotta o tempo scaduto")
            }
            std::thread::sleep(Duration::from_millis(150))
        };
        let stdout = out.join().unwrap_or_default();
        let stderr = err.join().unwrap_or_default();
        let data = String::from_utf8_lossy(&[stdout, stderr].concat()).replace('\0', "");
        if data.contains("EDEN_LOCAL_AGENT_MISSING") {
            bail!("Agente locale non disponibile. Controlla l’installazione in Componenti.")
        }
        let normalized = data.to_ascii_lowercase();
        let hint = if normalized.contains("hcs_e_service_not_available")
            || normalized.contains("0x80370102")
        {
            "WSL2 non disponibile. Controlla la virtualizzazione e il riavvio di Windows"
        } else if normalized.contains("no space left") {
            "Spazio su disco insufficiente"
        } else if normalized.contains("eden_agent_error") {
            "Agente non pronto. Ambiente conservato"
        } else if normalized.contains("signature") || normalized.contains("cosign") {
            "Verifica della firma non riuscita"
        } else if normalized.contains("unauthorized") || normalized.contains("denied:") {
            "Accesso al registro rifiutato"
        } else if normalized.contains("address already in use") {
            "Porta già in uso"
        } else if normalized.contains("failed to connect")
            || normalized.contains("could not resolve")
        {
            "Connessione non riuscita"
        } else if normalized.contains("keyring") || normalized.contains("credential") {
            "Archivio credenziali Linux non disponibile"
        } else {
            "Controllo non superato. Riprova il passaggio"
        };
        ensure!(
            status.success() && (tag.is_empty() || data.lines().any(|l| l.trim() == tag)),
            "NOCA · {stage} · {hint} ({})",
            status.code().unwrap_or(-1)
        );
        s.check_noca()?;
        Ok(())
    }
    fn import(&self, s: &Service) -> Result<()> {
        if self.registered()? {
            return Ok(());
        }
        let file = s.verified_package("ubuntu")?;
        let path = s.download_path(pin("ubuntu")?)?;
        let linux = directory(&self.root, "Linux")?;
        ensure!(
            fs::read_dir(&linux)?.next().is_none(),
            "Cartella Linux occupata. Ripristino automatico bloccato"
        );
        let mut c = self.command()?;
        c.args(["--import", &self.name()])
            .arg(&linux)
            .arg(path)
            .args(["--version", "2"]);
        self.run(s, c, "", "Ubuntu WSL2", 600)?;
        drop(file);
        ensure!(self.registered()?, "Registrazione WSL non confermata");
        Ok(())
    }
    fn linux_command(&self, script: &str, args: &[&str]) -> Result<Command> {
        ensure!(self.registered()?, "Installa prima Ubuntu per EDEN");
        let mut c = self.command()?;
        let who = if script == OPERATOR { "eden" } else { "root" };
        c.args([
            "--distribution",
            &self.name(),
            "--user",
            who,
            "--cd",
            "/",
            "--exec",
            "/usr/bin/env",
            "-i",
            "PATH=/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
            if who == "eden" {
                "HOME=/home/eden"
            } else {
                "HOME=/root"
            },
            "/bin/bash",
            "--noprofile",
            "--norc",
            "-c",
            &script.replace('\r', ""),
            "eden",
            &self.id,
        ])
        .args(args);
        Ok(c)
    }
    // This local-only path must also work during application exit and when
    // network access has been revoked. Do not start a new session to stop one.
    fn suspend(&self, agent: bool, managed: bool) -> Result<()> {
        let mut child = self
            .linux_command(
                OPERATOR,
                &[
                    "suspend",
                    if agent { "agent" } else { "gateway" },
                    if managed { "managed" } else { "standard" },
                ],
            )?
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()?;
        let start = Instant::now();
        loop {
            if let Some(status) = child.try_wait()? {
                ensure!(status.success(), "Arresto agente non confermato");
                return Ok(());
            }
            if start.elapsed() > Duration::from_secs(45) {
                let _ = child.kill();
                let _ = child.wait();
                bail!("Arresto agente non confermato")
            }
            std::thread::sleep(Duration::from_millis(100))
        }
    }
    fn linux(
        &self,
        s: &Service,
        stage: &str,
        script: &str,
        args: &[&str],
        input: Option<File>,
        tag: &str,
    ) -> Result<()> {
        let mut c = self.linux_command(script, args)?;
        if let Some(f) = input {
            c.stdin(Stdio::from(f));
        }
        self.run(
            s,
            c,
            tag,
            stage,
            if stage == "GHCR" {
                3600
            } else if stage == "APT" || stage == "OpenShell" {
                1200
            } else {
                180
            },
        )
    }
    fn prepare_setup(&self, s: &Service) -> Result<()> {
        for code in group("noca")? {
            s.check_noca()?;
            s.verified_package(code)?;
        }
        space_ok(&self.root, 4 * 1024 * 1024 * 1024)?;
        self.import(s)
    }

    fn setup(&self, s: &Service) -> Result<()> {
        self.linux(s, "WSL", PREPARE, &[], None, "EDEN_PREPARED")?;
        self.terminate()?;
        // Restart only this distribution to apply its systemd, automount and interop settings.
        self.linux(s, "APT", DEPS, &[], None, "EDEN_DEPS")?;
        for code in ["noca", "cosign"] {
            let f = s.verified_package(code)?;
            self.linux(
                s,
                code,
                UNPACK,
                &[code, string(pin(code)?, "id")],
                Some(f),
                "EDEN_COPY",
            )?;
        }
        self.gateway(s)
    }
    fn gateway(&self, s: &Service) -> Result<()> {
        self.linux(s, "OpenShell", OPERATOR, &["gateway"], None, "EDEN_GATEWAY")?;
        s.check_noca()?;
        // A systemd service alone does not keep a WSL session open. Hold a
        // read-only stdin pipe for the lifetime of the explicitly started session.
        let mut child = self
            .command()?
            .args([
                "--distribution",
                &self.name(),
                "--user",
                "eden",
                "--cd",
                "/",
                "--exec",
                "/bin/cat",
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()?;
        std::thread::sleep(Duration::from_millis(150));
        ensure!(child.try_wait()?.is_none(), "Sessione WSL non disponibile");
        s.noca.tracked.lock().unwrap().keeper = Some(child);
        s.check_noca()?;
        Ok(())
    }
}
impl Service {
    // A timed-out WSL operator may require terminating the distribution.
    // The operation lock excludes new desktop starts through the command.
    fn protect_virtual_desktops(&self) -> Result<()> {
        ensure!(
            !self.has_running_virtual_desktops(),
            "Termina prima il lavoro sui desktop Linux e fermali per continuare."
        );
        Ok(())
    }

    fn check_noca(&self) -> Result<()> {
        ensure!(self.noca.stops.load(SeqCst) == 0, "Arresto NOCA in corso.");
        self.check_installer(true)
    }

    // The operation lock is held, but no DB or tracked-session lock is held
    // while waiting for Linux. Never start a new Linux session just to stop it.
    fn stop_locked_noca(&self, graceful: bool) -> Result<bool> {
        self.close_virtual_desktops();
        self.noca.bridge_review.lock().unwrap().take();
        let (target, link, managed) = {
            let mut tracked = self.noca.tracked.lock().unwrap();
            tracked.refresh();
            (
                tracked.session.begin_stop(),
                tracked.bridge.take(),
                tracked.lease.as_ref().is_some_and(|l| l.managed),
            )
        };
        // Release the pipes and the temporary router before touching the
        // ordinary gateway. Retain the identity lease through termination.
        if let Some(link) = link {
            link.close();
        }
        let Some((id, can_suspend, agent)) = target else {
            return Ok(false);
        };
        let result = (|| -> Result<bool> {
            let inst = Instance::locate(self, false)?.context("Ambiente non configurato")?;
            ensure!(
                inst.id == id && inst.registered()?,
                "Ambiente WSL non gestito da EDEN"
            );
            let clean = graceful && can_suspend && inst.suspend(agent, managed).is_ok();
            self.noca.tracked.lock().unwrap().release();
            // The request is to end the dedicated distribution even if an
            // individual Linux service did not acknowledge suspension.
            inst.terminate()?;
            Ok(clean)
        })();
        let mut tracked = self.noca.tracked.lock().unwrap();
        tracked.release();
        tracked
            .session
            .stopped(result.is_ok(), matches!(&result, Ok(true)));
        if result.is_ok() {
            tracked.lease.take();
        }
        result.map(|clean| !clean)
    }

    fn request_noca_stop(&self) -> Result<bool> {
        self.noca.stops.fetch_add(1, SeqCst);
        let _operation = self.noca.operation.lock().unwrap();
        let result = self.stop_locked_noca(true);
        self.noca.stops.fetch_sub(1, SeqCst);
        result
    }

    pub fn stop_owned_noca(&self) {
        // Phase and ownership survive a failed attempt, including global stop.
        let _ = self.request_noca_stop();
    }

    fn noca_status(&self, host: Value) -> Result<Value> {
        let app = Instance::locate(self, false)?;
        let registered = app
            .as_ref()
            .map(Instance::registered)
            .transpose()?
            .unwrap_or(false);
        let instance = app.as_ref().filter(|_| registered);
        let mut record = match instance {
            Some(inst) => inst.record(self)?,
            None => json!({}),
        };
        let desktops = self.has_running_virtual_desktops();
        let mut tracked = self.noca.tracked.lock().unwrap();
        tracked.refresh();
        let registered_id = instance.map(|inst| inst.id.as_str());
        let mut live = tracked.session.view(registered_id);
        live["desktops"] = json!(desktops);
        let owner = tracked.lease.as_ref().is_some_and(|lease| !lease.borrowed);
        if let Some(ticket) =
            registered_id.and_then(|id| tracked.session.resume_offer(id, owner, &record))
        {
            live["agentTicket"] = json!(ticket);
        }
        if let Some(link) = tracked.bridge.as_ref() {
            let link = link.clone();
            let verified =
                registered_id.is_some_and(|id| tracked.session.verified(id, &link.route()));
            if verified {
                tracked.session.trial.status(&mut live);
            }
            drop(tracked);
            link.describe(self, verified, &mut live, &mut record);
            return Ok(json!({
                "host":host, "registered":registered, "record":record,
                "session":live["phase"] == "open", "owned":true,
                "live":live, "image":&IMAGE[..12], "version":NOCA_VERSION,
            }));
        }
        if let (Some(id), Ok(saved)) = (registered_id, routes(&record)) {
            if tracked.session.verified(id, &saved) {
                tracked.session.trial.status(&mut live);
            }
        }
        Ok(json!({
            "host":host, "registered":registered, "record":record,
            "session":live["phase"] == "open", "owned":tracked.session.owner().is_some(),
            "live":live, "image":&IMAGE[..12], "version":NOCA_VERSION,
        }))
    }

    fn start_noca(
        &self,
        inst: &Instance,
        mut stored: Value,
        repair: bool,
        managed: Option<bool>,
    ) -> Result<Value> {
        let active = {
            let mut tracked = self.noca.tracked.lock().unwrap();
            tracked.refresh();
            let active = tracked.session.active(&inst.id);
            ensure!(
                active || tracked.session.owner().is_none(),
                "Ferma la sessione NOCA prima di riavviare."
            );
            active
        };
        // Every EDEN profile, including the default, must hold the same
        // cross-process lease while operating this distribution.
        let mut lease = if active {
            None
        } else {
            Some(bridge::Lease::acquire(inst, managed)?)
        };
        if !repair {
            ensure!(
                stored["gateway"].is_number(),
                "Completa prima la configurazione"
            );
            if active {
                return Ok(stored);
            }
        } else {
            // Validate packages before disrupting an already working session.
            self.protect_virtual_desktops()?;
            inst.prepare_setup(self)?;
            if active {
                ensure!(
                    !self.stop_locked_noca(true)?,
                    "Sospensione NOCA non confermata."
                );
                lease = Some(bridge::Lease::acquire(inst, None)?);
            }
        }
        self.check_noca()?;
        ensure!(inst.registered()?, "Installa prima Ubuntu per EDEN");
        {
            let mut tracked = self.noca.tracked.lock().unwrap();
            tracked.session.claim(&inst.id)?;
            tracked.lease = lease;
        }
        let result = (|| -> Result<Value> {
            if repair {
                inst.setup(self)?
            } else {
                if managed.is_some() {
                    let script = format!("test -f /var/lib/eden-deps-1 || exit 29\n{DEPS}");
                    inst.linux(self, "APT", &script, &[], None, "EDEN_DEPS")?;
                } else {
                    inst.linux(self, "APT", DEPS, &[], None, "EDEN_DEPS")?;
                }
                inst.gateway(self)?
            };
            self.check_noca()?;
            stored["gateway"] = json!(now());
            if managed.is_none() {
                inst.save_receipt(&stored)?;
                set(&*self.conn()?, "nocaSetup", &stored)?;
            }
            self.check_noca()?;
            let mut tracked = self.noca.tracked.lock().unwrap();
            tracked.session.opened(&inst.id)?;
            tracked.refresh();
            ensure!(
                tracked.session.active(&inst.id),
                "Sessione NOCA non disponibile."
            );
            Ok(stored)
        })();
        if result.is_err() {
            let _ = self.stop_locked_noca(false);
        }
        result
    }

    fn run_noca_check(
        &self,
        inst: &Instance,
        method: &str,
        args: &Value,
        mut stored: Value,
    ) -> Result<Value> {
        self.protect_virtual_desktops()?;
        let check = {
            let mut tracked = self.noca.tracked.lock().unwrap();
            tracked.refresh();
            tracked.session.prepare(&inst.id, method, args, &stored)?
        };
        let event = match &check {
            Check::Agent => {
                space_ok(&inst.root, 4 * 1024 * 1024 * 1024)?;
                inst.linux(self, "GHCR", OPERATOR, &["agent"], None, "EDEN_AGENT")?;
                "agent"
            }
            Check::Apply(parts) | Check::Models(parts) => {
                let applying = matches!(&check, Check::Apply(_));
                let action = if applying { "routes" } else { "models" };
                inst.linux(
                    self,
                    "Router",
                    OPERATOR,
                    &[action, &parts[0], &parts[1], &parts[2]],
                    None,
                    if applying {
                        "EDEN_ROUTES"
                    } else {
                        "EDEN_MODELS"
                    },
                )?;
                if applying {
                    stored["port"] = args["port"].clone();
                    stored["planning"] = json!(parts[1]);
                    stored["general"] = json!(parts[2]);
                    stored["models"] = Value::Null;
                    stored["probe"] = Value::Null;
                }
                action
            }
            Check::Probe => {
                inst.linux(self, "OpenShell", OPERATOR, &["check"], None, "EDEN_PROBE")?;
                "probe"
            }
        };
        self.check_noca()?;
        stored[event] = json!(now());
        if event == "agent" {
            inst.save_receipt(&stored)?;
        }
        set(&*self.conn()?, "nocaSetup", &stored)?;
        self.check_noca()?;
        let mut tracked = self.noca.tracked.lock().unwrap();
        tracked.refresh();
        tracked.session.success(&inst.id, check)?;
        Ok(stored)
    }

    pub fn noca_action(&self, method: &str, a: &Value) -> Result<Value> {
        if let Some(op) = method.strip_prefix("noca.screens.") {
            return self.desk_action(op, a);
        }
        if method == "noca.status" {
            return self.noca_status(host_status());
        }
        if method.starts_with("noca.basalt.") {
            return self.noca_bridge_action(method, a);
        }
        if method.starts_with("noca.plan.") {
            return self.noca_plan_action(method, a);
        }
        if method.starts_with("noca.capabilities.") {
            return self.noca_capability_action(method, a);
        }
        ensure!(a["consent"] == true, "Conferma prima di procedere");
        if method == "noca.stop" {
            return Ok(json!({"forced":self.request_noca_stop()?}));
        }
        let _step = self.begin_installer("NOCA")?;
        self.check_noca()?;
        if method == "noca.windows" {
            ensure!(self.noca_bridge_link().is_none(), bridge::STOP_FIRST);
            return confirm_windows(a);
        }
        let _operation = self
            .noca
            .operation
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Arresto NOCA in corso."))?;
        self.check_noca()?;
        if method == "noca.agent" && (a.get("resumeOnly").is_some() || a.get("ticket").is_some()) {
            self.protect_virtual_desktops()?;
            return self.resume_local_noca(a);
        }
        if let Some(response) = self.noca_bridge_active(method, a)? {
            return Ok(response);
        }
        self.noca.bridge_review.lock().unwrap().take();
        ensure!(
            host_status()["ready"] == true,
            "WSL2 non pronto. Controlla la virtualizzazione e il riavvio di Windows"
        );
        let inst =
            Instance::locate(self, method == "noca.setup")?.context("Installa prima NOCA")?;
        let stored = if inst.registered()? {
            inst.record(self)?
        } else {
            json!({})
        };
        if matches!(method, "noca.setup" | "noca.start") {
            self.start_noca(&inst, stored, method == "noca.setup", None)
        } else {
            self.run_noca_check(&inst, method, a, stored)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn operator_gateway_and_local_resume_have_separate_permissions() {
        let (_, actions) = OPERATOR.split_once("case \"$2\" in").unwrap();
        let (gateway, tail) = actions.split_once("    resume)").unwrap();
        let (local, install) = tail.split_once("    agent)").unwrap();
        assert!(gateway.contains("suspend_agent"));
        assert!(!gateway.contains("resume_agent") && !gateway.contains("sandbox_transition start"));
        assert!(local.contains("docker image inspect") && local.contains("resume_agent"));
        assert!(!local.contains("sandbox create") && !local.contains("pull"));
        assert!(install.contains("sandbox create --name eden-carbon"));
    }

    #[test]
    fn noca_routes_and_consent_are_closed() -> Result<()> {
        let good = json!({"port":8081,"planning":"local/qwen:14B","general":"vision-1.0"});
        assert_eq!(routes(&good)?.len(), 3);
        for id in [
            "-bad",
            "../test",
            "x;exit",
            "x y",
            "$HOME",
            "/etc/passwd",
            "m\nok",
        ] {
            let mut bad = good.clone();
            bad["planning"] = json!(id);
            assert!(routes(&bad).is_err());
        }
        for port in [0, 80, 8080, 8090, 65536] {
            let mut bad = good.clone();
            bad["port"] = json!(port);
            assert!(routes(&bad).is_err());
        }
        let temp = tempfile::tempdir()?;
        let s = Service::open(
            temp.path().join("Dati"),
            temp.path().join("engine"),
            false,
            Box::new(|_| {}),
        )?;
        let state = s.noca_action("noca.status", &Value::Null)?;
        assert_eq!(state["registered"], false);
        assert!(!temp.path().join("NOCA").exists());
        for command in [
            "noca.setup",
            "noca.agent",
            "noca.windows",
            "noca.routes",
            "noca.start",
            "noca.stop",
        ] {
            assert!(s.noca_action(command, &good).is_err());
        }
        s.offline.store(true, SeqCst);
        assert!(
            s.noca_action("noca.setup", &json!({"consent":true}))
                .is_err()
        );
        let inst = Instance::locate(&s, true)?.unwrap();
        assert!(safe_id(&inst.id) && !inst.registered()?);
        let valid =
            json!({"gateway":now(),"agent":now(),"planning":"private","port":4242,"probe":now()});
        inst.save_receipt(&valid)?;
        assert_eq!(
            inst.receipt()?,
            json!({"gateway":valid["gateway"],"agent":valid["agent"]})
        );
        let unregistered = s.noca_action("noca.status", &Value::Null)?;
        assert_eq!(unregistered["record"], json!({}));
        assert_eq!(unregistered["session"], false);
        atomic(
            &inst.root.join("installation.json"),
            br#"{"instanceId":"other","schema":1,"version":"0.0.2","gateway":5}"#,
        )?;
        assert_eq!(inst.receipt()?, json!({}));
        assert!(OPERATOR.contains(IMAGE));
        fs::write(inst.root.join("instance.id"), "docker-desktop")?;
        assert!(Instance::locate(&s, false).is_err());
        s.close();
        Ok(())
    }
}
