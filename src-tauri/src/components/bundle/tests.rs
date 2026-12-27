use super::*;
use crate::util::{set, setting, string};
use std::{cell::Cell, os::windows::fs::symlink_file};
use zip::{ZipWriter, write::SimpleFileOptions};

fn archive(entries: &[(&str, &[u8])]) -> Result<ZipArchive<File>> {
    let mut zip = ZipWriter::new(tempfile::tempfile()?);
    for (name, data) in entries {
        zip.start_file(*name, SimpleFileOptions::default())?;
        zip.write_all(data)?;
    }
    Ok(ZipArchive::new(zip.finish()?)?)
}

#[test]
fn manifest_matches_video_runtime_sorted_json() -> Result<()> {
    let files = BTreeMap::from([
        ("é/😀.txt".into(), (12, "second".into())),
        ("a".into(), (2, "first".into())),
    ]);
    let expected = r#"{"a": [2, "first"], "\u00e9/\ud83d\ude00.txt": [12, "second"]}"#;
    assert_eq!(manifest(&files)?, expected.as_bytes());
    assert_eq!(
        managed::basalt_manifest_pin()?,
        "e337b4003afc2c8b00a8652bfea6be576b8fa678e467cd457405b307f298af1e"
    );
    Ok(())
}

#[test]
fn isolated_python_and_wheels_have_fixed_destinations_and_never_overwrite() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let mut tree = Assembly::new(temp.path().join(BASALT.family), BASALT)?;
    let check = || Ok(());
    tree.spread(
        "basalt",
        archive(&[("basalt-v0.11.0-windows-x64/bin/test", b"sample")])?,
        &check,
    )?;
    tree.spread(
        "python",
        archive(&[("python313._pth", b"unused"), ("python313.zip", b"stdlib")])?,
        &check,
    )?;
    tree.spread("numpy", archive(&[("n/a", b"wheel")])?, &check)?;
    assert_eq!(fs::read(tree.root.join("bin/test"))?, b"sample");
    let runtime = tree.root.join(BASALT.python);
    assert_eq!(
        fs::read(runtime.join("python313._pth"))?,
        b"python313.zip\r\n.\r\nsite-packages\r\n..\\..\\\r\n"
    );
    assert_eq!(fs::read(runtime.join("site-packages/n/a"))?, b"wheel");
    assert_eq!(tree.files["bin/test"], (6, hash(b"sample")));
    assert!(
        tree.spread("basalt", archive(&[("wrong/bin/test", b"x")])?, &check)
            .is_err()
    );
    assert!(tree.write("bin/test", &b"x"[..], 1, &check).is_err());
    assert_eq!(fs::read(tree.root.join("bin/test"))?, b"sample");
    let cuda = archive(&[("unexpected", b"x"), ("cudart64_13.dll", b"wrong")])?;
    assert!(tree.spread("basalt-cuda", cuda, &check).is_err());
    assert!(absent(&tree.root.join("bin/unexpected")));
    Ok(())
}

#[test]
fn reject_unsafe_members_and_interrupt_large_entries() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let mut tree = Assembly::new(temp.path().join(BASALT.family), BASALT)?;
    for unsafe_name in [
        "",
        "/name",
        "a//b",
        ".",
        "a/../b",
        "C:/file",
        "dir\\file",
        "n:stream",
        "name.",
        "NUL.txt",
        "com1",
        "LPT².log",
        "x/aux ",
        "x/\0",
    ] {
        assert!(!safe_name(unsafe_name));
    }
    let check = || Ok(());
    assert!(tree.write("short", &b"x"[..], 2, &check).is_err());
    assert!(tree.write("long", &b"xx"[..], 1, &check).is_err());
    let data = vec![b'x'; tree.buffer.len() + 1];
    let calls = Cell::new(0);
    let cancelled = tree.write("partial", &data[..], data.len() as u64, &|| {
        calls.set(calls.get() + 1);
        ensure!(calls.get() < 2, "cancel");
        Ok(())
    });
    assert_eq!(cancelled.unwrap_err().to_string(), "cancel");
    assert!(tree.files.is_empty());
    assert!(absent(&temp.path().join(BASALT.manifest)));
    Ok(())
}

