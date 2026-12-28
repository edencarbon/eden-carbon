use super::super::tests::setup;
use super::*;
use crate::storage::relocate::tests::synthetic;
use std::sync::atomic::AtomicUsize;

fn info(bytes: u64) -> gguf::Info {
    gguf::Info {
        arch: "sample".into(),
        context: 4096,
        bytes,
        quant: None,
    }
}

#[test]
fn qwen_registration_and_completion_commit_and_emit_together() -> Result<()> {
    // The production digest and size are only SQL metadata in this test.
    let [pin, projector] = crate::qwenvision::setup_files()?;
    let bytes = pin["bytes"].as_u64().unwrap();
    let mid = string(&pin, "id");
    let events = Arc::new(AtomicUsize::new(0));
    let seen = events.clone();
    let dir = tempfile::tempdir()?;
    let s = Service::open(
        dir.path().join("Data"),
        PathBuf::new(),
        false,
        Box::new(move |v| {
            if v["kind"] == "transfer" && v["state"] == "done" {
                seen.fetch_add(1, SeqCst);
            }
        }),
    )?;
    s.offline.store(true, SeqCst);
    s.transfer_update(&pin, bytes, "checking", "", 0.)?;
    s.conn()?.execute_batch(
        "CREATE TRIGGER blocked_completion BEFORE INSERT ON transfers WHEN NEW.state='done'
         BEGIN SELECT RAISE(ABORT,'fixture'); END;",
    )?;
    assert!(
        s.finish_download(&pin, bytes, "", Some(info(bytes)))
            .is_err()
    );
    assert!(
        !s.conn()?
            .has_row("SELECT 1 FROM models WHERE id=?", [mid])?
    );
    assert!(s.conn()?.has_row(
        "SELECT 1 FROM transfers WHERE id=? AND state='checking'",
        [mid]
    )?);
    assert!(!s.conn()?.has_row("SELECT 1 FROM download_history", [])?);
    assert_eq!(events.load(SeqCst), 0);
    s.conn()?.execute_batch("DROP TRIGGER blocked_completion")?;
    s.finish_download(&pin, bytes, "Copia verificata", Some(info(bytes)))?;
    crate::qwenvision::check_projector_receipt(&*s.conn()?, &projector)?;
    assert!(
        s.conn()?
            .has_row("SELECT 1 FROM download_history WHERE id=?", [mid])?
    );
    assert_eq!(events.load(SeqCst), 1);
    s.close();
    Ok(())
}

#[test]
fn qwen_receipt_requires_the_registered_reviewed_text_pin_and_final_file() -> Result<()> {
    let (_dir, s, scope) = setup()?;
    let [pin, _] = crate::qwenvision::setup_files()?;
    let mid = string(&pin, "id");
    let bytes = pin["bytes"].as_u64().unwrap();
    s.transfer_update(&pin, 0, "paused", "", 0.)?;
    let updated: i64 =
        s.conn()?
            .query_row("SELECT updated FROM transfers WHERE id=?", [mid], |row| {
                row.get(0)
            })?;
    assert!(receipt(&*s.conn()?, &pin, updated).is_err());
    s.conn()?
        .execute("UPDATE transfers SET state='removed' WHERE id=?", [mid])?;
    assert!(inventory_receipts(&*s.conn()?)?.is_empty());
    s.register(mid, "Mine", "Fixture", &info(bytes))?;
    let restored = inventory_receipts(&*s.conn()?)?;
    assert_eq!(restored.len(), 1);
    assert_eq!(restored[0]["id"], mid);
    // A database entry with no complete file must still fail closed.
    assert_eq!(
        s.dispatch("model.inventory", &scope)?["recoverable"],
        json!([])
    );
    for (state, done, accepted) in [
        ("paused", bytes, true),
        ("error", 0, true),
        ("done", 0, true),
        ("cancelled", 0, true),
        ("cancelled", 1, false),
        ("done", bytes, false),
        ("removed", 0, true),
        ("removed", 1, false),
        ("checking", bytes, false),
        ("paused", bytes + 1, false),
    ] {
        s.conn()?.execute(
            "UPDATE transfers SET state=?,done=? WHERE id=?",
            params![state, done as i64, mid],
        )?;
        assert_eq!(
            receipt(&*s.conn()?, &pin, updated).is_ok(),
            accepted,
            "{state}"
        );
    }
    s.conn()?.execute(
        "UPDATE transfers SET state='cancelled',done=0 WHERE id=?",
        [mid],
    )?;
    let profile = setting(&*s.conn()?, "profile");
    let args = json!({"profile":profile["id"],"project":scope["project"],"chat":scope["chat"],"consent":true,
        "id":mid,"updated":updated,"registered":true});
    assert_eq!(
        s.dispatch("model.inventory", &scope)?["recoverable"],
        json!([])
    );
    assert!(s.dispatch("model.recover", &args).is_err());
    for (key, value) in [
        ("revision", json!("b".repeat(40))),
        ("file", json!("other.gguf")),
        ("repo", json!("test/model")),
        ("ticket", json!("temporary")),
        ("weightkit", json!(true)),
        ("license", json!("other")),
    ] {
        let mut bad = pin.clone();
        bad[key] = value;
        s.conn()?.execute(
            "UPDATE transfers SET meta=? WHERE id=?",
            params![bad.to_string(), mid],
        )?;
        assert!(receipt(&*s.conn()?, &pin, updated).is_err(), "{key}");
    }
    s.close();
    Ok(())
}

