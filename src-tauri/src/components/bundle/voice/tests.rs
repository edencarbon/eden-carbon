use super::*;
use crate::components::{VOICE_ARCHIVES, group, pinned_voice_weight};
use std::io::Seek;
use zip::{ZipWriter, write::SimpleFileOptions};

mod kokoro;

#[test]
fn voice_group_is_flat_and_reserves_the_model_cdn_for_pinned_weights() -> Result<()> {
    let parts = group("voice-kit")?;
    assert_eq!(
        parts,
        [
            "voice-kit",
            "whisper",
            "whisper-turbo",
            "kokoro-lexicon",
            "kokoro-if-sara",
            "kokoro-im-nicola",
            "kokoro-af-heart",
            "kokoro-am-michael",
            "kokoro-ef-dora",
            "kokoro-em-alex",
            "kokoro-ff-siwis",
            "espeak-ng",
            "python",
            "numpy",
            "omnivision",
            "flatbuffers",
            "protobuf",
            "packaging",
        ]
    );
    assert_eq!(archives(VOICE)?, VOICE_ARCHIVES);
    assert_eq!(archives(VOICE)?.len(), VOICE.parts);
    assert_eq!(group("whisper")?, ["whisper", "whisper-tiny"]);
    assert_eq!(archives(VISION)?, group("omnivision")?);
    assert_eq!(archives(BASALT)?, group("basalt")?);
    for code in parts {
        let item = pin(code)?;
        assert_eq!(item["component"], "package");
        assert_eq!(
            pinned_voice_weight(code),
            string(item, "source").starts_with("https://huggingface.co/")
        );
        assert_ne!(VOICE_ASSETS.contains(&code), VOICE_ARCHIVES.contains(&code));
    }
    for code in [
        "",
        "kokoro-other",
        "voice-kit/",
        "whisper",
        "whisper-tiny",
        "KOKORO-IF-SARA",
    ] {
        assert!(!pinned_voice_weight(code));
    }
    assert_eq!(
        details(VOICE_MANIFEST_SHA256, VOICE)["version"],
        pin("voice-kit")?["revision"]
    );
    assert_eq!(VOICE_MANIFEST_SHA256.len(), 64);
    assert!(VOICE_MANIFEST_SHA256.bytes().all(|b| b.is_ascii_hexdigit()));
    assert_ne!(
        VOICE_MANIFEST_SHA256,
        "0".repeat(64),
        "Review and pin the assembled CarbonVoice manifest before release"
    );
    Ok(())
}

fn zip_file(name: &str) -> Result<ZipArchive<File>> {
    let mut zip = ZipWriter::new(tempfile::tempfile()?);
    zip.start_file(name, SimpleFileOptions::default())?;
    zip.write_all(b"sample")?;
    Ok(ZipArchive::new(zip.finish()?)?)
}

#[test]
fn voice_recipe_never_extracts_weights_or_the_whisper_cli_archive() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let mut tree = Assembly::new(temp.path().join(VOICE.family), VOICE)?;
    for code in VOICE_ASSETS
        .into_iter()
        .chain(["basalt", "whisper-tiny", "unknown"])
    {
        assert!(
            tree.spread(code, zip_file("foreign.dll")?, &|| Ok(()))
                .is_err()
        );
    }
    assert!(tree.files.is_empty());
    tree.spread(
        "espeak-ng",
        zip_file("espeakng_loader/espeak-ng.dll")?,
        &|| Ok(()),
    )?;
    tree.spread("python", zip_file("python313._pth")?, &|| Ok(()))?;
    assert_eq!(
        fs::read(
            tree.root
                .join("site-packages/espeakng_loader/espeak-ng.dll")
        )?,
        b"sample"
    );
    assert_eq!(fs::read(tree.root.join("python313._pth"))?, VISION.pth);
    let (name, script) = helper(VOICE).context(INVALID)?;
    assert_eq!(name, "speak.py");
    assert!(!script.contains('\r') && !script.trim().is_empty());
    assert_eq!(helper(VISION).context(INVALID)?.0, "detect.py");
    assert!(helper(BASALT).is_none());
    Ok(())
}

// The synthetic files are inert, and their test manifest is accepted only
// by this private checker. The production entry point cannot use this pin.
pub(super) fn fixture(root: &Path) -> Result<String> {
    let base = root.join("Componenti");
    fs::create_dir(&base)?;
    let mut tree = Assembly::new(location(root), VOICE)?;
    let script = SPEAK.replace('\r', "");
    for name in REQUIRED {
        let data = match name {
            "python313._pth" => VOICE.pth,
            "speak.py" => script.as_bytes(),
            _ => b"fixture",
        };
        tree.write(name, data, data.len() as u64, &|| Ok(()))?;
    }
    let bytes = manifest(&tree.files)?;
    fs::write(base.join(VOICE.manifest), &bytes)?;
    Ok(hash(&bytes))
}

