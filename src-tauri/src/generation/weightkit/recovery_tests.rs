use super::super::comfypack::{self, Intent};
use super::*;
use std::{fs, io::Write, path::PathBuf, sync::atomic::AtomicU8};

fn fixture() -> Result<Value> {
    let recipe = Recipe::Image;
    Source::for_recipe(recipe).item(recipe, &recipe.weights()[0])
}

#[test]
fn weight_recovery_accepts_only_the_full_native_snapshot() -> Result<()> {
    for recipe in [Recipe::Image, Recipe::Video] {
        for weight in recipe.weights() {
            let item = Source::for_recipe(recipe).item(recipe, weight)?;
            assert_eq!(pinned(&item)?.sha256, weight.sha256);
            for (key, changed) in [
                ("repo", json!("other/model")),
                ("revision", json!("main")),
                ("file", json!("other.safetensors")),
                ("bytes", json!(5)),
                ("weightkit", json!(false)),
                ("external", json!(false)),
                ("source", json!("https://example.invalid/")),
                ("ticket", json!("stale")),
            ] {
                let mut invalid = item.clone();
                invalid[key] = changed;
                assert!(pinned(&invalid).is_err());
            }
        }
    }
    Ok(())
}

#[test]
fn weight_writer_checks_the_original_offset_before_restart_or_append() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let item = fixture()?;
    let path = temp.path().join(format!("{}.part", pinned(&item)?.sha256));
    comfypack::writer(&item, &path, 0, 0)?.write_all(b"old")?;
    // A reply to a stale range cannot truncate the changed partial even if
    // the server ignored Range and responded with HTTP 200.
    assert!(comfypack::writer(&item, &path, 2, 0).is_err());
    assert!(comfypack::writer(&item, &path, 2, 2).is_err());
    assert_eq!(fs::read(&path)?, b"old");
    comfypack::writer(&item, &path, 3, 3)?.write_all(b"er")?;
    assert_eq!(fs::read(&path)?, b"older");
    comfypack::writer(&item, &path, 5, 0)?.write_all(b"new")?;
    assert_eq!(fs::read(&path)?, b"new");
    let other = temp.path().join("other.bin");
    if fs::hard_link(&path, &other).is_ok() {
        assert!(comfypack::writer(&item, &path, 3, 0).is_err());
        assert!(comfypack::discard(&item, &path).is_err());
        assert_eq!(fs::read(other)?, b"new");
    }
    Ok(())
}

#[test]
fn failed_cancellation_reports_remaining_bytes_and_can_be_retried() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let s = Service::open(
        temp.path().join("test"),
        PathBuf::new(),
        false,
        Box::new(|_| {}),
    )?;
    s.offline.store(true, SeqCst);
    let item = fixture()?;
    let id = pinned(&item)?.sha256;
    let target = s.download_path(&item)?;
    let part = target.with_file_name(format!("{id}.part"));
    fs::write(&part, b"one")?;
    s.transfer_update(&item, 3, "paused", "", 0.)?;
    let held = crate::media::generated::locked_model(&part)?;
    let request = json!({"id": id});
    assert!(s.dispatch("download.cancel", &request).is_err());
    assert!(s.conn()?.has_row(
        "SELECT 1 FROM transfers WHERE id=? AND state='error' AND done=3",
        [id]
    )?);
    assert_eq!(fs::read(&part)?, b"one");
    assert!(!s.transfers.lock().unwrap().contains_key(id));
    drop(held);
    s.dispatch("download.cancel", &request)?;
    assert!(!part.exists() && !target.exists());
    assert!(s.conn()?.has_row(
        "SELECT 1 FROM transfers WHERE id=? AND state='cancelled' AND done=0",
        [id]
    )?);
    assert!(
        s.prepare_comfy_transfer(&item, Intent::Resume, &target, &part)
            .is_err()
    );
    assert!(
        s.prepare_comfy_transfer(&item, Intent::Recheck, &target, &part)
            .is_err()
    );
    s.close();
    Ok(())
}

#[test]
fn local_action_rejects_missing_consent_paths_and_incomplete_data_without_a_worker() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let s = Service::open(
        temp.path().join("test"),
        PathBuf::new(),
        false,
        Box::new(|_| {}),
    )?;
    s.offline.store(true, SeqCst);
    let item = fixture()?;
    let id = pinned(&item)?.sha256;
    let target = s.download_path(&item)?;
    let part = target.with_file_name(format!("{id}.part"));
    fs::write(&part, b"sample")?;
    s.transfer_update(&item, 6, "paused", "", 0.)?;
    for request in [
        json!({"id": id}),
        json!({"id": id, "consent": false}),
        json!({"id": id, "consent": true, "path": "other"}),
        json!({"id": id, "consent": true, "url": "https://example.invalid/"}),
    ] {
        assert!(s.dispatch("download.recheck", &request).is_err());
    }
    let valid = json!({"id": id, "consent": true});
    let error = s.dispatch("download.recheck", &valid).unwrap_err();
    assert!(error.to_string().contains("incompleta"));
    assert_eq!(
        s.prepare_comfy_transfer(&item, Intent::Resume, &target, &part)?,
        (6, None)
    );
    assert!(s.conn()?.has_row(
        "SELECT 1 FROM transfers WHERE id=? AND state='paused' AND done=6",
        [id]
    )?);
    assert!(s.transfers.lock().unwrap().is_empty());
    assert_eq!(s.downloads.view()["waiting"], json!([]));
    let flag = Arc::new(AtomicU8::new(0));
    s.transfers.lock().unwrap().insert(id.into(), flag.clone());
    assert!(s.dispatch("download.recheck", &valid).is_err());
    s.dispatch("download.cancel", &valid)?;
    s.dispatch("download.pause", &valid)?;
    assert_eq!(flag.load(SeqCst), 2);
    s.transfers.lock().unwrap().remove(id);
    assert_eq!(fs::read(&part)?, b"sample");
    s.close();
    Ok(())
}
