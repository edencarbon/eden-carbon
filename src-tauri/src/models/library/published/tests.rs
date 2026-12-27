use super::super::tests::{item, setup};
use super::*;
use crate::storage::relocate::tests::synthetic;

fn idle(s: &Service, mid: &str) -> Result<()> {
    let start = Instant::now();
    while s.transfers.lock().unwrap().contains_key(mid) {
        ensure!(
            start.elapsed() < Duration::from_secs(8),
            "fixture timed out"
        );
        std::thread::sleep(Duration::from_millis(10));
    }
    Ok(())
}

#[test]
fn interrupted_publication_restores_gguf_and_engines_after_restart_offline() -> Result<()> {
    let (dir, s, scope) = setup()?;
    let data = [
        (synthetic(31), "GGUF", false),
        (synthetic(32), "GGUF", true),
        (b"example Basalt package".to_vec(), "Basalt", false),
        (b"example Strata package".to_vec(), "Strata", false),
    ];
    for (bytes, kind, registered) in &data {
        let model = item(bytes, kind);
        let target = s.download_path(&model)?;
        fs::write(&target, bytes)?;
        if *registered {
            let info = gguf::inspect(&target)?;
            s.register(string(&model, "id"), "Already installed", "fixture", &info)?;
        }
        s.transfer_update(&model, bytes.len() as u64, "checking", "", 0.)?;
    }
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
    for (bytes, kind, registered) in &data {
        let model = item(bytes, kind);
        let mid = string(&model, "id");
        let target = s.download_path(&model)?;
        let part = s.partial_path(&model)?;
        assert!(s.conn()?.has_row(
            "SELECT 1 FROM transfers WHERE id=? AND state='paused'",
            [mid]
        )?);
        assert_eq!(
            s.prepare_model_transfer(&model, Intent::Resume, &target, &part)?,
            (bytes.len() as u64, Some(LocalCopy::Published))
        );
        let args = json!({"id":mid,"consent":true});
        assert!(s.dispatch("download.resume", &args).is_err());
        s.dispatch("download.recheck", &args)?;
        idle(&s, mid)?;
        assert!(s.conn()?.has_row(
            "SELECT 1 FROM transfers WHERE id=? AND state='done' AND done=size",
            [mid]
        )?);
        assert_eq!(
            s.conn()?
                .has_row("SELECT 1 FROM models WHERE id=?", [mid])?,
            *kind == "GGUF"
        );
        if *registered {
            assert!(s.conn()?.has_row(
                "SELECT 1 FROM models WHERE id=? AND name='Already installed'",
                [mid]
            )?);
        }
        assert!(!part.exists());
        assert_eq!(fs::read(target)?.as_slice(), bytes.as_slice());
    }
    assert_eq!(
        s.dispatch("model.inventory", &scope)?,
        json!({"missing":[],"recoverable":[]})
    );
    s.close();
    Ok(())
}

#[test]
fn final_file_arriving_while_queued_is_checked_before_any_http_request() -> Result<()> {
    let (_dir, s, _) = setup()?;
    let data = b"expected data";
    let model = item(data, "Basalt");
    let target = s.download_path(&model)?;
    let partial = s.partial_path(&model)?;
    assert_eq!(
        s.prepare_model_transfer(&model, Intent::Resume, &target, &partial)?,
        (0, None)
    );
    s.transfer_update(&model, 0, "queued", "", 0.)?;

    // No listener thread ever answers. Even a failed HTTP request would leave
    // an accepted connection here. No DNS, external server or proxy is used.
    let watcher = std::net::TcpListener::bind("127.0.0.1:0")?;
    watcher.set_nonblocking(true)?;
    let url = format!("http://{}/fixture", watcher.local_addr()?);
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_millis(300))
        .build()?;
    let flag = AtomicU8::new(0);
    s.offline.store(false, SeqCst);
    fs::write(&target, data)?;
    s.transfer_from(&model, &flag, &client, &url)?;
    assert_eq!(watcher.accept().unwrap_err().kind(), ErrorKind::WouldBlock);
    assert_eq!(fs::read(&target)?, data);
    assert!(!partial.exists());

    // A changed file is not grounds for replacement or network fallback.
    let changed = vec![b'x'; data.len()];
    fs::write(&target, &changed)?;
    assert!(s.transfer_from(&model, &flag, &client, &url).is_err());
    assert_eq!(watcher.accept().unwrap_err().kind(), ErrorKind::WouldBlock);
    assert_eq!(fs::read(&target)?, changed);
    assert!(!partial.exists());
    s.close();
    Ok(())
}

