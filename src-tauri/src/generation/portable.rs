//! Launch only a trusted portable installation chosen in the native picker.
//! A fingerprint binds the two entry files to the review. It does not certify
//! the distribution, its Python modules or the provenance of its DLLs.
use super::*;
use anyhow::anyhow;
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::Read,
    net::{Ipv4Addr, TcpListener, TcpStream},
    os::windows::{
        ffi::OsStrExt,
        fs::{MetadataExt, OpenOptionsExt},
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
    },
    path::{Path, PathBuf},
    sync::{MutexGuard, Weak},
};
use windows_sys::Win32::{
    Foundation::{HANDLE_FLAG_INHERIT, SetHandleInformation, WAIT_TIMEOUT},
    Storage::FileSystem::{
        BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
        FILE_READ_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE, GetFileInformationByHandle,
    },
    System::{JobObjects::*, Threading::*},
};

const FOLDER: &str = "Seleziona la cartella locale di ComfyUI Windows Portable con python_embeded e ComfyUI, senza collegamenti";
const FILES: &str =
    "Python o main.py non valido. Controlla l’estrazione di ComfyUI Windows Portable";
const CHANGED: &str = "La cartella è cambiata. Seleziona di nuovo ComfyUI";
const REVIEW: &str = "La conferma è scaduta o è già stata usata. Scegli di nuovo la cartella";
const PORT: &str = "La porta è occupata o non disponibile. Scegli un’altra porta";
const RUNNING: &str = "ComfyUI è già gestito da EDEN. Arrestalo prima di avviare un’altra copia";
const LAUNCH: &str =
    "Impossibile avviare ComfyUI da EDEN. Controlla la cartella e i permessi di Windows";
const MEMORY: &str =
    "Memoria disponibile insufficiente per avviare ComfyUI. Chiudi altre app e riprova";
const SESSION: &str =
    "La sessione ComfyUI non corrisponde. Controlla lo stato e ripeti la verifica";
const STARTING: &str = "Attendi l’avvio di ComfyUI e riprova";
const MODELS: &str = "Controlla la cartella models, i nomi, le dimensioni e le copie duplicate";
const VALID_FOR: Duration = Duration::from_secs(120);
const START_LIMIT: Duration = Duration::from_secs(120);
const PYTHON: &str = r"python_embeded\python.exe";
const MAIN: &str = r"ComfyUI\main.py";

#[derive(Clone, Copy, PartialEq, Eq)]
struct Config {
    port: u16,
    cpu: bool,
}

impl Config {
    fn parse(a: &Value) -> Result<Self> {
        Ok(Self {
            port: super::port(a)?,
            cpu: match a.get("cpu") {
                None => false,
                Some(v) => v.as_bool().context(INVALID)?,
            },
        })
    }

    fn command(self, exe: &Path) -> Result<Vec<u16>> {
        let path = exe.to_str().context(FOLDER)?;
        ensure!(
            exe.is_absolute() && !path.contains('"') && !path.chars().any(char::is_control),
            FOLDER
        );
        let flags = inspect::REQUIRED_FLAGS.join(" ");
        let cpu = if self.cpu { " --cpu" } else { "" };
        let line = format!(
            "\"{path}\" -s .\\{MAIN} --listen 127.0.0.1 --port {} {flags} --disable-assets --disable-auto-launch{cpu}",
            self.port
        );
        let wide: Vec<_> = line.encode_utf16().chain([0]).collect();
        ensure!(wide.len() < 32767, FOLDER);
        Ok(wide)
    }
}

fn validate(method: &str, a: &Value) -> Result<()> {
    let extra: &[&str] = match method {
        "pick" => &["port", "cpu", "consent"],
        "start" => &["port", "cpu", "ticket", "consent", "reviewed"],
        "discard" => &["ticket"],
        "status" => &[],
        "stop" => &["session"],
        _ => bail!(INVALID),
    };
    ensure!(
        a.as_object()
            .context(INVALID)?
            .keys()
            .all(|k| { matches!(k.as_str(), "project" | "chat") || extra.contains(&k.as_str()) }),
        INVALID
    );
    if matches!(method, "pick" | "start") {
        ensure!(a["consent"] == true, CONSENT);
        Config::parse(a)?;
    }
    if method == "start" {
        ensure!(a["reviewed"] == true, CONSENT);
    }
    Ok(())
}

