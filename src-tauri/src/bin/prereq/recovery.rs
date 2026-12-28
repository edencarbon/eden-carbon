//! Read-only installer preflight. No subprocess, network or filesystem writes.
//! Compare only with the manifest extracted beside this helper by NSIS.
use anyhow::{Context, Result, bail, ensure};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::ffi::OsStr;
use std::fs::{self, File};
use std::io::{ErrorKind, Read};
use std::os::windows::{
    ffi::OsStrExt,
    fs::{MetadataExt, OpenOptionsExt},
    io::AsRawHandle,
};
use std::path::Path;
use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_BACKUP_SEMANTICS,
    FILE_FLAG_OPEN_REPARSE_POINT, FILE_READ_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE,
    GetDriveTypeW, GetFileInformationByHandle,
};

// Only these explicit success codes are accepted by tools/windows.nsi.
// Exit 1 is reserved for any helper/OS/validation failure.
const EMPTY: i32 = 0;
const FOREIGN: i32 = 3;
const INSTALLED: i32 = 10;
const OLD: i32 = 20;
const OLD_NEW: i32 = 21;
const APP_OLD: i32 = 22;
const APP_NEW: i32 = 23;
const INCOMPLETE: i32 = 24;
const BACKUP: i32 = 100;
// Results exclusive to the interactive directory suggestion, never a grant
// to install. NSIS rebuilds the proposed sibling and runs normal preflight.
const SIBLING: i32 = 200;
const NO_SIBLING: i32 = SIBLING + 1;
const EXE: &str = "EDEN Carbon.exe";

fn component(name: &str) -> bool {
    if name.is_empty()
        || name.ends_with(['.', ' '])
        || name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
        || name.chars().any(char::is_control)
    {
        return false;
    }
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    !matches!(
        stem.as_str(),
        "CON" | "NUL" | "PRN" | "AUX" | "CONIN$" | "CONOUT$"
    ) && !["COM", "LPT"].iter().any(|prefix| {
        stem.strip_prefix(*prefix)
            .is_some_and(|s| s.chars().count() == 1 && "0123456789¹²³".contains(s))
    })
}

fn local_path(path: &str) -> bool {
    // Check spelling before Path::components can normalize "." and repeated separators.
    path.len() > 3
        && path.as_bytes()[0].is_ascii_alphabetic()
        && &path.as_bytes()[1..3] == b":\\"
        && path[3..].split('\\').all(component)
}

fn absent(path: &Path) -> Result<bool> {
    match path.symlink_metadata() {
        Ok(_) => Ok(false),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(true),
        Err(e) => Err(e.into()),
    }
}

fn directory(path: &Path) -> Result<File> {
    // Open each ancestor in turn without following links. Do not share delete
    // while inspecting its children. The handles close before NSIS's own move.
    let handle = File::options()
        .read(true)
        .access_mode(FILE_READ_ATTRIBUTES)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    let meta = handle.metadata()?;
    ensure!(meta.is_dir() && meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0);
    Ok(handle)
}

fn regular(path: &Path) -> Result<File> {
    let file = File::options()
        .read(true)
        .share_mode(FILE_SHARE_READ)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    let meta = file.metadata()?;
    ensure!(meta.is_file() && meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0);
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: this live file owns the handle, info is a valid output buffer.
    ensure!(unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } != 0);
    ensure!(info.nNumberOfLinks == 1);
    Ok(file)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    sha256: String,
    bytes: u64,
}

struct Manifest {
    files: BTreeMap<String, Entry>,
    dirs: BTreeSet<String>,
    longest: usize,
}

impl Manifest {
    fn parse(data: &[u8]) -> Result<Self> {
        ensure!(data.len() <= 65536);
        let files: BTreeMap<String, Entry> = serde_json::from_slice(data)?;
        ensure!(files.len() <= 256);
        for required in [EXE, "WebView2Loader.dll", "engine\\llama-server.exe"] {
            ensure!(files.contains_key(required));
        }
        ensure!(files.contains_key("LICENSE.txt") || files.contains_key("LICENSE"));
        let mut dirs = BTreeSet::new();
        let mut names = BTreeSet::new();
        let mut total = 0u64;
        let mut longest = 0;
        for (name, entry) in &files {
            ensure!(names.insert(name.to_ascii_lowercase()));
            ensure!(name.is_ascii() && name.len() <= 150);
            let mut parent = String::new();
            let parts: Vec<_> = name.split('\\').collect();
            ensure!(parts.len() <= 8 && parts.iter().all(|p| component(p)));
            for part in &parts[..parts.len() - 1] {
                if !parent.is_empty() {
                    parent.push('\\');
                }
                parent.push_str(part);
                dirs.insert(parent.clone());
            }
            ensure!(
                entry.sha256.len() == 64 && entry.sha256.bytes().all(|b| b.is_ascii_hexdigit())
            );
            ensure!(entry.bytes <= 1 << 30);
            total += entry.bytes;
            longest = longest.max(name.len());
        }
        ensure!(total <= 1 << 30);
        Ok(Self {
            files,
            dirs,
            longest,
        })
    }

