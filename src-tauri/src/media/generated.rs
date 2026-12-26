//! Save only native, regenerated RGB frames. No paths, workflow content,
//! codec flags, PNG data or video files are accepted from the webview.
use super::*;
use crate::generation::{Frames, Job};
use zip::{CompressionMethod, ZipWriter, write::SimpleFileOptions};

// Attach to the exact media task, not to whichever task happens to be
// running at the time the cancellation message is received.
#[derive(Default)]
pub(crate) struct ExportControl(Mutex<std::sync::Weak<Work>>);

impl ExportControl {
    pub(crate) fn stop(&self) {
        if let Some(work) = self.0.lock().unwrap().upgrade() {
            work.cancel.store(true, SeqCst);
        }
    }

    fn attach(&self, task: &Task<'_>, job: &Job) -> Result<tokio::sync::oneshot::Sender<()>> {
        let work = Arc::downgrade(&task.work);
        *self.0.lock().unwrap() = work.clone();
        job.alive()?;
        let deadline = job.deadline;
        let (timer, until_drop) = tokio::sync::oneshot::channel::<()>();
        tauri::async_runtime::spawn(async move {
            if tokio::time::timeout_at(deadline.into(), until_drop)
                .await
                .is_err()
                && let Some(work) = work.upgrade()
            {
                work.cancel.store(true, SeqCst);
            }
        });
        Ok(timer)
    }
}

pub(crate) fn locked_model(path: &Path) -> Result<File> {
    local::locked(path)
}

fn encode(task: &Task<'_>, job: &Job, frames: &Frames, folder: &Path) -> Result<PathBuf> {
    let out = folder.join("result.webm");
    // A single, read-only handle supplies a sequence of clean PNGs. Never pass
    // image2 patterns, manifest text or model-generated paths to the codec.
    let pipe = folder.join("frames.bin");
    {
        let mut f = File::create_new(&pipe)?;
        for png in &frames.pngs {
            job.alive()?;
            task.check()?;
            f.write_all(png)?;
        }
        f.sync_all()?;
    }
    let mut input = local::locked(&pipe)?;
    let duration = (frames.pngs.len() as u64 * 1000).div_ceil(16);
    task.with_tools(|tools| {
        let args = [
            "-an",
            "-vf",
            "settb=expr=1/16,setpts=N,format=yuv420p",
            "-r",
            "16",
            "-fps_mode",
            "cfr",
            "-c:v",
            "libvpx-vp9",
            "-b:v",
            "0",
            "-crf",
            "20",
            "-deadline",
            "realtime",
            "-cpu-used",
            "6",
            "-threads",
            "2",
            "-row-mt",
            "1",
            "-f",
            "webm",
            "result.webm",
        ]
        .map(str::to_string);
        job.alive()?;
        tools.convert(
            task,
            folder,
            &mut input,
            "png_pipe",
            &args,
            duration,
            MAX_PREVIEW,
        )?;
        job.alive()?;
        checked_file(&out)?;
        let media = tools.inspect_output(task, &out)?;
        ensure!(
            media.video.is_some()
                && media.audio.is_none()
                && media.width == u64::from(frames.width)
                && media.height == u64::from(frames.height)
                && media.duration.abs_diff(duration) <= 2
                && (media.fps - 16.0).abs() < 0.01
                && out.metadata()?.len() < MAX_PREVIEW,
            "Il video non corrisponde alla sequenza PNG"
        );
        Ok(())
    })?;
    Ok(out)
}

fn archive(task: &Task<'_>, job: &Job, frames: &Frames, dest: &Path) -> Result<()> {
    let mut zip = ZipWriter::new(File::create_new(dest)?);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    for (i, png) in frames.pngs.iter().enumerate() {
        task.check()?;
        job.alive()?;
        zip.start_file(format!("frame-{:04}.png", i + 1), options)?;
        zip.write_all(png)?;
        job.progress("save", i as u64 + 1, frames.pngs.len() as u64);
    }
    zip.finish()?.sync_all()?;
    Ok(())
}

pub(crate) fn export(
    app: &Service,
    job: &Job,
    frames: &Frames,
    format: &str,
    edit: bool,
) -> Result<Value> {
    let video = frames.pngs.len() > 1;
    ensure!(
        matches!(
            (video, format, edit),
            (false, "png", false) | (true, "webm", _) | (true, "zip", false)
        ),
        "Formato non disponibile"
    );
    let task = Task::start(app, &job.project, &new_id())?;
    let _timer = job.encoder.attach(&task, job)?;
    let Some(dest) = save_dialog(app, format) else {
        return Ok(Value::Null);
    };
    task.scope()?;
    job.alive()?;
    let dir = local::destination(&dest, format)?;
    let size = frames.pngs.iter().map(|p| p.len() as u64).sum::<u64>();
    space_ok(
        dir,
        size + if format == "webm" { MAX_PREVIEW } else { 65536 },
    )?;
    let staging = tempfile::Builder::new()
        .prefix("eden-output-")
        .tempdir_in(dir)?;
    let out = staging.path().join(format!("result.{format}"));
    job.progress("save", 0, 0);
    match format {
        "webm" => {
            encode(&task, job, frames, staging.path())?;
        }
        "zip" => archive(&task, job, frames, &out)?,
        "png" => File::create_new(&out)?.write_all(&frames.pngs[0])?,
        _ => bail!("Formato non disponibile"),
    }
    checked_file(&out)?;
    ensure!(
        (1..MAX_PREVIEW).contains(&out.metadata()?.len()),
        "Dimensione di esportazione oltre il limite"
    );
    let sha = local::fingerprint(&task, &mut File::open(&out)?)?;
    File::options().write(true).open(&out)?.sync_all()?;
    task.scope()?;
    job.alive()?;
    local::commit(&out, &dest)?;
    // Saving succeeded even if a later proxy conversion fails. Re-open only
    // this exact file, using the existing media checks and SHA-256 relink.
    let mut clip = None;
    if edit && job.alive().is_ok() {
        job.progress("open", 0, 0);
        clip = task.import(dest, &sha).ok();
    }
    Ok(json!({"saved":true,"clip":clip}))
}
