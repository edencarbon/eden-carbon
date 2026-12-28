//! Inert files and a local test pin. None of these fixtures can authorize
//! the production API, launch an executable or read personal installations.
use super::*;

fn fixture(root: &Path) -> Result<String> {
    let base = root.join("Componenti");
    fs::create_dir(&base)?;
    let mut tree = Assembly::new(base.join(VISION.family), VISION)?;
    let script = source()?;
    for name in CORE
        .into_iter()
        .chain([SCRIPT, "site-packages/pkg/module.py"])
    {
        let data = match name {
            "python313._pth" => VISION.pth,
            SCRIPT => script.as_bytes(),
            _ => b"fixture",
        };
        tree.write(name, data, data.len() as u64, &|| Ok(()))?;
    }
    let bytes = manifest(&tree.files)?;
    fs::write(base.join(VISION.manifest), &bytes)?;
    Ok(hash(&bytes))
}

fn attempt(root: &Path, pin: &str) -> Result<()> {
    restore(root, pin, &|| Ok(()), &|| Ok(()))
}

#[test]
fn polling_distinguishes_empty_occupied_and_a_single_missing_script() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let root = temp.path();
    assert_eq!(vision_status(root), (None, None));
    let base = root.join("Componenti");
    assert!(!base.exists());
    let pin = fixture(root)?;
    let dir = base.join(VISION.family);
    let target = dir.join(SCRIPT);
    let inspect_local = || inspect_with(root, || Ok(pin.as_str()));
    assert_eq!(inspect_local()?, State::Installed(&pin));
    // The production status never accepts a synthetic manifest.
    assert_eq!(vision_status(root), (None, Some("blocked")));
    fs::remove_file(&target)?;
    assert_eq!(inspect_local()?, State::MissingScript(&pin));
    assert!(!target.exists());
    fs::write(&target, b"preserve")?;
    assert_eq!(inspect_local()?, State::Damaged);
    assert!(attempt(root, &pin).is_err());
    assert_eq!(fs::read(&target)?, b"preserve");
    fs::remove_file(&target)?;
    fs::remove_file(dir.join("python.exe"))?;
    assert_eq!(inspect_local()?, State::Damaged);
    assert!(attempt(root, &pin).is_err());
    let marker = base.join(VISION.manifest);
    fs::remove_file(&marker)?;
    assert_eq!(vision_status(root), (None, Some("blocked")));
    fs::write(&marker, b"other")?;
    assert!(attempt(root, &pin).is_err());
    assert_eq!(fs::read(marker)?, b"other");
    assert!(!target.exists());
    Ok(())
}

#[test]
fn polling_checks_both_imports_before_offering_use_or_script_repair() -> Result<()> {
    for name in [
        "site-packages/numpy/__init__.py",
        "site-packages/onnxruntime/__init__.py",
    ] {
        let temp = tempfile::tempdir()?;
        let root = temp.path();
        let pin = fixture(root)?;
        let dir = root.join("Componenti").join(VISION.family);
        let path = dir.join(name);
        let inspect_local = || inspect_with(root, || Ok(pin.as_str()));
        assert_eq!(inspect_local()?, State::Installed(&pin));

        let alias = root.join("alias");
        fs::hard_link(&path, &alias)?;
        assert_eq!(inspect_local()?, State::Damaged);
        fs::remove_file(alias)?;
        fs::write(&path, b"changed")?; // same length as the fixture
        assert_eq!(inspect_local()?, State::Damaged);
        fs::write(&path, b"short")?;
        assert_eq!(inspect_local()?, State::Damaged);
        fs::remove_file(&path)?;
        assert_eq!(inspect_local()?, State::Damaged);
        let parent = path.parent().context(INVALID)?;
        fs::remove_dir(parent)?;
        assert_eq!(inspect_local()?, State::Damaged);

        let script = dir.join(SCRIPT);
        fs::remove_file(&script)?;
        assert_eq!(inspect_local()?, State::Damaged);
        assert!(attempt(root, &pin).is_err());
        assert!(!parent.exists() && !script.exists());
    }
    Ok(())
}

