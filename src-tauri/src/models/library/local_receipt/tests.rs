//! No network, model, installer or personal profile. Tiny byte strings stand
//! in for a ZIP and an audio weight. Only the private test seam accepts them.
use super::super::tests::setup;
use super::*;
use crate::components::pin;
use rusqlite::OptionalExtension;

fn request(s: &Service, scope: &Value, item: &Value) -> Result<Value> {
    let db = s.conn()?;
    let mid = string(item, "id");
    let stamp: i64 = db.query_row("SELECT updated FROM transfers WHERE id=?", [mid], |r| {
        r.get(0)
    })?;
    Ok(json!({
        "id":mid, "project":scope["project"], "chat":scope["chat"],
        "profile":setting(&db, "profile")["id"], "updated":stamp, "consent":true
    }))
}

fn fixture(s: &Service, code: &str, data: &[u8], state: &str) -> Result<(Value, PathBuf)> {
    let mut item = pin(code)?.clone();
    let path = s.download_path(&item)?;
    item["id"] = json!(hash(data));
    item["bytes"] = json!(data.len());
    fs::write(&path, data)?;
    let done = if state == "error" {
        0
    } else {
        data.len() as u64
    };
    s.transfer_update(&item, done, state, "", 0.)?;
    Ok((item, path))
}

#[test]
fn interrupted_packages_are_reconciled_offline_after_reopen_without_reviving_history() -> Result<()>
{
    let (dir, s, scope) = setup()?;
    let (cli, path) = fixture(&s, "whisper", b"fixture cli", "checking")?;
    let (weight, other) = fixture(&s, "whisper-turbo", b"fixture audio", "error")?;
    s.conn()?.execute("DELETE FROM download_history", [])?;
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
    for (item, visible) in [(&cli, true), (&weight, false)] {
        let mid = string(item, "id");
        let a = request(&s, &scope, item)?;
        // The public IPC must reject a synthetic pin, even with a matching row.
        assert!(s.dispatch("download.recheck", &a).is_err());
        assert_eq!(s.recheck_pinned_package(&a, item)?, json!({"id":mid}));
        assert!(s.recheck_pinned_package(&a, item).is_err());
        assert!(s.conn()?.has_row(
            "SELECT 1 FROM transfers WHERE id=? AND state='done' AND done=size",
            [mid],
        )?);
        assert_eq!(
            s.conn()?
                .has_row("SELECT 1 FROM download_history WHERE id=?", [mid])?,
            visible
        );
        assert!(
            !s.conn()?
                .has_row("SELECT 1 FROM models WHERE id=?", [mid])?
        );
    }
    assert_eq!(fs::read(path)?, b"fixture cli");
    assert_eq!(fs::read(other)?, b"fixture audio");
    assert!(s.transfers.lock().unwrap().is_empty());
    s.close();
    Ok(())
}

#[test]
fn cancelled_final_packages_require_a_click_and_keep_history_across_reopen() -> Result<()> {
    let (dir, s, scope) = setup()?;
    let (voice, audio) = fixture(&s, "kokoro-if-sara", b"speech fixture", "paused")?;
    let (vision, archive) = fixture(&s, "omnivision", b"archive fixture", "error")?;
    let pins = [voice, vision];
    let entry_sql = "SELECT entry FROM download_history WHERE id=?";
    let mut entries = Vec::new();
    for item in &pins {
        // These synthetic digests are intentionally absent from the bundled
        // pins. Exercise the same receipt write used after a successful cancel.
        s.record_discard(item, 0, "cancelled", "Annullato")?;
        let entry: i64 = s
            .conn()?
            .query_row(entry_sql, [string(item, "id")], |r| r.get(0))?;
        entries.push(entry);
    }
    s.clear_download_history(&json!({"entries":[entries[0]],"consent":true}))?;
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
    let hints = s.cancelled_package_checks(&pins)?;
    for (index, item) in pins.iter().enumerate() {
        let mid = string(item, "id");
        let args = request(&s, &scope, item)?;
        assert_eq!(hints[mid], args["updated"]);
        assert!(s.conn()?.has_row(
            "SELECT 1 FROM transfers WHERE id=? AND state='cancelled' AND done=0",
            [mid]
        )?);
        assert!(s.dispatch("download.recheck", &args).is_err());
        assert_eq!(s.recheck_pinned_package(&args, item)?, json!({"id":mid}));
        assert!(s.recheck_pinned_package(&args, item).is_err());
        assert!(s.conn()?.has_row(
            "SELECT 1 FROM transfers WHERE id=? AND state='done' AND done=size",
            [mid]
        )?);
        let old: Option<i64> = s
            .conn()?
            .query_row(entry_sql, [mid], |r| r.get(0))
            .optional()?;
        assert_eq!(old, (index != 0).then_some(entries[index]));
    }
    assert_eq!(s.cancelled_package_checks(&pins)?, json!({}));
    assert_eq!(fs::read(audio)?, b"speech fixture");
    assert_eq!(fs::read(archive)?, b"archive fixture");
    assert!(s.offline.load(SeqCst) && s.transfers.lock().unwrap().is_empty());
    s.close();
    Ok(())
}

