//! An incomplete private runtime is not an empty installation directory.
//! Restore a single known, missing file from a trusted local source only.
use super::*;

const LIMIT: u64 = 1024 * 1024;
const HELP: &str = "Controlla il motore vocale nella cartella Componenti.";
const RESTORED: &str = "File del motore vocale ripristinato.";

#[derive(Debug, PartialEq, Eq)]
enum State {
    Empty,
    Installed,
    Missing(&'static str),
}

// No model, directory walk, archive extraction or network activity on status.
// Only the small pinned manifest and the runtime entry points are inspected.
fn inspect(root: &Path, expected: &str) -> Result<State> {
    let _root = pin_directories(root)?;
    let base = root.join("Componenti");
    if absent(&base) {
        return Ok(State::Empty);
    }
    let _base = pin_directory(&base)?;
    let dir = location(root);
    if absent(&dir) {
        // A valid manifest without a directory is a resumable first install.
        available(&base, expected, VOICE)?;
        return Ok(State::Empty);
    }
    let _dir = pin_directory(&dir)?;
    let (_manifest, data) = read_manifest(&base.join(VOICE.manifest), expected)?;
    let files: Inventory = serde_json::from_slice(&data)?;
    let mut missing = None;
    for name in REQUIRED {
        let (size, _) = files.get(name).context(INVALID)?;
        let path = dir.join(name);
        let _parents = if name.contains('/') {
            Some(pin_directories(path.parent().context(INVALID)?)?)
        } else {
            None
        };
        if absent(&path) {
            ensure!(missing.is_none(), INVALID);
            missing = Some(match name {
                "speak.py" => "script",
                "python313._pth" => "path",
                "python.exe" => match package_issue(root, pin("python")?) {
                    None => "python",
                    Some("missing") => "archive",
                    _ => anyhow::bail!(INVALID),
                },
                _ => anyhow::bail!(INVALID),
            });
        } else {
            let file = locked_local_input(&path)?;
            single_file(&file)?;
            ensure!(file.metadata()?.len() == *size, INVALID);
        }
    }
    Ok(missing.map_or(State::Installed, State::Missing))
}

pub(super) fn present(root: &Path) -> bool {
    matches!(inspect(root, VOICE_MANIFEST_SHA256), Ok(State::Installed))
}

// A single observation determines whether the UI shows setup, restoration
// or a ready runtime. Never report a fresh install for an inaccessible path.
pub(in crate::components) fn voice_status(root: &Path) -> (Option<Value>, Option<&'static str>) {
    match inspect(root, VOICE_MANIFEST_SHA256) {
        Ok(State::Installed) => (Some(details(VOICE_MANIFEST_SHA256, VOICE)), None),
        Ok(State::Empty) => (None, None),
        Ok(State::Missing(kind)) => (None, Some(kind)),
        Err(_) => (None, Some("blocked")),
    }
}

// An exact length and SHA-256 from the compiled manifest are still required.
// A cached Python ZIP is opened through the normal, pinned package verifier.
fn candidate(s: &Service, kind: &str) -> Result<(&'static str, Vec<u8>)> {
    match kind {
        "script" => Ok(("speak.py", SPEAK.replace('\r', "").into_bytes())),
        "path" => Ok(("python313._pth", VOICE.pth.to_vec())),
        "python" => {
            let mut archive = package(s, "python")?;
            let entry = archive.by_name("python.exe")?;
            let size = entry.size();
            ensure!(
                !entry.is_dir() && !entry.is_symlink() && !entry.encrypted() && size <= LIMIT,
                INVALID
            );
            let mut data = Vec::new();
            entry.take(size + 1).read_to_end(&mut data)?;
            ensure!(data.len() as u64 == size, INVALID);
            Ok(("python.exe", data))
        }
        _ => anyhow::bail!(INVALID),
    }
}

fn fill_gap(
    root: &Path,
    expected: &str,
    name: &str,
    bytes: &[u8],
    keep: &dyn Fn() -> bool,
) -> Result<()> {
    ensure!(
        matches!(name, "speak.py" | "python.exe" | "python313._pth")
            && !bytes.is_empty()
            && bytes.len() as u64 <= LIMIT,
        INVALID
    );
    // The pinned parents, manifest and every surviving file remain locked
    // through publication. Reject unexpected bytes, extra files and aliases.
    let (dir, _locks) = audit_tree(root, expected, keep, Some((name, bytes))).context(HELP)?;
    let target = dir.join(name);
    let base = dir.parent().context(INVALID)?;
    space_ok(base, bytes.len() as u64)?;
    ensure!(keep(), INTERRUPTED);
    let mut tmp = tempfile::NamedTempFile::new_in(base).context(HELP)?;
    tmp.write_all(bytes).context(HELP)?;
    tmp.as_file_mut().sync_all().context(HELP)?;
    single_file(tmp.as_file()).context(HELP)?;
    ensure!(keep(), INTERRUPTED);
    // Even a new entry created after the audit cannot be replaced.
    drop(tmp.persist_noclobber(&target).context(OCCUPIED)?);
    let mut buffer = vec![0; BLOCK];
    verified_file(
        &target,
        bytes.len() as u64,
        &hash(bytes),
        &|| true,
        &mut buffer,
    )
    .context(HELP)?;
    Ok(())
}

pub(in crate::components) fn repair_voice(s: &Service, kind: &str) -> Result<Value> {
    let keep = || s.check_installer(false).is_ok();
    let result = (|| -> Result<()> {
        let current = inspect(&s.root, VOICE_MANIFEST_SHA256).context(HELP)?;
        ensure!(matches!(current, State::Missing(k) if k == kind), HELP);
        let (name, bytes) = candidate(s, kind).context(HELP)?;
        s.install_stage("test");
        fill_gap(&s.root, VOICE_MANIFEST_SHA256, name, &bytes, &keep)
    })();
    s.check_installer(false)?;
    result?;
    Ok(json!(RESTORED))
}

#[cfg(test)]
mod tests {
    use super::super::tests::fixture;
    use super::*;

