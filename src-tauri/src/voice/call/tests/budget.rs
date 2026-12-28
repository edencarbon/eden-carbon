//! Synthetic chat accounting. No engine process, audio or network access.
use super::*;
use crate::store::options;

fn debit(db: &Connection, chat: &str, meta: Value) -> Result<()> {
    db.execute(
        "INSERT INTO messages(id,chat,role,text,created,status,meta)
         VALUES(?,?,'assistant','',1,'done',?)",
        rusqlite::params![new_id(), chat, meta.to_string()],
    )?;
    Ok(())
}

#[test]
fn basalt_call_requires_room_for_the_smallest_real_turn() -> Result<()> {
    let (_dir, app) = fixture()?;
    let db = app.conn()?;
    let model = LocalModel {
        id: "local".into(),
        port: 31212,
        token: new_id(),
        generation: new_id(),
        pid: 4401,
    };
    app.link_managed(&db, PROJECT, &model, "none", 8192, json!({}))?;
    let mut link = app.connection_info(PROJECT);
    let target = Target::basalt(&link, &model)?;
    let mut opts = options(&db, PROJECT);
    opts["limit"] = json!(512);
    opts["context"] = json!(4096);
    // The local budget debit takes precedence over a provider's total.
    debit(&db, CHAT, json!({"budgetTokens":11, "total":2}))?;
    debit(&db, OTHER, json!({"total":1000}))?;
    for (budget, resident, expected) in [
        (512, 8192, Some(CALL_BUDGET)),
        (587, 8192, Some(CALL_BUDGET)),
        (588, 576, Some(CALL_CONTEXT)),
        (588, 577, None),
        (5000, 8192, None),
    ] {
        opts["budget"] = json!(budget);
        link["residentContext"] = json!(resident);
        validate_options(&opts)?;
        let result = target.check_first_turn(&db, CHAT, &opts, &link);
        let actual = crate::connectors::preflight(&db, CHAT, &link, "a", &opts);
        assert_eq!(result.is_ok(), actual.is_ok());
        assert_eq!(result.err().map(|e| e.to_string()).as_deref(), expected);
    }
    // The minimum is not credit for a longer transcript or a bypass of the
    // real byte check at enqueue time.
    opts["budget"] = json!(588);
    target.check_first_turn(&db, CHAT, &opts, &link)?;
    assert!(crate::connectors::preflight(&db, CHAT, &link, "è", &opts).is_err());
    assert!(!db.has_row("SELECT 1 FROM jobs", [])?);
    assert!(app.voice.session.lock().unwrap().is_none());
    Ok(())
}

#[test]
fn gguf_call_fails_before_grant_without_prompt_room_but_dictation_still_works() -> Result<()> {
    let (_dir, app) = fixture()?;
    {
        let db = app.conn()?;
        debit(&db, CHAT, json!({"total":9}))?;
        debit(&db, OTHER, json!({"total":1000}))?;
        let mut opts = options(&db, PROJECT);
        opts["limit"] = json!(512);
        opts["budget"] = json!(521);
        set(&db, &format!("options:{PROJECT}"), &opts)?;
    }
    let ticket = app.voice.ticket();
    assert_eq!(start(&app).unwrap_err().to_string(), CALL_BUDGET);
    assert_eq!(app.voice.ticket(), ticket);
    assert!(app.voice.session.lock().unwrap().is_none());
    assert!(!app.conn()?.has_row("SELECT 1 FROM jobs", [])?);

    let dictate = json!({"project":PROJECT, "chat":CHAT, "input":true, "consent":true});
    app.voice_action("voice.begin", &dictate)?;
    app.voice.revoke_all();
    {
        let db = app.conn()?;
        let mut opts = options(&db, PROJECT);
        opts["budget"] = json!(522);
        set(&db, &format!("options:{PROJECT}"), &opts)?;
    }
    // Leave tokenizer-specific checks to generation, not a byte estimate.
    start(&app)?;
    app.voice.revoke_all();
    Ok(())
}
