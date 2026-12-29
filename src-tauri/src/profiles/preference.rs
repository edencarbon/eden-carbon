//! An explicit startup choice is an opaque key, never a path or a command.
//! An absent preference means the normal first launch. An invalid one must
//! be reported so the caller can suppress automatic model loading.
use super::{Choice, MARKER, UNAVAILABLE, choices};
use crate::util::{id, string};
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::fs::File;
use std::io::{ErrorKind, Read, Write};
use std::os::windows::{
    fs::{MetadataExt, OpenOptionsExt},
    io::AsRawHandle,
};
use std::path::{Component, Path, PathBuf, Prefix};
use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    FILE_READ_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE, GetDriveTypeW,
    GetFileInformationByHandle,
};

pub(super) const FILE: &str = ".eden-startup";
const SPECIAL: u32 = 0x400 | 0x1000 | 0x40000 | 0x400000;

fn absent(path: &Path) -> bool {
    path.symlink_metadata()
        .is_err_and(|e| e.kind() == ErrorKind::NotFound)
}

// Retain the directory chain without delete sharing. A database may already
// be open in another EDEN window, so take only metadata access to its files.
fn pin(path: &Path, directory: bool) -> Result<File> {
    let file = File::options()
        .read(true)
        .access_mode(FILE_READ_ATTRIBUTES)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    let meta = file.metadata()?;
    ensure!(meta.file_attributes() & SPECIAL == 0, UNAVAILABLE);
    if directory {
        ensure!(meta.is_dir(), UNAVAILABLE);
    } else {
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        // SAFETY: file owns the live handle and info is an initialized output buffer.
        ensure!(
            meta.is_file()
                && unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } != 0
                && info.nNumberOfLinks == 1,
            UNAVAILABLE
        );
    }
    Ok(file)
}

fn pin_base(base: &Path) -> Result<Vec<File>> {
    let Some(Component::Prefix(prefix)) = base.components().next() else {
        anyhow::bail!(UNAVAILABLE)
    };
    let (Prefix::Disk(letter) | Prefix::VerbatimDisk(letter)) = prefix.kind() else {
        anyhow::bail!(UNAVAILABLE)
    };
    let drive = [letter as u16, b':' as u16, b'\\' as u16, 0];
    // SAFETY: drive is a NUL-terminated drive root, live throughout this call.
    ensure!(
        base.is_absolute() && matches!(unsafe { GetDriveTypeW(drive.as_ptr()) }, 2 | 3),
        UNAVAILABLE
    );
    base.ancestors()
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .map(|dir| pin(dir, true))
        .collect()
}

// Keep an explicitly selected database in place until the service owns it.
// A fresh workspace must atomically claim a new directory. Neither operation
// may initialize a missing or empty archive from an ordinary shortcut.
pub(super) fn pin_named(
    base: &Path,
    destination: &Path,
    create: bool,
) -> Result<Vec<File>> {
    let owner = destination
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|id| super::valid_id(id))
        .context(UNAVAILABLE)?;
    let dir = base.join("Profili");
    ensure!(destination == dir.join(owner), UNAVAILABLE);
    if create && absent(base) {
        std::fs::create_dir_all(base)?;
    }
    let mut keep = pin_base(base)?;
    if create && absent(&dir) {
        std::fs::create_dir(&dir)?;
    }
    keep.push(pin(&dir, true)?);
    if create {
        std::fs::create_dir(destination)?;
    }
    keep.push(pin(destination, true)?);
    if create {
        return Ok(keep);
    }
    let root = destination.join("Dati");
    keep.push(pin(&root, true)?);
    let path = root.join("carbon.sqlite");
    let store = pin(&path, false)?;
    ensure!(store.metadata()?.len() > 0, UNAVAILABLE);
    keep.push(store);
    // Installed profiles without a registration marker can predate the
    // profile picker. Confirm the store itself, not just the marker.
    let candidate = Choice { id: None, root };
    ensure!(candidate.checked(), UNAVAILABLE);
    let db = rusqlite::Connection::open_with_flags(
        path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;
    db.pragma_update(None, "trusted_schema", false)?;
    ensure!(crate::util::setting(&db, "profile").is_object(), UNAVAILABLE);
    let mismatch: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM settings WHERE key='setupOwner' AND value IS NOT ?1)",
        [serde_json::to_string(owner)?],
        |row| row.get(0),
    )?;
    ensure!(!mismatch, UNAVAILABLE);
    Ok(keep)
}

