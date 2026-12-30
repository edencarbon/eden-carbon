//! Runtime files live outside the Windows installer and outside the model
//! catalog. Model metadata and local JSON must never choose what to execute.
use super::hybrid;
use crate::{Service, media::locked_local_input, util::*};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::Read,
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
};

pub(super) const BASALT: &str = "Basalt-0.12.0";
pub(crate) const VISION: &str = "OmniVision-2";
const LEGACY_VISION: &str = "bf698f7240809c4a7c7ccf9e0d7d6b356e9eeea57064f68cc704b3a71d37584c";
pub(super) const PYTHON: &str = ".venv/Scripts/python.exe";
pub(super) const EXE: &str = "bin/basalt.exe";
const INVALID: &str = "Componenti del motore mancanti o modificati";
const REPARSE: u32 = 0x400;
type Inventory = BTreeMap<String, (u64, String)>;

pub(super) fn family_hash(family: &str) -> Result<&'static str> {
    match family {
        BASALT => Ok("8eb689f5b0bdc45af0c99b119975a5ec603e885ee424fb4e0f15692ab1ca94ee"),
        VISION => Ok("b237e0b430e71f785624889eaa90daa6bec6b370a88b8d52cecf6951a427d60c"),
        _ => anyhow::bail!("Runtime non riconosciuto"),
    }
}

fn existing_dir(path: &Path) -> Result<()> {
    let dir = fs::symlink_metadata(path)?;
    ensure!(
        dir.is_dir() && dir.file_attributes() & REPARSE == 0,
        INVALID
    );
    Ok(())
}

pub(super) fn present(root: &Path) -> bool {
    let base = root.join("Componenti");
    let runtime = base.join(BASALT);
    existing_dir(&base).is_ok()
        && existing_dir(&runtime).is_ok()
        && checked_file(&base.join(format!("{BASALT}.manifest.json"))).is_ok()
        && checked_file(&runtime.join(PYTHON)).is_ok()
        && checked_file(&runtime.join(EXE)).is_ok()
}

// A previous, explicitly pinned detector can be verified in place. New
// installations always use the current manifest. Never accept a path or a
// digest from the webview or a package receipt.
fn manifest(base: &Path, family: &str) -> Result<(&'static str, Vec<u8>)> {
    let pin = family_hash(family)?;
    existing_dir(base)?;
    existing_dir(&base.join(family))?;
    let mut bytes = Vec::new();
    locked_local_input(&base.join(format!("{family}.manifest.json")))?
        .take(512 * 1024 + 1)
        .read_to_end(&mut bytes)?;
    ensure!(bytes.len() <= 512 * 1024, INVALID);
    let actual = hash(&bytes);
    if family == VISION && actual == LEGACY_VISION {
        return Ok((LEGACY_VISION, bytes));
    }
    ensure!(actual == pin, INVALID);
    Ok((pin, bytes))
}

pub(crate) fn installed_pin(root: &Path, family: &str) -> Result<&'static str> {
    manifest(&root.join("Componenti"), family).map(|(pin, _)| pin)
}

fn inventory(base: &Path, family: &str) -> Result<Inventory> {
    let (_, bytes) = manifest(base, family)?;
    Ok(serde_json::from_slice(&bytes)?)
}

fn digest(
    file: &File,
    bytes: u64,
    id: &str,
    keep: &dyn Fn() -> bool,
    buf: &mut [u8],
    progress: &dyn Fn(u64),
) -> Result<()> {
    let mut reader = file;
    ensure!(file.metadata()?.len() == bytes, INVALID);
    ensure!(!buf.is_empty(), INVALID);
    let mut digest = Sha256::new();
    let mut total = 0;
    let mut reported = 0;
    while total < bytes {
        ensure!(keep(), "Verifica interrotta");
        let size = buf.len().min((bytes - total) as usize);
        reader.read_exact(&mut buf[..size])?;
        digest.update(&buf[..size]);
        total += size as u64;
        if total == bytes || total - reported >= 32 * 1024 * 1024 {
            progress(total);
            reported = total;
        }
    }
    ensure!(
        reader.read(&mut buf[..1])? == 0 && format!("{:x}", digest.finalize()) == id,
        INVALID
    );
    Ok(())
}

fn visit(
    dir: &Path,
    prefix: &str,
    files: &mut Inventory,
    keep: &dyn Fn() -> bool,
    locks: &mut Vec<File>,
    buf: &mut [u8],
) -> Result<()> {
    ensure!(prefix.len() <= 250, INVALID);
    existing_dir(dir)?;
    for item in fs::read_dir(dir)? {
        ensure!(keep(), "Verifica interrotta");
        let item = item?;
        let name = format!("{prefix}{}", item.file_name().to_str().context(INVALID)?);
        let path = item.path();
        let meta = fs::symlink_metadata(&path)?;
        ensure!(meta.file_attributes() & REPARSE == 0, INVALID);
        if meta.is_dir() {
            visit(&path, &format!("{name}/"), files, keep, locks, buf)?;
        } else {
            let (bytes, id) = files.remove(&name).context(INVALID)?;
            let handle = locked_local_input(&path)?;
            digest(&handle, bytes, &id, keep, buf, &|_| {})?;
            locks.push(handle);
        }
    }
    Ok(())
}

