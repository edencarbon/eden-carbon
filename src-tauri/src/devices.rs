//! Device availability is based on the pinned backend probes, not a graphics card name.
use crate::{Service, hardware, runtime, store, util::*};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::fs;
use std::io::{Read, Write};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::Ordering::SeqCst;
use std::time::{Duration, Instant};

const VULKAN: &str = "3e0bee373c4237a9e7d0dba6493fb8ff15c1051023e91400f877c97b7982f64c";
pub fn cuda_catalog() -> Value {
    parse(include_str!("../cuda.json"))
}
pub fn is_local_backend(s: &str) -> bool {
    matches!(s, "" | "auto" | "CPU")
        || s.strip_prefix("Vulkan")
            .or_else(|| s.strip_prefix("CUDA"))
            .is_some_and(|n| !n.is_empty() && n.len() < 3 && n.bytes().all(|c| c.is_ascii_digit()))
}
fn manifest() -> BTreeMap<String, Value> {
    cuda_catalog()
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|x| x["files"].as_object().unwrap().clone())
        .collect()
}
// A directory can outlive a failed or partial removal. Inventory is read
// often, so inspect only metadata here. A full hash check and device probe
// remain mandatory when the user explicitly selects or checks the backend.
fn has_library_layout(dir: &Path, info: &BTreeMap<String, Value>) -> bool {
    use std::os::windows::fs::MetadataExt;
    let ordinary = |m: &fs::Metadata| m.file_attributes() & 0x400 == 0;
    if info.is_empty()
        || !fs::symlink_metadata(dir).is_ok_and(|m| m.is_dir() && ordinary(&m))
    {
        return false;
    }
    info.iter().all(|(name, spec)| {
        fs::symlink_metadata(dir.join(name)).is_ok_and(|m| {
            m.is_file() && ordinary(&m) && Some(m.len()) == spec[1].as_u64()
        })
    })
}
fn verify_libs(
    dir: &Path,
    info: &BTreeMap<String, Value>,
    running: &dyn Fn() -> bool,
) -> Result<()> {
    for (name, data) in info {
        ensure!(running(), "Verifica interrotta");
        let path = dir.join(name);
        checked_file(&path)?;
        ensure!(
            file_hash_while(&path, running)? == data[0],
            "Modulo alterato. Ripara il componente dalle impostazioni."
        );
    }
    for e in fs::read_dir(dir)? {
        ensure!(running(), "Verifica interrotta");
        let e = e?;
        let name = e.file_name().to_string_lossy().to_string();
        ensure!(
            e.file_type()?.is_file() && info.contains_key(&name),
            "Contenuto non previsto nel modulo GPU"
        );
    }
    ensure!(running(), "Verifica interrotta");
    Ok(())
}
pub struct Backend {
    pub id: String,
    folder: Option<PathBuf>,
}
impl Backend {
    pub fn configure(&self, c: &mut Command) -> Result<()> {
        if let Some(dir) = self.folder.as_ref() {
            let dll = if self.id.starts_with("Vulkan") {
                "ggml-vulkan.dll"
            } else {
                "ggml-cuda.dll"
            };
            // Relative DLL names also work with non-ASCII Windows profiles and the C runtime.
            let system = hardware::system_dir().context("Cartella di sistema non trovata")?;
            c.current_dir(dir)
                .env("GGML_BACKEND_PATH", format!(".\\{dll}"))
                .env("PATH", std::env::join_paths([dir, &system])?);
        }
        Ok(())
    }
    pub fn args(&self, c: &mut Command) {
        if self.id == "CPU" {
            c.args(["--device", "none", "--gpu-layers", "0"]);
        } else {
            c.args([
                "--device",
                &self.id,
                "--gpu-layers",
                "auto",
                "--fit",
                "on",
                "--fit-target",
                "1024",
            ]);
        }
    }
}
pub fn local_command(dir: &Path) -> Command {
    let mut c = Command::new(dir.join("llama-server.exe"));
    c.current_dir(dir)
        .env_clear()
        .creation_flags(0x08000000)
        .stdin(Stdio::null());
    for var in [
        "SystemRoot",
        "WINDIR",
        "TEMP",
        "TMP",
        "NUMBER_OF_PROCESSORS",
        "LOCALAPPDATA",
        "ProgramData",
    ] {
        if let Some(v) = std::env::var_os(var) {
            c.env(var, v);
        }
    }
    c
}
fn probe_backend(dir: &Path, b: &Backend) -> Result<Vec<Value>> {
    let mut cmd = local_command(dir);
    b.configure(&mut cmd)?;
    let mut child = cmd
        .arg("--list-devices")
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let start = Instant::now();
    loop {
        if let Some(status) = child.try_wait()? {
            ensure!(
                status.success(),
                "Il driver non ha inizializzato il componente"
            );
            break;
        }
        if start.elapsed() > Duration::from_secs(12) {
            let _ = child.kill();
            let _ = child.wait();
            bail!("Tempo di rilevamento scaduto")
        }
        std::thread::sleep(Duration::from_millis(45));
    }
    let mut text = String::new();
    child
        .stdout
        .take()
        .unwrap()
        .take(16384)
        .read_to_string(&mut text)?;
    parse_devices(&text, &b.id)
}
fn parse_devices(text: &str, prefix: &str) -> Result<Vec<Value>> {
    let re = regex::Regex::new(r"^\s*((?:CUDA|Vulkan)\d+): (.+) \((\d+) MiB, (\d+) MiB free\)")?;
    let mut detected = Vec::new();
    for line in text.lines() {
        if let Some(c) = re.captures(line) {
            if !c[1].starts_with(prefix) || !is_local_backend(&c[1]) {
                continue;
            }
            let bytes = |x: &str| x.parse::<u64>().unwrap_or_default().saturating_mul(1 << 20);
            detected.push(json!({"id":&c[1],"name":&c[2],"total":bytes(&c[3]),"free":bytes(&c[4]),"kind":prefix}))
        }
    }
    Ok(detected)
}
impl Service {
    pub fn component_dir(&self) -> Result<PathBuf> {
        directory(&self.root, "Componenti")
    }
    pub fn packages(&self) -> Result<PathBuf> {
        directory(&self.root, "Componenti/Pacchetti")
    }
    fn cuda_dir(&self) -> Result<PathBuf> {
        Ok(self.component_dir()?.join("cuda-b13665"))
    }
    // A package receipt and a directory say nothing about driver support.
    // Listing components must never load libraries or invoke a GPU probe.
    pub(crate) fn cuda_inventory(&self) -> Result<Value> {
        let path = self.cuda_dir()?;
        let present = path.is_dir();
        Ok(json!({
            "cuda":present,
            "cudaIncomplete":present && !has_library_layout(&path, &manifest()),
            "packages":cuda_catalog(),
            "packageIssues":self.cuda_issues()?
        }))
    }
    fn device_module(&self, id: &str, running: &dyn Fn() -> bool) -> Result<Backend> {
        ensure!(running(), "Verifica interrotta");
        let folder = if id.starts_with("Vulkan") {
            let path = directory(&self.engine_dir, "vulkan")?;
            verify_libs(
                &path,
                &BTreeMap::from([("ggml-vulkan.dll".into(), json!([VULKAN]))]),
                running,
            )?;
            Some(path)
        } else if id.starts_with("CUDA") {
            let path = self.cuda_dir()?;
            ensure!(path.is_dir(), "Installa prima il modulo CUDA in Componenti");
            let checked = directory(&self.root, "Componenti/cuda-b13665")?;
            verify_libs(&checked, &manifest(), running)?;
            Some(checked)
        } else {
            ensure!(id == "CPU", "Backend non riconosciuto");
            None
        };
        Ok(Backend {
            id: id.into(),
            folder,
        })
    }
    pub fn devices(&self) -> Result<Value> {
        runtime::verify_engine(&self.engine_dir)?;
        let mut list = vec![json!({"id":"CPU","name":"Processore","kind":"CPU"})];
        let mut notes = Vec::new();
        let path = self.cuda_dir()?;
        let present = path.is_dir();
        let incomplete = present && !has_library_layout(&path, &manifest());
        for kind in ["CUDA", "Vulkan"] {
            if kind == "CUDA" && !present {
                continue;
            }
            match self
                .device_module(kind, &|| true)
                .and_then(|b| probe_backend(&self.engine_dir, &b))
            {
                Ok(gpus) if !gpus.is_empty() => list.extend(gpus),
                Ok(_) => notes.push(format!(
                    "{kind} · nessun dispositivo disponibile con questo driver"
                )),
                Err(_) => notes.push(format!(
                    "{kind} · verifica integrità, requisiti e driver in Componenti"
                )),
            }
        }
        Ok(
            json!({"items":list,"issues":notes,"cuda":present,"cudaIncomplete":incomplete,"packages":cuda_catalog(),"adapters":self.machine().adapters}),
        )
    }
    pub fn resolved_backend(&self, v: &Value) -> String {
        let s = string(v, "backend");
        if !s.is_empty() && s != "auto" {
            return s.into();
        }
        let threads = self.threads();
        let key = self.benchmark_key_for(v, threads);
        let winner = self
            .conn()
            .ok()
            .map(|c| setting(&c, &key))
            .unwrap_or_default();
        crate::connectors::device::verified_advice(
            v,
            &winner,
            &json!(self.machine().adapters),
            threads,
            None,
        )
        .unwrap_or_else(|| "CPU".into())
    }
    pub fn backend(&self, v: &Value, running: &dyn Fn() -> bool) -> Result<Backend> {
        let id = self.resolved_backend(v);
        ensure!(is_local_backend(&id), "Scegli un motore disponibile");
        self.device_module(&id, running)
    }
    pub(crate) fn benchmark_key(&self, v: &Value) -> String {
        self.benchmark_key_for(v, self.threads())
    }
    fn benchmark_key_for(&self, v: &Value, threads: usize) -> String {
        let key = json!([
            v["model"],
            v["context"],
            threads,
            self.machine().adapters,
            "b13665-fit1024-v2",
            self.cuda_dir().is_ok_and(|p| p.is_dir())
        ]);
        format!("advice:{}", hash(key.to_string().as_bytes()))
    }
    pub fn advice(&self, v: &Value) -> Result<Value> {
        let k = self.benchmark_key(v);
        Ok(setting(&*self.conn()?, &k))
    }
    pub fn save_advice(&self, v: &Value, advice: &Value) -> Result<()> {
        let k = self.benchmark_key(v);
        set(&*self.conn()?, &k, advice)
    }
    pub fn cuda_install(&self, paths: &[PathBuf]) -> Result<()> {
        let _step = self.begin_installer("cuda")?;
        let _lock = self
            .runtime
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Motore impegnato. Riprova dopo la generazione"))?;
        ensure!(!self.emergency.load(SeqCst), "Arresto globale attivo");
        let manifest = cuda_catalog();
        ensure!(paths.len() == 2, "Seleziona entrambi i pacchetti CUDA");
        let dir = self.component_dir()?;
        space_ok(&dir, 800_000_000)?;
        let staged = tempfile::Builder::new()
            .prefix("staging-")
            .tempdir_in(&dir)?;
        for info in manifest.as_array().unwrap() {
            let zip = paths
                .iter()
                .find(|p| {
                    p.file_name().and_then(|x| x.to_str()) == info["file"].as_str()
                        || p.file_stem().and_then(|x| x.to_str()) == info["id"].as_str()
                })
                .context("Pacchetto con nome mancante. Verifica la versione")?;
            checked_file(zip)?;
            ensure!(
                zip.metadata()?.len() == info["bytes"].as_u64().unwrap()
                    && file_hash(zip)? == info["id"],
                "Pacchetto con hash errato"
            );
            let mut archive = zip::ZipArchive::new(fs::File::open(zip)?)?;
            for (name, meta) in info["files"].as_object().unwrap() {
                ensure!(!self.emergency.load(SeqCst), "Installazione interrotta");
                let reader = archive.by_name(name)?;
                let limit = meta[1].as_u64().unwrap();
                ensure!(reader.size() == limit, "Componente non valido");
                let mut dst = fs::File::create_new(staged.path().join(name))?;
                ensure!(
                    std::io::copy(&mut reader.take(limit + 1), &mut dst)? == limit,
                    "Errore estrazione"
                );
                dst.flush()?;
                dst.sync_all()?;
            }
        }
        verify_libs(staged.path(), &crate::devices::manifest(), &|| true)?;
        runtime::verify_engine(&self.engine_dir)?;
        let candidate = Backend {
            id: "CUDA".into(),
            folder: Some(staged.path().into()),
        };
        ensure!(
            !probe_backend(&self.engine_dir, &candidate)?.is_empty(),
            "CUDA non ha rilevato una GPU compatibile. Controlla il driver."
        );
        let target = self.cuda_dir()?;
        ensure!(!target.exists(), "Modulo già installato");
        ensure!(!self.emergency.load(SeqCst), "Installazione interrotta");
        fs::rename(staged.path(), target)?;
        Ok(())
    }
    pub fn device_action(self: &std::sync::Arc<Self>, method: &str, a: &Value) -> Result<Value> {
        match method {
            "engine.devices" => {
                let p = id(a, "project")?;
                let cfg = {
                    let db = self.conn()?;
                    ensure_project(&db, p)?;
                    store::options(&db, p)
                };
                let mut data = self.devices()?;
                data["packageIssues"] = self.cuda_issues()?;
                data["advice"] = self.advice(&cfg)?;
                data["prompt"] = json!(crate::benchmark::PROMPT);
                data["effective"] = json!(self.resolved_backend(&cfg));
                if a["forSelection"] == true {
                    self.prepare_device_choice(p, &cfg, &mut data)?;
                }
                Ok(data)
            }
            "cuda.import" | "cuda.install" => {
                ensure!(
                    a["consent"] == true,
                    "Controlla licenze e dimensioni prima di confermare"
                );
                let paths = if method == "cuda.import" {
                    let Some(p) = self
                        .file_dialog()
                        .set_title("Seleziona i due ZIP CUDA di llama.cpp")
                        .add_filter("Pacchetti CUDA", &["zip"])
                        .pick_files()
                    else {
                        return Ok(Value::Bool(false));
                    };
                    p
                } else {
                    let dir = self.packages()?;
                    cuda_catalog()
                        .as_array()
                        .unwrap()
                        .iter()
                        .map(|i| dir.join(format!("{}.zip", string(i, "id"))))
                        .collect()
                };
                self.cuda_install(&paths)?;
                Ok(Value::Bool(true))
            }
            "cuda.remove" => {
                ensure!(
                    a["consent"] == true,
                    "Conferma la rimozione del modulo CUDA"
                );
                let _lane = self
                    .runtime
                    .lane
                    .try_lock()
                    .map_err(|_| anyhow::anyhow!("Motore occupato"))?;
                ensure!(
                    !string(&self.runtime.status(), "backend").starts_with("CUDA"),
                    "Libera prima la memoria del motore"
                );
                let d = self.cuda_dir()?;
                ensure!(d.is_dir(), "Modulo assente");
                let d = directory(&self.root, "Componenti/cuda-b13665")?;
                for name in manifest().keys() {
                    let path = d.join(name);
                    if path.is_file() {
                        checked_file(&path)?;
                        fs::remove_file(path)?;
                    }
                }
                fs::remove_dir(&d)?;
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
    fn library_inventory_needs_every_expected_file_and_length() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let files = BTreeMap::from([
            ("one.dll".into(), json!(["", 1])),
            ("two.dll".into(), json!(["", 2])),
        ]);
        assert!(!has_library_layout(dir.path(), &files));
        fs::write(dir.path().join("one.dll"), b"x")?;
        assert!(!has_library_layout(dir.path(), &files));
        fs::write(dir.path().join("two.dll"), b"x")?;
        assert!(!has_library_layout(dir.path(), &files));
        fs::write(dir.path().join("two.dll"), b"xy")?;
        assert!(has_library_layout(dir.path(), &files));
        // Correct sizes alone do not authorize a runtime library.
        assert!(verify_libs(dir.path(), &files, &|| true).is_err());
        Ok(())
    }

    #[test]
    fn gpu_hash_cancellation_rechecks_contents_and_rejects_unlisted_entries() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let file = dir.path().join("synthetic.dll");
        let bytes = b"fixture only";
        let files = BTreeMap::from([("synthetic.dll".into(), json!([hash(bytes)]))]);
        fs::write(&file, bytes)?;
        verify_libs(dir.path(), &files, &|| true)?;
        fs::write(&file, b"changed")?;
        let polls = std::cell::Cell::new(0);
        let cancelled = verify_libs(dir.path(), &files, &|| {
            polls.set(polls.get() + 1);
            polls.get() < 3
        });
        assert_eq!(cancelled.unwrap_err().to_string(), "Verifica interrotta");
        assert!(
            verify_libs(dir.path(), &files, &|| true)
                .unwrap_err()
                .to_string()
                .starts_with("Modulo alterato")
        );
        fs::write(&file, bytes)?;
        fs::write(dir.path().join("unexpected.txt"), b"extra")?;
        assert_eq!(
            verify_libs(dir.path(), &files, &|| true)
                .unwrap_err()
                .to_string(),
            "Contenuto non previsto nel modulo GPU"
        );
        Ok(())
    }

    #[test]
    fn parsed_devices() {
        let input = "Available devices:\n Vulkan0: GPU (vendor) (1024 MiB, 400 MiB free)\n CUDA1: Test adapter (3234 MiB, 42 MiB free)";
        let found = parse_devices(input, "Vulkan").unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0]["free"], 400 * (1 << 20));
        assert!(!is_local_backend("cuda0"));
        assert!(!is_local_backend("Vulkan0 --flag"));
    }
}