// The picker supplies the root. No IPC string is interpreted as a path.
// Use the same fixed/removable drive and no-reparse checks as model imports.
#[derive(PartialEq, Eq)]
struct Stamp {
    identity: (u32, u32, u32),
    digest: [u8; 32],
}

fn fingerprint(file: &mut File, executable: bool) -> Result<Stamp> {
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the live file handle and writable output outlive the call.
    ensure!(
        unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } != 0
            && info.nNumberOfLinks == 1,
        FILES
    );
    let size = file.metadata().context(FILES)?.len();
    let limit = if executable { 32 << 20 } else { 4 << 20 };
    ensure!((1..=limit).contains(&size), FILES);
    let mut digest = Sha256::new();
    let mut buffer = vec![0; 65536];
    let mut left = size;
    while left != 0 {
        let count = left.min(buffer.len() as u64) as usize;
        let part = &mut buffer[..count];
        file.read_exact(part).context(FILES)?;
        if executable && left == size {
            // Require a Windows x64 executable header, not just a filename.
            ensure!(part.len() >= 64 && part.starts_with(b"MZ"), FILES);
            let pe = u32::from_le_bytes(part[60..64].try_into()?) as usize;
            ensure!(
                pe >= 64 && part.get(pe..pe + 6) == Some(b"PE\0\0\x64\x86".as_slice()),
                FILES
            );
        } else if !executable {
            ensure!(!part.contains(&0), FILES);
        }
        digest.update(&*part);
        left -= count as u64;
    }
    Ok(Stamp {
        identity: (
            info.dwVolumeSerialNumber,
            info.nFileIndexHigh,
            info.nFileIndexLow,
        ),
        digest: digest.finalize().into(),
    })
}

fn pin_folder(dir: &Path) -> Result<File> {
    let file = File::options()
        .access_mode(FILE_READ_ATTRIBUTES)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(dir)
        .context(FOLDER)?;
    let meta = file.metadata().context(FOLDER)?;
    ensure!(meta.is_dir() && meta.file_attributes() & 0x400 == 0, FOLDER);
    Ok(file)
}

struct Checked {
    stamps: [Stamp; 2],
    // No directory rename, file replacement or modification during launch.
    _pins: Vec<File>,
}

fn inspect_folder(root: &Path) -> Result<Checked> {
    let python = root.join(PYTHON);
    let main = root.join(MAIN);
    let locked =
        |path: &Path| crate::media::generated::locked_model(path).map_err(|_| anyhow!(FOLDER));
    // Validate the full path before opening any directories, including UNC
    // and mapped drive rejection. Then reopen both files under directory pins.
    drop(locked(&python)?);
    let mut pins = Vec::new();
    let parents = root.ancestors().collect::<Vec<_>>();
    for dir in parents.into_iter().rev().skip(1) {
        pins.push(pin_folder(dir)?);
    }
    pins.push(pin_folder(python.parent().context(FOLDER)?)?);
    pins.push(pin_folder(main.parent().context(FOLDER)?)?);
    let mut exe = locked(&python)?;
    let mut script = locked(&main)?;
    let stamps = [
        fingerprint(&mut exe, true)?,
        fingerprint(&mut script, false)?,
    ];
    pins.extend([exe, script]);
    Ok(Checked {
        stamps,
        _pins: pins,
    })
}

struct Review {
    project: String,
    ticket: String,
    root: PathBuf,
    stamps: [Stamp; 2],
    config: Config,
    expires: Instant,
}

impl Review {
    fn public(&self) -> Result<Value> {
        let folder = self
            .root
            .file_name()
            .and_then(|v| v.to_str())
            .context(FOLDER)?;
        Ok(json!({
            "ticket":self.ticket, "folder":folder, "port":self.config.port,
            "cpu":self.config.cpu, "expiresIn":VALID_FOR.as_secs()
        }))
    }

    fn reopen(&self) -> Result<Checked> {
        let checked = inspect_folder(&self.root).map_err(|_| anyhow!(CHANGED))?;
        ensure!(checked.stamps == self.stamps, CHANGED);
        Ok(checked)
    }
}

// Clones held by an inspection or grant never keep the Windows job alive.
// A terminated process handle cannot silently become a new service on the
// same port, even if Windows later reuses the process identifier.
struct Process {
    handle: OwnedHandle,
    pid: u32,
    port: u16,
    root: PathBuf,
    revoked: AtomicBool,
    ended: tokio::sync::watch::Receiver<()>,
}

#[derive(Clone)]
pub(crate) struct Owner(Arc<Process>);