#[test]
fn repair_requires_the_exact_bundled_script_and_retains_all_other_bytes() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let root = temp.path();
    let pin = fixture(root)?;
    let base = root.join("Componenti");
    let dir = base.join(VISION.family);
    let target = dir.join(SCRIPT);
    let marker = base.join(VISION.manifest);
    let original = fs::read(&marker)?;
    fs::remove_file(&target)?;
    let mut old: Inventory = serde_json::from_slice(&original)?;
    old.insert(SCRIPT.into(), (3, hash(b"old")));
    let legacy = manifest(&old)?;
    fs::write(&marker, &legacy)?;
    let other_pin = hash(&legacy);
    assert_eq!(
        inspect_with(root, || Ok(other_pin.as_str()))?,
        State::Damaged
    );
    assert!(attempt(root, &other_pin).is_err());
    assert!(attempt(root, &pin).is_err());
    fs::write(&marker, &original)?;
    assert!(!target.exists());
    attempt(root, &pin)?;
    assert_eq!(fs::read_to_string(&target)?, HELPER.replace('\r', ""));
    assert_eq!(fs::read(&marker)?, original);
    assert_eq!(fs::read(dir.join("python.exe"))?, b"fixture");
    assert_eq!(
        fs::read(dir.join("site-packages/pkg/module.py"))?,
        b"fixture"
    );
    assert_eq!(
        inspect_with(root, || Ok(pin.as_str()))?,
        State::Installed(&pin)
    );
    assert!(attempt(root, &pin).is_err());
    assert_eq!(fs::read_dir(base)?.count(), 2);
    Ok(())
}

#[test]
fn repair_blocks_extra_files_aliases_and_a_changed_survivor_of_the_same_size() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let root = temp.path();
    let pin = fixture(root)?;
    let dir = root.join("Componenti").join(VISION.family);
    let target = dir.join(SCRIPT);
    fs::remove_file(&target)?;
    let extra = dir.join("extra");
    fs::create_dir(&extra)?;
    assert!(attempt(root, &pin).is_err());
    fs::remove_dir(&extra)?;
    fs::write(&extra, b"keep")?;
    assert!(attempt(root, &pin).is_err());
    assert_eq!(fs::read(&extra)?, b"keep");
    fs::remove_file(&extra)?;
    let module = dir.join("site-packages/pkg/module.py");
    let alias = root.join("alias");
    fs::hard_link(&module, &alias)?;
    assert!(attempt(root, &pin).is_err());
    fs::remove_file(alias)?;
    fs::write(&module, b"changed")?;
    assert!(attempt(root, &pin).is_err());
    assert_eq!(fs::read(module)?, b"changed");
    assert!(!target.exists());
    Ok(())
}

#[test]
fn cancellation_or_a_new_target_after_verification_never_overwrites_a_file() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let root = temp.path();
    let pin = fixture(root)?;
    let base = root.join("Componenti");
    let dir = base.join(VISION.family);
    let target = dir.join(SCRIPT);
    fs::remove_file(&target)?;
    let stop = || -> Result<()> { anyhow::bail!("cancelled") };
    assert!(restore(root, &pin, &stop, &|| Ok(())).is_err());
    assert!(restore(root, &pin, &|| Ok(()), &stop).is_err());
    assert!(!target.exists());
    assert_eq!(fs::read_dir(&base)?.count(), 2);
    let race = || -> Result<()> {
        for path in [
            base.join(VISION.manifest),
            dir.join("site-packages/pkg/module.py"),
        ] {
            assert!(File::options().write(true).open(path).is_err());
        }
        fs::write(&target, b"preserve")?;
        Ok(())
    };
    assert!(restore(root, &pin, &|| Ok(()), &race).is_err());
    assert_eq!(fs::read(target)?, b"preserve");
    assert_eq!(fs::read_dir(base)?.count(), 2);
    Ok(())
}

