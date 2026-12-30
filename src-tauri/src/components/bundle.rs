//! Assemble the pinned Windows runtime without running its code. The same
//! manifest accepted by managed startup must validate the entire staged tree.
use crate::{
    Service, managed,
    media::locked_local_input,
    storage::relocate::{pin_directories, pin_directory},
    util::{hash, space_ok},
};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fmt::Write as _,
    fs::{self, File},
    io::{ErrorKind, Read, Write},
    os::windows::{
        ffi::OsStrExt,
        fs::{MetadataExt, OpenOptionsExt},
        io::AsRawHandle,
    },
    path::{Path, PathBuf},
};
use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, FILE_FLAG_OPEN_REPARSE_POINT, GetFileInformationByHandle,
    MOVEFILE_WRITE_THROUGH, MoveFileExW,
};
use zip::ZipArchive;

mod basalt;
mod repair;
#[cfg(test)]
mod tests;
mod vision;
mod voice;
pub(super) use basalt::{basalt_status, repair_basalt, verify_basalt};
pub(super) use vision::{repair_vision, vision_status};
pub(super) use voice::repair::{repair_voice, voice_status};

// Recipes are compiled in, never selected by a path or a download field.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) struct Recipe {
    code: &'static str,
    family: &'static str,
    manifest: &'static str,
    python: &'static str,
    pth: &'static [u8],
    parts: usize,
    success: &'static str,
}

pub(super) const BASALT: Recipe = Recipe {
    code: "basalt",
    family: "Basalt-0.12.0",
    manifest: "Basalt-0.12.0.manifest.json",
    python: ".venv/Scripts/",
    pth: b"python313.zip\r\n.\r\nsite-packages\r\n..\\..\\\r\n",
    parts: super::BASALT_GROUP.len(),
    success: "Basalt 0.12.0 verificato. Nessun programma avviato.",
};
pub(super) const VISION: Recipe = Recipe {
    code: "omnivision",
    family: "OmniVision-2",
    manifest: "OmniVision-2.manifest.json",
    python: "",
    pth: b"python313.zip\r\n.\r\nsite-packages\r\n",
    parts: super::VISION_GROUP.len(),
    success: "OmniVision-2 verificato. Nessun modello avviato.",
};
pub(super) const VOICE: Recipe = Recipe {
    code: "voice-kit",
    family: "CarbonVoice-1",
    manifest: "CarbonVoice-1.manifest.json",
    python: "",
    pth: VISION.pth,
    parts: super::VOICE_ARCHIVES.len(),
    success: "CarbonVoice-1 verificato. Nessun modello avviato.",
};
const HELPER: &str = include_str!("../../scripts/omnivision.py");
const SPEAK: &str = include_str!("../../scripts/speak.py");
const PREFIX: &str = "basalt-v0.12.0-windows-x64/";
const INVALID: &str =
    "I file del componente non corrispondono alla versione prevista. Controlla i pacchetti.";
const OCCUPIED: &str = "Destinazione occupata o non sicura. Controlla la cartella Componenti.";
const MAX_MANIFEST: u64 = 512 * 1024;
const MAX_ARCHIVE: u64 = 1_500_000_000;
type Inventory = BTreeMap<String, (u64, String)>;

// All approved layouts use sorted, single-line JSON, spaces
// after separators and ASCII escapes. The pin also covers this encoding.
fn manifest(files: &Inventory) -> Result<Vec<u8>> {
    let mut text = String::from("{");
    for (i, (file, (len, digest))) in files.iter().enumerate() {
        if i > 0 {
            text.push_str(", ");
        }
        write!(
            &mut text,
            "{}: [{}, {}]",
            serde_json::to_string(file)?,
            len,
            serde_json::to_string(digest)?
        )?;
    }
    text.push('}');
    let mut output = String::with_capacity(text.len());
    for unit in text.encode_utf16() {
        match unit {
            0..=126 => output.push(unit as u8 as char),
            other => write!(output, "\\u{other:04x}")?,
        }
    }
    ensure!(output.len() as u64 <= MAX_MANIFEST, INVALID);
    Ok(output.into_bytes())
}

fn single_file(file: &File) -> Result<()> {
    let meta = file.metadata()?;
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the borrowed file owns the handle and info is writable.
    let ok = unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) };
    ensure!(
        ok != 0
            && info.nNumberOfLinks == 1
            && meta.is_file()
            && meta.file_attributes() & (0x400 | 0x1000 | 0x40000 | 0x400000) == 0,
        INVALID
    );
    Ok(())
}

