//! Synthetic bytes and temporary local state only. No desktop, codecs or model.
use super::*;
use crate::util::set;
use rusqlite::params;

#[test]
fn picker_refuses_paths_from_the_webview_and_requires_a_bound_model() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let service = Service::open(
        temp.path().join("data"),
        temp.path().join("engine"),
        true,
        Box::new(|_| {}),
    )?;
    let state = service.snapshot()?;
    let mut args = json!({"project":state["project"],"chat":state["chat"]});
    let path = temp.path().join("never-open.png");
    let offline = service.managed_media_sample(&args, &path).unwrap_err();
    assert_eq!(offline.to_string(), "MD-OFFLINE");
    args["path"] = json!("never-open.png");
    let blocked = service.dispatch("managed.media.pick", &args).unwrap_err();
    assert_eq!(blocked.to_string(), "MD-TICKET");
    assert!(!path.exists());
    service.close();
    Ok(())
}

fn client() -> Client {
    Client {
        project: new_id(),
        chat: new_id(),
    }
}
fn target() -> Binding {
    Binding {
        model: "Example".into(),
        generation: new_id(),
        link: new_id(),
        context: 8192,
    }
}
fn asset(video: bool) -> Asset {
    Asset {
        width: 224,
        height: 168,
        duration: video.then_some(4000),
        data: Zeroizing::new(vec![1, 2, 3]),
        visual: estimate(224, 168, if video { 8 } else { 1 }),
    }
}

// Avoid even the expiration task in these tests.
fn approved(work: &Workspace, client: &Client, expired: bool) -> Result<String> {
    let mut guard = work.begin(client.clone(), target())?;
    let (sender, _receiver) = oneshot::channel();
    let review = Review {
        asset: asset(true),
        issued: Instant::now(),
        at: now() - if expired { 120_001 } else { 0 },
        _timer: sender,
    };
    work.lock().as_mut().unwrap().review = Some(review);
    guard.keep = true;
    Ok(guard.request.ticket.clone())
}

#[test]
fn one_time_ticket_rejects_replay_late_scope_and_stale_cancel() -> Result<()> {
    let me = client();
    let work = Workspace::default();
    let first = approved(&work, &me, false)?;
    let generation = work
        .lock()
        .as_ref()
        .unwrap()
        .request
        .bound
        .generation
        .clone();
    assert!(work.uses_generation(&generation));
    assert!(!work.uses_generation(&new_id()));
    assert_eq!(first.len(), 32);
    assert!(work.consume(&client(), &first).is_err());
    assert!(work.consume(&me, &new_id()).is_err());
    let (guard, _) = work.consume(&me, &first)?;
    assert!(work.consume(&me, &first).is_err());
    assert!(work.begin(me.clone(), target()).is_err());
    work.cancel(|r| r.ticket == first);
    assert!(guard.request.abort.stopped());
    assert!(work.uses_generation(&generation));
    drop(guard);
    assert!(!work.uses_generation(&generation));
    let expired = approved(&work, &me, true)?;
    let stale = work
        .lock()
        .as_ref()
        .unwrap()
        .request
        .bound
        .generation
        .clone();
    assert!(!work.uses_generation(&stale));
    assert!(work.consume(&me, &expired).is_err());
    let second = approved(&work, &me, false)?;
    work.cancel(|r| r.ticket == first);
    work.revoke_project(&new_id());
    work.select_chat(&me.project, &me.chat);
    assert!(work.lock().is_some());
    work.select_chat(&me.project, &new_id());
    assert!(work.consume(&me, &second).is_err());
    let last = approved(&work, &me, false)?;
    work.revoke_all();
    assert!(work.consume(&me, &last).is_err());
    Ok(())
}

#[test]
fn client_must_be_active_and_no_path_or_url_is_accepted() -> Result<()> {
    let db = Connection::open_in_memory()?;
    db.execute_batch(include_str!("../../schema.sql"))?;
    let c = client();
    let space = new_id();
    db.execute("INSERT INTO spaces VALUES(?,'Test','folder',0)", [&space])?;
    db.execute(
        "INSERT INTO projects(id,space,name,created,modified) VALUES(?,?,'Project',1,1)",
        params![c.project, space],
    )?;
    db.execute(
        "INSERT INTO chats(id,project,title) VALUES(?,?,'Test')",
        params![c.chat, c.project],
    )?;
    set(&db, "project", &json!(c.project))?;
    set(&db, &format!("chat:{}", c.project), &json!(c.chat))?;
    c.check(&db)?;
    let mut data = json!({"project":c.project,"chat":c.chat});
    exact(&data, &["project", "chat"])?;
    data["path"] = json!("sample.mp4");
    assert!(exact(&data, &["project", "chat"]).is_err());
    data["url"] = json!("arbitrary");
    assert!(exact(&data, &["project", "chat"]).is_err());
    set(&db, "project", &json!(new_id()))?;
    assert!(c.check(&db).is_err());
    set(&db, "project", &json!(c.project))?;
    set(&db, &format!("chat:{}", c.project), &json!(new_id()))?;
    assert!(c.check(&db).is_err());
    Ok(())
}

