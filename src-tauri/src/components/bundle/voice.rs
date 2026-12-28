//! CarbonVoice ships as an isolated CPU runtime. The ONNX graph, tokenizer,
//! voice embeddings and Whisper packages remain independently removable.
//! Only the compiled component catalog and bundled script select files.
use super::*;
use crate::{
    components::{VOICE_ASSETS, package_issue, pin},
    util::string,
};

pub(in crate::components) mod repair;
#[cfg(test)]
mod tests;

// SHA-256 of the fixed Python runtime manifest, including speak.py and the
// seven approved archives. Never trust a receipt or a locally generated pin.
pub(super) const VOICE_MANIFEST_SHA256: &str =
    "99485b660cae6e32ecaa2e541123df5f1874613d3fb597bdaf5a23eb12aee41c";
const REQUIRED: [&str; 9] = [
    "python.exe",
    "python313.dll",
    "python313.zip",
    "python313._pth",
    "speak.py",
    "site-packages/numpy/__init__.py",
    "site-packages/onnxruntime/__init__.py",
    "site-packages/espeakng_loader/espeak-ng.dll",
    "site-packages/espeakng_loader/espeak-ng-data/phondata",
];
const INTERRUPTED: &str = "Verifica interrotta";
const BLOCK: usize = 1024 * 1024;

fn location(root: &Path) -> PathBuf {
    root.join("Componenti").join(VOICE.family)
}

// Status checks never recreate an absent component or hash a model.
// Assets are deliberately not part of this flag: a missing voice is a repair,
// not a reason to redownload all the archives or overwrite a runtime.
pub(super) fn present(root: &Path) -> bool {
    repair::present(root)
}

fn verified_file(
    path: &Path,
    size: u64,
    expected: &str,
    keep: &dyn Fn() -> bool,
    buffer: &mut [u8],
) -> Result<File> {
    ensure!(keep(), INTERRUPTED);
    ensure!(!buffer.is_empty(), INVALID);
    let meta = path.symlink_metadata()?;
    ensure!(
        meta.is_file()
            && meta.len() == size
            && meta.file_attributes() & (0x400 | 0x1000 | 0x40000 | 0x400000) == 0,
        INVALID
    );
    let mut file = locked_local_input(path)?;
    single_file(&file)?;
    ensure!(file.metadata()?.len() == size, INVALID);
    let mut digest = Sha256::new();
    let mut left = size;
    while left != 0 {
        ensure!(keep(), INTERRUPTED);
        let n = left.min(buffer.len() as u64) as usize;
        file.read_exact(&mut buffer[..n])?;
        digest.update(&buffer[..n]);
        left -= n as u64;
    }
    ensure!(keep(), INTERRUPTED);
    ensure!(
        file.read(&mut buffer[..1])? == 0 && format!("{:x}", digest.finalize()) == expected,
        INVALID
    );
    Ok(file)
}

// A caller may use this vector of open handles only with the returned root.
// Lock parents, subdirectories, manifest and every file until the child exits.
// Unknown entries, directory aliases, hard links and empty extra folders fail.
fn checked_tree(
    root: &Path,
    expected: &str,
    keep: &dyn Fn() -> bool,
) -> Result<(PathBuf, Vec<File>)> {
    audit_tree(root, expected, keep, None)
}