fn create_file(path: &Path) -> Result<File> {
    let file = File::options()
        .read(true)
        .write(true)
        .create_new(true)
        .share_mode(0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    single_file(&file)?;
    Ok(file)
}

fn safe_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 512
        && name.split('/').count() <= 64
        && name.split('/').all(|part| {
            let stem = part
                .split('.')
                .next()
                .unwrap_or("")
                .trim_end()
                .to_ascii_uppercase();
            let device = stem
                .strip_prefix("COM")
                .or_else(|| stem.strip_prefix("LPT"));
            super::valid_part(part) && !matches!(device, Some("¹" | "²" | "³"))
        })
}

// Create only new directories and files. Retain every directory handle until
// the tree has passed verification, preventing a mid-extraction junction swap.
struct Assembly {
    spec: Recipe,
    root: PathBuf,
    folders: BTreeMap<PathBuf, File>,
    files: Inventory,
    buffer: Vec<u8>,
}

impl Assembly {
    fn new(root: PathBuf, spec: Recipe) -> Result<Self> {
        fs::create_dir(&root)?;
        let folders = BTreeMap::from([(root.clone(), pin_directory(&root)?)]);
        Ok(Self {
            spec,
            root,
            folders,
            files: BTreeMap::new(),
            buffer: vec![0; 512 * 1024],
        })
    }

    fn write(
        &mut self,
        name: &str,
        input: impl Read,
        size: u64,
        check: &dyn Fn() -> Result<()>,
    ) -> Result<()> {
        ensure!(safe_name(name) && size < MAX_ARCHIVE, INVALID);
        ensure!(!self.files.contains_key(name), INVALID);
        let mut path = self.root.clone();
        let mut parts = name.split('/').peekable();
        while let Some(part) = parts.next() {
            path.push(part);
            if parts.peek().is_some() && !self.folders.contains_key(&path) {
                fs::create_dir(&path)?;
                self.folders.insert(path.clone(), pin_directory(&path)?);
            }
        }
        let mut output = create_file(&path)?;
        let mut source = input.take(size + 1);
        let mut digest = Sha256::new();
        let mut total = 0;
        loop {
            check()?;
            let n = source.read(&mut self.buffer)?;
            if n == 0 {
                break;
            }
            total += n as u64;
            ensure!(total <= size, INVALID);
            output.write_all(&self.buffer[..n])?;
            digest.update(&self.buffer[..n]);
        }
        ensure!(total == size && output.metadata()?.len() == size, INVALID);
        self.files
            .insert(name.to_owned(), (size, format!("{:x}", digest.finalize())));
        Ok(())
    }

    fn spread(
        &mut self,
        code: &str,
        mut zip: ZipArchive<File>,
        check: &dyn Fn() -> Result<()>,
    ) -> Result<()> {
        ensure!(
            self.spec != VOICE || super::VOICE_ARCHIVES.contains(&code),
            INVALID
        );
        let runtime = self.spec.python;
        let cuda = (code == "basalt-cuda").then(crate::devices::cuda_catalog);
        let only = cuda.as_ref().map(|cat| &cat[0]["files"]);
        for i in 0..zip.len() {
            check()?;
            let entry = zip.by_index(i)?;
            ensure!(
                entry.enclosed_name().is_some() && !entry.is_symlink() && !entry.encrypted(),
                INVALID
            );
            if entry.is_dir() {
                continue;
            }
            let name = entry.name();
            ensure!(safe_name(name), INVALID);
            let size = entry.size();
            let relative = match code {
                "basalt" => name.strip_prefix(PREFIX).context(INVALID)?.to_owned(),
                "basalt-ffmpeg" => match name.strip_prefix("ffmpeg-9.1-full_build-shared/") {
                    Some("LICENSE") => "FFmpeg-9.1-LICENSE.txt".to_owned(),
                    Some(
                        file @ ("bin/avcodec-63.dll"
                        | "bin/avformat-63.dll"
                        | "bin/avutil-61.dll"
                        | "bin/swresample-7.dll"
                        | "bin/swscale-10.dll"),
                    ) => file.to_owned(),
                    _ => continue,
                },
                "python" => format!("{runtime}{name}"),
                "basalt-cuda" => {
                    if only.and_then(|files| files.get(name)).is_none() {
                        continue;
                    }
                    format!("bin/{name}")
                }
                _ => format!("{runtime}site-packages/{name}"),
            };
            if code == "python" && name == "python313._pth" {
                // Emit the embedded interpreter's fixed path list directly.
                // Never overwrite an extracted file or import site on startup.
                let pth = self.spec.pth;
                self.write(&relative, pth, pth.len() as u64, check)?;
            } else {
                self.write(&relative, entry, size, check)?;
            }
        }
        if let Some(only) = only {
            let files = only.as_object().context(INVALID)?;
            ensure!(!files.is_empty(), INVALID);
            for (name, pin) in files {
                let (size, digest) = self.files.get(&format!("bin/{name}")).context(INVALID)?;
                ensure!(pin[0] == digest.as_str() && pin[1] == *size, INVALID);
            }
        }
        Ok(())
    }
}

