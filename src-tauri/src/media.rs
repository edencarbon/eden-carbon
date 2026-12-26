//! Local non-destructive audio and video editing. Only native pickers grant
//! access to source and output files. A saved recipe never retains a path.
use crate::{Service, components, util::*};
use anyhow::{Context, Result, bail, ensure};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde::Deserialize;
use serde_json::{Value, json};
use std::fs::{self, File};
use std::io::{Read, Seek, Write};
use std::path::{Path, PathBuf};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, AtomicU32, Ordering::SeqCst},
};

pub(crate) mod generated;
mod local;
mod plan;
pub(crate) mod question;
mod runner;
#[cfg(test)]
mod tests;

use plan::{Media, Recipe};
use runner::Tools;

const INPUTS: &[&str] = &[
    "mp4", "m4v", "mov", "webm", "mkv", "wav", "mp3", "flac", "m4a", "ogg", "opus",
];
const MAX_PREVIEW: u64 = 64 * 1024 * 1024;
const MAX_FILE: u64 = 16 * 1024 * 1024 * 1024;
const CHUNK: usize = 768 * 1024;

// Reuse the native local-drive, reparse-point and read-lock checks for the
// certificate selected in the EDEN Remote host picker.
pub(crate) fn locked_local_input(path: &Path) -> Result<File> {
    local::locked(path)
}