fn verify<'a>(
    base: &Path,
    entries: &'a [Choice],
    key: &str,
    pins: &mut Vec<File>,
) -> Result<&'a Choice> {
    let choice = entries
        .iter()
        .find(|c| c.key() == key)
        .context(UNAVAILABLE)?;
    if let Some(owner) = &choice.id {
        let profiles = base.join("Profili");
        let dir = profiles.join(owner);
        pins.push(pin(&profiles, true)?);
        pins.push(pin(&dir, true)?);
        pins.push(pin(&dir.join(MARKER), false)?);
        ensure!(absent(&dir.join("eden-restored.json")), UNAVAILABLE);
    }
    pins.push(pin(&choice.root, true)?);
    pins.push(pin(&choice.root.join("carbon.sqlite"), false)?);
    for name in [
        ".session",
        "carbon.sqlite-wal",
        "carbon.sqlite-shm",
        "carbon.sqlite-journal",
    ] {
        let file = choice.root.join(name);
        if !absent(&file) {
            pins.push(pin(&file, false)?);
        }
    }
    choice.verify(base)?;
    Ok(choice)
}

pub(super) fn selected(base: &Path, listed: Option<&[Choice]>) -> Result<Option<PathBuf>> {
    resolve(base, listed, false)
}

pub(super) fn verified_default(base: &Path) -> Result<PathBuf> {
    Ok(resolve(base, None, true)?.unwrap_or_else(|| base.to_owned()))
}

// A child already has a destination. Never consult or modify the startup
// preference. Hold the directory chain and database until Service::open has
// taken ownership, without preventing SQLite from deleting transient files.
pub(super) fn pin_light_target(
    base: &Path,
    destination: &Path,
    restored: bool,
) -> Result<Vec<File>> {
    let root = destination.join("Dati");
    let mut keep = pin_base(&root)?;
    keep.push(pin(&root.join("carbon.sqlite"), false)?);
    // Restored copies were checked by backup::verified_copy and are never
    // enrolled profiles. Probe the copy's own session, not its parent's.
    if !restored {
        let id = if destination == base {
            None
        } else {
            let owner = destination
                .file_name()
                .and_then(|name| name.to_str())
                .filter(|id| super::valid_id(id))
                .context(UNAVAILABLE)?;
            ensure!(destination == base.join("Profili").join(owner), UNAVAILABLE);
            Some(owner.to_owned())
        };
        let choice = Choice {
            id,
            root: root.clone(),
        };
        verify(
            base,
            std::slice::from_ref(&choice),
            &choice.key(),
            &mut Vec::new(),
        )?;
    }
    ensure!(!super::session_in_use(&root)?, UNAVAILABLE);
    Ok(keep)
}

fn resolve(
    base: &Path,
    listed: Option<&[Choice]>,
    require_existing: bool,
) -> Result<Option<PathBuf>> {
    let path = base.join(FILE);
    if absent(&path) {
        // No preference means standard. A light launch must verify that
        // installation too, without creating an empty replacement profile.
        if require_existing {
            let mut pins = pin_base(base)?;
            let standard = Choice {
                id: None,
                root: base.join("Dati"),
            };
            verify(
                base,
                std::slice::from_ref(&standard),
                &standard.key(),
                &mut pins,
            )?;
        }
        return Ok(None);
    }
    let mut pins = pin_base(base)?;
    let marker = pin(&path, false)?;
    ensure!(marker.metadata()?.len() == 64, UNAVAILABLE);
    let mut key = [0; 64];
    let mut reader = crate::media::locked_local_input(&path)?;
    ensure!(reader.metadata()?.len() == 64, UNAVAILABLE);
    reader.read_exact(&mut key)?;
    let key = std::str::from_utf8(&key)?;
    let scanned;
    let entries = match listed {
        Some(entries) => entries,
        None => {
            scanned = choices(base);
            &scanned
        }
    };
    let choice = verify(base, entries, key, &mut pins)?;
    Ok(choice.id.as_ref().map(|id| base.join("Profili").join(id)))
}

pub(super) fn save(base: &Path, args: &Value) -> Result<()> {
    ensure!(
        args["consent"] == true
            && args
                .as_object()
                .is_some_and(|obj| obj.keys().all(|k| match k.as_str() {
                    "key" | "consent" => true,
                    "project" | "chat" => id(args, k).is_ok(),
                    _ => false,
                })),
        UNAVAILABLE
    );
    let mut pins = pin_base(base)?;
    let key = string(args, "key");
    let entries = choices(base);
    verify(base, &entries, key, &mut pins)?;
    let path = base.join(FILE);
    let mut pending = tempfile::NamedTempFile::new_in(base)?;
    pending.write_all(key.as_bytes())?;
    pending.as_file().sync_all()?;
    if absent(&path) {
        pending.persist_noclobber(path).map_err(|e| e.error)?;
    } else {
        // An ordinary damaged preference can be repaired. Never overwrite
        // links, directories or offline placeholders, even on explicit save.
        drop(pin(&path, false)?);
        pending.persist(path).map_err(|e| e.error)?;
    }
    Ok(())
}