#[test]
fn discarding_a_hidden_partial_keeps_it_hidden_until_a_new_attempt() -> Result<()> {
    let (dir, s, _) = setup()?;
    let model = item(b"synthetic download", "Basalt");
    let mid = string(&model, "id");
    let part = s.partial_path(&model)?;
    let args = json!({"id":mid});
    let entry_sql = "SELECT entry FROM download_history WHERE id=?";
    fs::write(&part, b"one")?;
    s.transfer_update(&model, 3, "error", "interrupted", 0.)?;
    let hidden: i64 = s.conn()?.query_row(entry_sql, [mid], |r| r.get(0))?;
    s.dispatch(
        "download.clearHistory",
        &json!({"entries":[hidden],"consent":true}),
    )?;
    s.dispatch("download.cancel", &args)?;
    assert!(!part.exists());
    assert!(s.conn()?.has_row(
        "SELECT 1 FROM transfers WHERE id=? AND state='cancelled' AND done=0",
        [mid]
    )?);
    assert!(!s.conn()?.has_row("SELECT 1 FROM download_history", [])?);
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
    assert!(!s.conn()?.has_row(entry_sql, [mid])?);
    s.transfer_update(&model, 0, "queued", "", 0.)?;
    fs::write(&part, b"two")?;
    s.transfer_update(&model, 3, "error", "interrupted", 0.)?;
    let visible: i64 = s.conn()?.query_row(entry_sql, [mid], |r| r.get(0))?;
    assert_ne!(visible, hidden);
    s.dispatch("download.cancel", &args)?;
    assert!(!part.exists());
    assert_eq!(
        s.conn()?
            .query_row(entry_sql, [mid], |r| r.get::<_, i64>(0))?,
        visible
    );
    s.close();
    Ok(())
}