fn archives(spec: Recipe) -> Result<Vec<&'static str>> {
    if spec == VOICE {
        return Ok(super::VOICE_ARCHIVES.to_vec());
    }
    super::group(spec.code)
}

fn helper(spec: Recipe) -> Option<(&'static str, String)> {
    match spec {
        VISION => Some(("detect.py", HELPER.replace('\r', ""))),
        VOICE => Some(("speak.py", SPEAK.replace('\r', ""))),
        _ => None,
    }
}

fn package(s: &Service, code: &str) -> Result<ZipArchive<File>> {
    let source = s.verified_component_file(code, true)?;
    single_file(&source).context(INVALID)?;
    ZipArchive::new(source).context(INVALID)
}

fn assemble(s: &Service, tree: &mut Assembly) -> Result<()> {
    let check = || s.check_installer(false);
    let mut loaded = Vec::new();
    let mut total = 0u64;
    for code in archives(tree.spec)? {
        check()?;
        s.install_stage(code);
        let mut zip = package(s, code)?;
        ensure!(zip.len() < 15_000, INVALID);
        let mut bytes = 0u64;
        for i in 0..zip.len() {
            check()?;
            let size = zip.by_index(i).context(INVALID)?.size();
            bytes = bytes.checked_add(size).context(INVALID)?;
            ensure!(bytes < MAX_ARCHIVE, INVALID);
        }
        total = total.checked_add(bytes).context(INVALID)?;
        loaded.push((code, zip));
    }
    ensure!(loaded.len() == tree.spec.parts, INVALID);
    let helper = helper(tree.spec);
    if let Some((_, script)) = &helper {
        total = total.checked_add(script.len() as u64).context(INVALID)?;
    }
    space_ok(&tree.root, total)?;
    for (code, zip) in loaded {
        check()?;
        s.install_stage(code);
        let result = tree.spread(code, zip, &check);
        check()?;
        result.context(INVALID)?;
    }
    if let Some((name, script)) = helper {
        tree.write(name, script.as_bytes(), script.len() as u64, &check)?;
    }
    Ok(())
}

fn absent(path: &Path) -> bool {
    path.symlink_metadata()
        .is_err_and(|e| e.kind() == ErrorKind::NotFound)
}

fn pinned_manifest(path: &Path, pin: &str) -> Result<File> {
    read_manifest(path, pin).map(|(file, _)| file)
}

fn read_manifest(path: &Path, pin: &str) -> Result<(File, Vec<u8>)> {
    let mut file = locked_local_input(path)?;
    single_file(&file)?;
    let len = file.metadata()?.len();
    ensure!(len <= MAX_MANIFEST, INVALID);
    let mut bytes = Vec::with_capacity(len as usize);
    (&mut file).take(MAX_MANIFEST + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 == len && hash(&bytes) == pin, INVALID);
    Ok((file, bytes))
}

// Move on this volume only. Neither replacing an existing entry nor falling
// back to a non-atomic directory copy is allowed.
fn publish(from: &Path, to: &Path) -> Result<()> {
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
    let src = wide(from);
    let dst = wide(to);
    // SAFETY: both UTF-16 buffers are NUL-terminated and live through the call.
    ensure!(
        unsafe { MoveFileExW(src.as_ptr(), dst.as_ptr(), MOVEFILE_WRITE_THROUGH) } != 0,
        OCCUPIED
    );
    Ok(())
}

fn available(base: &Path, pin: &str, spec: Recipe) -> Result<()> {
    ensure!(absent(&base.join(spec.family)), OCCUPIED);
    let path = base.join(spec.manifest);
    if !absent(&path) {
        // The only resumable state is the exact published manifest without
        // the runtime. Never delete or replace a user's files to recover.
        pinned_manifest(&path, pin).context(OCCUPIED)?;
    }
    Ok(())
}

fn commit(
    tree: &mut Assembly,
    base: &Path,
    pin: &str,
    check: &dyn Fn() -> Result<()>,
) -> Result<()> {
    check()?;
    let spec = tree.spec;
    available(base, pin, spec)?;
    let path = base.join(spec.manifest);
    if absent(&path) {
        let staged = tree.root.parent().context(OCCUPIED)?.join(spec.manifest);
        pinned_manifest(&staged, pin).context(INVALID)?;
        publish(&staged, &path)?;
    }
    let _manifest = pinned_manifest(&path, pin).context(OCCUPIED)?;
    check()?;
    // Windows requires directory handles to close for rename. Release the
    // staged root last, after all checks, while both parents remain pinned.
    let target = base.join(spec.family);
    let root = tree.folders.remove(&tree.root).context(OCCUPIED)?;
    tree.folders.clear();
    drop(root);
    publish(&tree.root, &target)
}

