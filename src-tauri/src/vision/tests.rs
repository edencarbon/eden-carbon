//! Synthetic values only. These tests never create a Service, start a process,
//! inspect the machine, touch installed components or use a screen or network.
use super::*;
use crate::util::set;

const P: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const CH: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const OTHER: &str = "cccccccccccccccccccccccccccccccc";
const RGB: [u8; 18] = [
    255, 0, 0, 0, 255, 0, 0, 0, 255, 17, 17, 17, 17, 17, 17, 17, 17, 17,
];

fn review() -> Value {
    json!({"project":P, "chat":CH, "width":2, "height":3, "source":"file",
        "language":"it", "engine":"qwen", "prompt":"Dove?", "sha256":hash(&RGB),
        "reviewed":true, "consent":true})
}

fn confirm(w: &Workspace, a: &Value) -> Result<Value> {
    let grant = w.prepare(P, CH, Approval::parse(a, false)?, || false)?;
    assert!(w.claim(P, CH, &grant.token).is_err());
    let response = w.publish(&grant, || false)?;
    assert_eq!(response["expiresIn"], 120);
    assert!(hex(string(&response, "session"), 32));
    let mut op = a.clone();
    op.as_object_mut().unwrap().remove("reviewed");
    op["rgb"] = STANDARD.encode(RGB).into();
    op["session"] = response["session"].clone();
    Ok(op)
}

#[test]
fn frozen_display_is_separate_from_a_window_or_a_video_stream() -> Result<()> {
    let mut data = review();
    data["source"] = "screen-still".into();
    let still = Approval::parse(&data, false)?;
    data["source"] = "window".into();
    assert!(Approval::parse(&data, false)? != still);
    for source in ["monitor", "desktop", "webcam", "live"] {
        data["source"] = source.into();
        assert!(Approval::parse(&data, false).is_err());
    }
    Ok(())
}

#[test]
fn rejects_extra_paths_invalid_shape_or_consent_before_any_model_access() -> Result<()> {
    for (field, bad) in [
        ("width", json!(1)),
        ("height", json!(1441)),
        ("height", json!(-2)),
        ("width", json!(2.5)),
        ("width", json!(u64::MAX)),
        ("source", json!("screen")),
        ("source", json!("camera")),
        ("engine", json!("cloud")),
        ("engine", json!("omni")),
        ("sha256", json!("F".repeat(64))),
        ("sha256", json!("a".repeat(63))),
        ("language", json!("en-US")),
        ("language", json!("en ")),
        ("prompt", json!("abc\u{202e}")),
        ("prompt", json!("x\u{0}y")),
        ("prompt", json!("é".repeat(1001))),
        ("prompt", Value::Null),
        ("reviewed", json!(false)),
        ("consent", json!(1)),
        ("consent", json!(false)),
        ("rgb", json!("AAAA")),
        ("path", json!("fake.png")),
        ("url", json!("other")),
        ("model", json!("user choice")),
        ("session", json!(OTHER)),
    ] {
        let mut op = review();
        op[field] = bad;
        assert!(Approval::parse(&op, false).is_err(), "{field}");
    }
    let mut op = review();
    op["width"] = 1440.into();
    op["height"] = 1001.into();
    assert!(Approval::parse(&op, false).is_err());
    op["height"] = 1000.into();
    op["prompt"] = "é".repeat(1000).into();
    assert_eq!(Approval::parse(&op, false)?.byte_len(), 4_320_000);
    op["prompt"] = "".into();
    op["engine"] = "omni".into();
    op["source"] = "window".into();
    for locale in ["it", "en", "es", "de", "fr"] {
        op["language"] = locale.into();
        Approval::parse(&op, false)?;
    }
    assert!(key(&json!({"session":format!("{P} ")}), "session").is_err());
    assert!(key(&json!({"session":P.to_uppercase()}), "session").is_err());
    Ok(())
}

