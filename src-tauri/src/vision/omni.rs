//! Microsoft OmniParser-v2.0/icon_detect_v3 (MIT), community ONNX export by
//! hjc4869. Inputs are never paths. Only verified local executable and model
//! paths are passed as process arguments, never user text or image bytes.
use super::*;
use crate::{media::locked_local_input, util::DbQuery};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::{Read, Write};
use std::os::windows::{
    io::{AsRawHandle, FromRawHandle, OwnedHandle},
    process::CommandExt,
};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::thread;
use windows_sys::Win32::System::{JobObjects::*, Threading::CREATE_NO_WINDOW};

use crate::managed::VISION as FAMILY;
const MODEL: &str = "OmniParser-v2.0/icon_detect_v3";
const REPO: &str = "hjc4869/OmniParser-v2.0-ONNX";
const ARTIFACT: &str = "icon_detect/model.onnx";
pub(crate) const DIGEST: &str = "cd605c0633d50be46dba060a763840a065b00bcf9d7ab47e8753e91428109357";
const SETUP_REVISION: &str = "fb003f610597ceb7acf111fe29c8289e4e3ee8e7";
const BYTES: u64 = 116_430_055;
const MEMORY: usize = 2 * 1024 * 1024 * 1024;
const MAX_OUTPUT: usize = 32 * 1024;
const MAX_BOXES: usize = 256;
const TIMEOUT: Duration = Duration::from_secs(90);

struct Setup {
    dir: PathBuf,
    exe: PathBuf,
    script: PathBuf,
    model: PathBuf,
    graph: File,
    _locks: Vec<File>,
}

fn pinned(item: &Value) -> Result<()> {
    // Hub validates the revision, owner, path segments and source metadata.
    // The pinned content digest remains valid across card-only revisions.
    crate::hub::validate_item(item)?;
    ensure!(
        item["id"] == DIGEST
            && item["bytes"] == BYTES
            && item["external"] == true
            && item["repo"] == REPO
            && item["file"] == ARTIFACT
            && item["container"] == "ONNX",
        UNAVAILABLE
    );
    Ok(())
}

pub(crate) fn check_detector_receipt(item: &Value) -> Result<()> {
    pinned(item)?;
    // This is the export repository's declared value, not a grant of rights.
    ensure!(item["license"] == "other", UNAVAILABLE);
    Ok(())
}

// The repository uses a mixed license. Its icon_detect/LICENSE covers only
// the exported v3 detector. Keep the actual repository tag on the receipt.
pub(super) fn setup_file() -> Result<Value> {
    let item = json!({
        "id":DIGEST,"repo":REPO,"revision":SETUP_REVISION,"name":"OmniParser V2",
        "file":ARTIFACT,"bytes":BYTES,"origin":"hf","license":"other",
        "container":"ONNX","format":"ONNX","external":true,
        "blocked":"","verified":false,"scanned":false
    });
    check_detector_receipt(&item)?;
    Ok(item)
}

fn isolated_path(contents: &[u8]) -> bool {
    let lines = b"python313.zip\r\n.\r\nsite-packages";
    contents.strip_suffix(b"\r\n").unwrap_or(contents) == lines
}

impl Setup {
    fn open(app: &Service, cancelled: &dyn Fn() -> bool) -> Result<Self> {
        ensure!(!cancelled(), FAILED);
        let item = app.saved_download(DIGEST)?;
        pinned(&item)?;
        ensure!(
            app.conn()?.has_row(
                "SELECT 1 FROM transfers WHERE id=? AND state='done' AND size=? AND done=size",
                rusqlite::params![DIGEST, BYTES as i64]
            )?,
            UNAVAILABLE
        );
        // Check the existing path first. A read-only inventory must not create
        // a missing Hub directory via external_file().
        let key = hash(format!("{REPO}@{}", string(&item, "revision")).as_bytes());
        let model = app
            .root
            .join("Modelli/Pacchetti")
            .join(&key[..20])
            .join(ARTIFACT);
        let graph = locked_local_input(&model)?;
        ensure!(
            graph.metadata()?.len() == BYTES && app.external_file(&item)? == model,
            UNAVAILABLE
        );
        let dir = app.root.join("Componenti").join(FAMILY);
        let exe = dir.join("python.exe");
        let script = dir.join("detect.py");
        // Check the whole tree once and retain the same files for the child,
        // including the native inference libraries, until the worker exits.
        let locks = crate::managed::verify_vision_bundle(&app.root, &|| !cancelled())?;
        let pth_lock = locked_local_input(&dir.join("python313._pth"))?;
        let mut contents = Vec::new();
        (&pth_lock).take(128).read_to_end(&mut contents)?;
        ensure!(isolated_path(&contents), UNAVAILABLE);
        ensure!(!cancelled(), FAILED);
        Ok(Self {
            dir,
            exe,
            script,
            model,
            graph,
            _locks: locks,
        })
    }

