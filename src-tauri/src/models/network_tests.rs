use super::tests::{accept_fixture, fixture, request_offset};
use super::*;
use std::net::{Shutdown, TcpListener};
use std::sync::mpsc::{self, Receiver};

fn open(root: &Path) -> Result<(Arc<Service>, Receiver<Value>)> {
    let (tx, rx) = mpsc::channel();
    let service = Service::open(
        root.to_path_buf(),
        PathBuf::new(),
        false,
        Box::new(move |event| {
            let _ = tx.send(event);
        }),
    )?;
    Ok((service, rx))
}

#[derive(Clone, Copy)]
enum Reply {
    Reject,
    Cut,
    StallAfter(usize),
    Resume,
    IgnoreRange,
}

// Use the worker's real receive, publication and failure paths. Never pass
// the synthetic Hub record to the public dispatcher, which selects a CDN.
fn attempt(app: &Service, item: &Value, data: &[u8], replies: &[Reply]) -> Result<Vec<usize>> {
    let listener = TcpListener::bind("127.0.0.1:0")?;
    listener.set_nonblocking(true)?;
    let url = format!("http://{}/fixture", listener.local_addr()?);
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(Policy::none())
        .read_timeout(Duration::from_secs(1))
        .timeout(Duration::from_secs(4))
        .build()?;
    let (finished, wait) = mpsc::channel();
    std::thread::scope(|scope| {
        let server = scope.spawn(move || -> Result<Vec<usize>> {
            let mut offsets = Vec::new();
            let started = Instant::now();
            for &reply in replies {
                let mut stream = accept_fixture(&listener, started)?;
                let start = request_offset(&stream)?.context("Missing Range")?;
                ensure!(start < data.len());
                offsets.push(start);
                match reply {
                    Reply::Reject => {
                        stream.write_all(
                            b"HTTP/1.1 503 Busy\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                        )?;
                        continue;
                    }
                    Reply::IgnoreRange => {
                        write!(
                            stream,
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            data.len()
                        )?;
                        stream.write_all(data)?;
                        continue;
                    }
                    _ => {}
                }
                write!(
                    stream,
                    "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {start}-{}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    data.len() - 1,
                    data.len(),
                    data.len() - start
                )?;
                match reply {
                    Reply::Cut => stream.shutdown(Shutdown::Write)?,
                    Reply::StallAfter(end) => {
                        // Keep the body open past the read timeout without
                        // relying on a sleep racing the receiver.
                        ensure!(start < end && end < data.len());
                        stream.write_all(&data[start..end])?;
                        wait.recv_timeout(Duration::from_secs(6))?;
                    }
                    Reply::Resume => stream.write_all(&data[start..])?,
                    _ => unreachable!(),
                }
            }
            Ok(offsets)
        });
        let flag = AtomicU8::new(0);
        let result = app.transfer_from(item, &flag, &client, &url);
        let _ = finished.send(());
        let offsets = server.join().unwrap()?;
        if let Err(error) = result {
            app.record_transfer_failure(item, flag.load(SeqCst), None, error)?;
        }
        Ok(offsets)
    })
}

#[test]
fn retry_after_timeout_and_reopen_uses_exact_remaining_range() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let root = dir.path().join("Data");
    let (app, events) = open(&root)?;
    let data: Vec<u8> = (0..32_768u32).flat_map(u32::to_le_bytes).collect();
    let mid = hash(&data);
    let item = fixture(&data, mid.clone());
    let partial = app.partial_path(&item)?;
    let target = app.download_path(&item)?;
    let (start, end) = (2345, 58_219);
    fs::write(&partial, &data[..start])?;
    let replies = [Reply::Reject, Reply::Cut, Reply::StallAfter(end)];
    assert_eq!(attempt(&app, &item, &data, &replies)?, [start; 3]);
    assert_eq!(fs::read(&partial)?, &data[..end]);
    assert!(!target.exists());
    let notices: Vec<_> = events
        .try_iter()
        .filter(|e| e["kind"] == "transfer" && e["state"] == "running" && e["reason"] != "")
        .map(|e| string(&e, "reason").to_owned())
        .collect();
    assert_eq!(notices, RETRIES);
    let error = "SELECT 1 FROM transfers WHERE id=? AND state='error' AND done=? AND reason=?";
    assert!(
        app.conn()?
            .has_row(error, params![&mid, end as i64, TIMED_OUT])?
    );
    app.close();
    ensure!(app.wait_for_worker_exit(Duration::from_secs(8)));
    drop(app);

    let (app, _) = open(&root)?;
    assert!(
        app.conn()?
            .has_row(error, params![&mid, end as i64, TIMED_OUT])?
    );
    let saved = app.saved_download(&mid)?;
    assert_eq!(saved, item);
    assert_eq!(
        app.prepare_model_transfer(&saved, Intent::Resume, &target, &partial)?,
        (end as u64, None)
    );
    assert_eq!(attempt(&app, &saved, &data, &[Reply::Resume])?, [end]);
    assert!(!partial.exists());
    assert_eq!(file_hash(&target)?, mid);
    assert_eq!(fs::read(&target)?, data);
    assert!(app.conn()?.has_row(
        "SELECT 1 FROM transfers JOIN download_history USING(id) WHERE id=? AND state='done' AND done=size AND reason=''",
        [&mid]
    )?);
    app.close();
    Ok(())
}

