//! Windows optional components. Only catalogued bytes can become an executable runtime.
//! Model repositories, the command line and the webview cannot provide an installation recipe.
use super::{Service, util::*};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{Read, Seek, Write},
    os::windows::{fs::MetadataExt, process::CommandExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        Mutex, MutexGuard, OnceLock,
        atomic::{AtomicBool, Ordering::SeqCst},
    },
    time::{Duration, Instant},
};

mod bundle;

// This group is deliberately flat. Whisper Tiny is an independent choice.
// The data files and the Whisper CLI archive stay in Pacchetti so that a user
// can remove or restore just one without republishing the executable runtime.
const VOICE_ASSETS: [&str; 11] = [
    "voice-kit",
    "whisper",
    "whisper-turbo",
    "kokoro-lexicon",
    "kokoro-if-sara",
    "kokoro-im-nicola",
    "kokoro-af-heart",
    "kokoro-am-michael",
    "kokoro-ef-dora",
    "kokoro-em-alex",
    "kokoro-ff-siwis",
];
const VOICE_ARCHIVES: [&str; 7] = [
    "espeak-ng",
    "python",
    "numpy",
    "omnivision",
    "flatbuffers",
    "protobuf",
    "packaging",
];

// Called only for digest-pinned entries from the compiled component catalog.
pub(crate) fn pinned_voice_weight(code: &str) -> bool {
    code != "whisper" && VOICE_ASSETS.contains(&code)
}

const VISION_GROUP: [&str; 6] = [
    "omnivision",
    "python",
    "numpy",
    "flatbuffers",
    "protobuf",
    "packaging",
];

const BASALT_CUDA: &str = "basalt-cuda";
const BASALT_GROUP: [&str; 19] = [
    "basalt",
    "python",
    "numpy",
    "psutil",
    "pyyaml",
    "pillow",
    "jinja2",
    "markupsafe",
    "colorama",
    "pypdf",
    "regex",
    "tqdm",
    "attrs",
    "jsonschema",
    "jsonschema-specifications",
    "referencing",
    "rpds-py",
    BASALT_CUDA,
    "basalt-ffmpeg",
];

#[derive(Default)]
pub(crate) struct Installation {
    pub lane: Mutex<()>,
    cancelled: AtomicBool,
    stage: Mutex<String>,
}
pub struct Step<'a> {
    owner: &'a Installation,
    _guard: MutexGuard<'a, ()>,
}
impl Drop for Step<'_> {
    fn drop(&mut self) {
        self.owner.stage.lock().unwrap().clear();
    }
}
fn catalog() -> &'static [Value] {
    static PINS: OnceLock<Vec<Value>> = OnceLock::new();
    PINS.get_or_init(|| {
        serde_json::from_str(include_str!("../components.json")).expect("component catalog")
    })
}
pub fn pinned(mid: &str) -> Option<Value> {
    catalog().iter().find(|e| e["id"] == mid).cloned()
}
pub fn pin(code: &str) -> Result<&'static Value> {
    if code == BASALT_CUDA {
        // Use the same receipt, download directory and archive as the CUDA
        // backend. This alias is local to the package selection interface.
        static RUNTIME: OnceLock<Value> = OnceLock::new();
        return Ok(RUNTIME.get_or_init(|| {
            let mut item = crate::devices::cuda_catalog()
                .as_array()
                .unwrap()
                .iter()
                .find(|pin| pin["file"] == "cudart-llama-bin-win-cuda-13.5-x64.zip")
                .expect("pinned CUDA 13.5 runtime")
                .clone();
            item["code"] = json!(BASALT_CUDA);
            item["source"] = json!(format!(
                "https://github.com/{}/releases/download/{}/{}",
                string(&item, "repo"),
                string(&item, "revision"),
                string(&item, "file")
            ));
            item["format"] = json!("ZIP");
            item["origin"] = json!("vendor");
            item
        }));
    }
    catalog()
        .iter()
        .find(|e| e["code"] == code)
        .context("Pacchetto non disponibile")
}
const RUNTIMES: [&str; 4] = ["python", "torch-cpu", "torch-cu130", "ffmpeg"];
const IMPORT_PARTIAL: &str = "Pacchetto parziale presente. In Download completa il trasferimento o annullalo prima di importare. Se lo hai nascosto, apri File parziali da recuperare.";
const IMPORT_BLOCKED: &str =
    "Destinazione occupata o non accessibile. Controlla i file locali e riprova.";

// Component downloads use the pinned destination with the .part extension.
// Only confirmed absence permits replacing the transfer receipt. A link,
// including a dangling one, must never be treated as an empty slot.
fn require_no_partial(dest: &Path) -> Result<()> {
    match dest.with_extension("part").symlink_metadata() {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Ok(m) if m.is_file() && m.file_attributes() & 0x400 == 0 => bail!(IMPORT_PARTIAL),
        _ => bail!(IMPORT_BLOCKED),
    }
}

