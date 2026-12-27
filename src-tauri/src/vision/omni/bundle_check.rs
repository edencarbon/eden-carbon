//! Opt-in offline test. Both inputs are explicit, local and read-only. The
//! runtime, graph copy, SQLite receipts and generated pixels are disposable.
use super::*;
use crate::{
    components,
    storage::relocate::pin_directories,
    util::{set, space_ok},
};
use std::{fs, os::windows::fs::MetadataExt, path::Path, sync::Arc};
use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, GetFileInformationByHandle,
};

const REVISION: &str = "fb003f610597ceb7acf111fe29c8289e4e3ee8e7";
const PARTS: [&str; 6] = [
    "omnivision",
    "python",
    "numpy",
    "flatbuffers",
    "protobuf",
    "packaging",
];

struct TestService(Arc<Service>);

impl Drop for TestService {
    fn drop(&mut self) {
        self.0.close();
        self.0.wait_for_worker_exit(Duration::from_secs(3));
    }
}

fn local_file(path: &Path, size: u64) -> Result<File> {
    let meta = path.symlink_metadata()?;
    ensure!(
        meta.is_file() && meta.file_attributes() & (0x400 | 0x1000 | 0x40000 | 0x400000) == 0,
        "Expected an ordinary local file"
    );
    let file = locked_local_input(path)?;
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the live file owns this handle and info is writable.
    ensure!(
        unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } != 0
            && info.nNumberOfLinks == 1
            && file.metadata()?.len() == size,
        "Unexpected file size or link count"
    );
    Ok(file)
}

fn add_detector(app: &Service, graph: File) -> Result<()> {
    let item = json!({
        "origin":"hf", "repo":REPO, "file":ARTIFACT, "revision":REVISION,
        "id":DIGEST, "bytes":BYTES, "license":"other", "blocked":"",
        "container":"ONNX", "external":true
    });
    check_detector_receipt(&item)?;
    let path = app.external_file(&item)?;
    let parent = path.parent().context("Missing graph directory")?;
    let _pins = pin_directories(parent)?;
    space_ok(&app.root, BYTES)?;
    let mut copy = tempfile::NamedTempFile::new_in(parent)?;
    let mut source = graph.take(BYTES + 1);
    let mut digest = Sha256::new();
    let mut bytes = vec![0_u8; 256 * 1024];
    let mut total = 0;
    loop {
        let n = source.read(&mut bytes)?;
        if n == 0 {
            break;
        }
        digest.update(&bytes[..n]);
        copy.write_all(&bytes[..n])?;
        total += n as u64;
    }
    ensure!(
        total == BYTES && format!("{:x}", digest.finalize()) == DIGEST,
        "Unexpected detector digest"
    );
    copy.as_file_mut().sync_all()?;
    drop(copy.persist_noclobber(&path)?);
    app.transfer_update(&item, BYTES, "done", "", 0.)?;
    check_detector_receipt(&app.saved_download(DIGEST)?)
}

const WIDTH: u32 = 640;
const HEIGHT: u32 = 256;
const CENTERS: [i32; 3] = [224, 320, 416];

// A simple light toolbar with three rounded buttons and play, pause and
// stop glyphs. No system window, fonts, files or capture APIs are involved.
fn toolbar() -> Vec<u8> {
    let mut pixels = vec![0_u8; (WIDTH * HEIGHT * 3) as usize];
    for (i, pixel) in pixels.chunks_exact_mut(3).enumerate() {
        let x = (i % WIDTH as usize) as i32;
        let y = ((i / WIDTH as usize) as i32 - 128).abs();
        let mut color = if (x - 320).abs() <= 160 && y <= 56 {
            [255, 255, 255]
        } else {
            [237, 241, 247]
        };
        for (index, center) in CENTERS.into_iter().enumerate() {
            let dx = x - center;
            let ax = dx.abs();
            if (ax - 24).max(0).pow(2) + (y - 18).max(0).pow(2) > 64 {
                continue;
            }
            let glyph = match index {
                0 => dx >= -8 && dx + 2 * y <= 14,
                1 => (4..=9).contains(&ax) && y <= 11,
                _ => ax <= 10 && y <= 10,
            };
            color = if glyph {
                [255, 255, 255]
            } else {
                [35, 91, 207]
            };
        }
        pixel.copy_from_slice(&color);
    }
    pixels
}