    fn exact(&self, base: &Path) -> Result<bool> {
        let mut count = 0;
        Ok(self.walk(base, "", &mut count)? && count == self.files.len())
    }

    fn walk(&self, path: &Path, prefix: &str, count: &mut usize) -> Result<bool> {
        let _dir = directory(path)?;
        for item in fs::read_dir(path)? {
            let item = item?;
            let name = item
                .file_name()
                .into_string()
                .map_err(|_| anyhow::anyhow!("name"))?;
            let key = format!("{prefix}{name}");
            if self.dirs.contains(&key) {
                if !self.walk(&item.path(), &format!("{key}\\"), count)? {
                    return Ok(false);
                }
            } else if let Some(expected) = self.files.get(&key) {
                let mut file = regular(&item.path())?;
                if file.metadata()?.len() != expected.bytes {
                    return Ok(false);
                }
                let mut hash = Sha256::new();
                let mut block = [0; 65536];
                let mut left = expected.bytes;
                while left != 0 {
                    let n = left.min(block.len() as u64) as usize;
                    file.read_exact(&mut block[..n])?;
                    hash.update(&block[..n]);
                    left -= n as u64;
                }
                if format!("{:x}", hash.finalize()) != expected.sha256 {
                    return Ok(false);
                }
                *count += 1;
            } else {
                // Unexpected content is never traversed, deleted, or promoted.
                return Ok(false);
            }
        }
        Ok(true)
    }
}

fn prior(root: &Path, old: &Path, manifest: &Manifest) -> Result<i32> {
    if manifest.exact(old)? {
        return Ok(INSTALLED);
    }
    // A previous build or a user-edited file must never be treated as the
    // current payload. Preserve that entire tree in a previously unused slot.
    for slot in 0..32 {
        if absent(&root.join(format!("app.previous-{slot}")))? {
            return Ok(BACKUP + slot);
        }
    }
    bail!("No free backup slot")
}

#[derive(PartialEq, Eq)]
enum Remainder {
    Clear,
    UnverifiedBackups,
    Foreign,
}

// A recognizable layout can prompt a suggestion to use a different folder.
// It never licenses reuse. Do not follow a redirected engine directory.
fn resembles_backup(path: &Path) -> Result<bool> {
    let _root = directory(path)?;
    let engine = path.join("engine");
    if absent(&engine)? {
        return Ok(false);
    }
    let _engine = directory(&engine)?;
    for file in [EXE, "WebView2Loader.dll", "engine\\llama-server.exe"] {
        let file = path.join(file);
        if absent(&file)? {
            return Ok(false);
        }
        regular(&file)?;
    }
    Ok(true)
}

// Only an exact copy of this installer's embedded inventory can coexist with
// a fresh installation. A folder name alone never establishes ownership.
fn remainder(root: &Path, active: &str, manifest: &Manifest) -> Result<Remainder> {
    let mut backups = Vec::new();
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        let name = entry.file_name();
        if name == active {
            continue;
        }
        let Some(slot) = name.to_str().and_then(|s| s.strip_prefix("app.previous-")) else {
            return Ok(Remainder::Foreign);
        };
        if !slot
            .parse::<u8>()
            .is_ok_and(|n| n < 32 && slot == n.to_string())
        {
            return Ok(Remainder::Foreign);
        }
        backups.push(entry.path());
    }
    let mut result = Remainder::Clear;
    for path in backups {
        if !manifest.exact(&path)? {
            if !resembles_backup(&path)? {
                return Ok(Remainder::Foreign);
            }
            result = Remainder::UnverifiedBackups;
        }
    }
    Ok(result)
}