pub fn group(code: &str) -> Result<Vec<&str>> {
    if code == "voice-kit" {
        return Ok([VOICE_ASSETS.as_slice(), VOICE_ARCHIVES.as_slice()].concat());
    }
    if code == "omnivision" {
        return Ok(VISION_GROUP.to_vec());
    }
    if code == "basalt" {
        return Ok(BASALT_GROUP.to_vec());
    }
    if code == "whisper" {
        return Ok(vec!["whisper", "whisper-tiny"]);
    }
    if code == "noca" {
        return Ok(vec!["ubuntu", "noca", "cosign"]);
    }
    if code == "torch-cpu" || code == "torch-cu130" {
        return Ok(vec![
            "python",
            "filelock",
            "typing-extensions",
            "setuptools",
            "sympy",
            "networkx",
            "jinja2",
            "fsspec",
            "mpmath",
            "markupsafe",
            code,
        ]);
    }
    pin(code)?;
    Ok(vec![code])
}
// Status polls only inspect metadata at the exact pinned destination. Avoid
// download_path here because it would recreate folders removed by the user.
// The full digest is still required before installation or actual use.
pub(crate) fn package_issue(root: &Path, item: &Value) -> Option<&'static str> {
    const SPECIAL: u32 = 0x400 | 0x1000 | 0x40000 | 0x400000;
    let base = root.join("Componenti");
    let packages = base.join("Pacchetti");
    let folder = (item["component"] != "cuda").then(|| packages.join(string(item, "code")));
    let file = match &folder {
        Some(dir) => dir.join(string(item, "file")),
        None => packages.join(format!("{}.zip", string(item, "id"))),
    };
    for path in [root, base.as_path(), packages.as_path()]
        .into_iter()
        .chain(folder.as_deref())
        .chain([file.as_path()])
    {
        let info = match path.symlink_metadata() {
            Ok(m) if m.file_attributes() & SPECIAL == 0 => m,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Some("missing"),
            _ => return Some("blocked"),
        };
        if path == file.as_path() {
            if !info.is_file() || item["bytes"] != info.len() {
                return Some("blocked");
            }
        } else if !info.is_dir() {
            return Some("blocked");
        }
    }
    None
}