#[test]
fn interruption_leaves_only_a_resumable_manifest_and_never_replaces_a_runtime() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let base = temp.path();
    let stage = base.join("stage");
    let target = base.join(BASALT.family);
    fs::create_dir(&stage)?;
    let mut tree = Assembly::new(stage.join(BASALT.family), BASALT)?;
    fs::write(stage.join(BASALT.family).join("synthetic"), b"keep")?;
    let pin = hash(b"{}");
    fs::write(stage.join(BASALT.manifest), b"changed")?;
    assert!(commit(&mut tree, base, &pin, &|| Ok(())).is_err());
    assert!(absent(&base.join(BASALT.manifest)));
    fs::write(stage.join(BASALT.manifest), b"{}")?;
    let interrupted = commit(&mut tree, base, &pin, &|| {
        ensure!(absent(&base.join(BASALT.manifest)), "cancel");
        Ok(())
    });
    assert_eq!(interrupted.unwrap_err().to_string(), "cancel");
    assert!(absent(&target));
    assert_eq!(fs::read(base.join(BASALT.manifest))?, b"{}");
    assert!(available(base, &hash(b"other"), BASALT).is_err());
    commit(&mut tree, base, &pin, &|| Ok(()))?;
    assert!(available(base, &pin, BASALT).is_err());
    fs::create_dir(stage.join(BASALT.family))?;
    assert!(publish(&stage.join(BASALT.family), &target).is_err());
    assert_eq!(fs::read(target.join("synthetic"))?, b"keep");
    Ok(())
}

#[test]
fn reject_manifest_aliases_and_dangling_targets() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let base = temp.path();
    let original = base.join("original");
    let pin = hash(b"{}");
    fs::write(&original, b"{}")?;
    fs::hard_link(&original, base.join(BASALT.manifest))?;
    assert!(available(base, &pin, BASALT).is_err());
    fs::remove_file(base.join(BASALT.manifest))?;
    if symlink_file(base.join("missing"), base.join(BASALT.family)).is_ok() {
        assert!(available(base, &pin, BASALT).is_err());
    }
    assert_eq!(fs::read(&original)?, b"{}");
    Ok(())
}

#[test]
#[ignore = "EDEN_TEST_BASALT_BUNDLE must point to the 14 approved archives in an isolated folder"]
fn approved_archives_install_offline_without_launch() -> Result<()> {
    let src = PathBuf::from(
        std::env::var_os("EDEN_TEST_BASALT_BUNDLE").context("EDEN_TEST_BASALT_BUNDLE")?,
    );
    let _pins = pin_directories(&src)?;
    let mut sources = Vec::new();
    for code in super::super::group("basalt")? {
        let item = super::super::pin(code)?;
        let file = locked_local_input(&src.join(string(item, "file")))?;
        single_file(&file)?;
        sources.push(file);
    }
    ensure!(sources.len() == 14);
    let temp = tempfile::tempdir()?;
    let root = temp.path().join("Data");
    fs::create_dir(&root)?;
    {
        let db = crate::store::init(&root)?;
        let mut profile = setting(&db, "profile");
        profile["offline"] = true.into();
        profile["gpuMonitor"] = false.into();
        set(&db, "profile", &profile)?;
    }
    let s = Service::open(root, temp.path().join("NoEngine"), true, Box::new(|_| {}))?;
    let result = (|| -> Result<()> {
        assert!(record(&s, BASALT).is_none());
        assert!(
            s.component_action("component.install", &json!({"code":"basalt"}))
                .is_err()
        );
        {
            let _step = s.begin_installer("basalt")?;
            let archive = s.import_parts(vec!["basalt"], &src)?;
            assert_eq!(archive, json!(["basalt"]));
            let count: i64 = s
                .conn()?
                .query_row("SELECT count(*) FROM transfers", [], |row| row.get(0))?;
            assert_eq!(count, 1, "Archive-only must not import any dependencies");
            assert!(!s.managed_installed());
            let imported = s.import_packages("basalt", &src)?;
            assert_eq!(imported.as_array().unwrap().len(), sources.len());
            let cuda = super::super::pin("basalt-cuda")?;
            let id = string(cuda, "id");
            let receipt: String =
                s.conn()?
                    .query_row("SELECT meta FROM transfers WHERE id=?", [id], |row| {
                        row.get(0)
                    })?;
            assert_eq!(
                serde_json::from_str::<Value>(&receipt)?,
                crate::models::catalog_item(id)?
            );
        }
        let args = json!({"code":"basalt","consent":true});
        let installed = s.component_action("component.install", &args)?;
        assert_eq!(installed["hash"], managed::basalt_manifest_pin()?);
        assert_eq!(installed["result"], BASALT.success);
        assert!(s.managed_installed());
        assert_eq!(record(&s, BASALT).unwrap()["hash"], installed["hash"]);
        let state = s.component_action("component.status", &json!({}))?;
        assert_eq!(state["installed"]["basalt"]["version"], "0.11.0");
        assert_eq!(state["groups"]["basalt"].as_array().unwrap().len(), 14);
        assert_eq!(state["packageIssues"], json!({}));
        assert_eq!(
            s.component_action("component.verify", &args)?,
            BASALT.success
        );
        assert!(s.component_action("component.install", &args).is_err());
        assert!(!s.managed.busy());
        Ok(())
    })();
    s.close();
    s.wait_for_worker_exit(std::time::Duration::from_secs(2));
    drop(s);
    result?;
    temp.close()?;
    Ok(())
}