// This only proposes a path. Never inspect a candidate's children or use a
// directory that already exists, even if it is empty. The parent stays pinned.
fn suggest_sibling(root: &Path, manifest: &Manifest) -> Result<i32> {
    let name = root.file_name().and_then(OsStr::to_str).context("folder")?;
    for slot in 2..=33 {
        let candidate = root.with_file_name(format!("{name} ({slot})"));
        if candidate.as_os_str().encode_wide().count() + 18 + manifest.longest >= 248 {
            break;
        }
        if absent(&candidate)? {
            return Ok(SIBLING + slot);
        }
    }
    Ok(NO_SIBLING)
}

fn inspect(mode: &str, root: &Path, manifest: &Manifest) -> Result<i32> {
    ensure!(local_path(root.to_str().context("local path")?));
    ensure!(root.as_os_str().encode_wide().count() + 18 + manifest.longest < 248);
    let chain: Vec<_> = root.ancestors().collect();
    let drive: Vec<u16> = chain
        .last()
        .context("drive")?
        .as_os_str()
        .encode_wide()
        .chain([0])
        .collect();
    // SAFETY: drive points to a NUL-terminated drive root, live for this call.
    ensure!(matches!(unsafe { GetDriveTypeW(drive.as_ptr()) }, 2 | 3));
    let mut guards = Vec::new();
    for ancestor in chain.into_iter().rev() {
        if absent(ancestor)? {
            ensure!(matches!(mode, "probe" | "suggest"));
            return Ok(EMPTY);
        }
        guards.push(directory(ancestor)?);
    }
    let app = root.join("app");
    let old = root.join("app.old");
    let new = root.join("app.new");
    let present = [!absent(&app)?, !absent(&old)?, !absent(&new)?];
    for (exists, path) in present.into_iter().zip([&app, &old, &new]) {
        if exists {
            guards.push(directory(path)?);
        }
    }
    let marker = root.join("eden-install.ini");
    let uninstaller = root.join("Uninstall.exe");
    let has_marker = !absent(&marker)?;
    let has_uninstaller = !absent(&uninstaller)?;
    if has_marker {
        guards.push(regular(&marker)?);
    }
    if has_uninstaller {
        guards.push(regular(&uninstaller)?);
    }
    let managed = has_marker && has_uninstaller;
    let state = match present {
        [false, false, false] if !has_marker && !has_uninstaller => {
            match remainder(root, "", manifest)? {
                Remainder::Clear => EMPTY,
                Remainder::UnverifiedBackups if mode == "suggest" => {
                    return suggest_sibling(root, manifest);
                }
                _ => FOREIGN,
            }
        }
        [true, false, false] if managed => INSTALLED,
        [false, true, false] if managed => OLD,
        [false, true, true] if managed => OLD_NEW,
        [true, true, false] if managed => APP_OLD,
        [true, false, true] if managed => APP_NEW,
        _ => INCOMPLETE,
    };
    if managed && present[0] {
        guards.push(regular(&app.join(EXE))?);
    }
    match mode {
        "suggest" => Ok(0),
        "probe" => Ok(state),
        "stage" => {
            ensure!(manifest.exact(&new)?);
            if state == APP_NEW {
                return prior(root, &app, manifest);
            }
            ensure!(present == [false, false, true] && !has_marker && !has_uninstaller);
            ensure!(remainder(root, "app.new", manifest)? == Remainder::Clear);
            Ok(EMPTY)
        }
        "switch" => {
            if state == APP_OLD {
                return Ok(INSTALLED);
            }
            ensure!(present == [true, false, false] && !has_marker && !has_uninstaller);
            regular(&app.join(EXE))?;
            ensure!(remainder(root, "app", manifest)? == Remainder::Clear);
            Ok(EMPTY)
        }
        "commit" => {
            ensure!(matches!(state, INSTALLED | APP_OLD) && manifest.exact(&app)?);
            if state == APP_OLD {
                prior(root, &old, manifest)
            } else {
                Ok(EMPTY)
            }
        }
        "recover" => {
            ensure!(matches!(state, OLD | OLD_NEW | APP_OLD | APP_NEW));
            ensure!(state == OLD || absent(&root.join("app.pending"))?);
            for (exists, path) in present.into_iter().zip([&app, &old, &new]) {
                if exists {
                    ensure!(manifest.exact(path)?);
                }
            }
            Ok(state)
        }
        "remove" => {
            ensure!(state == INSTALLED && manifest.exact(&app)?);
            Ok(INSTALLED)
        }
        _ => bail!("Unknown check"),
    }
}