#[derive(Default)]
pub(crate) struct Workspace {
    running: Mutex<Option<Arc<Work>>>,
    clip: Mutex<Option<Arc<Clip>>>,
}
struct Work {
    project: String,
    request: String,
    cancel: AtomicBool,
    progress: AtomicU32,
}
struct Clip {
    ticket: String,
    project: String,
    path: PathBuf,
    sha256: String,
    source: Media,
    preview: Vec<u8>,
}
struct Task<'a> {
    app: &'a Service,
    work: Arc<Work>,
}
impl Drop for Task<'_> {
    fn drop(&mut self) {
        if let Ok(mut running) = self.app.media.running.lock() {
            *running = None;
        }
    }
}
impl<'a> Task<'a> {
    fn start(app: &'a Service, p: &str, request: &str) -> Result<Self> {
        let mut slot = app.media.running.lock().unwrap();
        ensure!(slot.is_none(), "Un altro montaggio è in corso");
        let work = Arc::new(Work {
            project: p.into(),
            request: request.into(),
            cancel: false.into(),
            progress: 0.into(),
        });
        *slot = Some(work.clone());
        drop(slot);
        let task = Self { app, work };
        task.check()?;
        Ok(task)
    }
    fn check(&self) -> Result<()> {
        ensure!(
            !self.work.cancel.load(SeqCst)
                && !self.app.closing.load(SeqCst)
                && !self.app.emergency.load(SeqCst),
            "Montaggio interrotto"
        );
        Ok(())
    }
    fn scope(&self) -> Result<()> {
        self.check()?;
        current(self.app, &self.work.project)
    }
    // Never keep locks on optional tools while a file dialog is open.
    fn with_tools<T>(&self, action: impl FnOnce(&Tools) -> Result<T>) -> Result<T> {
        self.scope()?;
        let _installed = self
            .app
            .installation
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Attendi la fine dell’installazione"))?;
        let _compute = self
            .app
            .runtime
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Motore occupato"))?;
        let tools = Tools::verify(self.app)?;
        self.scope()?;
        action(&tools)
    }
    fn import(&self, path: PathBuf, expected: &str) -> Result<Value> {
        let (mut file, format) = local::open_source(&path)?;
        let size = file.metadata()?.len();
        ensure!(
            (1..=MAX_FILE).contains(&size),
            "Il file deve essere tra 1 byte e 16 GiB"
        );
        let sha = local::fingerprint(self, &mut file)?;
        ensure!(
            expected.is_empty() || expected == sha,
            "Il file scelto non corrisponde al montaggio"
        );
        let (source, preview, peaks) = self.with_tools(|tools| {
            let staging = tempfile::Builder::new()
                .prefix("media-")
                .tempdir_in(&self.app.root)?;
            let dir = staging.path();
            space_ok(dir, MAX_PREVIEW)?;
            let source = tools.probe(self, dir, &mut file, format)?;
            ensure!(
                (200..=600_000).contains(&source.duration),
                "Scegli un file tra 0,2 secondi e 10 minuti"
            );
            let args = plan::proxy(&source, self.app.threads());
            tools.convert(
                self,
                dir,
                &mut file,
                format,
                &args,
                source.duration,
                MAX_PREVIEW,
            )?;
            let proxy = dir.join("result.webm");
            checked_file(&proxy)?;
            ensure!(
                (1..MAX_PREVIEW).contains(&proxy.metadata()?.len()),
                "Anteprima troppo grande. Prova un file più breve"
            );
            let actual = tools.inspect_output(self, &proxy)?;
            source.compatible(&actual)?;
            let peaks = if source.audio.is_some() {
                plan::waveform(&dir.join("peaks.raw"))?
            } else {
                vec![]
            };
            Ok((source, fs::read(proxy)?, peaks))
        })?;
        self.scope()?;
        let ticket = new_id();
        let label = path.file_name().unwrap_or_default().to_string_lossy();
        let result = json!({"name":cut(&label,150),"ticket":ticket,"sha256":sha,"bytes":size,"preview":preview.len(),"chunk":CHUNK,"source":source,"peaks":peaks});
        *self.app.media.clip.lock().unwrap() = Some(Arc::new(Clip {
            ticket,
            project: self.work.project.clone(),
            path,
            sha256: sha,
            source,
            preview,
        }));
        Ok(result)
    }
    fn render(&self, clip: &Clip, recipe: &Recipe, dest: &Path) -> Result<Value> {
        let plan = recipe.validate(&clip.source)?;
        let dir = local::destination(dest, &recipe.format)?;
        let (mut file, format) = local::open_source(&clip.path)?;
        ensure!(
            file.metadata()?.len() <= MAX_FILE
                && local::fingerprint(self, &mut file)? == clip.sha256,
            "Il file originale è cambiato. Ricollega la copia corretta"
        );
        self.with_tools(|tools|{
   space_ok(dir,plan.estimate)?;
   let stage=tempfile::Builder::new().prefix("eden-output-").tempdir_in(dir)?;
   let args=plan::export(&clip.source,recipe,&plan,self.app.threads());
   tools.convert(self,stage.path(),&mut file,format,&args,plan.duration,plan.limit)?;
   let output=stage.path().join(format!("result.{}",recipe.format));
   checked_file(&output)?;
   let size=output.metadata()?.len();
   ensure!((1..plan.limit).contains(&size),"Dimensione di esportazione oltre il limite");
   let actual=tools.inspect_output(self,&output)?;
   plan.compatible(&actual)?;
   let hash=local::fingerprint(self,&mut File::open(&output)?)?;
   File::options().write(true).open(&output)?.sync_all()?;
   self.scope()?;
   local::commit(&output,dest)?;
   Ok(json!({"name":dest.file_name().unwrap_or_default().to_string_lossy(),"bytes":size,"media":actual,"sha256":hash}))
  })
    }
}
fn current(app: &Service, p: &str) -> Result<()> {
    let db = app.conn()?;
    ensure_project(&db, p)?;
    ensure!(
        setting(&db, "project") == p,
        "Seleziona di nuovo il progetto del montaggio"
    );
    Ok(())
}
fn save_dialog(app: &Service, format: &str) -> Option<PathBuf> {
    app.file_dialog()
        .set_title("EDEN · Export")
        .add_filter("EDEN", &[format])
        .set_file_name(format!("EDEN-{}.{}", now(), format))
        .save_file()
}
impl Service {
    fn media_clip(&self, p: &str, a: &Value) -> Result<Arc<Clip>> {
        let ticket = id(a, "ticket")?;
        self.media
            .clip
            .lock()
            .unwrap()
            .as_ref()
            .filter(|v| v.project == p && v.ticket == ticket)
            .cloned()
            .context("Ricollega il file originale")
    }
    pub fn media_action(&self, method: &str, a: &Value) -> Result<Value> {
        let p = id(a, "project")?;
        if method == "media.close" {
            let mut slot = self.media.clip.lock().unwrap();
            if slot
                .as_ref()
                .is_some_and(|x| x.project == p && x.ticket == string(a, "ticket"))
            {
                *slot = None
            }
            return Ok(Value::Null);
        }
        if method == "media.progress" || method == "media.cancel" {
            let key = id(a, "request")?;
            let slot = self.media.running.lock().unwrap();
            let Some(active) = slot.as_ref().filter(|v| v.project == p && v.request == key) else {
                return Ok(Value::Null);
            };
            if method == "media.cancel" {
                active.cancel.store(true, SeqCst)
            }
            return Ok(json!(active.progress.load(SeqCst)));
        }
        current(self, p)?;
        if method == "media.preview" {
            let clip = self.media_clip(p, a)?;
            let offset = a["offset"].as_u64().context("Anteprima non valida")? as usize;
            ensure!(
                offset < clip.preview.len() && offset.is_multiple_of(CHUNK),
                "Anteprima non valida"
            );
            return Ok(json!(STANDARD.encode(
                &clip.preview[offset..(offset + CHUNK).min(clip.preview.len())]
            )));
        }
        ensure!(a["consent"] == true, "Conferma il montaggio");
        let request = Task::start(self, p, id(a, "request")?)?;
        match method {
            "media.import" => {
                let Some(path) = self
                    .file_dialog()
                    .set_title("EDEN · Video / Audio")
                    .add_filter("Video / Audio", INPUTS)
                    .pick_file()
                else {
                    return Ok(Value::Null);
                };
                request.scope()?;
                request.import(path, string(a, "sha256"))
            }
            "media.render" => {
                let clip = self.media_clip(p, a)?;
                let recipe: Recipe = serde_json::from_value(a["recipe"].clone())
                    .context("Impostazioni del montaggio non valide")?;
                recipe.validate(&clip.source)?;
                let Some(dest) = save_dialog(self, &recipe.format) else {
                    return Ok(Value::Null);
                };
                request.scope()?;
                request.render(&clip, &recipe, &dest)
            }
            "media.captions" => {
                let _clip = self.media_clip(p, a)?;
                let format = string(a, "format");
                ensure!(matches!(format, "vtt" | "srt"), "Formato non disponibile");
                let text = required(a, "text", 2_000_000)?;
                let Some(dest) = save_dialog(self, format) else {
                    return Ok(Value::Null);
                };
                request.scope()?;
                let dir = local::destination(&dest, format)?;
                let mut doc = tempfile::NamedTempFile::new_in(dir)?;
                doc.write_all(text.as_bytes())?;
                doc.as_file_mut().sync_all()?;
                request.scope()?;
                doc.persist_noclobber(&dest)
                    .context("Scegli un nome di file nuovo")?;
                Ok(json!(true))
            }
            _ => bail!("Operazione non disponibile"),
        }
    }
}