fn valid_part(s: &str) -> bool {
    let stem = s
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    !s.is_empty()
        && !s.ends_with(['.', ' '])
        && !s.contains(['\\', ':', '*', '?', '"', '<', '>', '|'])
        && !s.chars().any(|c| c.is_control())
        && !matches!(
            stem.as_str(),
            "CON" | "AUX" | "PRN" | "NUL" | "CONIN$" | "CONOUT$"
        )
        && !(stem.len() == 4
            && (stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.as_bytes()[3].is_ascii_digit())
}
fn unpack(svc: &Service, dir: &Path, source: File, code: &str, mut budget: u64) -> Result<u64> {
    let mut zip = zip::ZipArchive::new(source)?;
    ensure!(zip.len() <= 65_000, "Troppi file nel pacchetto");
    for i in 0..zip.len() {
        svc.check_installer(false)?;
        let mut f = zip.by_index(i)?;
        ensure!(
            f.enclosed_name().is_some() && !f.is_symlink() && !f.encrypted(),
            "Voce ZIP non ammessa"
        );
        let name = f.name().trim_end_matches('/');
        ensure!(name.split('/').all(valid_part), "Percorso ZIP non valido");
        if f.is_dir() {
            continue;
        }
        let mut rel = PathBuf::from(name);
        if code == "ffmpeg" {
            let (_, rest) = name.split_once('/').context("Archivio FFmpeg non valido")?;
            rel = PathBuf::from(rest)
        }
        let parent = directory(dir, rel.parent().context("Archivio non valido")?)?;
        let limit = f.size();
        budget = budget
            .checked_sub(limit)
            .context("Pacchetto oltre lo spazio previsto")?;
        let mut dst = File::create_new(parent.join(rel.file_name().unwrap()))?;
        let mut stream = (&mut f).take(limit + 1);
        let mut buf = [0u8; 65536];
        let mut written = 0;
        loop {
            let n = stream.read(&mut buf)?;
            if n == 0 {
                break;
            }
            svc.check_installer(false)?;
            dst.write_all(&buf[..n])?;
            written += n as u64;
        }
        ensure!(written == limit, "Estrazione incompleta");
    }
    Ok(budget)
}
fn inventory(root: &Path) -> Result<String> {
    fn walk(base: &Path, dir: &Path, sha: &mut Sha256) -> Result<()> {
        let mut entries: Vec<_> = fs::read_dir(dir)?.collect::<std::io::Result<_>>()?;
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let p = entry.path();
            let m = fs::symlink_metadata(&p)?;
            ensure!(m.file_attributes() & 0x400 == 0, "Collegamento non ammesso");
            if m.is_dir() {
                walk(base, &p, sha)?
            } else {
                checked_file(&p)?;
                sha.update(
                    p.strip_prefix(base)?
                        .to_str()
                        .context("Nome non valido")?
                        .as_bytes(),
                );
                sha.update([0]);
                sha.update(file_hash(&p)?.as_bytes());
            }
        }
        Ok(())
    }
    let mut digest = Sha256::new();
    walk(root, root, &mut digest)?;
    Ok(format!("{:x}", digest.finalize()))
}
impl Service {
    pub fn begin_installer(&self, stage: &str) -> Result<Step<'_>> {
        let lock = self
            .installation
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Installazione già in corso"))?;
        self.installation.cancelled.store(false, SeqCst);
        self.install_stage(stage);
        Ok(Step {
            owner: &self.installation,
            _guard: lock,
        })
    }
    pub fn install_stage(&self, stage: &str) {
        *self.installation.stage.lock().unwrap() = stage.to_owned();
    }
    pub fn check_installer(&self, network: bool) -> Result<()> {
        ensure!(
            !self.emergency.load(SeqCst)
                && !self.closing.load(SeqCst)
                && !self.installation.cancelled.load(SeqCst),
            "Installazione interrotta"
        );
        ensure!(!network || !self.offline.load(SeqCst), "Solo locale attivo");
        Ok(())
    }
    // Both callers supply the bundled catalog, never webview data or paths.
    pub(crate) fn voice_runtime_present(&self) -> bool {
        bundle::record(self, bundle::VOICE).is_some()
    }

    fn package_issues(&self, pins: &[Value]) -> Result<Value> {
        let ids: Vec<_> = pins.iter().map(|p| string(p, "id")).collect();
        let completed = rows(
            &*self.conn()?,
            "SELECT id,updated FROM transfers WHERE state='done' AND id IN (SELECT value FROM json_each(?))",
            [serde_json::to_string(&ids)?],
        )?;
        let mut issues = json!({});
        for row in completed {
            let id = string(&row, "id");
            if let Some(item) = pins.iter().find(|p| p["id"] == id)
                && let Some(kind) = package_issue(&self.root, item)
            {
                issues[id] = json!({"kind":kind,"updated":row["updated"]});
            }
        }
        Ok(issues)
    }
    pub(crate) fn cuda_issues(&self) -> Result<Value> {
        self.package_issues(crate::devices::cuda_catalog().as_array().unwrap())
    }
    fn component_state(&self) -> Result<Value> {
        let mut installed = json!({});
        for code in RUNTIMES {
            let rec = setting(&*self.conn()?, &format!("installed:{code}"));
            if rec["hash"].is_string() && self.runtime_path(code)?.is_dir() {
                installed[code] = rec
            }
        }
        let (basalt, basalt_issue) = bundle::basalt_status(self);
        if let Some(record) = basalt {
            installed["basalt"] = record;
        }
        let (vision, vision_issue) = bundle::vision_status(&self.root);
        if let Some(record) = vision {
            installed["omnivision"] = record;
        }
        let (voice, issue) = bundle::voice_status(&self.root);
        if let Some(record) = voice {
            installed["voice-kit"] = record;
        }
        let mut items = catalog().to_vec();
        items.push(pin(BASALT_CUDA)?.clone());
        let mut groups = json!({});
        for code in &items {
            let name = string(code, "code");
            groups[name] = json!(group(name)?)
        }
        let mut inventory = json!({
            "items":items, "groups":groups, "installed":installed,
            "packageIssues":self.package_issues(&items)?,
            "cuda":self.cuda_inventory()?,
            "stage":self.installation.stage.lock().unwrap().clone()
        });
        let checks = self.cancelled_package_checks(catalog())?;
        if checks.as_object().is_some_and(|offers| !offers.is_empty()) {
            inventory["cancelledPackageChecks"] = checks;
        }
        if let Some(kind) = vision_issue {
            inventory["visionIssue"] = json!(kind);
        }
        if let Some(kind) = basalt_issue {
            inventory["basaltIssue"] = json!(kind);
        }
        if let Some(issue) = issue {
            inventory["voiceIssue"] = json!(issue);
        }
        if let Some(kind) = crate::voice::whisper_repair_hint(&self.root) {
            inventory["whisperRepair"] = json!(kind);
        }
        Ok(inventory)
    }
    pub fn verified_package(&self, code: &str) -> Result<File> {
        self.verified_component_file(code, false)
    }
    fn verified_component_file(&self, code: &str, installing: bool) -> Result<File> {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT;
        let item = pin(code)?;
        let path = self.download_path(item)?;
        let _parents =
            crate::storage::relocate::pin_directories(path.parent().context(IMPORT_BLOCKED)?)
                .context(IMPORT_BLOCKED)?;
        checked_file(&path)
            .with_context(|| format!("{} · scarica prima il pacchetto", string(item, "name")))?;
        // Hold a read-only sharing lock through verification and use.
        let mut f = File::options()
            .read(true)
            .share_mode(1)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(&path)?;
        let expected = item["bytes"].as_u64().unwrap();
        let meta = f.metadata()?;
        ensure!(
            meta.is_file() && meta.file_attributes() & 0x400 == 0 && meta.len() == expected,
            "Pacchetto modificato o danneggiato"
        );
        let mut sha = Sha256::new();
        let mut buf = vec![0u8; 1024 * 1024];
        let mut count = 0u64;
        loop {
            if installing {
                self.check_installer(false)?;
            }
            let n = f.read(&mut buf)?;
            if n == 0 {
                break;
            }
            sha.update(&buf[..n]);
            count += n as u64;
        }
        ensure!(
            count == expected && format!("{:x}", sha.finalize()) == item["id"],
            "Pacchetto modificato o danneggiato"
        );
        f.rewind()?;
        Ok(f)
    }
    pub(crate) fn import_packages(&self, code: &str, src: &Path) -> Result<Value> {
        if code == "voice-kit" && bundle::record(self, bundle::VOICE).is_some() {
            return self.import_parts(VOICE_ASSETS.to_vec(), src);
        }
        self.import_parts(group(code)?, src)
    }
    fn import_parts(&self, codes: Vec<&str>, src: &Path) -> Result<Value> {
        let expected = codes.len();
        let mut loaded = Vec::new();
        let mut changed = false;
        for part in codes {
            self.check_installer(false)?;
            let item = pin(part)?;
            let mid = string(item, "id");
            let path = src.join(string(item, "file"));
            let dest = self.download_path(item)?;
            self.install_stage(part);
            ensure!(
                !self.transfers.lock().unwrap().contains_key(mid),
                "Attendi il download in corso"
            );
            let existing = dest.try_exists()?;
            if !existing && !path.try_exists()? {
                continue;
            }
            let _pins =
                crate::storage::relocate::pin_directories(dest.parent().context(IMPORT_BLOCKED)?)
                    .context(IMPORT_BLOCKED)?;
            if existing {
                self.verified_component_file(part, true)?;
                // Checking a dependency already on disk is not a new
                // transfer. Keep its original (possibly cleared) history.
                if self.conn()?.has_row(
                    "SELECT 1 FROM transfers WHERE id=? AND state='done' AND size=done",
                    [mid],
                )? {
                    loaded.push(part);
                    continue;
                }
            }
            require_no_partial(&dest)?;
            if !existing {
                checked_file(&path)?;
                let size = item["bytes"].as_u64().unwrap();
                ensure!(path.metadata()?.len() == size, "Dimensione file errata");
                space_ok(&self.root, size)?;
                let mut tmp = tempfile::NamedTempFile::new_in(dest.parent().unwrap())?;
                ensure!(
                    std::io::copy(&mut File::open(path)?.take(size + 1), &mut tmp)? == size,
                    "Copia incompleta"
                );
                tmp.as_file_mut().sync_all()?;
                ensure!(
                    file_hash(tmp.path())? == mid,
                    "SHA-256 diverso dalla fonte ufficiale"
                );
                self.check_installer(false)?;
                // A large local archive can take time to copy and hash.
                require_no_partial(&dest)?;
                tmp.persist_noclobber(&dest)
                    .context("Importazione non riuscita")?;
            }
            // Preserve the canonical CUDA receipt for System. The group label
            // must not change how other views find a shared local copy.
            self.transfer_update(
                &crate::models::catalog_item(mid)?,
                item["bytes"].as_u64().unwrap(),
                "done",
                "Copia verificata",
                0.,
            )?;
            changed = true;
            loaded.push(part);
        }
        ensure!(
            changed || loaded.len() == expected,
            "Nessun file con il nome previsto"
        );
        Ok(json!(loaded))
    }
    fn runtime_path(&self, code: &str) -> Result<PathBuf> {
        ensure!(
            RUNTIMES.contains(&code),
            "Installazione automatica non disponibile"
        );
        Ok(self.component_dir()?.join(format!("env-{code}")))
    }
    fn run_component(&self, code: &str, dir: &Path) -> Result<String> {
        let mut programs = Vec::new();
        if code == "ffmpeg" {
            for bin in ["bin/ffmpeg.exe", "bin/ffprobe.exe"] {
                programs.push((bin, vec!["-version".to_owned()], "9.1"))
            }
        } else {
            let sample = if code == "python" {
                "import sys; assert sys.flags.isolated and sys.flags.no_site; print(sys.version.split()[0])".to_owned()
            } else {
                let target = if code == "torch-cpu" { "cpu" } else { "cuda" };
                format!(
                    "import torch; t=torch.tensor([1,2,3],device='{target}'); assert t.sum().item()==6; print(torch.__version__,t.device)"
                )
            };
            programs.push((
                "python.exe",
                vec!["-I".into(), "-B".into(), "-c".into(), sample],
                if code == "python" {
                    "3.13.17"
                } else {
                    "2.14.1"
                },
            ))
        }
        let mut result = Vec::new();
        for (bin, args, expected) in programs {
            self.check_installer(false)?;
            checked_file(&dir.join(bin))?;
            let sys = crate::hardware::system_dir().context("Windows non disponibile")?;
            let mut child = Command::new(dir.join(bin))
                .current_dir(dir)
                .args(args)
                .env_clear()
                .env("PATH", &sys)
                .env("SystemRoot", sys.parent().unwrap())
                .env("WINDIR", sys.parent().unwrap())
                .env("TEMP", std::env::temp_dir())
                .env("TMP", std::env::temp_dir())
                .creation_flags(0x08000000)
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()
                .context("Avvio componente non riuscito")?;
            let start = Instant::now();
            let status = loop {
                if let Some(status) = child.try_wait()? {
                    break status;
                }
                if start.elapsed() > Duration::from_secs(90) || self.check_installer(false).is_err()
                {
                    let _ = child.kill();
                    let _ = child.wait();
                    bail!("Prova interrotta o tempo scaduto")
                }
                std::thread::sleep(Duration::from_millis(80))
            };
            let mut stdout = String::new();
            child
                .stdout
                .take()
                .unwrap()
                .take(16384)
                .read_to_string(&mut stdout)?;
            let version = stdout.lines().next().unwrap_or("");
            ensure!(
                status.success() && version.contains(expected),
                "{} · test non riuscito. Controlla versione, driver e runtime Microsoft",
                code
            );
            result.push(cut(version, 95));
        }
        Ok(result.join(" · "))
    }
    fn install_group(&self, code: &str) -> Result<Value> {
        let target = self.runtime_path(code)?;
        ensure!(!target.try_exists()?, "Componente già installato");
        let mut allowance = match code {
            "ffmpeg" => 480_000_000,
            "python" => 65_000_000,
            "torch-cpu" => 850_000_000,
            _ => 9_000_000_000,
        };
        space_ok(&self.root, allowance)?;
        let staged = tempfile::Builder::new()
            .prefix("stg-")
            .tempdir_in(self.component_dir()?)?;
        for part in group(code)? {
            self.check_installer(false)?;
            self.install_stage(part);
            let dir = if matches!(part, "python" | "ffmpeg") {
                staged.path().to_path_buf()
            } else {
                directory(staged.path(), "Lib")?
            };
            allowance = unpack(
                self,
                &dir,
                self.verified_component_file(part, true)?,
                part,
                allowance,
            )?;
        }
        if code.starts_with("torch-") {
            atomic(
                &staged.path().join("python313._pth"),
                b"python313.zip\r\n.\r\nLib\r\n",
            )?;
        }
        self.install_stage("test");
        let report = self.run_component(code, staged.path())?;
        let rec = json!({"at":now(),"hash":inventory(staged.path())?,"result":report});
        self.check_installer(false)?;
        let key = format!("installed:{code}");
        let mut db = self.conn()?;
        let t = db.transaction()?;
        set(&t, &key, &rec)?;
        fs::rename(staged.path(), &target)?;
        if let Err(e) = t.commit() {
            fs::rename(&target, staged.path())?;
            return Err(e.into());
        }
        Ok(rec)
    }
    pub fn component_action(&self, method: &str, a: &Value) -> Result<Value> {
        match method {
            "component.status" => return self.component_state(),
            "component.stop" => {
                self.installation.cancelled.store(true, SeqCst);
                return Ok(Value::Null);
            }
            _ => {}
        }
        let code = string(a, "code");
        pin(code)?;
        let _step = self.begin_installer(code)?;
        self.check_installer(false)?;
        ensure!(a["consent"] == true, "Conferma prima di procedere");
        if a.get("repair").is_some() {
            if code == "basalt" && method == "component.install" {
                return bundle::repair_basalt(self, a);
            }
            if code == "omnivision" && method == "component.install" {
                return bundle::repair_vision(self, a);
            }
            ensure!(
                method == "component.install" && code == "voice-kit",
                "Operazione non disponibile"
            );
            return bundle::repair_voice(self, string(a, "repair"));
        }
        match method {
            "component.import" => {
                let Some(path) = self
                    .file_dialog()
                    .set_title("Seleziona la cartella dei pacchetti")
                    .pick_folder()
                else {
                    return Ok(Value::Null);
                };
                if matches!(code, "basalt" | "whisper") && a["onlyArchive"] == true {
                    self.import_parts(vec![code], &path)
                } else {
                    self.import_packages(code, &path)
                }
            }
            "component.install" if code == "basalt" => {
                let result = bundle::install(self, bundle::BASALT)?;
                self.managed.record_verification(None);
                Ok(result)
            }
            "component.verify" if code == "basalt" => bundle::verify_basalt(self),
            "component.install" if code == "omnivision" => bundle::install(self, bundle::VISION),
            "component.verify" if code == "omnivision" => bundle::verify(self, bundle::VISION),
            "component.install" if code == "voice-kit" => bundle::install(self, bundle::VOICE),
            "component.verify" if code == "voice-kit" => bundle::verify(self, bundle::VOICE),
            "component.install" => self.install_group(code),
            "component.folder" if code == "basalt" => {
                let path = if bundle::record(self, bundle::BASALT).is_some() {
                    crate::managed::basalt_bin(&self.root)
                } else {
                    self.root.join("Componenti")
                };
                let _pins =
                    crate::storage::relocate::pin_directories(&path).context(IMPORT_BLOCKED)?;
                open_component_folder(&path)
            }
            "component.folder" if matches!(code, "voice-kit" | "whisper" | "omnivision") => {
                let path = self.root.join("Componenti");
                let _pins =
                    crate::storage::relocate::pin_directories(&path).context(IMPORT_BLOCKED)?;
                open_component_folder(&path)
            }
            "component.verify" | "component.remove" | "component.folder" => {
                let path = self.runtime_path(code)?;
                ensure!(path.is_dir(), "Cartella assente");
                let path = directory(&self.component_dir()?, path.file_name().unwrap())?;
                let key = format!("installed:{code}");
                let info = setting(&*self.conn()?, &key);
                if method == "component.folder" {
                    return open_component_folder(&path);
                }
                ensure!(
                    info["hash"].is_string() && inventory(&path)? == info["hash"],
                    "Cartella modificata. Verifica i file prima di intervenire"
                );
                self.check_installer(false)?;
                if method == "component.verify" {
                    return Ok(json!(self.run_component(code, &path)?));
                }
                let trash = tempfile::Builder::new()
                    .prefix("remove-")
                    .tempdir_in(self.component_dir()?)?;
                let retired = trash.path().join("retired");
                fs::rename(&path, &retired)?;
                if let Err(e) = set(&*self.conn()?, &key, &Value::Null) {
                    fs::rename(&retired, &path)?;
                    return Err(e);
                }
                trash.close()?;
                Ok(Value::Null)
            }
            _ => bail!("Operazione non disponibile"),
        }
    }
}

