//! A normal Basalt launch accepts the exact signed-off inventory only.
//! A separate, explicit repair can put CPython caches outside that tree.
use super::repair::{ordinary, repair_guard, verify_file};
use super::*;
use crate::managed::RuntimeIssue;
use crate::util::{id, new_id, setting};
use std::collections::BTreeSet;
use windows_sys::Win32::Storage::FileSystem::{
    DELETE, FILE_GENERIC_READ, FILE_RENAME_INFO, FileRenameInfo, SetFileInformationByHandle,
};

#[cfg(test)]
mod tests;

const CHANGED: &str = "La configurazione è cambiata. Controlla i componenti e riprova.";
const STOPPED: &str = "Verifica interrotta";
const IN_USE: &str = "Un motore è già in uso o in avvio";
const SIGNATURE: [u8; 4] = [0xf3, 0x0d, 0x0d, 0x0a]; // CPython 3.13 final
const FILE_LIMIT: u64 = 8 * 1024 * 1024;
const TOTAL_LIMIT: u64 = 64 * 1024 * 1024;

struct Review {
    fingerprint: [u8; 32],
    caches: BTreeMap<String, File>,
    // Keep original modules, manifest and ancestor directories in place
    // from the second check through publication and the last verification.
    _locks: Vec<File>,
}

fn cache_file(path: &Path) -> Result<File> {
    let meta = path.symlink_metadata()?;
    ensure!(
        meta.is_file() && meta.file_attributes() & (0x400 | 0x1000 | 0x40000 | 0x400000 | 1) == 0,
        INVALID
    );
    // A rename requires DELETE access. No disposition or overwrite is set.
    let file = File::options()
        .read(true)
        .access_mode(FILE_GENERIC_READ | DELETE)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .share_mode(0)
        .open(path)?;
    single_file(&file)?;
    let info = file.metadata()?;
    ensure!(
        !info.permissions().readonly() && (17..=FILE_LIMIT).contains(&info.len()),
        INVALID
    );
    Ok(file)
}

// Only cache names derived from pinned Python modules are eligible. No path,
// hash, file list, or Python version can be supplied by a caller.
fn inspect(root: &Path, pin: &str, check: &dyn Fn() -> Result<()>) -> Result<Review> {
    check()?;
    let base = root.join("Componenti");
    let runtime = base.join(BASALT.family);
    let mut locks = pin_directories(&runtime)?;
    let marker = base.join(BASALT.manifest);
    let _marker = ordinary(&marker)?;
    let (manifest, data) = read_manifest(&marker, pin)?;
    locks.push(manifest);
    let mut files: Inventory = serde_json::from_slice(&data)?;
    let mut allowed = BTreeSet::new();
    let mut folders = BTreeSet::new();
    for name in files.keys() {
        for (i, _) in name.match_indices('/') {
            folders.insert(name[..i].to_owned());
        }
        if let Some((parent, stem)) = name
            .strip_suffix(".py")
            .and_then(|module| module.rsplit_once('/'))
        {
            folders.insert(format!("{parent}/__pycache__"));
            allowed.insert(format!("{parent}/__pycache__/{stem}.cpython-313.pyc"));
        }
    }
    let mut buffer = vec![0; 1024 * 1024];
    let mut caches = BTreeMap::new();
    let mut stack = vec![(runtime, String::new())];
    let mut total = 0;
    while let Some((dir, prefix)) = stack.pop() {
        check()?;
        for entry in fs::read_dir(dir)? {
            check()?;
            let entry = entry?;
            let path = entry.path();
            let name = format!("{prefix}{}", entry.file_name().to_str().context(INVALID)?);
            ensure!(safe_name(&name), INVALID);
            let kind = entry.file_type()?;
            if kind.is_dir() {
                ensure!(folders.remove(&name), INVALID);
                locks.push(pin_directory(&path)?);
                stack.push((path, format!("{name}/")));
            } else if let Some(expected) = files.remove(&name) {
                ensure!(kind.is_file(), INVALID);
                locks.push(verify_file(&path, expected, &mut buffer, check)?);
            } else {
                ensure!(kind.is_file() && allowed.remove(&name), INVALID);
                let file = cache_file(&path)?;
                total += file.metadata()?.len();
                ensure!(total <= TOTAL_LIMIT, INVALID);
                caches.insert(name, file);
            }
        }
    }
    ensure!(files.is_empty() && !caches.is_empty(), INVALID);
    let mut fingerprint = Sha256::new();
    for (name, mut handle) in &caches {
        let size = handle.metadata()?.len();
        fingerprint.update(name.as_bytes());
        fingerprint.update([0]);
        fingerprint.update(size.to_le_bytes());
        let mut remaining = size;
        while remaining != 0 {
            check()?;
            let count = buffer.len().min(remaining as usize);
            handle.read_exact(&mut buffer[..count])?;
            if remaining == size {
                ensure!(buffer.starts_with(&SIGNATURE), INVALID);
            }
            fingerprint.update(&buffer[..count]);
            remaining -= count as u64;
        }
    }
    check()?;
    Ok(Review {
        fingerprint: fingerprint.finalize().into(),
        caches,
        _locks: locks,
    })
}