#[test]
fn lifting_inference_wait_applies_the_new_cap_without_repeated_notices() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let (app, events) = open(dir.path())?;
    let data = vec![0x5a; 128_003];
    let item = fixture(&data, hash(&data));
    fs::write(app.partial_path(&item)?, &data[..3])?;
    // Simulate an already running job. No inference or model process exists.
    *app.active.lock().unwrap() = Some(crate::jobs::Active {
        id: "job".into(),
        project: "project".into(),
        flag: Arc::new(AtomicU8::new(0)),
    });
    app.downloads
        .configure(json!({"parallel":1,"mbps":0,"binary":false,"defer":true}));
    let waiting = |event: &Value| {
        event["kind"] == "transfer" && event["reason"] == "Attendo la fine della generazione"
    };
    std::thread::scope(|scope| -> Result<()> {
        let worker = scope.spawn(|| attempt(&app, &item, &data, &[Reply::Resume]));
        let mut saw_wait = false;
        while let Ok(event) = events.recv_timeout(Duration::from_secs(5)) {
            if waiting(&event) {
                saw_wait = true;
                break;
            }
            if event["state"] == "error" || event["state"] == "done" {
                break;
            }
        }
        // Always release the worker before asserting, even on timeout.
        let resumed = Instant::now();
        app.downloads
            .configure(json!({"parallel":1,"mbps":1,"binary":false,"defer":false}));
        let offsets = worker.join().unwrap()?;
        assert!(saw_wait);
        assert_eq!(offsets, [3]);
        assert!(!events.try_iter().any(|e| waiting(&e)));
        // 128,000 missing bytes at 1 decimal MB/s take 128 ms. Allow a
        // little timer rounding without assuming anything about CPU load.
        assert!(resumed.elapsed() >= Duration::from_millis(120));
        Ok(())
    })?;
    assert!(app.active.lock().unwrap().take().is_some());
    assert_eq!(fs::read(app.download_path(&item)?)?, data);
    app.close();
    Ok(())
}

#[test]
fn broken_body_uses_retry_label_and_ignored_range_stays_visible() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let (app, events) = open(dir.path())?;
    let data = b"fixture with a partial prefix";
    let item = fixture(data, hash(data));
    let mid = string(&item, "id");
    let partial = app.partial_path(&item)?;
    fs::write(&partial, &data[..3])?;
    assert_eq!(attempt(&app, &item, data, &[Reply::Cut; 3])?, [3; 3]);
    assert_eq!(fs::read(&partial)?, &data[..3]);
    assert!(app.conn()?.has_row(
        "SELECT 1 FROM transfers WHERE id=? AND state='error' AND done=3 AND reason=?",
        [mid, INTERRUPTED]
    )?);
    assert!(INTERRUPTED.contains("Riprova"));
    assert_eq!(attempt(&app, &item, data, &[Reply::IgnoreRange])?, [3]);
    let states: Vec<_> = events
        .try_iter()
        .filter(|e| e["kind"] == "transfer" && e["reason"] == RESTARTED)
        .map(|e| string(&e, "state").to_owned())
        .collect();
    assert!(states.starts_with(&["running".to_string()]));
    assert!(states.ends_with(&["checking".to_string(), "done".to_string()]));
    assert!(app.conn()?.has_row(
        "SELECT 1 FROM transfers WHERE id=? AND state='done' AND reason=?",
        [mid, RESTARTED]
    )?);
    assert_eq!(fs::read(app.download_path(&item)?)?, data);
    app.close();
    Ok(())
}

#[test]
fn request_errors_are_classified_without_urls_or_raw_status_codes() -> Result<()> {
    for (status, expected) in [
        (401u16, ACCESS_DENIED),
        (403, ACCESS_DENIED),
        (404, NOT_FOUND),
        (410, NOT_FOUND),
        (429, SERVER_ERROR),
        (503, SERVER_ERROR),
    ] {
        let response: reqwest::Response = tauri::http::Response::builder()
            .status(status)
            .body(reqwest::Body::from("private response"))?
            .into();
        let error = response
            .error_for_status()
            .unwrap_err()
            .with_url("https://example.invalid/private?token=sensitive".parse()?);
        let reason = request_failure(&error);
        assert_eq!(reason, expected);
        assert!(!reason.contains("private") && !reason.contains("sensitive"));
        assert!(!reason.contains(&status.to_string()));
    }
    let error = reqwest::Client::builder()
        .no_proxy()
        .build()?
        .get("invalid url")
        .build()
        .unwrap_err();
    assert_eq!(request_failure(&error), UNREACHABLE);
    Ok(())
}