pub(super) fn check(mode: &OsStr, root: &Path) -> Result<i32> {
    let helper = std::env::current_exe()?;
    let manifest = helper.with_file_name("payload-check.json");
    let mut data = Vec::new();
    regular(&manifest)?.take(65537).read_to_end(&mut data)?;
    let package = Manifest::parse(&data)?;
    inspect(mode.to_str().context("mode")?, root, &package)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const NAMES: &[&str] = &[
        EXE,
        "WebView2Loader.dll",
        "engine\\llama-server.exe",
        "engine\\LICENSE-LLVM-OpenMP",
        "docs\\setup\\LICENSE",
        "LICENSE",
    ];

    fn fixture() -> Manifest {
        let map: BTreeMap<_, _> = NAMES
            .iter()
            .map(|&name| {
                let hash = format!("{:x}", Sha256::digest(name.as_bytes()));
                (name, json!({"bytes": name.len(), "sha256": hash}))
            })
            .collect();
        Manifest::parse(&serde_json::to_vec(&map).unwrap()).unwrap()
    }

    fn tree(path: &Path) -> Result<()> {
        for &name in NAMES {
            let item = path.join(name);
            fs::create_dir_all(item.parent().unwrap())?;
            fs::write(item, name)?;
        }
        Ok(())
    }

    #[test]
    fn local_spelling_and_manifest_limits() {
        assert!(local_path(r"C:\Apps\è prova"));
        for bad in [
            r"C:\",
            r"\\server\share\app",
            r"\\?\C:\Apps",
            r"C:\x\..\app",
            r"C:\.\app",
            r"C:\bad. \app",
            r"C:\bad:stream",
            r"C:\NUL",
            r"C:\COM1.txt",
            r"C:/work",
            r"C:\work\\app",
            r"Z:app",
        ] {
            assert!(!local_path(bad));
        }
        assert!(Manifest::parse(b"{}").is_err());
        assert!(Manifest::parse(&[0; 65537]).is_err());
    }

    #[test]
    fn fresh_install_checks_preserved_backups_before_and_after_the_move() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let root = temp.path();
        let package = fixture();
        let check = |mode: &str| inspect(mode, root, &package);
        let first = root.join("app.previous-0");
        let last = root.join("app.previous-31");
        let new = root.join("app.new");
        let active = root.join("app");
        tree(&first)?;
        tree(&last)?;
        assert_eq!(check("probe")?, EMPTY);
        assert_eq!(check("suggest")?, 0);
        tree(&new)?;
        assert_eq!(check("stage")?, EMPTY);
        fs::write(last.join("LICENSE"), "XXXXXXX")?;
        assert!(check("stage").is_err());
        fs::write(last.join("LICENSE"), "LICENSE")?;
        assert_eq!(check("stage")?, EMPTY);
        fs::rename(new, &active)?;
        assert_eq!(check("switch")?, EMPTY);
        fs::write(first.join("foreign.txt"), "keep")?;
        assert!(check("switch").is_err());
        assert_eq!(fs::read_to_string(first.join("foreign.txt"))?, "keep");
        assert!(package.exact(&last)?);
        Ok(())
    }

    #[test]
    fn different_build_only_offers_a_vacant_sibling_without_modifying_it() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let root = temp.path().join("EDEN Carbon");
        let package = fixture();
        let check = |mode: &str| inspect(mode, &root, &package);
        let backup = root.join("app.previous-3");
        let sibling = |slot| temp.path().join(format!("EDEN Carbon ({slot})"));
        assert_eq!(check("suggest")?, 0);
        tree(&backup)?;
        fs::write(backup.join("LICENSE"), "XXXXXXX")?;
        fs::write(sibling(2), "keep")?;
        fs::create_dir(sibling(3))?;
        assert_eq!(check("probe")?, FOREIGN);
        assert_eq!(check("suggest")?, SIBLING + 4);
        assert!(absent(&sibling(4))?);
        for slot in 4..=33 {
            fs::create_dir(sibling(slot))?;
        }
        assert_eq!(check("suggest")?, NO_SIBLING);
        assert_eq!(fs::read_to_string(sibling(2))?, "keep");
        assert_eq!(fs::read_to_string(backup.join("LICENSE"))?, "XXXXXXX");
        fs::write(root.join("other.txt"), "keep")?;
        assert_eq!(check("probe")?, FOREIGN);
        assert_eq!(check("suggest")?, 0);
        Ok(())
    }

    #[test]
    fn arbitrary_names_and_linked_copies_are_not_backups() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let package = fixture();
        for name in [
            "app.previous-",
            "app.previous-00",
            "app.previous-+1",
            "app.previous-32",
            "app.previous-0.bak",
            "app.pending",
            "other",
        ] {
            let root = temp.path().join(name);
            tree(&root.join(name))?;
            assert_eq!(inspect("probe", &root, &package)?, FOREIGN);
            assert_eq!(inspect("suggest", &root, &package)?, 0);
        }
        let root = temp.path().join("EDEN");
        let path = root.join("app.previous-0");
        fs::create_dir_all(&path)?;
        assert_eq!(inspect("probe", &root, &package)?, FOREIGN);
        assert_eq!(inspect("suggest", &root, &package)?, 0);
        tree(&path)?;
        fs::hard_link(path.join(EXE), temp.path().join("other-copy"))?;
        assert!(inspect("probe", &root, &package).is_err());
        assert!(inspect("suggest", &root, &package).is_err());
        Ok(())
    }

    #[test]
    fn redirected_backup_directory_cannot_enable_reinstallation() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let package = fixture();
        let outside = temp.path().join("outside");
        let root = temp.path().join("EDEN");
        tree(&outside)?;
        fs::create_dir(&root)?;
        // This link is optional on Windows hosts without the privilege.
        match std::os::windows::fs::symlink_dir(&outside, root.join("app.previous-0")) {
            Ok(()) => {
                assert!(inspect("probe", &root, &package).is_err());
                assert!(inspect("suggest", &root, &package).is_err());
            }
            Err(error) => assert!(matches!(error.raw_os_error(), Some(1314) | Some(5))),
        }
        assert!(package.exact(&outside)?);
        Ok(())
    }

    #[test]
    fn staged_recovery_requires_all_bytes_and_no_foreign_content() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let root = temp.path();
        let package = fixture();
        let active = root.join("app");
        let old = root.join("app.old");
        let new = root.join("app.new");
        let check = |mode: &str| inspect(mode, root, &package);
        assert_eq!(check("probe")?, EMPTY);
        tree(&new)?;
        assert_eq!(check("probe")?, INCOMPLETE);
        assert!(check("recover").is_err());
        assert_eq!(check("stage")?, EMPTY);
        fs::rename(&new, &active)?;
        assert_eq!(check("switch")?, EMPTY);
        fs::write(root.join("eden-install.ini"), "test")?;
        fs::write(root.join("Uninstall.exe"), "test")?;
        assert_eq!(check("commit")?, EMPTY);
        assert_eq!(check("remove")?, INSTALLED);
        tree(&new)?;
        assert_eq!(check("stage")?, INSTALLED);
        assert_eq!(check("recover")?, APP_NEW);
        fs::rename(&active, &old)?;
        assert!(check("remove").is_err());
        assert_eq!(check("recover")?, OLD_NEW);
        fs::write(new.join("LICENSE"), b"XXXXXXX")?;
        assert!(check("recover").is_err());
        fs::write(new.join("LICENSE"), "LICENSE")?;
        fs::write(old.join("unexpected.txt"), "preserve")?;
        assert!(check("recover").is_err());
        fs::rename(old.join("unexpected.txt"), root.join("app.pending"))?;
        assert!(check("recover").is_err());
        fs::rename(root.join("app.pending"), root.join("kept"))?;
        fs::rename(&new, &active)?;
        assert_eq!(check("switch")?, INSTALLED);
        assert_eq!(check("recover")?, APP_OLD);
        assert_eq!(check("commit")?, INSTALLED);
        fs::write(old.join("LICENSE"), "earlier version")?;
        assert_eq!(check("commit")?, BACKUP);
        fs::create_dir(root.join("app.previous-0"))?;
        assert_eq!(check("commit")?, BACKUP + 1);
        assert!(check("recover").is_err());
        assert_eq!(fs::read_to_string(root.join("kept"))?, "preserve");
        Ok(())
    }

    #[test]
    fn hard_links_block_promotion_and_removal() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let root = temp.path();
        let package = fixture();
        let old = root.join("app.old");
        tree(&old)?;
        fs::write(root.join("eden-install.ini"), "test")?;
        fs::write(root.join("Uninstall.exe"), "test")?;
        assert_eq!(inspect("recover", root, &package)?, OLD);
        fs::hard_link(old.join(EXE), root.join("other"))?;
        assert!(inspect("recover", root, &package).is_err());
        fs::rename(&old, root.join("app"))?;
        assert!(inspect("remove", root, &package).is_err());
        Ok(())
    }
}