impl Owner {
    // Hashing calls this once per block. The supervisor owns the process and
    // listener probes, so this path needs neither a lock nor a TCP table scan.
    pub(super) fn not_revoked(&self) -> Result<()> {
        ensure!(!self.0.revoked.load(SeqCst), STOPPED);
        Ok(())
    }

    pub(super) fn ended(&self) -> tokio::sync::watch::Receiver<()> {
        self.0.ended.clone()
    }

    fn alive(&self) -> bool {
        // SAFETY: this handle is owned until all Owner values have dropped.
        !self.0.revoked.load(SeqCst)
            && unsafe { WaitForSingleObject(self.0.handle.as_raw_handle(), 0) == WAIT_TIMEOUT }
    }

    pub(crate) fn check(&self) -> Result<()> {
        ensure!(
            self.alive()
                && crate::loopback::listener(self.0.port, self.0.pid).is_ok()
                && self.alive(),
            SESSION
        );
        Ok(())
    }

    pub(crate) fn verify(&self, stream: &TcpStream) -> Result<()> {
        self.check()?;
        ensure!(
            stream.peer_addr().is_ok_and(|a| a.port() == self.0.port)
                && crate::loopback::verify(stream, self.0.pid).is_ok()
                && self.alive(),
            SESSION
        );
        Ok(())
    }

    pub(crate) fn models(&self) -> Result<PathBuf> {
        self.check()?;
        // Ancestors through ComfyUI are already pinned by the live session.
        let models = self.0.root.join("ComfyUI").join("models");
        let _dir = pin_folder(&models).map_err(|_| anyhow!(MODELS))?;
        self.check()?;
        Ok(models)
    }
}

struct Server {
    owner: Owner,
    // Closing this single sender wakes the exact grant that pins the models.
    _lifetime: tokio::sync::watch::Sender<()>,
    // This is the only handle to the unnamed, non-inheritable kill-on-close
    // job. Closing it affects neither an existing service nor an arbitrary PID.
    _job: OwnedHandle,
    _files: Checked,
}

impl Drop for Server {
    fn drop(&mut self) {
        self.owner.0.revoked.store(true, SeqCst);
    }
}

enum Phase {
    Starting(Server),
    Ready(Server),
    Exited,
    Timeout,
}

impl Phase {
    fn name(&self) -> &'static str {
        match self {
            Self::Starting(_) => "starting",
            Self::Ready(_) => "ready",
            Self::Exited => "exited",
            Self::Timeout => "timeout",
        }
    }

    fn active(&self) -> bool {
        matches!(self, Self::Starting(_) | Self::Ready(_))
    }
}

struct Session {
    project: String,
    key: String,
    config: Config,
    phase: Phase,
}

impl Session {
    fn public(&self, project: &str) -> Value {
        if self.project != project {
            return json!({"state":"other"});
        }
        json!({"state":self.phase.name(),"session":self.key,"port":self.config.port,"cpu":self.config.cpu})
    }
}

#[derive(Default)]
struct State {
    epoch: u64,
    review: Option<Review>,
    session: Option<Session>,
}

impl State {
    fn consume(
        &mut self,
        project: &str,
        ticket: &str,
        config: Config,
        now: Instant,
    ) -> Result<Review> {
        // A ticket used for a mismatching configuration cannot be retried.
        let review = self
            .review
            .take_if(|r| r.project == project && r.ticket == ticket)
            .context(REVIEW)?;
        ensure!(review.expires > now && review.config == config, REVIEW);
        Ok(review)
    }

    fn available(&self) -> Result<()> {
        ensure!(
            !self.session.as_ref().is_some_and(|s| s.phase.active()),
            RUNNING
        );
        Ok(())
    }

    fn stop(&mut self, project: &str, key: &str) -> Option<Session> {
        self.session
            .take_if(|s| s.project == project && s.key == key)
    }

    fn owner(&self, project: &str, port: u16, key: Option<&str>) -> Result<Option<Owner>> {
        let Some(s) = self.session.as_ref().filter(|s| s.config.port == port) else {
            ensure!(key.is_none(), SESSION);
            return Ok(None);
        };
        // Never reinterpret a managed port as manual after a crash or timeout.
        ensure!(project == s.project && key == Some(s.key.as_str()), SESSION);
        match &s.phase {
            Phase::Ready(server) => Ok(Some(server.owner.clone())),
            Phase::Starting(_) => bail!(STARTING),
            _ => bail!(SESSION),
        }
    }
}

