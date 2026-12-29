//! Only inert files and a test manifest. No installed copy or interpreter.
use super::*;
use std::cell::Cell;

const ONE: &str = "serve/__pycache__/api.cpython-313.pyc";
const TWO: &str = ".venv/Scripts/site-packages/pkg/__pycache__/__init__.cpython-313.pyc";
const BYTECODE: &[u8] = b"\xf3\r\r\n\0\0\0\0inert test file";

fn fixture(root: &Path) -> Result<(PathBuf, String)> {
    let base = root.join("Componenti");
    fs::create_dir_all(&base)?;
    let dir = base.join(BASALT.family);
    let mut tree = Assembly::new(dir.clone(), BASALT)?;
    for name in [
        ".venv/Scripts/python.exe",
        "bin/basalt.exe",
        "serve/api.py",
        ".venv/Scripts/site-packages/pkg/__init__.py",
    ] {
        tree.write(name, &b"inert"[..], 5, &|| Ok(()))?;
    }
    let bytes = manifest(&tree.files)?;
    fs::write(base.join(BASALT.manifest), &bytes)?;
    for item in [ONE, TWO] {
        let file = dir.join(item);
        fs::create_dir(file.parent().unwrap())?;
        fs::write(file, BYTECODE)?;
    }
    Ok((dir, hash(&bytes)))
}

#[test]
fn cache_recovery_keeps_each_file_and_rechecks_before_and_after_moving() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let (dir, pin) = fixture(temp.path())?;
    let review = inspect(temp.path(), &pin, &|| Ok(()))?.fingerprint;
    assert!(dir.join(ONE).is_file() && dir.join(TWO).is_file());
    let confirmed = Cell::new(false);
    let verified = Cell::new(false);
    let backup = relocate(
        temp.path(),
        &pin,
        review,
        &|| Ok(()),
        &|| {
            assert!(!confirmed.replace(true));
            assert!(dir.join(ONE).exists() && dir.join(TWO).exists());
            assert!(fs::write(dir.join("serve/api.py"), b"other").is_err());
            assert!(fs::write(dir.join(ONE), b"other").is_err());
            Ok(())
        },
        &|| {
            assert!(confirmed.get());
            assert!(!dir.join(ONE).exists() && !dir.join(TWO).exists());
            assert!(fs::write(dir.join("serve/api.py"), b"other").is_err());
            verified.set(true);
            Ok(())
        },
    )?;
    assert!(verified.get());
    assert_eq!(backup.parent(), dir.parent());
    assert_ne!(backup, dir);
    assert_eq!(fs::read(backup.join(ONE))?, BYTECODE);
    assert_eq!(fs::read(backup.join(TWO))?, BYTECODE);
    assert_eq!(fs::read(dir.join("serve/api.py"))?, b"inert");
    assert!(inspect(temp.path(), &pin, &|| Ok(())).is_err());
    Ok(())
}

#[test]
fn no_recovery_for_other_files_missing_or_changed_sources_or_unknown_manifests() -> Result<()> {
    for extra in [
        "serve/debug.log",
        "serve/api.cpython-313.pyc",
        "serve/__pycache__/api.pyc",
        "serve/__pycache__/api.cpython-311.pyc",
        "serve/__pycache__/other.cpython-313.pyc",
        "serve/__pycache__/api.cpython-313.pyc.part",
        "serve/__pycache__/api.cpython-313.pyc.exe",
        "bin/__pycache__/api.cpython-313.pyc",
        "another/__pycache__/api.cpython-313.pyc",
    ] {
        let temp = tempfile::tempdir()?;
        let (dir, pin) = fixture(temp.path())?;
        let target = dir.join(extra);
        fs::create_dir_all(target.parent().unwrap())?;
        fs::write(&target, BYTECODE)?;
        assert!(inspect(temp.path(), &pin, &|| Ok(())).is_err(), "{extra}");
        assert_eq!(fs::read(target)?, BYTECODE);
        assert!(dir.join(ONE).exists() && dir.join(TWO).exists());
    }
    let temp = tempfile::tempdir()?;
    let (dir, pin) = fixture(temp.path())?;
    assert!(inspect(temp.path(), managed::basalt_manifest_pin()?, &|| Ok(())).is_err());
    fs::write(dir.join(ONE), b"other bytes with the same extension")?;
    assert!(inspect(temp.path(), &pin, &|| Ok(())).is_err());
    fs::write(dir.join(ONE), BYTECODE)?;
    fs::write(dir.join("serve/api.py"), b"other")?;
    assert!(inspect(temp.path(), &pin, &|| Ok(())).is_err());
    fs::remove_file(dir.join("serve/api.py"))?;
    assert!(inspect(temp.path(), &pin, &|| Ok(())).is_err());
    assert_eq!(fs::read(dir.join(ONE))?, BYTECODE);
    Ok(())
}