#[test]
fn cancel_and_check_never_recover_a_partial_or_trust_an_unverified_final_name() -> Result<()> {
    let (_dir, s, scope) = setup()?;
    let pin = pin("kokoro-lexicon")?;
    let mid = string(pin, "id");
    let size = pin["bytes"].as_u64().unwrap();
    ensure!(size > 0 && size <= 64 * 1024);
    let file = s.download_path(pin)?;
    let part = file.with_extension("part");
    let data = vec![0u8; size as usize];
    let hints = || s.cancelled_package_checks(std::slice::from_ref(pin));
    fs::write(&part, &data)?;
    s.transfer_update(pin, size, "paused", "", 0.)?;
    s.dispatch("download.cancel", &json!({"id":mid}))?;
    assert!(!part.exists() && !file.exists());
    assert_eq!(hints()?, json!({}));

    // On the next attempt the final name was published before shutdown.
    fs::write(&file, &data)?;
    s.transfer_update(pin, size, "paused", "", 0.)?;
    s.dispatch("download.cancel", &json!({"id":mid}))?;
    let args = request(&s, &scope, pin)?;
    let verify = || s.dispatch("download.recheck", &args);
    assert_eq!(hints()?[mid], args["updated"]);
    assert_eq!(verify().unwrap_err().to_string(), INVALID);
    assert_eq!(fs::read(&file)?, data);
    fs::write(&part, b"preserve")?;
    assert_eq!(hints()?, json!({}));
    assert_eq!(verify().unwrap_err().to_string(), MIXED);
    fs::remove_file(&file)?;
    assert_eq!(hints()?, json!({}));
    assert_eq!(verify().unwrap_err().to_string(), INCOMPLETE);
    assert_eq!(fs::read(&part)?, b"preserve");
    assert!(s.conn()?.has_row(
        "SELECT 1 FROM transfers WHERE id=? AND state='cancelled' AND done=0",
        [mid]
    )?);
    Ok(())
}

#[test]
fn package_recheck_rejects_stale_consent_conflicts_and_a_mixed_destination() -> Result<()> {
    let (_dir, s, scope) = setup()?;
    let (item, path) = fixture(&s, "voice-kit", b"local fixture", "paused")?;
    let part = path.with_extension("part");
    let a = request(&s, &scope, &item)?;
    let mid = string(&item, "id");
    let attempt = || s.recheck_pinned_package(&a, &item);
    for (key, value) in [
        ("profile", json!(new_id())),
        ("project", json!(new_id())),
        ("chat", json!(new_id())),
        ("updated", json!(a["updated"].as_i64().unwrap() + 1)),
        ("consent", json!(false)),
        ("path", json!("ignored")),
    ] {
        let mut stale = a.clone();
        stale[key] = value;
        assert!(s.recheck_pinned_package(&stale, &item).is_err(), "{key}");
    }
    s.paused.store(true, SeqCst);
    assert!(attempt().is_err());
    s.paused.store(false, SeqCst);
    s.with_repair_slot(mid, |_| {
        assert!(attempt().is_err());
        Ok(Value::Null)
    })?;
    fs::write(&part, b"preserve me")?;
    assert_eq!(attempt().unwrap_err().to_string(), MIXED);
    assert_eq!(fs::read(&path)?, b"local fixture");
    fs::remove_file(&path)?;
    assert_eq!(attempt().unwrap_err().to_string(), INCOMPLETE);
    assert!(!path.exists());
    assert_eq!(fs::read(&part)?, b"preserve me");
    assert!(s.conn()?.has_row(
        "SELECT 1 FROM transfers WHERE id=? AND state='paused'",
        [mid]
    )?);
    assert!(s.transfers.lock().unwrap().is_empty());
    Ok(())
}

#[test]
fn package_ipc_requires_the_original_receipt_and_digest_before_marking_done() -> Result<()> {
    let (_dir, s, scope) = setup()?;
    let item = pin("kokoro-lexicon")?;
    let size = item["bytes"].as_u64().unwrap();
    ensure!(size > 0 && size <= 64 * 1024);
    let mid = string(item, "id");
    s.transfer_update(item, size, "paused", "", 0.)?;
    let a = request(&s, &scope, item)?;
    let run = || s.dispatch("download.recheck", &a);
    let folder = s.root.join("Componenti/Pacchetti/kokoro-lexicon");
    assert_eq!(run().unwrap_err().to_string(), INCOMPLETE);
    assert!(!folder.exists());
    let path = s.download_path(item)?;
    let bytes = vec![0u8; size as usize];
    fs::write(&path, &bytes)?;
    assert_eq!(run().unwrap_err().to_string(), INVALID);
    let mut forged = item.clone();
    forged["revision"] = json!("f".repeat(40));
    s.conn()?.execute(
        "UPDATE transfers SET meta=? WHERE id=?",
        params![forged.to_string(), mid],
    )?;
    assert_eq!(run().unwrap_err().to_string(), STALE);
    assert_eq!(fs::read(path)?, bytes);
    assert!(s.conn()?.has_row(
        "SELECT 1 FROM transfers WHERE id=? AND state='paused'",
        [mid]
    )?);
    assert!(s.transfers.lock().unwrap().is_empty());
    Ok(())
}