    fn verify_graph(&mut self, cancelled: &dyn Fn() -> bool) -> Result<()> {
        let mut digest = Sha256::new();
        let mut chunk = vec![0u8; 1024 * 1024];
        let mut remaining = BYTES;
        while remaining != 0 {
            ensure!(!cancelled(), FAILED);
            let take = remaining.min(chunk.len() as u64) as usize;
            self.graph.read_exact(&mut chunk[..take])?;
            digest.update(&chunk[..take]);
            remaining -= take as u64;
        }
        ensure!(
            self.graph.read(&mut chunk[..1])? == 0 && format!("{:x}", digest.finalize()) == DIGEST,
            UNAVAILABLE
        );
        Ok(())
    }

    fn command(&self) -> Result<Command> {
        let sys = crate::hardware::system_dir().context(UNAVAILABLE)?;
        let windows = sys.parent().context(UNAVAILABLE)?;
        let mut command = Command::new(&self.exe);
        command
            .current_dir(&self.dir)
            .env_clear()
            .env("PATH", &sys)
            .env("SystemRoot", windows)
            .env("WINDIR", windows)
            .env("OMP_NUM_THREADS", "1")
            .env("OPENBLAS_NUM_THREADS", "1")
            .env("CUDA_VISIBLE_DEVICES", "-1")
            .creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .args(["-I", "-S", "-B"])
            .arg(&self.script)
            .arg("--model")
            .arg(&self.model)
            .arg("--detect");
        Ok(command)
    }
}

pub(super) fn ready(app: &Service, cancelled: &dyn Fn() -> bool) -> Result<()> {
    // No interpreter, actual model load, or inference during inspection.
    Setup::open(app, cancelled)?.verify_graph(cancelled)
}