#[test]
fn reviewed_rgb8_binds_every_field_and_rejects_replay_even_after_a_bad_attempt() -> Result<()> {
    let w = Workspace::default();
    let mut changed = RGB;
    changed[15] ^= 1;
    for patch in [
        json!({"width":3, "height":2}),
        json!({"source":"window"}),
        json!({"prompt":"Dove? "}),
        json!({"language":"en"}),
        json!({"engine":"omni","prompt":""}),
        json!({"consent":false}),
        json!({"sha256":hash(&changed),"rgb":STANDARD.encode(changed)}),
        json!({"rgb":STANDARD.encode(changed)}),
        json!({"rgb":STANDARD.encode(&RGB[..17])}),
        json!({"rgb":STANDARD.encode(&RGB[..15])}),
        json!({"rgb":STANDARD.encode([0u8;21])}),
        json!({"rgb":"!".repeat(24)}),
        json!({"rgb":Value::Null}),
        json!({"path":"ignored"}),
        json!({"reviewed":true}),
    ] {
        let mut op = confirm(&w, &review())?;
        for (k, v) in patch.as_object().unwrap() {
            op[k.as_str()] = v.clone();
        }
        let token = key(&op, "session")?;
        let grant = w.claim(P, CH, token)?;
        assert!(
            grant
                .matches_request(&op)
                .and_then(|_| { grant.approval.decode(string(&op, "rgb")) })
                .is_err()
        );
        assert!(w.claim(P, CH, token).is_err());
        w.revoke(P, CH, token);
        assert!(grant.cancelled());
    }
    let op = confirm(&w, &review())?;
    let token = key(&op, "session")?;
    assert!(w.claim(OTHER, CH, token).is_err());
    assert!(w.claim(P, OTHER, token).is_err());
    let grant = w.claim(P, CH, token)?;
    grant.matches_request(&op)?;
    assert_eq!(grant.approval.decode(string(&op, "rgb"))?.as_slice(), &RGB);
    assert!(
        w.prepare(P, CH, Approval::parse(&review(), false)?, || false)
            .is_err()
    );
    assert!(w.claim(P, CH, token).is_err());
    w.complete(&grant, || false)?;
    assert!(grant.cancelled());
    assert!(w.complete(&grant, || false).is_err());
    assert!(w.claim(P, CH, token).is_err());
    Ok(())
}

#[test]
fn revocation_and_preparation_cannot_resurrect_stale_grants() -> Result<()> {
    let w = Workspace::default();
    let parse = || Approval::parse(&review(), false);
    assert!(w.prepare(P, CH, parse()?, || true).is_err());
    let pending = w.prepare(P, CH, parse()?, || false)?;
    assert!(w.publish(&pending, || true).is_err());
    w.revoke_all();
    assert!(w.publish(&pending, || false).is_err());
    for wall in [false, true] {
        let mut pending = w.prepare(P, CH, parse()?, || false)?;
        pending.expire(wall);
        assert!(w.publish(&pending, || false).is_err());
        let op = confirm(&w, &review())?;
        let mut grant = w.claim(P, CH, key(&op, "session")?)?;
        grant.expire(wall);
        assert!(grant.cancelled());
        assert!(w.complete(&grant, || false).is_err());
        w.revoke_all();
    }
    let old = confirm(&w, &review())?;
    let newer = confirm(&w, &review())?;
    assert!(w.claim(P, CH, key(&old, "session")?).is_err());
    let op = w.claim(P, CH, key(&newer, "session")?)?;
    w.revoke(P, CH, key(&old, "session")?);
    w.revoke(P, OTHER, &op.token);
    w.select_chat(OTHER, OTHER);
    w.select_chat(P, CH);
    assert!(!op.cancelled());
    w.select_chat(P, OTHER);
    w.select_chat(P, CH);
    assert!(op.cancelled());
    assert!(w.complete(&op, || false).is_err());
    let attempt = confirm(&w, &review())?;
    let current = w.claim(P, CH, key(&attempt, "session")?)?;
    assert!(w.complete(&current, || true).is_err());
    w.revoke_all();
    assert!(current.cancelled());
    assert!(w.complete(&current, || false).is_err());
    Ok(())
}

#[test]
fn db_scope_checks_active_project_chat_and_profile_language() -> Result<()> {
    let db = Connection::open_in_memory()?;
    db.execute_batch(
        "CREATE TABLE projects(id TEXT PRIMARY KEY, archived INTEGER);
        CREATE TABLE chats(id TEXT PRIMARY KEY, project TEXT);
        CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT);",
    )?;
    db.execute("INSERT INTO projects VALUES (?,0)", [P])?;
    db.execute("INSERT INTO chats VALUES (?,?)", [CH, P])?;
    set(&db, "project", &json!(P))?;
    set(&db, &format!("chat:{P}"), &json!(CH))?;
    set(&db, "profile", &json!({"locale":"it","offline":true}))?;
    scope(&db, P, CH, Some("it"))?;
    assert!(scope(&db, P, CH, Some("en")).is_err());
    set(&db, "project", &json!(OTHER))?;
    assert!(scope(&db, P, CH, None).is_err());
    set(&db, "project", &json!(P))?;
    set(&db, &format!("chat:{P}"), &json!(OTHER))?;
    assert!(scope(&db, P, CH, None).is_err());
    assert!(scope(&db, P, OTHER, None).is_err());
    set(&db, &format!("chat:{P}"), &json!(CH))?;
    db.execute("UPDATE projects SET archived=1 WHERE id=?", [P])?;
    assert!(scope(&db, P, CH, Some("it")).is_err());
    Ok(())
}

#[test]
fn qwen_is_plain_text_only_without_truncating_the_response() -> Result<()> {
    let example = "<b>Untrusted</b>\n/do-nothing\t🏁";
    assert_eq!(validated_text(example.into())?, example);
    for text in [
        " ".into(),
        "\u{2060}".into(),
        "x\u{0000}".into(),
        "x\u{061c}".into(),
        "🏁".repeat(16001),
    ] {
        assert!(validated_text(text).is_err());
    }
    Ok(())
}