#[derive(Default)]
pub(crate) struct Portable {
    inner: Arc<Mutex<State>>,
}

impl Portable {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub(crate) fn revoke(&self, project: Option<&str>) {
        let applies = |p: &str| project.is_none_or(|id| id == p);
        let mut state = self.lock();
        state.epoch = state.epoch.wrapping_add(1);
        state.review.take_if(|r| applies(&r.project));
        let stopped = state.session.take_if(|s| applies(&s.project));
        drop(state);
        drop(stopped);
    }

    pub(crate) fn owner(
        &self,
        project: &str,
        port: u16,
        key: Option<&str>,
    ) -> Result<Option<Owner>> {
        let owner = self.lock().owner(project, port, key)?;
        if let Some(owner) = &owner {
            owner.check()?;
        }
        Ok(owner)
    }
}

// Keep the user's credentials, Python search paths, remote models and proxies
// out of the child. Its private cache lasts only for this process. This is
// environment hygiene, not a sandbox for running an untrusted distribution.
fn environment(system: &Path, scratch: &Path, threads: usize) -> Result<Vec<u16>> {
    let windows = system.parent().and_then(Path::to_str).context(LAUNCH)?;
    let system = system.to_str().context(LAUNCH)?;
    let scratch = scratch.to_str().context(LAUNCH)?;
    let threads = threads.max(1).to_string();
    let mut block = Vec::new();
    for (name, value) in [
        ("APPDATA", scratch),
        ("HF_HOME", scratch),
        ("HF_HUB_DISABLE_TELEMETRY", "1"),
        ("HF_HUB_OFFLINE", "1"),
        ("HOME", scratch),
        ("LOCALAPPDATA", scratch),
        ("MKL_NUM_THREADS", &threads),
        ("OMP_NUM_THREADS", &threads),
        ("OPENBLAS_NUM_THREADS", &threads),
        ("PATH", system),
        ("PYTHONDONTWRITEBYTECODE", "1"),
        ("PYTHONNOUSERSITE", "1"),
        ("SystemRoot", windows),
        ("TEMP", scratch),
        ("TMP", scratch),
        ("TORCH_HOME", scratch),
        ("TRANSFORMERS_OFFLINE", "1"),
        ("USERPROFILE", scratch),
        ("WINDIR", windows),
    ] {
        ensure!(!value.contains('\0'), LAUNCH);
        block.extend(name.encode_utf16());
        block.push(b'=' as u16);
        block.extend(value.encode_utf16());
        block.push(0);
    }
    block.push(0);
    ensure!(block.len() < 32767, LAUNCH);
    Ok(block)
}

fn wide(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain([0]).collect()
}

struct Attributes(LPPROC_THREAD_ATTRIBUTE_LIST);

impl Drop for Attributes {
    fn drop(&mut self) {
        // SAFETY: constructed only after successful initialization, and
        // destroyed before the backing storage or the attribute value.
        unsafe { DeleteProcThreadAttributeList(self.0) }
    }
}