#[test]
fn locked_partial_survives_cancel_clear_and_reopen_for_active_and_paused() -> Result<()> {
    use windows_sys::Win32::Storage::FileSystem::FILE_SHARE_READ;
    let (dir, s, _) = setup()?;
    let bytes = b"synthetic partial download";
    let active = item(bytes, "Basalt");
    let paused = item(&synthetic(44), "GGUF");
    let hidden = "SELECT 1 FROM transfers t LEFT JOIN download_history h USING(id)
                  WHERE t.id=?1 AND t.state='error' AND t.reason=?2 AND t.done=4 AND h.entry IS NULL";
    for (model, state) in [(&active, "running"), (&paused, "paused")] {
        let mid = string(model, "id");
        let part = s.partial_path(model)?;
        fs::write(&part, &bytes[..4])?;
        // A reader allows inspection but denies Windows DELETE sharing. The
        // last progress event lags behind the actual bytes on disk.
        let held = fs::File::options()
            .read(true)
            .share_mode(FILE_SHARE_READ)
            .open(&part)?;
        s.transfer_update(model, 2, state, "", 0.)?;
        let args = json!({"id":mid});
        let err = if state == "running" {
            let flag = Arc::new(AtomicU8::new(0));
            s.transfers.lock().unwrap().insert(mid.into(), flag.clone());
            s.dispatch("download.cancel", &args)?;
            assert_eq!(flag.load(SeqCst), 2);
            let result = s.record_transfer_failure(
                model,
                flag.load(SeqCst),
                None,
                anyhow::anyhow!("stopped"),
            );
            s.transfers.lock().unwrap().remove(mid);
            result.unwrap_err()
        } else {
            s.dispatch("download.cancel", &args).unwrap_err()
        };
        assert_eq!(err.to_string(), PARTIAL_BUSY);
        let entry: i64 = s.conn()?.query_row(
            "SELECT entry FROM download_history WHERE id=?",
            [mid],
            |row| row.get(0),
        )?;
        s.dispatch(
            "download.clearHistory",
            &json!({"entries":[entry],"consent":true}),
        )?;
        assert!(s.conn()?.has_row(hidden, [mid, PARTIAL_BUSY])?);
        assert!(s.dispatch("download.cancel", &args).is_err());
        assert!(s.conn()?.has_row(hidden, [mid, PARTIAL_BUSY])?);
        drop(held);
        assert_eq!(fs::read(&part)?, &bytes[..4]);
    }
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
    for (model, discard) in [(&active, false), (&paused, true)] {
        let mid = string(model, "id");
        let target = s.download_path(model)?;
        let part = s.partial_path(model)?;
        assert!(s.conn()?.has_row(hidden, [mid, PARTIAL_BUSY])?);
        assert_eq!(
            s.prepare_model_transfer(model, Intent::Resume, &target, &part)?,
            (4, None),
        );
        if discard {
            s.dispatch("download.cancel", &json!({"id":mid}))?;
            assert!(!part.exists() && !target.exists());
            assert!(s.conn()?.has_row(
                "SELECT 1 FROM transfers t LEFT JOIN download_history h USING(id)
                 WHERE t.id=? AND t.state='cancelled' AND t.done=0 AND h.entry IS NULL",
                [mid],
            )?);
        } else {
            // Supply the remaining bytes locally and force real offline
            // verification. No HTTP request or external model is needed.
            OpenOptions::new()
                .append(true)
                .open(&part)?
                .write_all(&bytes[4..])?;
            s.dispatch("download.recheck", &json!({"id":mid,"consent":true}))?;
            idle(&s, mid)?;
            assert!(!part.exists());
            assert_eq!(fs::read(&target)?, bytes);
            assert!(s.conn()?.has_row(
                "SELECT 1 FROM transfers WHERE id=? AND state='done' AND done=size",
                [mid],
            )?);
        }
    }
    s.close();
    Ok(())
}

#[test]
fn ordinary_cancel_refuses_a_link_to_the_published_model() -> Result<()> {
    let (_dir, s, _) = setup()?;
    let bytes = b"published file";
    let model = item(bytes, "Basalt");
    let mid = string(&model, "id");
    let target = s.download_path(&model)?;
    let part = s.partial_path(&model)?;
    fs::write(&target, bytes)?;
    fs::hard_link(&target, &part)?;
    s.transfer_update(&model, bytes.len() as u64, "paused", "", 0.)?;
    let args = json!({"id":mid});
    assert!(s.dispatch("download.cancel", &args).is_err());
    assert_eq!(fs::read(&target)?, bytes);
    assert_eq!(fs::read(&part)?, bytes);
    fs::remove_file(&part)?;
    s.dispatch("download.cancel", &args)?;
    assert_eq!(fs::read(&target)?, bytes);
    s.close();
    Ok(())
}

