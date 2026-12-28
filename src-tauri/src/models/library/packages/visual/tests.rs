//! Offline receipts only. The queue barrier below has no worker and is never
//! released, so no client, endpoint, model download or runtime is needed.
use super::*;
use crate::models::library::tests::setup;

fn asset(mid: &str) -> Value {
    let (repo, file, bytes, format, license) = match mid {
        PROJECTOR_ID => (
            "Qwen/Qwen3-VL-4B-Instruct-GGUF",
            "mmproj-Qwen3VL-4B-Instruct-F16.gguf",
            836_180_256u64,
            "GGUF",
            "apache-2.0",
        ),
        TEXT_ID => (
            "Qwen/Qwen3-VL-4B-Instruct-GGUF",
            "Qwen3VL-4B-Instruct-Q4_K_M.gguf",
            2_497_281_664u64,
            "GGUF",
            "apache-2.0",
        ),
        DETECTOR_ID => (
            "hjc4869/OmniParser-v2.0-ONNX",
            "icon_detect/model.onnx",
            116_430_055u64,
            "ONNX",
            "other",
        ),
        _ => unreachable!(),
    };
    json!({
        "id":mid,"external":mid!=TEXT_ID,"repo":repo,"file":file,"container":format,
        "revision":"e".repeat(40),"license":license,"origin":"hf","bytes":bytes,"blocked":""
    })
}

