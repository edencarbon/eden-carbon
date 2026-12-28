//! A private OmniVision directory is never a download destination. Restore
//! detect.py only from this binary, after checking every other installed byte.
use super::*;
use crate::util::{id, setting};
use std::cell::Cell;
use std::sync::atomic::Ordering::SeqCst;

#[cfg(test)]
mod tests;

const SCRIPT: &str = "detect.py";
const CORE: [&str; 6] = [
    "python.exe",
    "python313.dll",
    "python313.zip",
    "python313._pth",
    "site-packages/numpy/__init__.py",
    "site-packages/onnxruntime/__init__.py",
];
const STOPPED: &str = "Installazione interrotta";
const VERIFY_STOPPED: &str = "Verifica interrotta";
const HELP: &str = "Controlla OmniVision-2 nella cartella Componenti.";
const CHANGED: &str = "La configurazione è cambiata. Controlla i componenti e riprova.";
const SPECIAL: u32 = 0x400 | 0x1000 | 0x40000 | 0x400000;

#[derive(Debug, PartialEq, Eq)]
enum State<'a> {
    Empty,
    Installed(&'a str),
    MissingScript(&'a str),
    Damaged,
}

fn source() -> Result<String> {
    let (name, script) = helper(VISION).context(INVALID)?;
    ensure!(
        name == SCRIPT && !script.is_empty() && script.len() as u64 <= MAX_MANIFEST,
        INVALID
    );
    Ok(script)
}

// Check attributes before opening a file, including offline placeholders.
// Check them again on the handle and refuse aliases and hard links.
fn ordinary(path: &Path) -> Result<File> {
    let meta = path.symlink_metadata()?;
    ensure!(
        meta.is_file() && meta.file_attributes() & SPECIAL == 0,
        INVALID
    );
    let file = locked_local_input(path)?;
    single_file(&file)?;
    Ok(file)
}

fn index(base: &Path, pin: &str) -> Result<(File, Inventory)> {
    let path = base.join(VISION.manifest);
    let _locked = ordinary(&path)?;
    let (file, data) = read_manifest(&path, pin)?;
    let files: Inventory = serde_json::from_slice(&data)?;
    ensure!(
        CORE.iter().all(|rel| files.contains_key(*rel)) && files.contains_key(SCRIPT),
        INVALID
    );
    Ok((file, files))
}

// Only hash the small entry scripts, path list and manifest during polling.
// Verification and launch still check the complete tree, including DLLs.
fn probe(dir: &Path, files: &Inventory) -> Result<bool> {
    for name in CORE {
        let path = dir.join(name);
        let _parents = if name.contains('/') {
            Some(pin_directories(path.parent().context(INVALID)?)?)
        } else {
            None
        };
        let file = ordinary(&path)?;
        let (size, digest) = files.get(name).context(INVALID)?;
        ensure!(file.metadata()?.len() == *size, INVALID);
        if name == "python313._pth" || name.ends_with("/__init__.py") {
            pinned_manifest(&path, digest)?;
        }
    }
    let path = dir.join(SCRIPT);
    let (size, digest) = files.get(SCRIPT).context(INVALID)?;
    if absent(&path) {
        let script = source()?;
        // A legacy installation can only use the exact same original script.
        ensure!(
            *size == script.len() as u64 && *digest == hash(script.as_bytes()),
            INVALID
        );
        return Ok(true);
    }
    let file = ordinary(&path)?;
    ensure!(file.metadata()?.len() == *size, INVALID);
    pinned_manifest(&path, digest)?;
    Ok(false)
}

fn inspect_with<'a>(root: &Path, resolve: impl FnOnce() -> Result<&'a str>) -> Result<State<'a>> {
    let _parents = pin_directories(root)?;
    let base = root.join("Componenti");
    if absent(&base) {
        return Ok(State::Empty);
    }
    let _base = pin_directory(&base)?;
    let dir = base.join(VISION.family);
    let marker = base.join(VISION.manifest);
    if absent(&dir) {
        // As in install(), only an exact staged manifest is resumable.
        if !absent(&marker) {
            let _marker = ordinary(&marker)?;
            available(&base, managed::vision_manifest_pin()?, VISION)?;
        }
        return Ok(State::Empty);
    }
    let _dir = pin_directory(&dir)?;
    let _marker = ordinary(&marker)?;
    let pin = resolve()?;
    let (_manifest, files) = index(&base, pin)?;
    Ok(match probe(&dir, &files) {
        Ok(false) => State::Installed(pin),
        Ok(true) => State::MissingScript(pin),
        Err(_) => State::Damaged,
    })
}

fn inspect(root: &Path) -> Result<State<'static>> {
    inspect_with(root, || managed::installed_pin(root, VISION.family))
}

pub(in crate::components) fn vision_status(root: &Path) -> (Option<Value>, Option<&'static str>) {
    match inspect(root) {
        Ok(State::Empty) => (None, None),
        Ok(State::Installed(pin)) => (Some(details(pin, VISION)), None),
        Ok(State::MissingScript(_)) => (None, Some("script")),
        Ok(State::Damaged) => (None, Some("damaged")),
        Err(_) => (None, Some("blocked")),
    }
}