#[test]
fn qwen_receipt_recovery_after_restart_preserves_chat_and_hidden_history() -> Result<()> {
    // Only the private test seam receives a synthetic 4 KiB pin. The real
    // IPC must reject that digest, even for an otherwise valid receipt.
    let (dir, s, scope) = setup()?;
    let data = synthetic(61);
    let [mut pin, _] = crate::qwenvision::setup_files()?;
    pin["id"] = json!(hash(&data));
    pin["bytes"] = json!(data.len());
    let mid = string(&pin, "id");
    let path = s.download_path(&pin)?;
    let part = s.partial_path(&pin)?;
    fs::write(&path, &data)?;
    s.register(
        mid,
        "My own name",
        "Original source",
        &gguf::inspect(&path)?,
    )?;
    s.transfer_update(&pin, data.len() as u64, "checking", "", 0.)?;
    s.close();
    ensure!(s.wait_for_worker_exit(Duration::from_secs(8)));
    drop(s);

    let s = Service::open(
        dir.path().join("Data"),
        PathBuf::new(),
        false,
        Box::new(|_| {}),
    )?;
    s.offline.store(true, SeqCst);
    s.dispatch("download.cancel", &json!({"id":mid}))?;
    let (entry, updated): (i64, i64) = s.conn()?.query_row(
        "SELECT entry,updated FROM download_history JOIN transfers USING(id) WHERE id=?",
        [mid],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    s.dispatch(
        "download.clearHistory",
        &json!({"entries":[entry],"consent":true}),
    )?;
    let profile = setting(&*s.conn()?, "profile");
    let args = json!({"id":mid,"updated":updated,"consent":true,"registered":true,"profile":profile["id"],
        "project":scope["project"],"chat":scope["chat"]});
    let registration = rows(&*s.conn()?, "SELECT * FROM models WHERE id=?", [mid])?;
    let chat = rows(&*s.conn()?, "SELECT * FROM settings ORDER BY key", [])?;
    assert!(s.dispatch("model.recover", &args).is_err());
    let repair = |a: &Value| s.with_repair_slot(mid, |flag| s.repair_pinned_qwen(a, flag, &pin));
    for (field, value) in [
        ("updated", json!(updated + 1)),
        ("consent", json!(false)),
        ("registered", json!(false)),
        ("profile", json!("c".repeat(32))),
        ("project", json!("a".repeat(32))),
        ("chat", json!("b".repeat(32))),
        ("path", json!("x")),
    ] {
        let mut bad = args.clone();
        bad[field] = value;
        assert!(repair(&bad).is_err(), "{field}");
    }
    assert!(
        s.repair_pinned_qwen(&args, &AtomicU8::new(2), &pin)
            .is_err()
    );
    fs::rename(&path, &part)?;
    assert!(repair(&args).is_err());
    fs::write(&path, &data)?;
    assert!(repair(&args).is_err());
    assert_eq!(fs::read(&part)?, data);
    fs::remove_file(&part)?;
    fs::write(&path, synthetic(62))?;
    assert!(repair(&args).is_err());
    assert!(s.conn()?.has_row(
        "SELECT 1 FROM transfers WHERE id=? AND state='cancelled' AND done=0",
        [mid]
    )?);
    fs::write(&path, &data)?;
    assert_eq!(repair(&args)?["id"], mid);
    assert!(repair(&args).is_err());
    assert_eq!(fs::read(&path)?, data);
    assert!(s.conn()?.has_row(
        "SELECT 1 FROM transfers WHERE id=? AND state='done' AND done=size",
        [mid]
    )?);
    assert_eq!(
        rows(&*s.conn()?, "SELECT * FROM models WHERE id=?", [mid])?,
        registration
    );
    assert_eq!(
        rows(&*s.conn()?, "SELECT * FROM settings ORDER BY key", [])?,
        chat
    );
    assert!(!s.conn()?.has_row("SELECT 1 FROM download_history", [])?);
    s.close();
    Ok(())
}