#[test]
fn vision_layout_keeps_python_and_packages_private() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let mut tree = Assembly::new(temp.path().join(VISION.family), VISION)?;
    tree.spread(
        "python",
        archive(&[("python313._pth", b"untrusted"), ("python.exe", b"stub")])?,
        &|| Ok(()),
    )?;
    tree.spread(
        "omnivision",
        archive(&[("onnxruntime/host", b"cpu")])?,
        &|| Ok(()),
    )?;
    assert_eq!(fs::read(tree.root.join("python313._pth"))?, VISION.pth);
    assert_eq!(
        fs::read(tree.root.join("site-packages/onnxruntime/host"))?,
        b"cpu"
    );
    assert!(!tree.root.join("site-packages/python.exe").exists());
    assert!(!tree.root.join(".venv").exists());
    assert_ne!(
        managed::vision_manifest_pin()?,
        managed::basalt_manifest_pin()?
    );
    assert!(
        tree.spread("omnivision", archive(&[("../outside", b"x")])?, &|| Ok(()))
            .is_err()
    );
    Ok(())
}

#[test]
#[ignore = "EDEN_TEST_OMNI_BUNDLE must point to the six approved archives in an isolated folder"]
fn vision_archives_install_offline_without_launch() -> Result<()> {
    let src =
        PathBuf::from(std::env::var_os("EDEN_TEST_OMNI_BUNDLE").context("EDEN_TEST_OMNI_BUNDLE")?);
    let _pins = pin_directories(&src)?;
    let mut sources = Vec::new();
    for code in super::super::group("omnivision")? {
        let item = super::super::pin(code)?;
        let file = locked_local_input(&src.join(string(item, "file")))?;
        single_file(&file)?;
        sources.push(file);
    }
    ensure!(sources.len() == 6);
    let temp = tempfile::tempdir()?;
    let root = temp.path().join("Data");
    fs::create_dir(&root)?;
    {
        let db = crate::store::init(&root)?;
        let mut profile = setting(&db, "profile");
        profile["offline"] = true.into();
        profile["gpuMonitor"] = false.into();
        set(&db, "profile", &profile)?;
    }
    let s = Service::open(root, temp.path().join("NoEngine"), true, Box::new(|_| {}))?;
    let result = (|| -> Result<()> {
        assert!(record(&s, VISION).is_none());
        let args = json!({"code":"omnivision","consent":true});
        assert!(s.component_action("component.install", &args).is_err());
        assert!(record(&s, VISION).is_none());
        {
            let _step = s.begin_installer("omnivision")?;
            let imported = s.import_packages("omnivision", &src)?;
            assert_eq!(imported.as_array().unwrap().len(), sources.len());
        }
        assert!(
            s.component_action("component.install", &json!({"code":"omnivision"}))
                .is_err()
        );
        let out = s.component_action("component.install", &args)?;
        assert_eq!(out["hash"], managed::vision_manifest_pin()?);
        assert_eq!(out["version"], "1.32.0");
        assert_eq!(out["result"], VISION.success);
        let inventory = s.component_action("component.status", &json!({}))?;
        assert_eq!(inventory["installed"]["omnivision"]["hash"], out["hash"]);
        assert_eq!(
            inventory["groups"]["omnivision"].as_array().unwrap().len(),
            6
        );
        assert!(inventory["installed"]["basalt"].is_null());
        assert!(inventory["installed"]["python"].is_null());
        assert!(!s.managed_installed());
        assert_eq!(
            s.component_action("component.verify", &args)?,
            VISION.success
        );
        assert!(s.component_action("component.install", &args).is_err());
        let path = s.root.join("Componenti").join(VISION.family);
        assert!(!path.join("icon_detect").exists());
        assert_eq!(fs::read(path.join("python313._pth"))?, VISION.pth);
        let script = path.join("detect.py");
        assert_eq!(fs::read_to_string(&script)?, HELPER.replace('\r', ""));
        let locks = managed::verify_vision_bundle(&s.root, &|| true)?;
        assert_eq!(locks.len(), 1412);
        assert!(File::options().write(true).open(&script).is_err());
        drop(locks);
        fs::write(&script, b"tampered test data")?;
        assert!(s.component_action("component.verify", &args).is_err());
        assert!(managed::verify_vision_bundle(&s.root, &|| true).is_err());
        assert!(s.component_action("component.install", &args).is_err());
        assert_eq!(fs::read(&script)?, b"tampered test data");
        Ok(())
    })();
    s.close();
    s.wait_for_worker_exit(std::time::Duration::from_secs(2));
    drop(s);
    result?;
    temp.close()?;
    Ok(())
}