fn suspended(
    review: &Review,
    files: Checked,
    scratch: &Path,
    threads: usize,
) -> Result<(Server, OwnedHandle)> {
    let python = review.root.join(PYTHON);
    let mut args = review.config.command(&python)?;
    let app = wide(&python);
    let cwd = wide(&review.root);
    let env = environment(
        &crate::hardware::system_dir().context(LAUNCH)?,
        scratch,
        threads,
    )?;
    // Python and its logging libraries expect usable standard streams even
    // when the application has no console. Pass *only* this null device.
    let null = File::options()
        .read(true)
        .write(true)
        .open(r"\\.\NUL")
        .context(LAUNCH)?;
    let stdio = null.as_raw_handle();
    // SAFETY: the unnamed job is immediately owned. Its handle is never
    // inherited. Windows assigns the child to it *during* creation so even
    // termination of EDEN before ResumeThread cannot orphan the child.
    unsafe {
        let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        ensure!(!handle.is_null(), LAUNCH);
        let job = OwnedHandle::from_raw_handle(handle);
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        ensure!(
            SetInformationJobObject(
                handle,
                JobObjectExtendedLimitInformation,
                std::ptr::from_ref(&limits).cast(),
                std::mem::size_of_val(&limits) as u32,
            ) != 0,
            LAUNCH
        );
        let mut bytes = 0usize;
        InitializeProcThreadAttributeList(std::ptr::null_mut(), 2, 0, &mut bytes);
        ensure!((1..=65536).contains(&bytes), LAUNCH);
        let mut storage = vec![0usize; bytes.div_ceil(std::mem::size_of::<usize>())];
        let ptr = storage.as_mut_ptr().cast();
        ensure!(
            InitializeProcThreadAttributeList(ptr, 2, 0, &mut bytes) != 0,
            LAUNCH
        );
        let attrs = Attributes(ptr);
        ensure!(
            UpdateProcThreadAttribute(
                attrs.0,
                0,
                PROC_THREAD_ATTRIBUTE_JOB_LIST as usize,
                std::ptr::from_ref(&handle).cast(),
                std::mem::size_of_val(&handle),
                std::ptr::null_mut(),
                std::ptr::null(),
            ) != 0,
            LAUNCH
        );
        let mut start = STARTUPINFOEXW::default();
        start.StartupInfo.cb = std::mem::size_of_val(&start) as u32;
        start.lpAttributeList = attrs.0;
        ensure!(
            SetHandleInformation(stdio, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT) != 0
                && UpdateProcThreadAttribute(
                    attrs.0,
                    0,
                    PROC_THREAD_ATTRIBUTE_HANDLE_LIST as usize,
                    std::ptr::from_ref(&stdio).cast(),
                    std::mem::size_of_val(&stdio),
                    std::ptr::null_mut(),
                    std::ptr::null(),
                ) != 0,
            LAUNCH
        );
        start.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        start.StartupInfo.hStdInput = stdio;
        start.StartupInfo.hStdOutput = stdio;
        start.StartupInfo.hStdError = stdio;
        let mut info = PROCESS_INFORMATION::default();
        // SAFETY: all inputs are live through this call, including the
        // mutable command, explicit executable and double-NUL environment.
        ensure!(
            CreateProcessW(
                app.as_ptr(),
                args.as_mut_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                1,
                EXTENDED_STARTUPINFO_PRESENT
                    | CREATE_SUSPENDED
                    | CREATE_NO_WINDOW
                    | CREATE_UNICODE_ENVIRONMENT
                    | BELOW_NORMAL_PRIORITY_CLASS,
                env.as_ptr().cast(),
                cwd.as_ptr(),
                &start.StartupInfo,
                &mut info,
            ) != 0,
            LAUNCH
        );
        let thread = OwnedHandle::from_raw_handle(info.hThread);
        let (lifetime, ended) = tokio::sync::watch::channel(());
        let owner = Owner(Arc::new(Process {
            handle: OwnedHandle::from_raw_handle(info.hProcess),
            pid: info.dwProcessId,
            port: review.config.port,
            root: review.root.clone(),
            revoked: AtomicBool::new(false),
            ended,
        }));
        Ok((
            Server {
                owner,
                _lifetime: lifetime,
                _job: job,
                _files: files,
            },
            thread,
        ))
    }
}

fn listener_lost(misses: &mut u8, present: bool) -> bool {
    *misses = if present { 0 } else { misses.saturating_add(1) };
    *misses >= 3
}

// Wait on the child handle even between listener probes. After readiness a
// transient table read failure should not tear down the whole session. HTTP
// still verifies the owner of every actual socket without any grace period.
fn watch(shared: Weak<Mutex<State>>, key: String, owner: Owner, _scratch: tempfile::TempDir) {
    let deadline = Instant::now() + START_LIMIT;
    let mut ready = false;
    let mut misses = 0;
    loop {
        // SAFETY: the process handle remains live through this wait. A stop
        // closes the job and signals the handle even if the UI disappears.
        let running = unsafe {
            WaitForSingleObject(
                owner.0.handle.as_raw_handle(),
                if ready { 4000 } else { 250 },
            ) == WAIT_TIMEOUT
        };
        let timed_out = !ready && running && Instant::now() >= deadline;
        if running && !timed_out {
            let present = owner.check().is_ok();
            if ready {
                if !listener_lost(&mut misses, present) {
                    continue;
                }
            } else if !present {
                continue;
            }
        }
        let Some(inner) = shared.upgrade() else {
            return;
        };
        let mut state = inner.lock().unwrap_or_else(|e| e.into_inner());
        let Some(session) = state.session.as_mut().filter(|s| s.key == key) else {
            return;
        };
        let old = std::mem::replace(&mut session.phase, Phase::Exited);
        if !running || timed_out || ready {
            if timed_out {
                session.phase = Phase::Timeout;
            }
            drop(state);
            drop(old);
            if running {
                // Release the temporary cache after the job is terminated.
                // SAFETY: the owner still holds the original process handle.
                unsafe { WaitForSingleObject(owner.0.handle.as_raw_handle(), 3000) };
            }
            return;
        }
        if let Phase::Starting(server) = old {
            session.phase = Phase::Ready(server);
            ready = true;
        } else {
            return;
        }
    }
}