#[test]
fn voice_verification_holds_the_manifest_all_files_and_their_parents() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let root = temp.path();
    let pin = fixture(root)?;
    assert!(!present(root));
    assert!(runtime(root, &|| true).is_err());
    assert!(checked_tree(root, &pin, &|| false).is_err());
    let (dir, locks) = checked_tree(root, &pin, &|| true)?;
    assert_eq!(dir, location(root));
    for name in REQUIRED {
        assert!(File::options().write(true).open(dir.join(name)).is_err());
    }
    let file = root.join("Componenti").join(VOICE.manifest);
    assert!(File::options().write(true).open(&file).is_err());
    assert!(fs::rename(dir.join("site-packages"), dir.join("swapped")).is_err());
    drop(locks);
    let extra = dir.join("unexpected");
    fs::create_dir(&extra)?;
    assert!(checked_tree(root, &pin, &|| true).is_err());
    fs::remove_dir(&extra)?;
    fs::write(&extra, b"extra")?;
    assert!(checked_tree(root, &pin, &|| true).is_err());
    fs::remove_file(&extra)?;
    fs::hard_link(dir.join("python.exe"), root.join("alias.exe"))?;
    assert!(checked_tree(root, &pin, &|| true).is_err());
    fs::remove_file(root.join("alias.exe"))?;
    fs::write(dir.join("python.exe"), b"changed")?;
    assert!(checked_tree(root, &pin, &|| true).is_err());
    fs::write(dir.join("python.exe"), b"fixture")?;
    assert!(checked_tree(root, &pin, &|| true).is_ok());
    fs::write(file, b"{}")?;
    assert!(checked_tree(root, &pin, &|| true).is_err());
    Ok(())
}

#[test]
fn voice_probes_are_read_only_and_large_hashes_are_cancellable() -> Result<()> {
    use std::cell::Cell;
    let temp = tempfile::tempdir()?;
    let root = temp.path();
    let mut buf = [0; 8];
    assert!(!present(root));
    assert!(runtime(root, &|| true).is_err());
    for code in [
        "voice-kit",
        "whisper",
        "espeak-ng",
        "../other",
        "kokoro-ff-siwis",
    ] {
        assert!(asset(root, code, &|| true, &mut buf).is_err());
    }
    assert!(!root.join("Componenti").exists());
    let file = root.join("sample");
    let bytes = [42; 256];
    fs::write(&file, bytes)?;
    let digest = hash(&bytes);
    let checks = Cell::new(0);
    let check = || {
        checks.set(checks.get() + 1);
        checks.get() < 4
    };
    let error = verified_file(&file, 256, &digest, &check, &mut buf).unwrap_err();
    assert_eq!(error.to_string(), INTERRUPTED);
    assert!(verified_file(&file, 256, &digest, &|| true, &mut buf).is_ok());
    assert!(verified_file(&file, 256, &hash(b"tamper"), &|| true, &mut buf).is_err());
    assert!(verified_file(&file, 255, &digest, &|| true, &mut buf).is_err());
    assert!(File::options().write(true).open(&file).is_ok());
    Ok(())
}

