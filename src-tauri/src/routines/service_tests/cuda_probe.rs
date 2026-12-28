//! Manual Windows probe. Set EDEN_CUDA_RELEASE_TEST=1 for this command only:
//! routines::service_tests::cuda_probe::release_resident_cuda --ignored --exact --test-threads=1 --nocapture
//! One cold load, no prompt, warmup, benchmark, device discovery or downloads.
use super::*;
use crate::{devices, media::locked_local_input, runtime, storage::relocate::pin_directories};
use std::os::windows::{fs::MetadataExt, io::AsRawHandle};
use windows_sys::Win32::{
    Foundation::{WAIT_OBJECT_0, WAIT_TIMEOUT},
    Storage::FileSystem::{BY_HANDLE_FILE_INFORMATION, GetFileInformationByHandle},
    System::{Performance::*, Threading::WaitForSingleObject},
};

const TEST: &str = "routines::service_tests::cuda_probe::release_resident_cuda";
const MODEL: &str = "qwen2.5-0.5b-instruct-q4_k_m.gguf";
const DLLS: [&str; 4] = [
    "cublas64_13.dll",
    "cublasLt64_13.dll",
    "cudart64_13.dll",
    "ggml-cuda.dll",
];

fn consent() -> Result<()> {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    ensure!(
        std::env::var("EDEN_CUDA_RELEASE_TEST").as_deref() == Ok("1")
            && [TEST, "--ignored", "--exact", "--test-threads=1"]
                .iter()
                .all(|flag| args.iter().any(|arg| arg == *flag))
            && args
                .iter()
                .filter(|arg| !arg.to_string_lossy().starts_with('-'))
                .count()
                == 1,
        "Select this test alone with EDEN_CUDA_RELEASE_TEST=1, --ignored --exact --test-threads=1"
    );
    Ok(())
}

// The caller pins the directory chain. Reject links and cloud recall before
// reading, then hold the source read-only until its copy has been made.
fn fixture(path: &Path, size: &Value, digest: &Value) -> Result<fs::File> {
    let meta = path.symlink_metadata()?;
    ensure!(meta.is_file() && meta.file_attributes() & 0x441400 == 0 && meta.len() == *size);
    let file = locked_local_input(path)?;
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the live read handle and output buffer are valid for this call.
    ensure!(
        unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } != 0
            && info.nNumberOfLinks == 1
            && file_hash(path)? == *digest,
        "Expected an independent, verified local fixture"
    );
    Ok(file)
}

fn prepare(app: &Arc<Service>, lab: &Path) -> Result<Value> {
    let catalog = models::catalog();
    let row = catalog
        .as_array()
        .context("Missing catalog")?
        .iter()
        .find(|m| m["file"] == MODEL && m["verified"] == true && m["bytes"] == 491_400_032)
        .context("Missing verified Qwen 0.5B Q4_K_M")?;
    let folder = lab.join("test-models");
    let _models = pin_directories(&folder)?;
    let path = folder.join(MODEL);
    let _model = fixture(&path, &row["bytes"], &row["id"])?;
    let model = app.import_model(&path)?;
    ensure!(model["id"] == row["id"]);

    let source = lab.join("gpuprobe/cuda");
    let _source = pin_directories(&source)?;
    let target = app.component_dir()?.join("cuda-b13665");
    fs::create_dir(&target)?;
    let catalog = devices::cuda_catalog();
    for name in DLLS {
        let pin = catalog
            .as_array()
            .context("Missing CUDA manifest")?
            .iter()
            .find_map(|package| package["files"].get(name))
            .context("Missing pinned CUDA library")?;
        let mut input = fixture(&source.join(name), &pin[1], &pin[0])?;
        let mut output = fs::File::create_new(target.join(name))?;
        ensure!(std::io::copy(&mut input, &mut output)? == pin[1]);
    }
    // Runtime::launch checks the hashes of the private copies again.
    let project = setting(&*app.conn()?, "project");
    let options = json!({"model":model["id"], "backend":"CUDA0", "context":1024,
        "temperature":0.0, "limit":1, "budget":1024, "task":"Chat", "mode":"Diretta"});
    app.store("options", &json!({"project":project,"value":options}))?;
    let saved = crate::store::options(&*app.conn()?, project.as_str().context("No project")?);
    ensure!(saved["backend"] == "CUDA0" && saved["context"] == 1024 && saved["model"] == row["id"]);
    Ok(json!({"project":project, "model":row["id"]}))
}