impl Service {
    fn portable_pick(&self, project: &str, config: Config) -> Result<Value> {
        self.generation_current(project)?;
        let portable = &self.generation.portable;
        let active = self.generation.begin(project, &new_id())?;
        let epoch = {
            let mut state = portable.lock();
            state.available()?;
            state.review = None;
            state.epoch
        };
        let Some(root) = self
            .file_dialog()
            .set_title("ComfyUI Windows Portable")
            .pick_folder()
        else {
            return Ok(Value::Null);
        };
        self.generation_current(project)?;
        active.job.alive()?;
        let review = Review {
            project: project.to_owned(),
            ticket: new_id(),
            stamps: inspect_folder(&root)?.stamps,
            root,
            config,
            expires: Instant::now() + VALID_FOR,
        };
        let answer = review.public()?;
        self.generation_current(project)?;
        let mut state = portable.lock();
        active.job.alive()?;
        ensure!(state.epoch == epoch, STOPPED);
        state.review = Some(review);
        Ok(answer)
    }

    fn portable_start(&self, project: &str, ticket: &str, config: Config) -> Result<Value> {
        let portable = &self.generation.portable;
        let (review, epoch) = {
            let mut state = portable.lock();
            let review = state.consume(project, ticket, config, Instant::now())?;
            state.available()?;
            (review, state.epoch)
        };
        self.generation_current(project)?;
        let active = self.generation.begin(project, &new_id())?;
        let _install = self
            .installation
            .lane
            .try_lock()
            .map_err(|_| anyhow!(BUSY))?;
        let _compute = self.runtime.lane.try_lock().map_err(|_| anyhow!(BUSY))?;
        let checked = review.reopen()?;
        let reserve =
            TcpListener::bind((Ipv4Addr::LOCALHOST, config.port)).map_err(|_| anyhow!(PORT))?;
        let scratch = tempfile::Builder::new()
            .prefix("eden-comfy-")
            .tempdir()
            .context(LAUNCH)?;
        use crate::runtime::memory::{HEADROOM, has_room};
        // Importing Python and the tensor runtime needs space even before
        // the recipe-specific memory check prior to generation.
        ensure!(has_room(HEADROOM + (1 << 30))?, MEMORY);
        active.job.alive()?;
        let (server, thread) = suspended(&review, checked, scratch.path(), self.threads())?;
        self.generation_current(project)?;
        let key = new_id();
        let monitor_key = key.clone();
        let owner = server.owner.clone();
        let weak = Arc::downgrade(&portable.inner);
        std::thread::Builder::new()
            .name("eden-comfy".into())
            .spawn(move || watch(weak, monitor_key, owner, scratch))
            .context(LAUNCH)?;
        // Serialize the final permission check, resume and publication with
        // stop/revocation. No picker, DB, process creation or wait in the lock.
        let mut state = portable.lock();
        active.job.alive()?;
        ensure!(state.epoch == epoch, STOPPED);
        ensure!(Instant::now() < review.expires, REVIEW);
        state.available()?;
        drop(reserve);
        // SAFETY: this is the primary thread of the suspended child already
        // admitted to the job above. Any failure drops the job immediately.
        ensure!(unsafe { ResumeThread(thread.as_raw_handle()) } == 1, LAUNCH);
        let session = Session {
            project: project.to_owned(),
            key,
            config,
            phase: Phase::Starting(server),
        };
        let answer = session.public(project);
        state.session = Some(session);
        Ok(answer)
    }

