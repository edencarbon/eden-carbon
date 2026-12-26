//! Windows optional components. Only catalogued bytes can become an executable runtime.
//! Model repositories, the command line and the webview cannot provide an installation recipe.
use super::{Service, util::*};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{Read, Write},
    os::windows::{fs::MetadataExt, process::CommandExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        Mutex, MutexGuard, OnceLock,
        atomic::{AtomicBool, Ordering::SeqCst},
    },
    time::{Duration, Instant},
};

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
    catalog()
        .iter()
        .find(|e| e["code"] == code)
        .context("Pacchetto non disponibile")
}
const RUNTIMES: [&str; 4] = ["python", "torch-cpu", "torch-cu130", "ffmpeg"];
pub fn group(code: &str) -> Result<Vec<&str>> {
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
    fn component_state(&self) -> Result<Value> {
        let mut installed = json!({});
        for code in RUNTIMES {
            let rec = setting(&*self.conn()?, &format!("installed:{code}"));
            if rec["hash"].is_string() && self.runtime_path(code)?.is_dir() {
                installed[code] = rec
            }
        }
        let mut groups = json!({});
        for code in catalog() {
            let name = string(code, "code");
            groups[name] = json!(group(name)?)
        }
        Ok(
            json!({"items":catalog(),"groups":groups,"installed":installed,"stage":self.installation.stage.lock().unwrap().clone()}),
        )
    }
    pub fn verified_package(&self, code: &str) -> Result<File> {
        use std::os::windows::fs::OpenOptionsExt;
        let item = pin(code)?;
        let path = self.download_path(item)?;
        checked_file(&path)
            .with_context(|| format!("{} · scarica prima il pacchetto", string(item, "name")))?;
        // Hold a read-only sharing lock through verification and use.
        let f = File::options().read(true).share_mode(1).open(&path)?;
        ensure!(
            f.metadata()?.len() == item["bytes"].as_u64().unwrap()
                && file_hash(&path)? == item["id"],
            "Pacchetto modificato o danneggiato"
        );
        Ok(f)
    }
    pub(crate) fn import_packages(&self, code: &str, src: &Path) -> Result<Value> {
        let codes = group(code)?;
        let mut loaded = Vec::new();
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
            if !dest.try_exists()? {
                if !path.try_exists()? {
                    continue;
                }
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
                tmp.persist_noclobber(&dest)
                    .context("Importazione non riuscita")?;
            } else {
                self.verified_package(part)?;
            }
            self.transfer_update(
                item,
                item["bytes"].as_u64().unwrap(),
                "done",
                "Copia verificata",
                0.,
            )?;
            loaded.push(part);
        }
        ensure!(!loaded.is_empty(), "Nessun file con il nome previsto");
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
            allowance = unpack(self, &dir, self.verified_package(part)?, part, allowance)?;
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
        match method {
            "component.import" => {
                let Some(path) = self
                    .file_dialog()
                    .set_title("Seleziona la cartella dei pacchetti")
                    .pick_folder()
                else {
                    return Ok(Value::Null);
                };
                self.import_packages(code, &path)
            }
            "component.install" => self.install_group(code),
            "component.verify" | "component.remove" | "component.folder" => {
                let path = self.runtime_path(code)?;
                ensure!(path.is_dir(), "Cartella assente");
                let path = directory(&self.component_dir()?, path.file_name().unwrap())?;
                let key = format!("installed:{code}");
                let info = setting(&*self.conn()?, &key);
                if method == "component.folder" {
                    let exe = crate::hardware::system_dir()
                        .context("Windows non disponibile")?
                        .parent()
                        .unwrap()
                        .join("explorer.exe");
                    Command::new(exe).arg(&path).spawn()?;
                    return Ok(Value::Null);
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

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn component_catalog_is_pinned_and_closed() -> Result<()> {
        let mut seen = std::collections::HashSet::new();
        for item in catalog() {
            let id = super::super::models::digest_id(string(item, "id"))?;
            assert!(seen.insert(id));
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