// Dedicated Usage is an instantaneous byte gauge. Never fall back to a
// machine-wide counter or a wildcard covering other process IDs.
struct Memory {
    query: PDH_HQUERY,
    counter: PDH_HCOUNTER,
    prefix: Vec<u16>,
}

impl Drop for Memory {
    fn drop(&mut self) {
        // SAFETY: this query owns the counter and has exactly one owner.
        unsafe { PdhCloseQuery(self.query) };
    }
}

#[derive(Debug, Clone, Copy)]
enum Reading {
    Bytes(u64),
    Missing,
    NoData,
    Unavailable,
}

impl Memory {
    fn open(pid: u32) -> Option<Self> {
        let prefix = format!("pid_{pid}_luid_");
        let path: Vec<u16> = format!(r"\GPU Process Memory({prefix}*)\Dedicated Usage")
            .encode_utf16()
            .chain([0])
            .collect();
        let mut query = std::ptr::null_mut();
        // SAFETY: null selects local real-time counters. PDH writes one handle.
        if unsafe { PdhOpenQueryW(std::ptr::null(), 0, &mut query) } != 0 {
            return None;
        }
        let mut meter = Self {
            query,
            counter: std::ptr::null_mut(),
            prefix: prefix.encode_utf16().collect(),
        };
        // SAFETY: the UTF-16 counter path is terminated and lives through the call.
        if unsafe { PdhAddEnglishCounterW(query, path.as_ptr(), 0, &mut meter.counter) } != 0 {
            return None;
        }
        Some(meter)
    }

    fn sample(&self) -> Reading {
        // SAFETY: the query and its counter are live, and sampled serially.
        match unsafe { PdhCollectQueryData(self.query) } {
            0 => (),
            PDH_CSTATUS_NO_INSTANCE => return Reading::Missing,
            // A query scoped to just this child can return PDH_NO_DATA once
            // the instance disappears. Keep it separate from an observed 0.
            PDH_NO_DATA => return Reading::NoData,
            _ => return Reading::Unavailable,
        }
        // Fixed, aligned storage for this child's instances and their UTF-16
        // names. An unsupported or oversized provider response is inconclusive.
        let mut entries = vec![PDH_RAW_COUNTER_ITEM_W::default(); 256];
        let capacity = std::mem::size_of_val(entries.as_slice());
        let mut bytes = capacity as u32;
        let mut count = 0;
        // SAFETY: bytes is the full writable byte length of the live vector.
        let status = unsafe {
            PdhGetRawCounterArrayW(self.counter, &mut bytes, &mut count, entries.as_mut_ptr())
        };
        if status == PDH_NO_DATA {
            return Reading::NoData;
        }
        if status == PDH_CSTATUS_NO_INSTANCE {
            return Reading::Missing;
        }
        if status != 0 || bytes as usize > capacity || count as usize > entries.len() {
            return Reading::Unavailable;
        }
        let base = entries.as_ptr().addr();
        let first = base + count as usize * std::mem::size_of::<PDH_RAW_COUNTER_ITEM_W>();
        let end = base + bytes as usize;
        let mut total = None;
        for item in &entries[..count as usize] {
            let name = item.szName;
            if !name.is_aligned()
                || name.addr() < first
                || name.addr() > end.saturating_sub(self.prefix.len() * 2)
            {
                return Reading::Unavailable;
            }
            // SAFETY: this bounded prefix lies in the same live PDH buffer.
            if unsafe { std::slice::from_raw_parts(name, self.prefix.len()) } != self.prefix {
                return Reading::Unavailable;
            }
            match item.RawValue.CStatus {
                PDH_CSTATUS_NO_INSTANCE => continue,
                PDH_CSTATUS_VALID_DATA | PDH_CSTATUS_NEW_DATA => (),
                _ => return Reading::Unavailable,
            }
            let Ok(size) = u64::try_from(item.RawValue.FirstValue) else {
                return Reading::Unavailable;
            };
            total = Some(total.unwrap_or(0u64).saturating_add(size));
        }
        total.map_or(Reading::Missing, Reading::Bytes)
    }

