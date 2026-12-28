//! Optional offline whisper.cpp CPU adapter. The waveform travels only through
//! stdin. A temporary private directory contains approved executable files only.
use super::{Service, Task};
use crate::{
    components::{package_issue, pin},
    runtime::memory,
    storage::relocate::pin_directories,
    util::{checked_file, file_hash, space_ok},
};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::os::windows::{fs::OpenOptionsExt, process::CommandExt};
use std::path::Path;
use std::process::{Command, Stdio};

const CLI: &str = "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b";
const MODEL: &str = "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21";
#[cfg(test)]
mod tests;

const TURBO: &str = "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2";
const TURBO_REQUIRED: &str = "Scarica o verifica Whisper e il modello Turbo in Componenti";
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
const LANGUAGES: [&str; 5] = ["en", "it", "fr", "es", "de"];

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Model {
    Tiny,
    Turbo,
}

impl Model {
    pub(super) fn timeout(self) -> std::time::Duration {
        std::time::Duration::from_secs(if self == Model::Turbo { 120 } else { 60 })
    }

    fn pin(self) -> (&'static str, &'static str) {
        match self {
            Self::Tiny => ("whisper-tiny", MODEL),
            Self::Turbo => ("whisper-turbo", TURBO),
        }
    }

    fn required(self) -> &'static str {
        match self {
            Self::Tiny => REQUIRED,
            Self::Turbo => TURBO_REQUIRED,
        }
    }

    fn memory_limit(self) -> usize {
        match self {
            Self::Tiny => 1 << 30,
            Self::Turbo => 2 << 30,
        }
    }

    fn admit(self) -> Result<()> {
        ensure!(
            memory::has_room(self.memory_limit() as u64 + memory::HEADROOM)?,
            "Memoria insufficiente per la dettatura. Chiudi altre app e riprova."
        );
        Ok(())
    }

    fn available(self, root: &Path) -> bool {
        // Metadata only. Status reads cannot create removed package folders.
        self.pair(|code, expected| {
            pin(code).is_ok_and(|item| {
                item["id"] == expected
                    && item["component"] == "package"
                    && package_issue(root, item).is_none()
            })
        })
    }

    fn pair(self, present: impl Fn(&str, &str) -> bool) -> bool {
        let (code, expected) = self.pin();
        present("whisper", CLI) && present(code, expected)
    }
}

pub(super) fn available(app: &Service) -> bool {
    Model::Tiny.available(&app.root)
}

// Keep installed Turbo weights when the shared executable was removed.
// This is a metadata hint for the repair UI, not authorization to run files.
pub(super) fn repair_hint(root: &Path) -> Option<&'static str> {
    repair_hint_with(|asset| package_issue(root, asset))
}

fn repair_hint_with(issue: impl Fn(&Value) -> Option<&'static str>) -> Option<&'static str> {
    let turbo = pin("whisper-turbo").ok()?;
    let cli = pin("whisper").ok()?;
    if turbo["id"] != TURBO || cli["id"] != CLI || issue(turbo).is_some() {
        return None;
    }
    issue(cli)
}

pub(super) fn add_turbo(app: &Service, engines: &mut Vec<Value>) {
    if Model::Turbo.available(&app.root) {
        engines.extend(turbo_engines());
    }
}

fn turbo_engines() -> impl Iterator<Item = Value> {
    LANGUAGES.into_iter().map(|lang| {
        json!({
            "id": format!("whisper-turbo:{lang}"),
            "name": "Whisper Large v3 Turbo · CPU",
            "lang": lang, "mode": "dictation", "recommended": true
        })
    })
}

// The id and explicit language must agree. Neither selects a path, model file
// or command-line fragment. Unknown Whisper ids never fall back to SAPI.
pub(super) fn decoder(engine: &str, language: &str) -> Result<Option<Model>> {
    if !engine.starts_with("whisper") {
        return Ok(None);
    }
    let lang = super::transcript(language)?;
    if engine == "whisper" {
        return Ok(Some(Model::Tiny));
    }
    ensure!(
        engine.strip_prefix("whisper-turbo:") == Some(lang),
        super::MISSING
    );
    Ok(Some(Model::Turbo))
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

fn command(dir: &Path, sys: &Path, model: &Path, lang: &str, threads: usize) -> Result<Command> {
    let lang = super::transcript(lang)?;
    let win = sys.parent().context(ERROR)?;
    let threads = threads.max(1).to_string();
    let mut cmd = Command::new(dir.join("whisper-cli.exe"));
    cmd.current_dir(dir)
        .env_clear()
        .env("PATH", &sys)
        .env("SystemRoot", win)
        .env("WINDIR", win)
        .env("TEMP", dir)
        .env("TMP", dir)
        .creation_flags(0x08000000)
        .args(["-ng", "-nt", "-np", "-l", lang, "-t", &threads, "-m"])
        .arg(model)
        // In b5907, stdin also selects stdout and disables the live segment
        // callback. Request plain text explicitly or a successful decode can
        // return zero bytes. The paired '-' arguments keep both streams in memory.
        .args(["-otxt", "-of", "-", "-f", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    Ok(cmd)
}

pub(super) fn decode(task: &Task<'_>, wav: &[u8], lang: &str, selected: Model) -> Result<String> {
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
    let required = selected.required();
    ensure!(selected.available(&app.root), required);
    selected.admit()?;
    let keep = || task.check().is_ok();
    // Keep parent folders and files pinned from validation through exit.
    // Tiny is an independent optional package, outside the CarbonVoice kit.
    let (cli, _cli_locks) = app
        .verified_voice_asset("whisper", &keep)
        .context(required)?;
    let archive = File::options()
        .read(true)
        .share_mode(1)
        .open(cli)
        .context(required)?;
    let (model, _model_locks) = app
        .verified_voice_asset(selected.pin().0, &keep)
        .context(required)?;
    task.scope()?;
    let stage = tempfile::Builder::new()
        .prefix("speech-")
        .tempdir_in(&app.root)?;
    let dir = stage.path();
    space_ok(dir, 20_000_000)?;
    let _stage_locks = pin_directories(dir).context(required)?;
    let _locks = unpack(task, archive, dir).context(required)?;
    let sys = crate::hardware::system_dir().context(ERROR)?;
    let mut cmd = command(dir, &sys, &model, lang, app.threads())?;
    selected.admit()?;
    task.scope()?;
    let raw = super::worker::exchange(
        task,
        &mut cmd,
        wav,
        super::worker::Limits {
            memory: selected.memory_limit(),
            seconds: selected.timeout().as_secs(),
            output: 16_384,
            error: ERROR,
        },
    )?;
    // A changed CLI must not silently switch to writing transcripts on disk.
    ensure!(fs::read_dir(dir)?.count() == FILES.len(), ERROR);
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