// Keep the verified file exclusively open during the rename. Use an aligned,
// zero-filled buffer for the variable-length Windows structure. The flags
// remain zero so an existing destination can never be replaced.
fn rename_held(file: &File, to: &Path) -> Result<()> {
    use std::mem::{offset_of, size_of};
    let name = to.as_os_str().encode_wide().collect::<Vec<_>>();
    ensure!(
        to.is_absolute() && !name.is_empty() && name.len() < 32767,
        INVALID
    );
    let bytes = name.len() * size_of::<u16>();
    let size = size_of::<FILE_RENAME_INFO>() + bytes;
    let mut buffer = vec![0usize; size.div_ceil(size_of::<usize>())];
    let raw = buffer.as_mut_ptr().cast::<u8>();
    // SAFETY: the allocation is pointer-aligned and contains the header plus
    // space for all UTF-16 units. Both it and the borrowed handle outlive the call.
    let ok = unsafe {
        (*raw.cast::<FILE_RENAME_INFO>()).FileNameLength = bytes as u32;
        std::ptr::copy_nonoverlapping(
            name.as_ptr(),
            raw.add(offset_of!(FILE_RENAME_INFO, FileName))
                .cast::<u16>(),
            name.len(),
        );
        SetFileInformationByHandle(
            file.as_raw_handle(),
            FileRenameInfo,
            raw.cast(),
            size as u32,
        )
    };
    ensure!(ok != 0, OCCUPIED);
    Ok(())
}

fn relocate(
    root: &Path,
    pin: &str,
    expected: [u8; 32],
    check: &dyn Fn() -> Result<()>,
    confirm: &dyn Fn() -> Result<()>,
    verify: &dyn Fn() -> Result<()>,
) -> Result<PathBuf> {
    let review = inspect(root, pin, check)?;
    ensure!(review.fingerprint == expected, CHANGED);
    confirm()?;
    check()?;
    let base = root.join("Componenti");
    let runtime = base.join(BASALT.family);
    let backup = base.join(format!("Basalt-cache-{}", new_id()));
    fs::create_dir(&backup)?;
    let mut folders = BTreeMap::from([(backup.clone(), pin_directory(&backup)?)]);
    // Prepare the entire destination before the first move. Backup folders
    // are permanent, including on an interruption. Nothing is deleted.
    for name in review.caches.keys() {
        check()?;
        let mut dest = backup.clone();
        for part in name.rsplit_once('/').context(INVALID)?.0.split('/') {
            dest.push(part);
            if !folders.contains_key(&dest) {
                fs::create_dir(&dest)?;
                folders.insert(dest.clone(), pin_directory(&dest)?);
            }
        }
    }
    let mut moved = Vec::new();
    let result = (|| {
        for (name, file) in &review.caches {
            check()?;
            rename_held(file, &backup.join(name))?;
            moved.push((name, file));
        }
        check()?;
        verify()?;
        check()
    })();
    if let Err(error) = result {
        // A newly created source cannot be overwritten. If a rollback is
        // blocked, the original is still held in its private backup folder.
        for (name, file) in moved.into_iter().rev() {
            let _ = rename_held(file, &runtime.join(name));
        }
        return Err(error);
    }
    Ok(backup)
}

pub(in crate::components) fn basalt_status(s: &Service) -> (Option<Value>, Option<&'static str>) {
    if let Some(record) = record(s, BASALT) {
        let issue = s.managed.runtime_issue().map(|issue| match issue {
            RuntimeIssue::Cache(_) => "cache",
            RuntimeIssue::Damaged => "damaged",
        });
        return (Some(record), issue);
    }

    // A user may have moved an incomplete copy after a failed check.
    // Match the installer exactly: an empty destination or its pinned
    // manifest alone is resumable. A remaining folder needs attention.
    let base = s.root.join("Componenti");
    let resumable = absent(&base)
        || pin_directories(&base).is_ok_and(|_pins| {
            managed::basalt_manifest_pin().is_ok_and(|pin| available(&base, pin, BASALT).is_ok())
        });
    (None, (!resumable).then_some("incomplete"))
}

pub(in crate::components) fn verify_basalt(s: &Service) -> Result<Value> {
    let check = repair_guard(s, STOPPED);
    check()?;
    let result = validate_with(&s.root, BASALT, &check);
    check()?;
    if let Err(error) = result {
        let review = inspect(&s.root, managed::basalt_manifest_pin()?, &check);
        check()?;
        s.managed.record_verification(Some(match review {
            Ok(review) => RuntimeIssue::Cache(review.fingerprint),
            Err(_) => RuntimeIssue::Damaged,
        }));
        return Err(error.context(INVALID));
    }
    s.managed.record_verification(None);
    Ok(json!(BASALT.success))
}

fn confirm(s: &Service, args: &Value) -> Result<()> {
    ensure!(
        args["code"] == BASALT.code
            && args["repair"] == "cache"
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
    ensure!(!s.managed.busy(), IN_USE);
    Ok(())
}

pub(in crate::components) fn repair_basalt(s: &Service, args: &Value) -> Result<Value> {
    let guard = repair_guard(s, STOPPED);
    guard()?;
    confirm(s, args)?;
    let Some(RuntimeIssue::Cache(fingerprint)) = s.managed.runtime_issue() else {
        anyhow::bail!(CHANGED)
    };
    s.install_stage("test");
    let result = relocate(
        &s.root,
        managed::basalt_manifest_pin()?,
        fingerprint,
        &guard,
        &|| confirm(s, args),
        &|| validate_with(&s.root, BASALT, &guard),
    );
    if let Err(error) = result {
        // A stopped check is not a diagnosis. Keep the last review. A
        // fresh confirmation still checks its complete inventory again.
        guard()?;
        s.managed.record_verification(Some(RuntimeIssue::Damaged));
        return Err(error.context(INVALID));
    }
    s.managed.record_verification(None);
    Ok(json!(BASALT.success))
}