    fn wait(&self, loaded: bool) -> Reading {
        let deadline = Instant::now() + Duration::from_secs(3);
        loop {
            let value = self.sample();
            let ready = if loaded {
                matches!(value, Reading::Bytes(n) if n > 0)
            } else {
                matches!(value, Reading::Bytes(0) | Reading::Missing)
            };
            // Allow time for the driver to retire stale instances. Unavailable
            // counters do not count as a successful read of zero bytes.
            if ready || Instant::now() >= deadline {
                return value;
            }
            thread::sleep(Duration::from_millis(200));
        }
    }
}

fn exercise(app: &Arc<Service>, mut target: Value) -> Result<()> {
    ensure!(app.offline.load(SeqCst) && app.threads() == 1 && app.hardware.get().is_none());
    ensure!(app.runtime.status().is_null() && runtime::memory::has_room(4 << 30)?);
    let scope = json!({"project":target["project"]});
    let live = app.dispatch("engine.load", &scope)?;
    ensure!(
        live["model"] == target["model"]
            && live["backend"] == "CUDA0"
            && live["context"] == 1024
            && live["threads"] == 1
    );
    target["generation"] = json!(id(&live, "generation")?);
    let handle = app.runtime.resident_handle()?;
    // SAFETY: the duplicate remains open through both samples and the exit
    // check. No external PID, process enumeration or OpenProcess is involved.
    let signal = || unsafe { WaitForSingleObject(handle.as_raw_handle(), 0) };
    ensure!(signal() == WAIT_TIMEOUT);
    let pid = u32::try_from(live["pid"].as_u64().context("No test process")?)?;
    let meter = Memory::open(pid);
    let before = meter
        .as_ref()
        .map_or(Reading::Unavailable, |m| m.wait(true));
    ensure!(signal() == WAIT_TIMEOUT);
    ensure!(app.dispatch("engine.unload", &target)?.is_null());
    ensure!(signal() == WAIT_OBJECT_0 && app.runtime.status().is_null());
    ensure!(app.dispatch("engine.unload", &target).is_err());
    ensure!(app.hardware.get().is_none() && app.active.lock().unwrap().is_none());
    let after = meter
        .as_ref()
        .map_or(Reading::Unavailable, |m| m.wait(false));
    println!("CUDA0 Qwen 0.5B: original process exited. PDH before {before:?}, after {after:?}.");
    match (before, after) {
        (Reading::Bytes(n), Reading::Bytes(0) | Reading::Missing) if n > 0 => (),
        (Reading::Bytes(n), Reading::NoData) if n > 0 => {
            println!("Child counter returned no data after verified exit. No zero-byte sample.");
        }
        (_, Reading::Bytes(n)) if n > 0 => bail!("PDH still reports dedicated bytes for the child"),
        _ => println!("VRAM measurement inconclusive. Process release verified independently."),
    }
    Ok(())
}

#[test]
#[ignore = "Explicit single-load CUDA0 test with approved Qwen and four local libraries"]
fn release_resident_cuda() -> Result<()> {
    consent()?;
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
    let lab = manifest
        .parent()
        .context("Missing repository")?
        .join(".local");
    let _lab = pin_directories(&lab)?;
    let engine = manifest.join("resources/engine");
    let _engine = pin_directories(&engine)?;
    space_ok(&lab, 1_500_000_000)?;
    ensure!(runtime::memory::has_room(4 << 30)?);
    let temp = tempfile::Builder::new()
        .prefix("cuda-release-")
        .tempdir_in(&lab)?;
    let mut app = Session::open(&temp.path().join("Data"), engine)?;
    let result = prepare(&app, &lab).and_then(|target| exercise(&app, target));
    app.shutdown()?;
    temp.close()?;
    result
}
