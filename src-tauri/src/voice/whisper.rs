//! Optional offline whisper.cpp CPU adapter. The waveform travels only through
//! stdin. A temporary private directory contains approved executable files only.
use super::{Service, Task};
use crate::{
    components::pin,
    util::{checked_file, file_hash, space_ok},
};
use anyhow::{Context, Result, ensure};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::os::windows::{
    fs::OpenOptionsExt,
    io::{AsRawHandle, FromRawHandle, OwnedHandle},
    process::CommandExt,
};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};
use windows_sys::Win32::System::JobObjects::*;

const CLI: &str = "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b";
const MODEL: &str = "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21";
const REQUIRED: &str = "Scarica o verifica Whisper e il modello Tiny in Componenti";
const ERROR: &str = "Trascrizione Whisper non riuscita";
const FILES: [&str; 13] = [
    "whisper-cli.exe",
    "whisper.dll",
    "ggml-base.dll",
    "ggml.dll",
    "ggml-cpu-x64.dll",
    "ggml-cpu-sse42.dll",
    "ggml-cpu-sandybridge.dll",
    "ggml-cpu-haswell.dll",
    "ggml-cpu-skylakex.dll",
    "ggml-cpu-cannonlake.dll",
    "ggml-cpu-cascadelake.dll",
    "ggml-cpu-icelake.dll",
    "ggml-cpu-alderlake.dll",
];
pub(super) fn available(app: &Service) -> bool {
    // Inventory only. Validate both locked packages cryptographically before use.
    [("whisper", CLI), ("whisper-tiny", MODEL)]
        .iter()
        .all(|(code, expected)| {
            let Ok(info) = pin(code) else { return false };
            let Ok(path) = app.download_path(info) else {
                return false;
            };
            info["id"] == *expected
                && checked_file(&path).is_ok()
                && path
                    .metadata()
                    .is_ok_and(|m| Some(m.len()) == info["bytes"].as_u64())
        })
}
fn unpack(task: &Task<'_>, archive: File, root: &Path) -> Result<Vec<File>> {
    let mut zip = zip::ZipArchive::new(archive)?;
    let mut locks = Vec::new();
    for name in FILES {
        task.check()?;
        let mut entry = zip.by_name(&format!("Release/{name}"))?;
        ensure!(
            entry.is_file()
                && !entry.is_symlink()
                && !entry.encrypted()
                && entry.size() < 2_000_000,
            REQUIRED
        );
        let mut bytes = Vec::new();
        entry.by_ref().take(2_000_000).read_to_end(&mut bytes)?;
        ensure!(bytes.len() as u64 == entry.size(), REQUIRED);
        let file = root.join(name);
        File::create_new(&file)?.write_all(&bytes)?;
        checked_file(&file)?;
        let lock = File::options().read(true).share_mode(1).open(&file)?;
        ensure!(
            file_hash(&file)? == format!("{:x}", Sha256::digest(&bytes)),
            REQUIRED
        );
        locks.push(lock);
    }
    ensure!(fs::read_dir(root)?.count() == FILES.len(), REQUIRED);
    Ok(locks)
}
fn job(child: &Child) -> Result<OwnedHandle> {
    // SAFETY: job is created unnamed, owned once, and held until the child exits.
    unsafe {
        let raw = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        ensure!(!raw.is_null(), ERROR);
        let owner = OwnedHandle::from_raw_handle(raw);
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            | JOB_OBJECT_LIMIT_PROCESS_MEMORY
            | JOB_OBJECT_LIMIT_ACTIVE_PROCESS;
        limits.BasicLimitInformation.ActiveProcessLimit = 1;
        limits.ProcessMemoryLimit = 1024 * 1024 * 1024;
        ensure!(
            SetInformationJobObject(
                raw,
                JobObjectExtendedLimitInformation,
                (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                std::mem::size_of_val(&limits) as u32
            ) != 0
                && AssignProcessToJobObject(raw, child.as_raw_handle()) != 0,
            ERROR
        );
        Ok(owner)
    }
}
pub(super) fn decode(task: &Task<'_>, wav: &[u8], lang: &str) -> Result<String> {
    let lang = super::transcript(lang)?;
    task.scope()?;
    let app = task.app;
    let _installed = app
        .installation
        .lane
        .try_lock()
        .map_err(|_| anyhow::anyhow!("Attendi la fine dell’installazione"))?;
    let _runtime = app
        .runtime
        .lane
        .try_lock()
        .map_err(|_| anyhow::anyhow!("Motore occupato"))?;
    ensure!(available(app), REQUIRED);
    let archive = app.verified_package("whisper").context(REQUIRED)?;
    let _model = app.verified_package("whisper-tiny").context(REQUIRED)?;
    let model = app.download_path(pin("whisper-tiny")?)?;
    let stage = tempfile::Builder::new()
        .prefix("speech-")
        .tempdir_in(&app.root)?;
    let dir = stage.path();
    space_ok(dir, 20_000_000)?;
    let _locks = unpack(task, archive, dir).context(REQUIRED)?;
    let sys = crate::hardware::system_dir().context(ERROR)?;
    let win = sys.parent().context(ERROR)?;
    let threads = app.threads().max(1).to_string();
    task.scope()?;
    let mut child = Command::new(dir.join("whisper-cli.exe"))
        .current_dir(dir)
        .env_clear()
        .env("PATH", &sys)
        .env("SystemRoot", win)
        .env("WINDIR", win)
        .env("TEMP", dir)
        .env("TMP", dir)
        .creation_flags(0x08000000)
        .args(["-ng", "-nt", "-np", "-l", lang, "-t", &threads, "-m"])
        .arg(model)
        .args(["-f", "-", "-otxt", "-of", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .context(ERROR)?;
    let _job = match job(&child) {
        Ok(v) => v,
        Err(e) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(e);
        }
    };
    let mut stdin = child.stdin.take().context(ERROR)?;
    let stdout = child.stdout.take().context(ERROR)?;
    let now = Instant::now();
    let raw = std::thread::scope(|ctx| -> Result<Vec<u8>> {
        let sender = ctx.spawn(move || stdin.write_all(wav));
        let reader = ctx.spawn(move || -> std::io::Result<Vec<u8>> {
            let mut message = Vec::new();
            stdout.take(16_385).read_to_end(&mut message)?;
            Ok(message)
        });
        let wait = (|| -> Result<()> {
            loop {
                task.check()?;
                ensure!(
                    now.elapsed() < Duration::from_secs(60),
                    "Tempo vocale scaduto"
                );
                if let Some(status) = child.try_wait()? {
                    ensure!(status.success(), ERROR);
                    break;
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            Ok(())
        })();
        if wait.is_err() {
            let _ = child.kill();
            let _ = child.wait();
        }
        wait?;
        sender
            .join()
            .map_err(|_| anyhow::anyhow!(ERROR))?
            .context(ERROR)?;
        let text = reader
            .join()
            .map_err(|_| anyhow::anyhow!(ERROR))?
            .context(ERROR)?;
        ensure!(text.len() < 16_385, ERROR);
        Ok(text)
    })?;
    task.scope()?;
    let text = std::str::from_utf8(&raw)
        .context(ERROR)?
        .trim_start_matches('\u{feff}')
        .trim();
    Ok(text
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" "))
}
