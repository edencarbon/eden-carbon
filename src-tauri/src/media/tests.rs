use super::*;
use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};

fn source() -> Media {
    Media {
        duration: 4000,
        video: Some(0),
        audio: Some(1),
        height: 270,
        width: 480,
        fps: 24.,
        bitrate: 520000,
    }
}
fn draft() -> Value {
    json!({"cuts":[[500,1750],[2200,3450]],"speed":125,"fade":300,"gain":75,"muted":false,"size":0,"ratio":"portrait","format":"webm"})
}
#[test]
fn media_recipe_only_allows_ordered_cuts_and_known_encoders() -> Result<()> {
    let media = source();
    for (key, value) in [
        ("cuts", json!([])),
        ("cuts", json!([[100, 300], [130, 700]])),
        ("cuts", json!([[1, 4001]])),
        ("cuts", json!([[1, 2]])),
        ("format", json!("mp4:unused")),
        ("format", json!("other")),
        ("gain", json!(-1)),
        ("gain", json!(120)),
        ("speed", json!(0)),
        ("fade", json!(2000)),
        ("size", json!(65536)),
        ("ratio", json!("custom")),
        ("path", json!("blank.mov")),
        ("recipe", json!({})),
    ] {
        let mut d = draft();
        d[key] = value;
        if let Ok(r) = serde_json::from_value::<Recipe>(d) {
            assert!(r.validate(&media).is_err(), "accepted {key}")
        }
    }
    let recipe: Recipe = serde_json::from_value(draft())?;
    let plan = recipe.validate(&media)?;
    assert_eq!(plan.duration, 2000);
    assert!(plan.estimate < plan.limit);
    assert!(plan.compatible(&media).is_err());
    Ok(())
}
#[test]
fn media_rejects_references_devices_and_existing_destinations() -> Result<()> {
    assert!(local::open_source(Path::new("source.m3u8")).is_err());
    assert!(local::open_source(Path::new("file:sample.mp4")).is_err());
    assert!(local::open_source(Path::new(r"\\server\file\sample.mp4")).is_err());
    let d = tempfile::tempdir()?;
    let output = d.path().join("keep.wav");
    let new = d.path().join("extra.wav");
    fs::write(&new, "additional")?;
    fs::write(&output, "original")?;
    assert!(local::destination(&output, "wav").is_err());
    assert!(local::commit(&new, &output).is_err());
    assert_eq!(fs::read(&output)?, b"original");
    assert!(local::destination(&d.path().join("input:stream.wav"), "wav").is_err());
    assert!(Media::inspect(&json!({"streams":[{"index":0,"codec_type":"video","width":90000,"height":1200}],"format":{"duration":"2"}})).is_err());
    Ok(())
}
#[test]
#[ignore = "Uses only the previously approved, pinned FFmpeg package with synthetic test video and test tone"]
fn media_verified_offline_roundtrip_and_cancel() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = Service::open(
        dir.path().join("Dati"),
        dir.path().join("engine"),
        false,
        Box::new(|_| {}),
    )?;
    let p = setting(&*app.conn()?, "project");
    let p = p.as_str().unwrap();
    let item = components::pin("ffmpeg")?;
    let archive = PathBuf::from(
        std::env::var_os("EDEN_TEST_PACKAGES").context("Missing approved FFmpeg fixture")?,
    )
    .join(string(item, "file"));
    assert_eq!(file_hash(&archive)?, item["id"]);
    let bin = directory(&app.component_dir()?, "env-ffmpeg/bin")?;
    let mut zip = zip::ZipArchive::new(File::open(&archive)?)?;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i)?;
        for exe in ["ffmpeg.exe", "ffprobe.exe"] {
            if entry.name().ends_with(&format!("/bin/{exe}")) {
                std::io::copy(&mut entry, &mut File::create_new(bin.join(exe))?)?;
            }
        }
    }
    set(
        &*app.conn()?,
        "installed:ffmpeg",
        &json!({"hash":"isolated-test"}),
    )?;
    let source = dir.path().join("città e documenti.mp4");
    {
        let _locks = Tools::verify(&app)?;
        let status = Command::new(bin.join("ffmpeg.exe"))
            .current_dir(dir.path())
            .creation_flags(0x08000000)
            .args([
                "-nostdin",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=s=480x270:r=24:d=4",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=640:duration=4:sample_rate=48000",
                "-c:v",
                "libx264",
                "-c:a",
                "aac",
                "-threads",
                "2",
                "-n",
            ])
            .arg(&source)
            .stdin(Stdio::null())
            .status()?;
        assert!(status.success());
    }
    let original = file_hash(&source)?;
    let task = Task::start(&app, p, &new_id())?;
    let wrong = dir.path().join("not-video.mp4");
    fs::write(&wrong, b"not video")?;
    assert!(task.import(wrong, "").is_err());
    assert!(task.import(source.clone(), "wrong").is_err());
    let imported = task.import(source.clone(), "")?;
    assert_eq!(imported["sha256"], original);
    assert_eq!(imported["peaks"].as_array().unwrap().len(), 384);
    let clip = app.media_clip(p, &imported)?;
    assert!(!clip.preview.is_empty());
    assert!(app.media_clip(&new_id(), &imported).is_err());
    for ext in ["mp4", "webm", "wav", "gif"] {
        let mut params = draft();
        params["format"] = json!(ext);
        let recipe = serde_json::from_value(params)?;
        let file = dir.path().join(format!("test.{ext}"));
        let report = task
            .render(&clip, &recipe, &file)
            .with_context(|| format!("Testing {ext}"))?;
        let media = &report["media"];
        assert!(media["duration"].as_u64().unwrap().abs_diff(2000) < 160);
        assert_eq!(media["video"].is_number(), ext != "wav");
        assert_eq!(media["audio"].is_number(), ext != "gif");
        assert_eq!(file_hash(&file)?, report["sha256"]);
        assert!(task.render(&clip, &recipe, &file).is_err());
        if ext == "wav" {
            let audio = task.import(file, "")?;
            assert_eq!(audio["source"]["video"], Value::Null);
            assert!(audio["source"]["audio"].is_number());
        }
    }
    assert_eq!(file_hash(&source)?, original);
    let dest = dir.path().join("cancelled.webm");
    let mut full = draft();
    full["size"] = json!(1080);
    full["speed"] = json!(50);
    let recipe = serde_json::from_value(full)?;
    task.work.progress.store(0, SeqCst);
    std::thread::scope(|ctx| {
        let work = task.work.clone();
        ctx.spawn(move || {
            for _ in 0..400 {
                if work.progress.load(SeqCst) > 0 {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            work.cancel.store(true, SeqCst);
        });
        assert!(task.render(&clip, &recipe, &dest).is_err());
    });
    assert!(!dest.exists());
    assert!(task.work.progress.load(SeqCst) > 0);
    drop(task);
    let task = Task::start(&app, p, &new_id())?;
    fs::write(&source, b"changed")?;
    assert!(task.render(&clip, &recipe, &dest).is_err());
    assert!(!dest.exists());
    fs::write(bin.join("extra.dll"), b"unexpected")?;
    assert!(Tools::verify(&app).is_err());
    drop(task);
    app.close();
    Ok(())
}