// Only the explicit, offline repair may supply one missing file in memory.
// Normal verification and every launch still require the complete disk tree.
fn audit_tree(
    root: &Path,
    expected: &str,
    keep: &dyn Fn() -> bool,
    replacement: Option<(&str, &[u8])>,
) -> Result<(PathBuf, Vec<File>)> {
    ensure!(keep(), INTERRUPTED);
    let dir = location(root);
    let mut locks = pin_directories(&dir)?;
    let (manifest, data) = read_manifest(&root.join("Componenti").join(VOICE.manifest), expected)?;
    locks.push(manifest);
    let mut files: Inventory = serde_json::from_slice(&data)?;
    ensure!(REQUIRED.iter().all(|rel| files.contains_key(*rel)), INVALID);
    let script = SPEAK.replace('\r', "");
    ensure!(
        files["python313._pth"] == (VOICE.pth.len() as u64, hash(VOICE.pth))
            && files["speak.py"] == (script.len() as u64, hash(script.as_bytes())),
        INVALID
    );
    let mut buffer = vec![0; BLOCK];
    let mut pending = vec![(dir.clone(), String::new())];
    while let Some((folder, prefix)) = pending.pop() {
        ensure!(keep(), INTERRUPTED);
        for entry in fs::read_dir(folder)? {
            ensure!(keep(), INTERRUPTED);
            let entry = entry?;
            let relative = format!("{prefix}{}", entry.file_name().to_str().context(INVALID)?);
            ensure!(safe_name(&relative), INVALID);
            let path = entry.path();
            let kind = entry.file_type()?;
            if kind.is_dir() {
                let child = format!("{relative}/");
                ensure!(
                    files
                        .range(child.clone()..)
                        .next()
                        .is_some_and(|(k, _)| k.starts_with(&child)),
                    INVALID
                );
                locks.push(pin_directory(&path)?);
                pending.push((path, child));
            } else {
                ensure!(kind.is_file(), INVALID);
                let (size, digest) = files.remove(&relative).context(INVALID)?;
                locks.push(verified_file(&path, size, &digest, keep, &mut buffer)?);
            }
        }
    }
    if let Some((name, bytes)) = replacement {
        ensure!(
            files.remove(name) == Some((bytes.len() as u64, hash(bytes))),
            INVALID
        );
    }
    ensure!(files.is_empty(), INVALID);
    ensure!(keep(), INTERRUPTED);
    Ok((dir, locks))
}

pub(super) fn runtime(root: &Path, keep: &dyn Fn() -> bool) -> Result<(PathBuf, Vec<File>)> {
    checked_tree(root, VOICE_MANIFEST_SHA256, keep)
}

fn asset(
    root: &Path,
    code: &str,
    keep: &dyn Fn() -> bool,
    buffer: &mut [u8],
) -> Result<(PathBuf, Vec<File>)> {
    ensure!(keep(), INTERRUPTED);
    // Tiny is an independent speech package. Reuse cancellable verification
    // and path locks without making it part of the full voice kit.
    ensure!(
        code == "whisper-tiny" || VOICE_ASSETS.contains(&code),
        INVALID
    );
    let item = pin(code)?;
    let file = string(item, "file");
    ensure!(
        item["component"] == "package" && !file.contains('/') && safe_name(file),
        INVALID
    );
    let folder = root.join("Componenti").join("Pacchetti").join(code);
    let path = folder.join(file);
    let mut locks = pin_directories(&folder)?;
    let size = item["bytes"].as_u64().context(INVALID)?;
    locks.push(verified_file(
        &path,
        size,
        string(item, "id"),
        keep,
        buffer,
    )?);
    Ok((path, locks))
}

pub(super) fn requirements(s: &Service) -> Result<Vec<File>> {
    // Report an absent voice immediately, before reading two large models.
    for code in VOICE_ASSETS {
        s.check_installer(false)?;
        let item = pin(code)?;
        match package_issue(&s.root, item) {
            None => (),
            Some("missing") => {
                anyhow::bail!("{} · scarica prima il pacchetto", string(item, "name"))
            }
            _ => anyhow::bail!("Pacchetto modificato o danneggiato"),
        }
    }
    let mut held = Vec::new();
    let mut buffer = vec![0; BLOCK];
    for code in VOICE_ASSETS {
        s.check_installer(false)?;
        s.install_stage(code);
        let result = asset(
            &s.root,
            code,
            &|| s.check_installer(false).is_ok(),
            &mut buffer,
        );
        s.check_installer(false)?;
        let (_, locks) = result.context("Pacchetto modificato o danneggiato")?;
        held.extend(locks);
    }
    Ok(held)
}

impl Service {
    /// Retain the handles until the CPU worker and its subprocesses have exited.
    pub(crate) fn verified_voice_runtime(
        &self,
        keep: &dyn Fn() -> bool,
    ) -> Result<(PathBuf, Vec<File>)> {
        let result = runtime(&self.root, keep);
        ensure!(keep(), INTERRUPTED);
        result.context(INVALID)
    }

    /// Check only a selected model, tokenizer, voice or Whisper package.
    /// No receipt, webview argument or session can choose an executable path.
    pub(crate) fn verified_voice_asset(
        &self,
        code: &str,
        keep: &dyn Fn() -> bool,
    ) -> Result<(PathBuf, Vec<File>)> {
        let result = asset(&self.root, code, keep, &mut vec![0; BLOCK]);
        ensure!(keep(), INTERRUPTED);
        result.context(INVALID)
    }
}