#[test]
fn cancelled_model_needs_an_intact_final_file_even_after_clearing_history() -> Result<()> {
    let (_dir, s, scope) = setup()?;
    for (bytes, kind) in [(synthetic(45), "GGUF"), (b"published".to_vec(), "Basalt")] {
        let model = item(&bytes, kind);
        let mid = string(&model, "id");
        let final_path = s.download_path(&model)?;
        let partial = s.partial_path(&model)?;
        let args = json!({"id":mid,"consent":true});
        fs::write(&final_path, &bytes)?;
        s.transfer_update(&model, bytes.len() as u64, "paused", "", 0.)?;
        s.dispatch("download.cancel", &args)?;
        let entry: i64 = s.conn()?.query_row(
            "SELECT entry FROM download_history WHERE id=?",
            [mid],
            |row| row.get(0),
        )?;
        s.dispatch(
            "download.clearHistory",
            &json!({"entries":[entry],"consent":true}),
        )?;
        assert!(s.dispatch("download.recheck", &args).is_err());
        let report = s.dispatch("model.inventory", &scope)?;
        assert_eq!(report["recoverable"].as_array().unwrap().len(), 1);
        let offer = &report["recoverable"][0];
        assert_eq!(offer["id"], mid);
        assert_eq!(offer["published"], true);
        let review = json!({
            "id":mid,"updated":offer["updated"],"consent":true,
            "project":scope["project"],"chat":scope["chat"]
        });
        fs::rename(&final_path, &partial)?;
        assert_eq!(
            s.dispatch("model.inventory", &scope)?["recoverable"],
            json!([])
        );
        assert!(s.dispatch("model.recover", &review).is_err());
        assert_eq!(fs::read(&partial)?, bytes);
        fs::write(&final_path, &bytes)?;
        assert_eq!(
            s.dispatch("model.inventory", &scope)?["recoverable"],
            json!([])
        );
        assert!(s.dispatch("model.recover", &review).is_err());
        fs::remove_file(&partial)?;
        let locked = fs::File::options()
            .read(true)
            .share_mode(0)
            .open(&final_path)?;
        assert_eq!(
            s.dispatch("model.inventory", &scope)?["recoverable"],
            json!([])
        );
        assert!(s.dispatch("model.recover", &review).is_err());
        drop(locked);
        fs::write(&final_path, vec![b'x'; bytes.len()])?;
        assert!(s.dispatch("model.recover", &review).is_err());
        assert!(s.conn()?.has_row(
            "SELECT 1 FROM transfers WHERE id=? AND state='cancelled' AND done=0",
            [mid]
        )?);
        fs::write(&final_path, &bytes)?;
        s.dispatch("model.recover", &review)?;
        assert_eq!(fs::read(&final_path)?, bytes);
        assert!(s.conn()?.has_row(
            "SELECT 1 FROM transfers WHERE id=? AND state='done' AND done=size",
            [mid]
        )?);
        assert_eq!(
            s.conn()?
                .has_row("SELECT 1 FROM models WHERE id=?", [mid])?,
            kind == "GGUF"
        );
        assert!(!s.conn()?.has_row("SELECT 1 FROM download_history", [])?);
    }
    s.close();
    Ok(())
}

#[test]
fn recheck_preserves_mixed_locked_and_new_destinations() -> Result<()> {
    let (_dir, s, _) = setup()?;
    let bytes = synthetic(47);
    let model = item(&bytes, "GGUF");
    let mid = string(&model, "id");
    let target = s.download_path(&model)?;
    let partial = s.partial_path(&model)?;
    let args = json!({"id":mid,"consent":true});
    s.transfer_update(&model, 0, "paused", "", 0.)?;
    fs::write(&partial, &bytes[..4])?;
    assert!(s.dispatch("download.recheck", &args).is_err());
    assert_eq!(fs::read(&partial)?, bytes[..4]);
    fs::write(&partial, &bytes)?;
    assert_eq!(
        s.prepare_model_transfer(&model, Intent::Resume, &target, &partial)?,
        (bytes.len() as u64, Some(LocalCopy::Partial))
    );
    fs::write(&target, b"preserve")?;
    assert!(publish_model(&partial, &target).is_err());
    assert!(s.dispatch("download.recheck", &args).is_err());
    assert_eq!(fs::read(&target)?, b"preserve");
    assert_eq!(fs::read(&partial)?, bytes);
    fs::remove_file(&target)?;
    let lock = fs::File::options()
        .read(true)
        .share_mode(0)
        .open(&partial)?;
    assert!(s.dispatch("download.recheck", &args).is_err());
    assert!(s.transfers.lock().unwrap().is_empty());
    drop(lock);
    s.dispatch("download.recheck", &args)?;
    idle(&s, mid)?;
    assert_eq!(fs::read(&target)?, bytes);
    assert!(!partial.exists());
    assert!(
        s.conn()?
            .has_row("SELECT 1 FROM models WHERE id=?", [mid])?
    );
    s.close();
    Ok(())
}