    #[test]
    fn voice_repair_distinguishes_empty_missing_and_occupied_paths() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let root = tmp.path();
        assert_eq!(voice_status(root), (None, None));
        assert!(!root.join("Componenti").exists());
        let pin = fixture(root)?;
        assert_eq!(inspect(root, &pin)?, State::Installed);
        // A synthetic manifest can never enable repair under the real pin.
        assert_eq!(voice_status(root), (None, Some("blocked")));
        let dir = location(root);
        let exe = dir.join("python.exe");
        fs::remove_file(&exe)?;
        assert_eq!(inspect(root, &pin)?, State::Missing("archive"));
        fs::remove_file(dir.join("speak.py"))?;
        assert!(inspect(root, &pin).is_err());
        fs::write(&exe, b"fixture")?;
        assert_eq!(inspect(root, &pin)?, State::Missing("script"));
        let meta = root.join("Componenti").join(VOICE.manifest);
        fs::remove_file(&meta)?;
        assert!(inspect(root, &pin).is_err());
        assert_eq!(voice_status(root), (None, Some("blocked")));
        fs::write(&meta, b"other")?;
        assert!(inspect(root, &pin).is_err());
        assert_eq!(fs::read(meta)?, b"other");
        Ok(())
    }

    #[test]
    fn voice_status_rejects_truncated_entries_before_offering_repair() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let root = tmp.path();
        let pin = fixture(root)?;
        let dir = location(root);
        for name in REQUIRED {
            let path = dir.join(name);
            let original = fs::read(&path)?;
            fs::write(&path, &original[..original.len() - 1])?;
            assert!(inspect(root, &pin).is_err(), "{name}");
            assert_eq!(fs::read(&path)?, &original[..original.len() - 1]);
            fs::write(path, original)?;
        }
        assert_eq!(inspect(root, &pin)?, State::Installed);
        fs::remove_file(dir.join("python.exe"))?;
        fs::write(dir.join("speak.py"), b"x")?;
        assert!(inspect(root, &pin).is_err());
        assert!(!dir.join("python.exe").exists());
        Ok(())
    }

    #[test]
    fn voice_repair_only_publishes_one_missing_and_exact_file() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let root = tmp.path();
        let pin = fixture(root)?;
        let dir = location(root);
        let script = SPEAK.replace('\r', "");
        for (name, data) in [
            ("speak.py", script.as_bytes()),
            ("python313._pth", VOICE.pth),
            ("python.exe", b"fixture".as_slice()),
        ] {
            let path = dir.join(name);
            fs::remove_file(&path)?;
            assert!(checked_tree(root, &pin, &|| true).is_err());
            assert!(fill_gap(root, &pin, name, data, &|| false).is_err());
            assert!(fill_gap(root, &pin, name, b"changed", &|| true).is_err());
            assert!(fill_gap(root, &pin, "../other", data, &|| true).is_err());
            assert!(!path.exists());
            fill_gap(root, &pin, name, data, &|| true)?;
            assert_eq!(fs::read(&path)?, data);
            assert!(checked_tree(root, &pin, &|| true).is_ok());
            assert!(fill_gap(root, &pin, name, data, &|| true).is_err());
            assert_eq!(fs::read(path)?, data);
        }
        Ok(())
    }

    #[test]
    fn voice_repair_refuses_unknown_files_and_changed_survivors() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let root = tmp.path();
        let pin = fixture(root)?;
        let dir = location(root);
        let path = dir.join("speak.py");
        let script = SPEAK.replace('\r', "");
        let attempt = || fill_gap(root, &pin, "speak.py", script.as_bytes(), &|| true);
        let other = dir.join("other");
        fs::remove_file(&path)?;
        fs::write(&other, b"preserve")?;
        assert!(attempt().is_err());
        assert_eq!(fs::read(&other)?, b"preserve");
        fs::remove_file(other)?;
        let exe = dir.join("python.exe");
        fs::write(&exe, b"changed")?;
        assert!(attempt().is_err());
        assert!(!path.exists());
        assert_eq!(fs::read(&exe)?, b"changed");
        fs::write(&exe, b"fixture")?;
        fs::write(&path, b"occupied")?;
        assert!(attempt().is_err());
        assert_eq!(fs::read(path)?, b"occupied");
        Ok(())
    }

    #[test]
    fn voice_repair_never_replaces_a_file_that_appears_after_the_audit() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let root = tmp.path();
        let pin = fixture(root)?;
        let base = root.join("Componenti");
        let target = location(root).join("python313._pth");
        fs::remove_file(&target)?;
        let keep = || {
            // The component folder initially contains only the runtime and
            // manifest. Interpose a conflicting file once staging starts.
            if !target.exists() && fs::read_dir(&base).unwrap().count() > 2 {
                fs::write(&target, b"preserve").unwrap();
            }
            true
        };
        assert!(fill_gap(root, &pin, "python313._pth", VOICE.pth, &keep).is_err());
        assert_eq!(fs::read(target)?, b"preserve");
        assert_eq!(fs::read_dir(base)?.count(), 2);
        Ok(())
    }
}