fn attach(child: &Child) -> Result<OwnedHandle> {
    // SAFETY: the unnamed Job handle transfers ownership exactly once. The
    // limits and borrowed process handle are live for both Windows calls.
    unsafe {
        let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        ensure!(!handle.is_null(), FAILED);
        let owner = OwnedHandle::from_raw_handle(handle);
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            | JOB_OBJECT_LIMIT_PROCESS_MEMORY
            | JOB_OBJECT_LIMIT_ACTIVE_PROCESS;
        limits.BasicLimitInformation.ActiveProcessLimit = 1;
        limits.ProcessMemoryLimit = MEMORY;
        ensure!(
            SetInformationJobObject(
                handle,
                JobObjectExtendedLimitInformation,
                (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                std::mem::size_of_val(&limits) as u32,
            ) != 0
                && AssignProcessToJobObject(handle, child.as_raw_handle()) != 0,
            FAILED
        );
        Ok(owner)
    }
}

struct Process {
    child: Child,
    job: Option<OwnedHandle>,
}
impl Drop for Process {
    fn drop(&mut self) {
        if !matches!(self.child.try_wait(), Ok(Some(_))) {
            let _ = self.child.kill();
            drop(self.job.take());
            let _ = self.child.wait();
        }
    }
}

fn invoke(setup: &Setup, input: &Input<'_>) -> Result<Vec<u8>> {
    ensure!(has_room(HEADROOM + MEMORY as u64)?, FAILED);
    let deadline = input.deadline.min(Instant::now() + TIMEOUT);
    let prefix = format!(
        "EDEN-RGB8/1 {} {} {}\n",
        input.width, input.height, input.sha256
    );
    let rgb = input.rgb;
    let mut command = setup.command()?;
    // The child is dropped *inside* the scope on every failure, before the
    // scope joins pipe threads. Killing it releases both pending I/O calls.
    thread::scope(|scope| -> Result<Vec<u8>> {
        ensure!(!(input.cancelled)() && Instant::now() < deadline, FAILED);
        let mut process = Process {
            child: command.spawn()?,
            job: None,
        };
        process.job = Some(attach(&process.child)?);
        let stdout = process.child.stdout.take().context(FAILED)?;
        let mut stdin = process.child.stdin.take().context(FAILED)?;
        let reader =
            thread::Builder::new().spawn_scoped(scope, move || -> std::io::Result<Vec<u8>> {
                let mut data = Vec::new();
                stdout
                    .take((MAX_OUTPUT + 1) as u64)
                    .read_to_end(&mut data)?;
                Ok(data)
            })?;
        // Never send even the first byte if the host could not establish the
        // job restrictions, or if consent was revoked during process creation.
        ensure!(!(input.cancelled)() && Instant::now() < deadline, FAILED);
        let writer =
            thread::Builder::new().spawn_scoped(scope, move || -> std::io::Result<()> {
                stdin.write_all(prefix.as_bytes())?;
                stdin.write_all(rgb)
            })?;
        loop {
            ensure!(
                !(input.cancelled)() && Instant::now() < deadline && has_room(HEADROOM)?,
                FAILED
            );
            if let Some(status) = process.child.try_wait()? {
                ensure!(status.success(), FAILED);
                break;
            }
            thread::sleep(Duration::from_millis(35));
        }
        writer.join().map_err(|_| anyhow::anyhow!(FAILED))??;
        let reply = reader.join().map_err(|_| anyhow::anyhow!(FAILED))??;
        ensure!(!(input.cancelled)() && Instant::now() < deadline, FAILED);
        Ok(reply)
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Reply {
    ok: bool,
    schema: u32,
    model: String,
    provider: String,
    sha256: String,
    width: u32,
    height: u32,
    #[serde(rename = "inputSha256")]
    input_sha256: String,
    truncated: bool,
    boxes: Vec<Region>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Region {
    id: usize,
    x: u32,
    y: u32,
    width: u32,
    height: u32,
    score: f64,
}

fn truncation_note(language: &str) -> &'static str {
    match language {
        "it" => "Sono visibili solo i primi 256 elementi, ordinati per confidenza.",
        "de" => "Nur die ersten 256 Elemente werden nach Konfidenz sortiert angezeigt.",
        "fr" => "Seuls les 256 premiers éléments sont affichés, par niveau de confiance.",
        "es" => "Solo se muestran los primeros 256 elementos, ordenados por confianza.",
        _ => "Only the first 256 regions are shown, ranked by confidence.",
    }
}

pub(super) fn parse(reply: &[u8], input: &Input<'_>) -> Result<(String, Vec<Value>)> {
    ensure!(
        reply.len() <= MAX_OUTPUT
            && reply.ends_with(b"\n")
            && !reply[..reply.len() - 1].contains(&b'\n'),
        BAD_RESULT
    );
    let response: Reply = serde_json::from_slice(reply).context(BAD_RESULT)?;
    ensure!(
        response.ok
            && response.schema == 1
            && response.model == MODEL
            && response.provider == "CPUExecutionProvider"
            && response.sha256 == DIGEST
            && response.input_sha256 == input.sha256
            && (response.width, response.height) == (input.width, input.height)
            && response.boxes.len() <= MAX_BOXES
            && (!response.truncated || response.boxes.len() == MAX_BOXES),
        BAD_RESULT
    );
    let mut last = 1.0;
    let mut items = Vec::with_capacity(response.boxes.len());
    for (index, region) in response.boxes.into_iter().enumerate() {
        ensure!(
            region.id == index + 1
                && region.width > 0
                && region.height > 0
                && region
                    .x
                    .checked_add(region.width)
                    .is_some_and(|x| x <= input.width)
                && region
                    .y
                    .checked_add(region.height)
                    .is_some_and(|y| y <= input.height)
                && region.score.is_finite()
                && (0.05..=last).contains(&region.score),
            BAD_RESULT
        );
        last = region.score;
        // The detector only predicts regions. Present pixel coordinates instead
        // of a guessed application, function, icon name or automation target.
        let label = format!(
            "x {} · y {} · {} × {} px",
            region.x, region.y, region.width, region.height
        );
        items.push(json!({"x":region.x, "y":region.y, "width":region.width,
            "height":region.height, "label":label, "confidence":region.score}));
    }
    let text = if response.truncated {
        truncation_note(input.language)
    } else {
        ""
    };
    Ok((text.into(), items))
}

pub(super) fn analyze(app: &Service, input: Input<'_>) -> Result<(String, Vec<Value>)> {
    ensure!(input.prompt.is_empty() && !(input.cancelled)(), INVALID);
    let mut setup = Setup::open(app, input.cancelled)?;
    // Revalidate the exact graph while the read-only, deny-write handle spans
    // the entire process. The helper independently hashes its in-memory copy.
    setup.verify_graph(input.cancelled)?;
    let bytes = invoke(&setup, &input)?;
    parse(&bytes, &input)
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod bundle_check;