#[test]
fn changed_cache_and_interrupted_confirmation_do_not_authorize_repair() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let (dir, pin) = fixture(temp.path())?;
    let review = inspect(temp.path(), &pin, &|| Ok(()))?.fingerprint;
    let run = |before: &dyn Fn() -> Result<()>| {
        relocate(temp.path(), &pin, review, &|| Ok(()), before, &|| {
            panic!("must not publish")
        })
    };
    assert!(run(&|| anyhow::bail!("other chat")).is_err());
    assert!(dir.join(ONE).exists() && dir.join(TWO).exists());
    let mut changed = BYTECODE.to_vec();
    changed[16] ^= 1;
    fs::write(dir.join(ONE), &changed)?;
    assert!(run(&|| Ok(())).is_err());
    assert_eq!(fs::read(dir.join(ONE))?, changed);
    fs::write(dir.join(ONE), BYTECODE)?;
    fs::hard_link(dir.join(ONE), temp.path().join("outside"))?;
    assert!(run(&|| Ok(())).is_err());
    assert_eq!(fs::read(dir.join(ONE))?, BYTECODE);
    assert_eq!(fs::read(temp.path().join("outside"))?, BYTECODE);
    Ok(())
}

#[test]
fn interrupted_or_failed_final_check_rolls_back_without_overwriting_other_files() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let (dir, pin) = fixture(temp.path())?;
    let review = inspect(temp.path(), &pin, &|| Ok(()))?.fingerprint;
    let stop = Cell::new(false);
    let check = || {
        ensure!(!stop.get(), "cancelled");
        Ok(())
    };
    let result = relocate(
        temp.path(),
        &pin,
        review,
        &check,
        &|| {
            stop.set(true);
            Ok(())
        },
        &|| panic!("cancelled"),
    );
    assert!(result.is_err());
    stop.set(false);
    let result = relocate(temp.path(), &pin, review, &check, &|| Ok(()), &|| {
        assert!(!dir.join(ONE).is_file());
        anyhow::bail!("final check failed")
    });
    assert!(result.is_err());
    for item in [ONE, TWO] {
        assert_eq!(fs::read(dir.join(item))?, BYTECODE);
    }
    let result = relocate(temp.path(), &pin, review, &check, &|| Ok(()), &|| {
        fs::write(dir.join(ONE), b"unrelated file")?;
        anyhow::bail!("new file during verification")
    });
    assert!(result.is_err());
    assert_eq!(fs::read(dir.join(ONE))?, b"unrelated file");
    assert_eq!(fs::read(dir.join(TWO))?, BYTECODE);
    let base = dir.parent().unwrap();
    let backups = fs::read_dir(base)?
        .filter_map(|entry| {
            let path = entry.ok()?.path();
            (path != dir && path.join(ONE).exists()).then_some(path)
        })
        .collect::<Vec<_>>();
    assert_eq!(backups.len(), 1);
    assert_eq!(fs::read(backups[0].join(ONE))?, BYTECODE);
    Ok(())
}