#[test]
fn only_normalized_bytes_and_prompt_enter_the_request() -> Result<()> {
    for video in [false, true] {
        let media = asset(video);
        let payload = ask::payload("Example", &media, "Review", 128);
        let key = if video { "video_url" } else { "image_url" };
        let expected = if video {
            "data:video/mp4;base64,AQID"
        } else {
            "data:image/jpeg;base64,AQID"
        };
        let body = &payload.0;
        assert_eq!(body["messages"].as_array().unwrap().len(), 1);
        assert_eq!(body["messages"][0]["role"], "user");
        assert_eq!(body["messages"][0]["content"][0][key]["url"], expected);
        assert_eq!(body["messages"][0]["content"][1]["text"], "Review");
        assert_eq!(body["max_tokens"], 128);
        assert!(body.get("tools").is_none() && body.get("user").is_none());
    }
    let opts = json!({"budget":8192,"limit":4096});
    assert_eq!(
        ask::capacity(&opts, 8192, asset(true).visual, "Review")?,
        (512, 8192)
    );
    assert!(ask::capacity(&opts, 512, asset(true).visual, "Review").is_err());
    assert!(ask::capacity(&json!({"budget":16,"limit":1}), 8192, 1, "Review").is_err());
    assert_eq!(ask::prompt(&json!({"prompt":"  Review \n"}))?, "Review");
    assert!(ask::prompt(&json!({"prompt":"  "})).is_err());
    assert!(ask::prompt(&json!({"prompt":"🙂".repeat(1001)})).is_err());
    Ok(())
}

#[test]
fn bounded_mp4_including_fragmented_packet_counts() -> Result<()> {
    let probe = json!({"format":{"duration":"4.000000"},"streams":[{
        "codec_type":"video","codec_name":"h264","duration":"4.000000","nb_read_packets":"8",
        "width":224,"height":168,"disposition":{"attached_pic":0}}]});
    video::inspect(&probe)?;
    assert!(video::header(b"\x00\x00\x00\x18ftypiso5\x00\x00\x00\x00"));
    assert!(!video::header(b"#EXTM3U\n"));
    assert!(!video::header(b"\x00\x00\x00\x18ftypqt  \x00\x00\x00\x00"));
    for (field, val) in [
        ("width", json!(1921)),
        ("height", json!(0)),
        ("duration", json!("10.00001")),
        ("nb_read_packets", json!("9999")),
        ("nb_read_packets", Value::Null),
        ("codec_name", json!("unsupported")),
        ("disposition", json!({"attached_pic":1})),
    ] {
        let mut bad = probe.clone();
        bad["streams"][0][field] = val;
        assert!(video::inspect(&bad).is_err());
    }
    let mut bad = probe.clone();
    bad["format"]["duration"] = json!("10.00001");
    assert!(video::inspect(&bad).is_err());
    bad = probe.clone();
    bad["streams"]
        .as_array_mut()
        .unwrap()
        .push(probe["streams"][0].clone());
    assert!(video::inspect(&bad).is_err());
    Ok(())
}

#[test]
fn concealed_pixels_are_flattened_and_animation_chunks_are_refused() {
    let mut input = [3, 9, 15, 0, 1, 7, 9, 255];
    picture::flatten(&mut input);
    assert_eq!(input, [255, 255, 255, 255, 1, 7, 9, 255]);
    let mut bytes = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
    bytes.extend([0; 17]);
    bytes.extend(b"\0\0\0\0IEND\0\0\0\0");
    // Signature and chunk policy is a precheck. Real decoding is mandatory.
    assert!(picture::static_png(&bytes));
    let end = bytes.len() - 12;
    bytes.splice(end..end, b"\0\0\0\0acTL\0\0\0\0".iter().copied());
    assert!(!picture::static_png(&bytes));
    bytes[8..12].copy_from_slice(&u32::MAX.to_be_bytes());
    assert!(!picture::static_png(&bytes));
}

#[test]
fn reject_tainted_replies_and_keep_errors_generic() -> Result<()> {
    let mut raw = json!({"choices":[{"message":{"role":"assistant","content":"Red blue"},
        "finish_reason":"stop"}],"usage":{"completion_tokens":9,"prompt_tokens":70}});
    assert_eq!(ask::decode(&raw, 10, 90)?, ("Red blue".to_owned(), false));
    assert!(ask::decode(&raw, 8, 90).is_err());
    assert!(ask::decode(&raw, 10, 78).is_err());
    raw["choices"][0]["finish_reason"] = json!("length");
    assert!(ask::decode(&raw, 10, 90)?.1);
    raw["choices"][0]["message"]["tool_calls"] = json!([{"name":"never"}]);
    assert!(ask::decode(&raw, 10, 90).is_err());
    raw["error"] = json!("private");
    assert_eq!(
        safe(ask::decode(&raw, 10, 90).unwrap_err()).to_string(),
        "MD-REPLY"
    );
    assert_eq!(
        safe(anyhow::anyhow!("Synthetic private detail")).to_string(),
        "MD-LOCAL"
    );
    Ok(())
}