fn validate(s: &Service, root: &Path, spec: Recipe) -> Result<()> {
    validate_with(root, spec, &|| s.check_installer(false))
}

fn validate_with(root: &Path, spec: Recipe, check: &dyn Fn() -> Result<()>) -> Result<()> {
    check()?;
    if spec == VOICE {
        let result = voice::runtime(root, &|| check().is_ok());
        check()?;
        result.context(INVALID)?;
        return Ok(());
    }
    let base = root.join("Componenti");
    let _pins = pin_directories(&base.join(spec.family)).context(INVALID)?;
    let pin = managed::installed_pin(root, spec.family).context(INVALID)?;
    let _manifest = pinned_manifest(&base.join(spec.manifest), pin).context(INVALID)?;
    let result = if spec == VISION {
        managed::verify_vision_bundle(root, &|| check().is_ok())
    } else {
        managed::verify_basalt_bundle(root, &|| check().is_ok())
    };
    check()?;
    for file in &result.context(INVALID)? {
        check()?;
        single_file(file).context(INVALID)?;
    }
    Ok(())
}

fn details(pin: &str, spec: Recipe) -> Value {
    if spec == VOICE {
        let version = super::pin(VOICE.code)
            .ok()
            .and_then(|p| p["revision"].as_str())
            .unwrap_or("");
        return json!({"name":VOICE.family,"version":version,"hash":pin});
    }
    if spec == BASALT {
        return json!({"name":"Basalt","version":"0.12.0","hash":pin});
    }
    let version = if managed::vision_manifest_pin().ok() == Some(pin) {
        "1.32.0"
    } else {
        ""
    };
    json!({"name":"OmniVision-2","version":version,"hash":pin})
}

pub(super) fn record(s: &Service, spec: Recipe) -> Option<Value> {
    // Only check the presence of files and the small pinned manifest here.
    // Explicit verification and every launch recheck the full inventory.
    let base = s.root.join("Componenti").join(spec.family);
    if spec == VOICE {
        return voice::present(&s.root).then(|| details(voice::VOICE_MANIFEST_SHA256, spec));
    }
    if spec == BASALT {
        let pin = managed::basalt_manifest_pin().ok()?;
        let _runtime = pin_directories(&base.join(".venv/Scripts")).ok()?;
        let _bin = pin_directory(&base.join("bin")).ok()?;
        return managed::basalt_present(&s.root).then(|| details(pin, spec));
    }
    vision_status(&s.root).0
}

pub(super) fn verify(s: &Service, spec: Recipe) -> Result<Value> {
    let _assets = if spec == VOICE {
        let held = voice::requirements(s)?;
        s.install_stage("test");
        Some(held)
    } else {
        None
    };
    validate(s, &s.root, spec)?;
    Ok(json!(spec.success))
}

pub(super) fn install(s: &Service, spec: Recipe) -> Result<Value> {
    s.check_installer(false)?;
    let pin = match spec {
        VISION => managed::vision_manifest_pin()?,
        VOICE => voice::VOICE_MANIFEST_SHA256,
        BASALT => managed::basalt_manifest_pin()?,
        _ => anyhow::bail!(INVALID),
    };
    let _root = pin_directories(&s.root).context(OCCUPIED)?;
    let base = s.component_dir().context(OCCUPIED)?;
    let _base = pin_directory(&base).context(OCCUPIED)?;
    available(&base, pin, spec)?;
    // Keep the separately removable assets locked through final publication.
    let _assets = (spec == VOICE)
        .then(|| voice::requirements(s))
        .transpose()?;
    let temp = tempfile::Builder::new()
        .prefix("stg-bundle-")
        .tempdir_in(&base)
        .context(OCCUPIED)?;
    let _temp = pin_directory(temp.path()).context(OCCUPIED)?;
    let stage = temp.path().join("Componenti");
    fs::create_dir(&stage).context(OCCUPIED)?;
    let _stage = pin_directory(&stage).context(OCCUPIED)?;
    let mut tree = Assembly::new(stage.join(spec.family), spec).context(OCCUPIED)?;
    assemble(s, &mut tree)?;
    s.install_stage("test");
    let bytes = manifest(&tree.files)?;
    ensure!(hash(&bytes) == pin, INVALID);
    {
        let mut file = create_file(&stage.join(spec.manifest)).context(OCCUPIED)?;
        file.write_all(&bytes).context(OCCUPIED)?;
        file.sync_all().context(OCCUPIED)?;
    }
    validate(s, temp.path(), spec)?;
    commit(&mut tree, &base, pin, &|| s.check_installer(false))?;
    let mut result = details(pin, spec);
    result["result"] = json!(spec.success);
    Ok(result)
}