#[test]
fn pause_before_publication_and_pause_during_recheck_have_distinct_outcomes() -> Result<()> {
    let (_temp, app) = crate::voice::isolated_voice_fixture()?;
    let _step = app.begin_installer("test")?;
    let root = &app.root;
    let pin = fixture(root)?;
    let base = root.join("Componenti");
    let target = base.join(VISION.family).join(SCRIPT);
    let original = fs::read(&target)?;
    fs::remove_file(&target)?;
    let check = repair_guard(&app, STOPPED);
    let pause = || -> Result<()> {
        app.paused.store(true, SeqCst);
        Ok(())
    };
    let error = restore(root, &pin, &check, &pause).unwrap_err();
    assert_eq!(error.to_string(), STOPPED);
    assert!(!target.exists());
    assert_eq!(fs::read_dir(&base)?.count(), 2);

    app.paused.store(false, SeqCst);
    assert_eq!(check().unwrap_err().to_string(), STOPPED);
    let retry = repair_guard(&app, STOPPED);
    restore(root, &pin, &retry, &|| Ok(()))?;
    let verify = repair_guard(&app, VERIFY_STOPPED);
    pause()?;
    let error = validate_with(root, VISION, &verify).unwrap_err();
    assert_eq!(error.to_string(), VERIFY_STOPPED);
    app.paused.store(false, SeqCst);
    assert_eq!(verify().unwrap_err().to_string(), VERIFY_STOPPED);
    assert_eq!(fs::read(&target)?, original);
    assert_eq!(
        inspect_with(root, || Ok(pin.as_str()))?,
        State::Installed(&pin)
    );
    assert!(app.transfers.lock().unwrap().is_empty());
    Ok(())
}

#[test]
fn verification_poll_remembers_pause_or_local_stop_between_two_blocks() -> Result<()> {
    for pause in [true, false] {
        let (_temp, app) = crate::voice::isolated_voice_fixture()?;
        let _step = app.begin_installer("test")?;
        let file = app.root.join("inert.bin");
        let bytes = b"three small blocks";
        fs::write(&file, bytes)?;
        let verify = repair_guard(&app, VERIFY_STOPPED);
        let polls = Cell::new(0);
        let check = || {
            polls.set(polls.get() + 1);
            if polls.get() == 2 {
                if pause {
                    app.paused.store(true, SeqCst);
                } else {
                    app.component_action("component.stop", &json!({}))?;
                }
            }
            verify()
        };
        let entry = (bytes.len() as u64, hash(bytes));
        let error = verify_file(&file, entry, &mut [0; 6], &check).unwrap_err();
        assert_eq!(error.to_string(), VERIFY_STOPPED);
        assert_eq!(polls.get(), 2);
        app.paused.store(false, SeqCst);
        assert_eq!(verify().unwrap_err().to_string(), VERIFY_STOPPED);
        assert_eq!(fs::read(file)?, bytes);
    }
    Ok(())
}

#[test]
fn repair_is_scoped_explicit_and_never_uses_an_unrecognized_installation() -> Result<()> {
    // Reuse an in-memory service without a worker, device probes or media.
    let (_temp, app) = crate::voice::isolated_voice_fixture()?;
    let project = setting(&*app.conn()?, "project");
    let chat = setting(
        &*app.conn()?,
        &format!("chat:{}", project.as_str().context(INVALID)?),
    );
    let args = json!({
        "project":project, "chat":chat, "code":"omnivision", "repair":"script", "consent":true
    });
    confirm(&app, &args)?;
    for (field, value) in [
        ("chat", json!("a".repeat(32))),
        ("project", json!("b".repeat(32))),
        ("consent", json!(false)),
        ("repair", json!("path")),
        ("repair", json!("../detect.py")),
        ("file", json!("other")),
    ] {
        let mut bad = args.clone();
        bad[field] = value;
        assert!(confirm(&app, &bad).is_err());
        assert!(app.component_action("component.install", &bad).is_err());
    }
    assert!(app.component_action("component.install", &args).is_err());
    let base = app.root.join("Componenti");
    assert!(!base.exists());
    let _pin = fixture(&app.root)?;
    let target = base.join(VISION.family).join(SCRIPT);
    fs::remove_file(&target)?;
    assert!(app.component_action("component.install", &args).is_err());
    assert!(app.component_action("component.verify", &args).is_err());
    let state = app.component_action("component.status", &json!({}))?;
    assert_eq!(state["visionIssue"], "blocked");
    assert!(state["installed"]["omnivision"].is_null());
    assert!(!target.exists());
    assert!(app.transfers.lock().unwrap().is_empty());
    Ok(())
}