pub(super) fn verified(
    root: &Path,
    family: &str,
    required: &[&str],
    keep: &dyn Fn() -> bool,
) -> Result<Vec<File>> {
    let base = root.join("Componenti");
    let mut list = inventory(&base, family)?;
    ensure!(
        !required.is_empty() && required.iter().all(|rel| list.contains_key(*rel)),
        INVALID
    );
    let mut locks = Vec::with_capacity(list.len());
    // Both bundles contain over a thousand entries, mostly small files.
    // Reuse a single bounded buffer throughout this verification.
    let mut buf = vec![0; 1024 * 1024];
    visit(
        &base.join(family),
        "",
        &mut list,
        keep,
        &mut locks,
        &mut buf,
    )?;
    ensure!(list.is_empty(), INVALID);
    Ok(locks)
}

#[cfg(test)]
pub(crate) fn verified_tool(root: &Path, family: &str, relative: &str) -> Result<PathBuf> {
    let _locks = verified(root, family, &[relative], &|| true)?;
    Ok(root.join("Componenti").join(family).join(relative))
}

#[derive(Clone)]
pub(super) struct Candidate {
    pub id: String,
    pub name: String,
    pub bytes: u64,
    pub path: PathBuf,
    pub hybrid: bool,
}

impl Candidate {
    pub fn from_item(root: &Path, item: &Value) -> Result<Self> {
        crate::hub::validate_item(item)?;
        let name = string(item, "file");
        ensure!(
            item["external"] == true
                && item["container"] == "Basalt"
                && name.to_ascii_lowercase().ends_with(".basalt"),
            "Seleziona un modello Basalt"
        );
        let fingerprint =
            hash(format!("{}@{}", string(item, "repo"), string(item, "revision")).as_bytes());
        let dir = root.join("Modelli/Pacchetti").join(&fingerprint[..20]);
        let path = dir.join(name);
        let size = item["bytes"].as_u64().context(INVALID)?;
        let mut input = locked_local_input(&path)?;
        ensure!(input.metadata()?.len() == size, INVALID);
        let label = path.file_stem().and_then(|v| v.to_str()).context(INVALID)?;
        let label = cut(label, 110);
        ensure!(
            !label.starts_with('-')
                && !label.is_empty()
                && label
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c)),
            "Nome modello non supportato"
        );
        Ok(Self {
            id: string(item, "id").into(),
            name: label,
            bytes: size,
            hybrid: hybrid::nano(&mut input, size),
            path,
        })
    }
    pub fn lock(&self, keep: &dyn Fn() -> bool, progress: &dyn Fn(u64)) -> Result<File> {
        let mut file = locked_local_input(&self.path)?;
        digest(
            &file,
            self.bytes,
            &self.id,
            keep,
            &mut vec![0; 1024 * 1024],
            progress,
        )?;
        ensure!(hybrid::nano(&mut file, self.bytes) == self.hybrid, INVALID);
        Ok(file)
    }
    pub fn required(&self, settings: &super::Plan) -> u64 {
        if self.hybrid {
            hybrid::required(settings.context)
        } else {
            settings.estimate(self.bytes)
        }
    }
    pub fn spec(&self) -> u64 {
        if self.hybrid { 4 } else { 16 }
    }
    pub fn checkpoint_mib(&self) -> u64 {
        // A Nano state checkpoint needs ~201 MiB. Keep space for the
        // system prefix, the two latest turns and one in-progress save.
        if self.hybrid {
            hybrid::CHECKPOINT_MIB
        } else {
            512
        }
    }
    pub fn view(&self, settings: &super::Plan) -> Value {
        let mut value = json!({"id":self.id,"name":self.name,"bytes":self.bytes,
             "requiredMiB":self.required(settings),"reserveMiB":super::RESERVE});
        if self.hybrid {
            value["hybrid"] = json!(true);
            value["spec"] = json!(self.spec());
            value["contextLimit"] = json!(hybrid::CONTEXT);
            value["modelContext"] = json!(hybrid::MODEL_CONTEXT);
            value["contextMiB"] = json!(super::CONTEXTS.map(hybrid::required));
            value["parallelLimit"] = json!(hybrid::PARALLEL);
            value["hostRequiredMiB"] = json!(hybrid::HOST_START_MIB);
        }
        value
    }
}

pub(super) fn catalog(service: &Service) -> Result<Vec<Candidate>> {
    let records = rows(
        &*service.conn()?,
        "SELECT id,meta meta_json,size FROM transfers WHERE state='done' AND done=size ORDER BY updated DESC",
        [],
    )?;
    let mut items = Vec::new();
    for row in records {
        let item = &row["meta"];
        if item["id"] != row["id"] || item["bytes"] != row["size"] || item["container"] != "Basalt"
        {
            continue;
        }
        if let Ok(candidate) = Candidate::from_item(&service.root, item) {
            items.push(candidate)
        }
    }
    Ok(items)
}