fn verify_file(
    path: &Path,
    (size, expected): (u64, String),
    buffer: &mut [u8],
    check: &dyn Fn() -> Result<()>,
) -> Result<File> {
    let mut file = ordinary(path)?;
    ensure!(
        file.metadata()?.len() == size && size < MAX_ARCHIVE,
        INVALID
    );
    let mut remaining = size;
    let mut digest = Sha256::new();
    while remaining > 0 {
        check()?;
        let n = buffer.len().min(remaining as usize);
        file.read_exact(&mut buffer[..n])?;
        digest.update(&buffer[..n]);
        remaining -= n as u64;
    }
    ensure!(
        file.read(&mut buffer[..1])? == 0 && format!("{:x}", digest.finalize()) == expected,
        INVALID
    );
    Ok(file)
}

fn restore(
    root: &Path,
    pin: &str,
    check: &dyn Fn() -> Result<()>,
    before_commit: &dyn Fn() -> Result<()>,
) -> Result<()> {
    check()?;
    let base = root.join("Componenti");
    let dir = base.join(VISION.family);
    let mut locks = pin_directories(&dir)?;
    let target = dir.join(SCRIPT);
    ensure!(absent(&target), OCCUPIED);
    let (manifest, mut files) = index(&base, pin)?;
    locks.push(manifest);
    let script = source()?;
    let digest = hash(script.as_bytes());
    ensure!(
        files.remove(SCRIPT) == Some((script.len() as u64, digest.clone())),
        INVALID
    );

    // Keep every file and ancestor open without delete sharing until the
    // no-clobber publication. Reject unexpected files and empty extra folders.
    let mut buffer = vec![0; 1024 * 1024];
    let mut stack = vec![(dir, String::new())];
    while let Some((folder, prefix)) = stack.pop() {
        check()?;
        for item in fs::read_dir(folder)? {
            check()?;
            let item = item?;
            let path = item.path();
            let name = format!("{prefix}{}", item.file_name().to_str().context(INVALID)?);
            ensure!(safe_name(&name), INVALID);
            let kind = item.file_type()?;
            if kind.is_dir() {
                let sub = format!("{name}/");
                ensure!(
                    files
                        .range(sub.clone()..)
                        .next()
                        .is_some_and(|(key, _)| key.starts_with(&sub)),
                    INVALID
                );
                locks.push(pin_directory(&path)?);
                stack.push((path, sub));
            } else {
                ensure!(kind.is_file(), INVALID);
                let entry = files.remove(&name).context(INVALID)?;
                locks.push(verify_file(&path, entry, &mut buffer, check)?);
            }
        }
    }
    ensure!(files.is_empty(), INVALID);
    check()?;
    space_ok(&base, script.len() as u64)?;
    let mut temp = tempfile::NamedTempFile::new_in(&base)?;
    temp.write_all(script.as_bytes())?;
    temp.as_file_mut().sync_all()?;
    single_file(temp.as_file())?;
    before_commit()?;
    check()?;
    drop(temp.persist_noclobber(&target).context(OCCUPIED)?);
    pinned_manifest(&target, &digest)?;
    Ok(())
}

fn confirm(s: &Service, args: &Value) -> Result<()> {
    ensure!(
        args["code"] == VISION.code
            && args["repair"] == "script"
            && args["consent"] == true
            && args.as_object().is_some_and(|a| a.len() == 5),
        CHANGED
    );
    let project = id(args, "project")?;
    let chat = id(args, "chat")?;
    let db = s.conn()?;
    ensure!(
        setting(&db, "project") == project && setting(&db, &format!("chat:{project}")) == chat,
        CHANGED
    );
    Ok(())
}

// The shared verifier polls a boolean between chunks. Remember an observed
// pause so a quick resume cannot turn cancellation into an integrity error.
fn repair_guard<'a>(s: &'a Service, message: &'static str) -> impl Fn() -> Result<()> + 'a {
    let stopped = Cell::new(false);
    move || {
        if s.paused.load(SeqCst) || s.check_installer(false).is_err() {
            stopped.set(true);
        }
        ensure!(!stopped.get(), message);
        Ok(())
    }
}

pub(in crate::components) fn repair_vision(s: &Service, args: &Value) -> Result<Value> {
    let check = repair_guard(s, STOPPED);
    check()?;
    confirm(s, args)?;
    let State::MissingScript(pin) = inspect(&s.root).context(HELP)? else {
        anyhow::bail!(HELP);
    };
    s.install_stage("test");
    if let Err(error) = restore(&s.root, pin, &check, &|| confirm(s, args)) {
        check()?;
        return Err(error.context(HELP));
    }
    // Publication succeeded. A later pause only interrupts verification and
    // must not remove the file or report that installation failed.
    let verify = repair_guard(s, VERIFY_STOPPED);
    let verified = validate_with(&s.root, VISION, &verify);
    verify()?;
    verified.context(HELP)?;
    Ok(json!(VISION.success))
}