fn open_component_folder(path: &Path) -> Result<Value> {
    let exe = crate::hardware::system_dir()
        .context("Windows non disponibile")?
        .parent()
        .context("Windows non disponibile")?
        .join("explorer.exe");
    Command::new(exe).arg(path).spawn()?;
    Ok(Value::Null)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn component_import_preserves_paused_and_hidden_partials() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let source = tmp.path().join("incoming");
        fs::create_dir(&source)?;
        let app = Service::open(
            tmp.path().join("Data"),
            tmp.path().join("unused"),
            true,
            Box::new(|_| {}),
        )?;
        app.offline.store(true, SeqCst);
        let item = pin("ffmpeg")?;
        let mid = string(item, "id");
        let dest = app.download_path(item)?;
        let partial = dest.with_extension("part");
        let incoming = source.join(string(item, "file"));
        fs::write(&partial, b"saved")?;
        app.transfer_update(item, 5, "paused", "", 0.)?;
        let attempt = || {
            app.import_packages("ffmpeg", &source)
                .unwrap_err()
                .to_string()
        };
        // An absent candidate does not conflict or create a new receipt.
        assert_eq!(attempt(), "Nessun file con il nome previsto");
        fs::write(&incoming, b"source")?;
        assert_eq!(attempt(), IMPORT_PARTIAL);
        assert!(app.conn()?.has_row(
            "SELECT 1 FROM transfers WHERE id=? AND state='paused' AND done=5",
            [mid],
        )?);
        app.transfer_update(item, 5, "error", "interrupted", 0.)?;
        let db = app.conn()?;
        db.execute("DELETE FROM download_history WHERE id=?", [mid])?;
        let before = rows(&db, "SELECT * FROM transfers", [])?;
        drop(db);
        assert_eq!(attempt(), IMPORT_PARTIAL);
        assert_eq!(rows(&*app.conn()?, "SELECT * FROM transfers", [])?, before);
        assert!(!app.conn()?.has_row("SELECT 1 FROM download_history", [])?);
        assert_eq!(fs::read(&partial)?, b"saved");
        assert_eq!(fs::read(&incoming)?, b"source");
        assert!(!dest.exists());
        // After explicit cancellation the normal source checks run again.
        app.dispatch("download.cancel", &json!({"id":mid}))?;
        assert_eq!(attempt(), "Dimensione file errata");
        assert!(!partial.exists() && !dest.exists());
        assert!(!app.conn()?.has_row("SELECT 1 FROM download_history", [])?);
        app.close();
        ensure!(app.wait_for_worker_exit(Duration::from_secs(5)));
        Ok(())
    }

    #[test]
    fn component_import_never_follows_a_dangling_partial_link() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let dest = dir.path().join("package.zip");
        let part = dest.with_extension("part");
        require_no_partial(&dest)?;
        fs::create_dir(&part)?;
        assert!(require_no_partial(&dest).is_err());
        fs::remove_dir(&part)?;
        // Creating symbolic links requires Developer Mode on some hosts.
        if std::os::windows::fs::symlink_file(dir.path().join("missing"), &part).is_ok() {
            assert!(require_no_partial(&dest).is_err());
            assert!(part.symlink_metadata()?.file_type().is_symlink());
        }
        Ok(())
    }

    #[test]
    fn component_status_checks_only_completed_pins_without_changing_history() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let app = Service::open(
            tmp.path().join("Data"),
            tmp.path().join("unused"),
            true,
            Box::new(|_| {}),
        )?;
        app.offline.store(true, SeqCst);
        let item = pin("recall-e5")?;
        let id = string(item, "id");
        let target = app.root.join("Componenti/Pacchetti/recall-e5");
        let status = || app.component_state().map(|s| s["packageIssues"].clone());
        assert_eq!(status()?, json!({}));
        app.transfer_update(item, item["bytes"].as_u64().unwrap(), "done", "", 0.)?;
        let db = app.conn()?;
        db.execute("DELETE FROM download_history WHERE id=?", [id])?;
        let before = rows(&db, "SELECT * FROM transfers", [])?;
        drop(db);
        let issues = status()?;
        assert_eq!(issues[id]["kind"], "missing");
        assert_eq!(issues[id]["updated"], before[0]["updated"]);
        assert!(!target.exists());

        fs::create_dir_all(&target)?;
        let file = target.join(string(item, "file"));
        fs::write(&file, b"fixture")?;
        assert_eq!(status()?[id]["kind"], "blocked");
        let mut tiny = item.clone();
        tiny["bytes"] = json!(7);
        assert_eq!(package_issue(&app.root, &tiny), None);
        assert_eq!(fs::read(&file)?, b"fixture");
        assert_eq!(before, rows(&*app.conn()?, "SELECT * FROM transfers", [])?);
        assert!(!app.conn()?.has_row("SELECT 1 FROM download_history", [])?);

        app.transfer_update(item, 0, "queued", "", 0.)?;
        assert_eq!(status()?, json!({}));
        app.close();
        ensure!(app.wait_for_worker_exit(Duration::from_secs(5)));
        Ok(())
    }

    #[test]
    fn cuda_archive_checks_use_local_digest_names_and_skip_removed_transfers() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let app = Service::open(
            tmp.path().join("Data"),
            tmp.path().join("unused"),
            true,
            Box::new(|_| {}),
        )?;
        app.offline.store(true, SeqCst);
        let pins = crate::devices::cuda_catalog();
        let shared = pin(BASALT_CUDA)?;
        let item = pins
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["id"] == shared["id"])
            .unwrap();
        let other = pins
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["id"] != shared["id"])
            .unwrap();
        app.transfer_update(other, other["bytes"].as_u64().unwrap(), "done", "", 0.)?;
        assert_eq!(app.cuda_issues()?[string(other, "id")]["kind"], "missing");
        let inventory = app.component_state()?;
        assert_eq!(inventory["packageIssues"], json!({}));
        assert_eq!(inventory["cuda"]["packages"], pins);
        assert_eq!(inventory["cuda"]["packageIssues"], app.cuda_issues()?);
        assert_eq!(inventory["cuda"]["cuda"], false);
        assert!(inventory["cuda"].get("items").is_none());
        std::fs::create_dir(app.component_dir()?.join("cuda-b13665"))?;
        // An empty folder occupies the destination but cannot be shown as installed.
        assert_eq!(inventory["cuda"]["cudaIncomplete"], false);
        let empty = app.component_state()?;
        assert_eq!(empty["cuda"]["cuda"], true);
        assert_eq!(empty["cuda"]["cudaIncomplete"], true);
        app.transfer_update(other, 0, "removed", "", 0.)?;
        app.conn()?.execute(
            "DELETE FROM download_history WHERE id=?",
            [string(other, "id")],
        )?;
        let id = string(item, "id");
        let archive = app
            .root
            .join("Componenti/Pacchetti")
            .join(format!("{id}.zip"));
        let bytes = item["bytes"].as_u64().unwrap();
        app.transfer_update(item, bytes, "done", "", 0.)?;
        app.conn()?
            .execute("DELETE FROM download_history WHERE id=?", [id])?;
        assert_eq!(app.cuda_issues()?[id]["kind"], "missing");
        // Basalt reuses the CUDA runtime, but never the inference backend.
        assert_eq!(app.component_state()?["packageIssues"], app.cuda_issues()?);
        assert!(!archive.exists());
        fs::create_dir_all(archive.parent().unwrap())?;
        fs::write(&archive, b"fixture")?;
        assert_eq!(app.cuda_issues()?[id]["kind"], "blocked");
        assert_eq!(fs::read(&archive)?, b"fixture");
        assert!(!app.conn()?.has_row("SELECT 1 FROM download_history", [])?);
        app.transfer_update(item, 0, "removed", "", 0.)?;
        assert_eq!(app.cuda_issues()?, json!({}));
        app.close();
        ensure!(app.wait_for_worker_exit(Duration::from_secs(5)));
        Ok(())
    }

    #[test]
    fn component_catalog_is_pinned_and_closed() -> Result<()> {
        let mut seen = std::collections::HashSet::new();
        for item in catalog() {
            let id = super::super::models::digest_id(string(item, "id"))?;
            assert!(seen.insert(id));
            assert!(valid_part(string(item, "code")) && !string(item, "code").contains('/'));
            assert!(valid_part(string(item, "file")) && !string(item, "file").contains('/'));
            assert!(string(item, "source").starts_with("https://"));
            assert!(item["bytes"].as_u64().unwrap() > 0);
            for dep in group(string(item, "code"))? {
                pin(dep)?;
            }
        }
        assert!(pin("../test").is_err());
        for s in ["..", "COM1.py", "C:", "a\\b", "aux ", ". ", "bad."] {
            assert!(!valid_part(s))
        }
        Ok(())
    }
    #[test]
    #[ignore = "Requires explicit opt-in, an isolated WSL2 instance and its ownership marker"]
    fn dedicated_noca_lifecycle() -> Result<()> {
        let Some(marker) = std::env::var_os("EDEN_NOCA_TEST_MARKER") else {
            eprintln!("Skipped: no dedicated NOCA test instance authorized");
            return Ok(());
        };
        let packages =
            PathBuf::from(std::env::var_os("EDEN_TEST_PACKAGES").context("EDEN_TEST_PACKAGES")?);
        let base = PathBuf::from(
            std::env::var_os("EDEN_NOCA_TEST_PARENT").context("EDEN_NOCA_TEST_PARENT")?,
        );
        let id = fs::read_to_string(marker)?;
        ensure!(
            id.len() == 32
                && id.bytes().all(|c| c.is_ascii_hexdigit())
                && fs::read_to_string(base.join("NOCA/instance.id"))? == id,
            "Unexpected WSL test identity"
        );
        let allow = json!({"consent":true,"imageConsent":true});
        for iteration in 0..2 {
            let d = tempfile::Builder::new()
                .prefix("test-noca-")
                .tempdir_in(&base)?;
            let svc = Service::open(
                d.path().to_path_buf(),
                d.path().join("engine"),
                false,
                Box::new(|_| {}),
            )?;
            let run = || -> Result<()> {
                let info = svc.noca_action("noca.status", &Value::Null)?;
                ensure!(
                    info["registered"] == true && info["session"] == false,
                    "Expected dedicated WSL2 setup"
                );
                if iteration == 0 {
                    ensure!(
                        svc.import_packages("noca", &packages)?
                            .as_array()
                            .unwrap()
                            .len()
                            == group("noca")?.len(),
                        "Missing packages"
                    );
                    svc.noca_action("noca.setup", &allow)?;
                } else {
                    ensure!(
                        info["record"]["agent"].is_number()
                            && info["record"]["gateway"].is_number(),
                        "Component receipt missing"
                    );
                    svc.noca_action("noca.start", &allow)?;
                }
                svc.noca_action("noca.agent", &allow)?;
                ensure!(
                    svc.noca_action("noca.status", &Value::Null)?["session"] == true,
                    "Session unavailable"
                );
                if std::env::var("EDEN_NOCA_TEST_FIXTURES").as_deref() == Ok("1") {
                    let route = json!({"consent":true,"port":49736,"planning":"eden-qa-plan","general":"eden-qa-view"});
                    svc.noca_action("noca.routes", &route)?;
                    svc.noca_action("noca.probe", &allow)?;
                    ensure!(
                        svc.noca_action("noca.models", &route).is_err(),
                        "Expected no model fixture on this port"
                    );
                }
                if iteration == 0 {
                    svc.noca_action("noca.stop", &allow)?;
                    ensure!(
                        svc.noca_action("noca.status", &Value::Null)?["session"] == false,
                        "Expected NOCA to stop"
                    );
                }
                eprintln!("Dedicated NOCA lifecycle {} verified", iteration + 1);
                Ok(())
            };
            let result = run();
            svc.close();
            result?;
        }
        Ok(())
    }
    #[test]
    #[ignore = "Needs local, approved, checksum-pinned packages only"]
    fn verify_local_component_bundles() -> Result<()> {
        let src =
            PathBuf::from(std::env::var_os("EDEN_TEST_PACKAGES").context("EDEN_TEST_PACKAGES")?);
        let d = tempfile::tempdir()?;
        let svc = Service::open(
            d.path().join("Dati"),
            d.path().join("engine"),
            false,
            Box::new(|_| {}),
        )?;
        svc.offline.store(true, SeqCst);
        for code in ["noca", "python", "ffmpeg", "torch-cpu"] {
            let args = json!({"code":code,"consent":true});
            assert!(
                svc.component_action("component.install", &json!({"code":code}))
                    .is_err()
            );
            assert_eq!(
                svc.import_packages(code, &src)?.as_array().unwrap().len(),
                group(code)?.len()
            );
            if code == "noca" {
                continue;
            }
            let a = svc.component_action("component.install", &args)?;
            println!("Component verified: {}", a["result"]);
            assert_eq!(
                a["result"],
                svc.component_action("component.verify", &args)?
            );
            assert!(svc.component_action("component.install", &args).is_err());
            if code == "python" {
                // A previously verified shared dependency is not a successful
                // import of PyTorch from an unrelated empty folder.
                let empty = tempfile::tempdir_in(d.path())?;
                let id = string(pin("python")?, "id");
                svc.conn()?
                    .execute("DELETE FROM download_history WHERE id=?", [id])?;
                // A verified, registered dependency is reused unchanged
                // even if an unrelated leftover .part exists beside it.
                let part = svc.download_path(pin("python")?)?.with_extension("part");
                fs::write(&part, b"leftover")?;
                let error = svc.import_packages("torch-cpu", empty.path()).unwrap_err();
                assert_eq!(error.to_string(), "Nessun file con il nome previsto");
                assert_eq!(fs::read(&part)?, b"leftover");
                fs::remove_file(&part)?;
                assert!(
                    !svc.conn()?
                        .has_row("SELECT 1 FROM download_history WHERE id=?", [id])?
                );
                let extra = svc.runtime_path(code)?.join("changed.txt");
                fs::write(&extra, b"x")?;
                assert!(svc.component_action("component.verify", &args).is_err());
                assert!(svc.component_action("component.remove", &args).is_err());
                fs::remove_file(extra)?;
            }
            svc.component_action("component.remove", &args)?;
        }
        svc.close();
        Ok(())
    }
}
