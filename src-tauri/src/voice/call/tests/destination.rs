//! A pending managed startup owns the engine before it publishes a link.
//! Fixtures set only the in-memory state. No process or model is started.
use super::*;

#[test]
fn pending_basalt_cannot_start_a_gguf_call_or_take_its_transcript() -> Result<()> {
    let (_dir, app) = fixture()?;
    app.managed.test_pending_voice_start();
    assert!(app.connection_info(PROJECT).is_null());
    assert_eq!(start(&app).unwrap_err().to_string(), MANAGED_BUSY);
    assert!(app.voice.session.lock().unwrap().is_none());
    empty(&app)?;

    let (_dir, app) = fixture()?;
    let op = prepared(&app)?;
    app.managed.test_pending_voice_start();
    assert_eq!(
        app.voice_action("voice.call.send", &op)
            .unwrap_err()
            .to_string(),
        MANAGED_BUSY
    );
    empty(&app)
}

#[test]
fn managed_starting_after_gguf_admission_blocks_the_request_boundary() -> Result<()> {
    let (_dir, app) = fixture()?;
    let op = prepared(&app)?;
    let receipt = app.voice_action("voice.call.send", &op)?;
    let (job, active) = queued(&app, &receipt)?;
    app.register_voice_turn(&job, &active)?;
    app.managed.test_pending_voice_start();
    assert_eq!(
        app.authorize_voice_inference(PROJECT, &active.flag, None, LAST, &job["spec"]["settings"])
            .unwrap_err()
            .to_string(),
        MANAGED_BUSY
    );
    app.voice_action("voice.revoke", &op)?;
    assert_eq!(active.flag.load(SeqCst), 2);
    Ok(())
}