fn cleared(s: &Arc<Service>, scope: &Value, item: &Value) -> Result<Value> {
    let mid = string(item, "id");
    s.transfer_update(item, item["bytes"].as_u64().unwrap(), "done", "", 0.)?;
    let db = s.conn()?;
    let profile = setting(&db, "profile");
    let (entry, updated): (i64, i64) = db.query_row(
        "SELECT h.entry,t.updated FROM download_history h JOIN transfers t USING(id) WHERE t.id=?",
        [mid],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    drop(db);
    s.dispatch(
        "download.clearHistory",
        &json!({"entries":[entry],"consent":true}),
    )?;
    // Removal changes the receipt in place, without republishing history.
    s.conn()?.execute(
        "UPDATE transfers SET state='removed',done=0 WHERE id=?",
        [mid],
    )?;
    Ok(json!({
        "id":mid, "project":scope["project"], "chat":scope["chat"],"profile":profile["id"],
        "updated":updated, "source":"download","review":reviewed(item), "consent":true
    }))
}

#[test]
fn removing_an_unpaired_visual_asset_still_checks_the_exact_file() -> Result<()> {
    let (_dir, s, scope) = setup()?;
    for mid in [PROJECTOR_ID, DETECTOR_ID] {
        let data = asset(mid);
        let target = s.external_file(&data)?;
        fs::write(&target, b"preserve")?;
        s.transfer_update(&data, data["bytes"].as_u64().unwrap(), "done", "", 0.)?;
        let request =
            json!({"id":mid,"consent":true,"project":scope["project"],"chat":scope["chat"]});
        // The text model is intentionally absent. Removal accepts a valid
        // projector receipt but must still reject mismatched file contents.
        let error = s.dispatch("download.remove", &request).unwrap_err();
        assert_eq!(error.to_string(), INVALID);
        assert_eq!(fs::read(&target)?, b"preserve");
        assert!(
            s.conn()?
                .has_row("SELECT 1 FROM transfers WHERE id=? AND state='done'", [mid])?
        );
    }
    s.close();
    Ok(())
}

#[test]
fn removed_detector_uses_one_reviewed_queue_entry_after_history_clear() -> Result<()> {
    let (_dir, s, scope) = setup()?;
    let data = asset(DETECTOR_ID);
    let req = cleared(&s, &scope, &data)?;
    let dest = s.model_package_path(&data)?;
    let offer = json!({
        "id":DETECTOR_ID,"kind":"omni","updated":req["updated"],"file":data["file"],
        "repo":data["repo"],"revision":data["revision"],"bytes":data["bytes"],"license":"other"
    });
    let result = s.dispatch("model.inventory", &scope)?;
    assert_eq!(
        result,
        json!({"missing":[],"recoverable":[],"restoreVision":[offer]})
    );
    assert_eq!(
        s.dispatch("model.restorePackage", &req)
            .unwrap_err()
            .to_string(),
        "Solo locale attivo"
    );
    assert!(!dest.parent().unwrap().exists());
    assert!(!s.conn()?.has_row("SELECT 1 FROM download_history", [])?);

    s.downloads.enqueue("barrier");
    s.offline.store(false, SeqCst);
    assert!(
        s.dispatch("download.resume", &json!({"id":DETECTOR_ID,"consent":true}))
            .is_err()
    );
    s.paused.store(true, SeqCst);
    assert!(s.dispatch("model.restorePackage", &req).is_err());
    s.paused.store(false, SeqCst);
    for (key, wrong) in [
        ("updated", json!(-1)),
        ("source", json!("local")),
        ("consent", json!(false)),
        ("profile", json!(new_id())),
        ("project", json!(new_id())),
        ("chat", json!(new_id())),
        ("url", json!("untrusted")),
    ] {
        let mut stale = req.clone();
        stale[key] = wrong;
        assert!(s.restore_record(&*s.conn()?, &stale).is_err(), "{key}");
    }
    for key in ["file", "revision", "repo", "license", "bytes", "container"] {
        let mut stale = req.clone();
        stale["review"][key] = json!("changed");
        assert!(s.restore_record(&*s.conn()?, &stale).is_err(), "{key}");
    }
    let partial = s.partial_path(&data)?;
    for path in [&dest, &partial] {
        fs::write(path, b"preserve")?;
        assert!(s.dispatch("model.inventory", &scope)?["restoreVision"].is_null());
        assert!(s.dispatch("model.restorePackage", &req).is_err());
        assert_eq!(fs::read(path)?, b"preserve");
        fs::remove_file(path)?;
    }
    assert_eq!(s.dispatch("model.restorePackage", &req)?["id"], DETECTOR_ID);
    assert!(s.dispatch("model.restorePackage", &req).is_err());
    assert_eq!(
        s.downloads.view()["waiting"],
        json!(["barrier", DETECTOR_ID])
    );
    assert!(s.dispatch("model.inventory", &scope)?["restoreVision"].is_null());
    assert!(!s.conn()?.has_row("SELECT 1 FROM download_history", [])?);
    s.offline.store(true, SeqCst);
    let started = Instant::now();
    while s.transfers.lock().unwrap().contains_key(DETECTOR_ID) {
        ensure!(
            started.elapsed() < Duration::from_secs(8),
            "fixture timed out"
        );
        std::thread::sleep(Duration::from_millis(10));
    }
    assert!(!dest.exists() && !partial.exists());
    s.close();
    Ok(())
}

#[test]
fn completed_detector_requires_confirmed_absence_before_requeue() -> Result<()> {
    let (_dir, s, scope) = setup()?;
    let data = asset(DETECTOR_ID);
    let old = cleared(&s, &scope, &data)?;
    let mut req = old.clone();
    req["review"]["missing"] = json!(true);
    let dest = s.model_package_path(&data)?;
    s.conn()?.execute(
        "UPDATE transfers SET state='done',done=size WHERE id=?",
        [DETECTOR_ID],
    )?;
    // The disk scan must identify the missing file, not just the SQL row.
    assert!(s.vision_restores(&[])?.is_empty());
    let result = s.dispatch("model.inventory", &scope)?;
    assert_eq!(result["missing"], json!([DETECTOR_ID]));
    assert_eq!(result["restoreVision"][0]["id"], DETECTOR_ID);
    assert_eq!(result["restoreVision"][0]["missing"], true);
    assert_eq!(result["restoreVision"][0]["updated"], old["updated"]);
    assert!(!dest.parent().unwrap().exists());
    assert!(s.dispatch("model.restorePackage", &req).is_err());
    assert!(!dest.parent().unwrap().exists());

    s.downloads.enqueue("barrier");
    s.offline.store(false, SeqCst);
    // Same digest and update stamp, different reviewed state.
    assert!(s.restore_record(&*s.conn()?, &old).is_err());
    assert_eq!(s.restore_record(&*s.conn()?, &req)?, data);
    let partial = s.partial_path(&data)?;
    for path in [&dest, &partial] {
        fs::write(path, b"preserve")?;
        assert!(s.dispatch("model.inventory", &scope)?["restoreVision"].is_null());
        assert!(s.dispatch("model.restorePackage", &req).is_err());
        assert_eq!(fs::read(path)?, b"preserve");
        fs::remove_file(path)?;
    }
    let mut changed = req.clone();
    changed["review"]["license"] = json!("mit");
    assert!(s.dispatch("model.restorePackage", &changed).is_err());
    assert!(s.transfers.lock().unwrap().is_empty());
    assert_eq!(s.dispatch("model.restorePackage", &req)?["id"], DETECTOR_ID);
    assert!(s.dispatch("model.restorePackage", &req).is_err());
    assert_eq!(
        s.downloads.view()["waiting"],
        json!(["barrier", DETECTOR_ID])
    );
    assert!(!s.conn()?.has_row("SELECT 1 FROM download_history", [])?);
    s.offline.store(true, SeqCst);
    let started = Instant::now();
    while s.transfers.lock().unwrap().contains_key(DETECTOR_ID) {
        ensure!(
            started.elapsed() < Duration::from_secs(8),
            "fixture timed out"
        );
        std::thread::sleep(Duration::from_millis(10));
    }
    assert!(!dest.exists() && !partial.exists());
    s.close();
    Ok(())
}

#[test]
fn projector_requires_registered_text_and_its_exact_revision() -> Result<()> {
    let (_dir, s, scope) = setup()?;
    let data = asset(PROJECTOR_ID);
    let req = cleared(&s, &scope, &data)?;
    let mut text = asset(TEXT_ID);
    let bytes = text["bytes"].as_u64().unwrap();
    s.transfer_update(&text, bytes, "done", "", 0.)?;
    assert!(s.vision_restores(&[])?.is_empty());
    s.conn()?.execute(
        "INSERT INTO models(id,name,bytes,source,installed,context,architecture)
         VALUES(?,'Test',?,'Fixture',1,8192,'test')",
        params![TEXT_ID, bytes as i64],
    )?;
    // Feed the metadata-only stage an inventory with a present base. The
    // real inventory below must refuse this synthetic registration on disk.
    let offers = s.vision_restores(&[])?;
    assert_eq!(offers.len(), 1);
    assert_eq!(offers[0]["kind"], "qwen");
    assert_eq!(offers[0]["id"], PROJECTOR_ID);
    assert!(s.dispatch("model.inventory", &scope)?["restoreVision"].is_null());
    s.downloads.enqueue("barrier");
    s.offline.store(false, SeqCst);
    assert_eq!(s.restore_record(&*s.conn()?, &req)?, data);
    assert!(s.dispatch("model.restorePackage", &req).is_err());
    // The same prerequisite applies to an externally removed projector.
    s.conn()?.execute(
        "UPDATE transfers SET state='done',done=size WHERE id=?",
        [PROJECTOR_ID],
    )?;
    let mut missing = req.clone();
    missing["review"]["missing"] = json!(true);
    let absent = [PROJECTOR_ID.to_owned()];
    assert_eq!(s.vision_restores(&absent)?[0]["missing"], true);
    assert!(s.dispatch("model.inventory", &scope)?["restoreVision"].is_null());
    assert!(s.dispatch("model.restorePackage", &missing).is_err());
    assert!(s.restore_record(&*s.conn()?, &req).is_err());
    text["revision"] = json!("b".repeat(40));
    s.transfer_update(&text, bytes, "done", "", 0.)?;
    assert!(s.vision_restores(&absent)?.is_empty());
    assert!(s.restore_record(&*s.conn()?, &missing).is_err());
    s.conn()?.execute(
        "UPDATE transfers SET state='removed',done=0 WHERE id=?",
        [PROJECTOR_ID],
    )?;
    assert!(s.vision_restores(&[])?.is_empty());
    assert!(s.restore_record(&*s.conn()?, &req).is_err());
    assert!(s.transfers.lock().unwrap().is_empty());
    s.close();
    Ok(())
}

#[test]
fn vision_restores_are_limited_to_exact_receipts() -> Result<()> {
    let (_dir, s, scope) = setup()?;
    let data = asset(DETECTOR_ID);
    let _req = cleared(&s, &scope, &data)?;
    let db = s.conn()?;
    for (key, wrong) in [
        ("id", json!(PROJECTOR_ID)),
        ("bytes", json!(1)),
        ("origin", json!("vendor")),
        ("external", json!(false)),
        ("repo", json!("test/different")),
        ("revision", json!("main")),
        ("container", json!("GGUF")),
        ("file", json!("other/model.onnx")),
        ("blocked", json!("restricted")),
        ("component", json!("package")),
        ("weightkit", json!(true)),
        ("license", json!("")),
        ("license", json!("mit")),
    ] {
        let mut modified = data.clone();
        modified[key] = wrong;
        db.execute(
            "UPDATE transfers SET meta=? WHERE id=?",
            params![modified.to_string(), DETECTOR_ID],
        )?;
        assert!(receipt(&db, DETECTOR_ID, false).is_err(), "{key}");
        db.execute(
            "UPDATE transfers SET state='done',done=size WHERE id=?",
            [DETECTOR_ID],
        )?;
        assert!(receipt(&db, DETECTOR_ID, true).is_err(), "{key}");
        db.execute(
            "UPDATE transfers SET state='removed',done=0 WHERE id=?",
            [DETECTOR_ID],
        )?;
    }
    for (state, done) in [
        ("paused", 0),
        ("error", 0),
        ("cancelled", 0),
        ("done", 0),
        ("done", 116_430_054),
        ("done", 116_430_055),
        ("removed", 1),
    ] {
        db.execute(
            "UPDATE transfers SET meta=?,state=?,done=? WHERE id=?",
            params![data.to_string(), state, done, DETECTOR_ID],
        )?;
        assert!(receipt(&db, DETECTOR_ID, false).is_err(), "{state}");
        assert_eq!(
            receipt(&db, DETECTOR_ID, true).is_ok(),
            state == "done" && done == 116_430_055
        );
    }
    assert!(!supported(TEXT_ID) && !supported(&"f".repeat(64)));
    drop(db);
    s.close();
    Ok(())
}