fn detect(app: &Service) -> Result<()> {
    let _installation = app
        .installation
        .lane
        .try_lock()
        .map_err(|_| anyhow::anyhow!(BUSY))?;
    let _compute = app
        .runtime
        .lane
        .try_lock()
        .map_err(|_| anyhow::anyhow!(BUSY))?;
    let rgb = toolbar();
    let digest = hash(&rgb);
    let start = Instant::now();
    let (text, boxes) = analyze(
        app,
        Input {
            width: WIDTH,
            height: HEIGHT,
            rgb: &rgb,
            sha256: &digest,
            language: "en",
            prompt: "",
            deadline: start + TIMEOUT,
            cancelled: &|| app.vision_blocked(),
        },
    )?;
    let elapsed = start.elapsed();
    // analyze already rejects invalid CPU provider, graph or input identity,
    // scores, ordering and out-of-bounds regions. Check for an actual hit on
    // a control without enforcing a specific count or score across CPUs.
    let mut hits = [false; 3];
    for region in &boxes {
        let value = |key: &str| region[key].as_i64().context("Missing coordinate");
        let x = value("x")? + value("width")? / 2;
        let y = value("y")? + value("height")? / 2;
        for (hit, center) in hits.iter_mut().zip(CENTERS) {
            *hit |= (x - i64::from(center)).abs() <= 32 && (y - 128).abs() <= 26;
        }
    }
    let detected = hits.into_iter().filter(|hit| *hit).count();
    eprintln!(
        "OmniVision CPU · {} ms · {} regions · {detected}/3 buttons",
        elapsed.as_millis(),
        boxes.len()
    );
    ensure!(text.is_empty() || text == truncation_note("en"));
    ensure!(detected > 0, "No detection on the synthetic toolbar");
    Ok(())
}

#[test]
#[ignore = "Requires EDEN_TEST_OMNI_BUNDLE and EDEN_TEST_OMNI_GRAPH with the approved local files"]
fn approved_icon_detection() -> Result<()> {
    let bundle =
        PathBuf::from(std::env::var_os("EDEN_TEST_OMNI_BUNDLE").context("EDEN_TEST_OMNI_BUNDLE")?);
    let graph =
        PathBuf::from(std::env::var_os("EDEN_TEST_OMNI_GRAPH").context("EDEN_TEST_OMNI_GRAPH")?);
    ensure!(bundle.is_absolute() && bundle.file_name().is_some());
    ensure!(graph.is_absolute() && graph.ends_with(ARTIFACT));
    let _bundle_pins = pin_directories(&bundle)?;
    let _graph_pins = pin_directories(graph.parent().context("Missing graph folder")?)?;
    let detector = local_file(&graph, BYTES)?;
    ensure!(components::group("omnivision")? == PARTS);
    let mut locks = Vec::new();
    // No directory discovery. Only the six catalog filenames are opened.
    for part in PARTS {
        let item = components::pin(part)?;
        let name = string(item, "file");
        ensure!(Path::new(name).file_name().is_some_and(|s| s == name));
        let size = item["bytes"].as_u64().context("Missing archive size")?;
        locks.push(local_file(&bundle.join(name), size)?);
    }
    let temp = tempfile::tempdir()?;
    let root = temp.path().join("Data");
    fs::create_dir(&root)?;
    {
        let db = crate::store::init(&root)?;
        let mut profile = setting(&db, "profile");
        profile["offline"] = true.into();
        profile["gpuMonitor"] = false.into();
        set(&db, "profile", &profile)?;
    }
    let service = TestService(Service::open(
        root,
        temp.path().join("NoEngine"),
        true,
        Box::new(|_| {}),
    )?);
    let app = &service.0;
    ensure!(app.offline.load(SeqCst) && !app.gpu_monitor.load(SeqCst));
    let denied = json!({"code":"omnivision"});
    ensure!(app.component_action("component.install", &denied).is_err());
    {
        let _step = app.begin_installer("omnivision")?;
        let imported = app.import_packages("omnivision", &bundle)?;
        ensure!(imported == json!(PARTS));
    }
    drop(locks);
    let args = json!({"code":"omnivision", "consent":true});
    let installed = app.component_action("component.install", &args)?;
    let state = app.component_action("component.status", &json!({}))?;
    let runtime = &state["installed"]["omnivision"];
    ensure!(state["groups"]["omnivision"] == json!(PARTS));
    ensure!(runtime["version"] == "1.32.0" && runtime["hash"] == installed["hash"]);
    ensure!(hex(string(runtime, "hash"), 64));
    ensure!(app.component_action("component.verify", &denied).is_err());
    app.component_action("component.verify", &args)?;
    ensure!(app.saved_download(DIGEST).is_err());
    ensure!(ready(app, &|| false).is_err());
    add_detector(app, detector)?;
    detect(app)?;
    drop(service);
    temp.close()?;
    Ok(())
}