    pub(crate) fn portable_action(&self, method: &str, a: &Value) -> Result<Value> {
        let method = method
            .strip_prefix("generation.portable.")
            .context(INVALID)?;
        validate(method, a)?;
        let project = id(a, "project")?;
        let portable = &self.generation.portable;
        match method {
            "pick" => self.portable_pick(project, Config::parse(a)?),
            "start" => self.portable_start(project, id(a, "ticket")?, Config::parse(a)?),
            "status" => {
                ensure!(setting(&*self.conn()?, "project") == project, SCOPE);
                let state = portable.lock();
                Ok(state
                    .session
                    .as_ref()
                    .map_or_else(|| json!({"state":"idle"}), |s| s.public(project)))
            }
            "discard" => {
                let ticket = id(a, "ticket")?;
                portable
                    .lock()
                    .review
                    .take_if(|r| r.project == project && r.ticket == ticket);
                Ok(Value::Null)
            }
            "stop" => {
                let stopped = portable
                    .lock()
                    .stop(project, id(a, "session")?)
                    .context(SESSION)?;
                drop(stopped);
                Ok(json!({"state":"idle"}))
            }
            _ => bail!(INVALID),
        }
    }
}

#[cfg(test)]
mod process_test;
#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    const GPU: Config = Config {
        port: 8188,
        cpu: false,
    };

    #[test]
    fn two_missed_listener_samples_are_tolerated_and_success_resets_the_count() {
        let mut misses = 0;
        for present in [false, false, true, false, false] {
            assert!(!listener_lost(&mut misses, present));
        }
        assert!(listener_lost(&mut misses, false));
    }

    #[test]
    fn only_a_reviewed_choice_can_start_and_ipc_cannot_supply_a_command() {
        let start = json!({
            "project":new_id(),"chat":new_id(),"port":8188,"ticket":new_id(),
            "reviewed":true,"consent":true
        });
        assert!(validate("start", &start).is_ok());
        assert!(!Config::parse(&start).unwrap().cpu);
        for key in [
            "path", "folder", "args", "command", "env", "host", "url", "pid", "shell",
        ] {
            let mut bad = start.clone();
            bad[key] = json!("anything");
            assert!(validate("start", &bad).is_err());
        }
        for key in ["consent", "reviewed"] {
            let mut bad = start.clone();
            bad[key] = json!("true");
            assert!(validate("start", &bad).is_err());
        }
        for port in [
            json!(1023),
            json!(-1),
            json!(65536),
            json!("8188"),
            json!(1.5),
        ] {
            assert!(validate("pick", &json!({"port":port,"consent":true})).is_err());
        }
        assert!(validate("pick", &json!({"port":8188,"cpu":"true","consent":true})).is_err());
        assert!(validate("stop", &json!({"session":new_id(),"pid":55})).is_err());
        assert!(validate("other", &json!({})).is_err());
    }

    #[test]
    fn fixed_loopback_command_and_private_environment() -> Result<()> {
        let exe = Path::new(r"C:\Cartella Ω & dati\python_embeded\python.exe");
        for (port, cpu) in [(1024, true), (65535, false)] {
            let cfg = Config::parse(&json!({"port":port,"cpu":cpu}))?;
            let args = String::from_utf16(&cfg.command(exe)?)?;
            let cpu_flag = if cpu { " --cpu" } else { "" };
            assert_eq!(
                args,
                format!(
                    "\"{}\" -s .\\ComfyUI\\main.py --listen 127.0.0.1 --port {port} --disable-all-custom-nodes --offline --disable-metadata --disable-assets --disable-auto-launch{cpu_flag}\0",
                    exe.display()
                )
            );
        }
        assert!(
            GPU.command(Path::new(r#"C:\a" --listen 0.0.0.0\a.exe"#))
                .is_err()
        );
        let env = String::from_utf16(&environment(
            Path::new(r"C:\Windows\System32"),
            Path::new(r"C:\Temporary"),
            24,
        )?)?;
        assert!(env.ends_with("\0\0"));
        assert!(env.contains("HF_HUB_OFFLINE=1\0"));
        assert!(env.contains("OMP_NUM_THREADS=24\0"));
        assert!(env.contains("USERPROFILE=C:\\Temporary\0"));
        assert!(env.contains("PATH=C:\\Windows\\System32\0"));
        for name in ["PYTHONPATH", "TOKEN", "PASSWORD", "PROXY", "API_KEY"] {
            assert!(!env.contains(name));
        }
        Ok(())
    }

    // Only header bytes, no executable code. Neither tests nor fixtures
    // invoke Python, open a socket, inspect hardware or load a real model.
    fn fixture() -> Result<tempfile::TempDir> {
        let tmp = tempfile::tempdir()?;
        let root = tmp.path().join("Portable Ω");
        fs::create_dir_all(root.join("python_embeded"))?;
        fs::create_dir(root.join("ComfyUI"))?;
        let mut bytes = vec![0u8; 128];
        bytes[..2].copy_from_slice(b"MZ");
        bytes[60] = 80;
        bytes[80..86].copy_from_slice(b"PE\0\0\x64\x86");
        fs::write(root.join(PYTHON), bytes)?;
        fs::write(root.join(MAIN), b"# synthetic fixture\n")?;
        Ok(tmp)
    }

    fn review(root: &Path) -> Result<Review> {
        Ok(Review {
            project: "project".into(),
            ticket: "ticket".into(),
            root: root.to_owned(),
            config: GPU,
            expires: Instant::now() + VALID_FOR,
            stamps: inspect_folder(root)?.stamps,
        })
    }

    #[test]
    fn entry_files_are_pinned_and_rechecked_even_at_the_same_length() -> Result<()> {
        let tmp = fixture()?;
        let root = tmp.path().join("Portable Ω");
        let grant = review(&root)?;
        assert_eq!(
            grant.public()?,
            json!({
                "folder":"Portable Ω","ticket":"ticket","port":8188,"cpu":false,"expiresIn":120
            })
        );
        let pins = grant.reopen()?;
        assert!(fs::write(root.join(MAIN), b"# should fail").is_err());
        drop(pins);
        fs::write(root.join(MAIN), b"# synthetic fixturE\n")?;
        assert!(grant.reopen().is_err());
        let grant = review(&root)?;
        let mut other = fs::read(root.join(PYTHON))?;
        other[122] = 1;
        fs::write(root.join(PYTHON), other)?;
        assert!(grant.reopen().is_err());
        Ok(())
    }

    #[test]
    fn refuses_wrong_layout_aliases_and_invalid_programs() -> Result<()> {
        let tmp = fixture()?;
        let root = tmp.path().join("Portable Ω");
        assert!(inspect_folder(tmp.path()).is_err());
        assert!(inspect_folder(&root.join("ComfyUI")).is_err());
        let alias = tmp.path().join("alias");
        fs::hard_link(root.join(PYTHON), &alias)?;
        assert!(inspect_folder(&root).is_err());
        fs::remove_file(alias)?;
        fs::write(root.join(MAIN), b"\0")?;
        assert!(inspect_folder(&root).is_err());
        fs::write(root.join(MAIN), b"# restored\n")?;
        fs::write(root.join(PYTHON), b"MZ")?;
        assert!(inspect_folder(&root).is_err());
        Ok(())
    }

    #[test]
    fn exact_one_use_review_bound_to_project_port_cpu_and_deadline() -> Result<()> {
        let tmp = fixture()?;
        let root = tmp.path().join("Portable Ω");
        let mut state = State::default();
        let now = Instant::now();
        state.review = Some(review(&root)?);
        assert!(state.consume("other", "ticket", GPU, now).is_err());
        assert!(state.consume("project", "other", GPU, now).is_err());
        assert!(state.consume("project", "ticket", GPU, now).is_ok());
        assert!(state.consume("project", "ticket", GPU, now).is_err());
        for cfg in [Config { cpu: true, ..GPU }, Config { port: 8189, ..GPU }] {
            state.review = Some(review(&root)?);
            assert!(state.consume("project", "ticket", cfg, now).is_err());
            assert!(state.consume("project", "ticket", GPU, now).is_err());
        }
        let grant = review(&root)?;
        let expired = grant.expires;
        state.review = Some(grant);
        assert!(state.consume("project", "ticket", GPU, expired).is_err());
        Ok(())
    }

    #[test]
    fn expired_process_never_becomes_an_unmanaged_service() -> Result<()> {
        let portable = Portable::default();
        for phase in [Phase::Exited, Phase::Timeout] {
            let session = Session {
                project: "project".into(),
                key: "session".into(),
                config: GPU,
                phase,
            };
            assert_eq!(session.public("other"), json!({"state":"other"}));
            assert_eq!(session.public("project")["cpu"], false);
            portable.lock().session = Some(session);
            assert!(portable.owner("project", 8188, None).is_err());
            assert!(portable.owner("project", 8188, Some("session")).is_err());
            assert!(portable.owner("project", 8190, Some("session")).is_err());
            assert!(portable.owner("project", 8190, None)?.is_none());
            assert!(portable.lock().stop("other", "session").is_none());
            assert!(portable.lock().stop("project", "old").is_none());
            portable.revoke(Some("other"));
            assert!(portable.lock().stop("project", "session").is_some());
            assert!(portable.owner("project", 8188, Some("session")).is_err());
        }
        Ok(())
    }
}