#[test]
fn voice_consent_and_an_intact_set_are_required_before_publication() -> Result<()> {
    use crate::util::{set, setting};
    use std::time::Duration;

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
    let s = Service::open(
        root.clone(),
        temp.path().join("Unused"),
        true,
        Box::new(|_| {}),
    )?;
    let result = (|| -> Result<()> {
        let state = s.component_action("component.status", &json!({}))?;
        assert_eq!(state["groups"]["voice-kit"], json!(group("voice-kit")?));
        assert!(state["installed"]["voice-kit"].is_null());
        assert!(state.get("voiceIssue").is_none());
        let denied = json!({"code":"voice-kit","repair":"script"});
        assert_eq!(
            s.component_action("component.install", &denied)
                .unwrap_err()
                .to_string(),
            "Conferma prima di procedere"
        );
        for repair in ["script", "path", "python", "archive", "blocked", "../other"] {
            let args = json!({"code":"voice-kit","consent":true,"repair":repair});
            assert!(s.component_action("component.install", &args).is_err());
        }
        for action in ["component.install", "component.verify", "component.import"] {
            let error = s
                .component_action(action, &json!({"code":"voice-kit"}))
                .unwrap_err();
            assert_eq!(error.to_string(), "Conferma prima di procedere");
        }
        let args = json!({"code":"voice-kit","consent":true});
        for action in ["component.install", "component.verify"] {
            let error = s.component_action(action, &args).unwrap_err();
            assert!(error.to_string().ends_with(" · scarica prima il pacchetto"));
        }
        let target = s.download_path(pin("voice-kit")?)?;
        fs::write(&target, b"preserve")?;
        let error = s.component_action("component.install", &args).unwrap_err();
        assert_eq!(error.to_string(), "Pacchetto modificato o danneggiato");
        assert_eq!(fs::read(&target)?, b"preserve");
        assert!(!location(&root).exists());
        assert!(!root.join("Componenti").join(VOICE.manifest).exists());
        assert!(s.component_action("component.status", &json!({}))?["stage"] == "");
        fs::create_dir(location(&root))?;
        let other = location(&root).join("other");
        fs::write(&other, b"preserve")?;
        let state = s.component_action("component.status", &json!({}))?;
        assert!(state["installed"]["voice-kit"].is_null());
        assert_eq!(state["voiceIssue"], "blocked");
        let args = json!({"code":"voice-kit","consent":true,"repair":"script"});
        assert!(s.component_action("component.install", &args).is_err());
        assert_eq!(fs::read(other)?, b"preserve");
        assert!(!location(&root).join("speak.py").exists());
        Ok(())
    })();
    s.close();
    ensure!(s.wait_for_worker_exit(Duration::from_secs(5)));
    drop(s);
    result?;
    temp.close()?;
    Ok(())
}

// Compute an independent inventory from the seven locally approved archives.
// No extraction, service, network, profile opening, interpreter or model load.
// A mismatch prints only the digest for review. It can never update the pin.
#[test]
#[ignore = "EDEN_TEST_VOICE_ARCHIVES must identify an isolated folder with seven approved archives"]
fn voice_archive_manifest_matches_the_compiled_pin() -> Result<()> {
    let folder = PathBuf::from(
        std::env::var_os("EDEN_TEST_VOICE_ARCHIVES").context("EDEN_TEST_VOICE_ARCHIVES")?,
    );
    let _parents = pin_directories(&folder)?;
    let mut inventory = Inventory::new();
    let mut buf = vec![0; BLOCK];
    for code in VOICE_ARCHIVES {
        let item = pin(code)?;
        let mut file = verified_file(
            &folder.join(string(item, "file")),
            item["bytes"].as_u64().context(INVALID)?,
            string(item, "id"),
            &|| true,
            &mut buf,
        )?;
        file.rewind()?;
        let mut zip = ZipArchive::new(file)?;
        ensure!(zip.len() < 15_000, INVALID);
        for i in 0..zip.len() {
            let entry = zip.by_index(i)?;
            ensure!(
                entry.enclosed_name().is_some() && !entry.is_symlink() && !entry.encrypted(),
                INVALID
            );
            if entry.is_dir() {
                continue;
            }
            ensure!(
                safe_name(entry.name()) && entry.size() < MAX_ARCHIVE,
                INVALID
            );
            let name = if code == "python" {
                entry.name().to_owned()
            } else {
                format!("site-packages/{}", entry.name())
            };
            let signature = if name == "python313._pth" {
                (VOICE.pth.len() as u64, hash(VOICE.pth))
            } else {
                let size = entry.size();
                let mut digest = Sha256::new();
                let mut source = entry.take(size + 1);
                let mut count = 0;
                loop {
                    let n = source.read(&mut buf)?;
                    if n == 0 {
                        break;
                    }
                    digest.update(&buf[..n]);
                    count += n as u64;
                }
                ensure!(count == size, INVALID);
                (size, format!("{:x}", digest.finalize()))
            };
            ensure!(inventory.insert(name, signature).is_none(), INVALID);
        }
    }
    let script = SPEAK.replace('\r', "");
    ensure!(
        inventory
            .insert(
                "speak.py".into(),
                (script.len() as u64, hash(script.as_bytes()))
            )
            .is_none(),
        INVALID
    );
    ensure!(
        REQUIRED.iter().all(|name| inventory.contains_key(*name)),
        INVALID
    );
    let bytes = manifest(&inventory)?;
    let digest = hash(&bytes);
    eprintln!(
        "CarbonVoice-1 · {} files · {} manifest bytes · SHA-256 {digest}",
        inventory.len(),
        bytes.len()
    );
    assert_eq!(digest, VOICE_MANIFEST_SHA256);
    Ok(())
}
