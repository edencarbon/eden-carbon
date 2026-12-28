//! No worker thread, audio device, model, or live profile.
use super::*;

#[test]
fn blur_before_the_ipc_worker_runs_invalidates_a_pending_call() -> Result<()> {
    let (_dir, app) = fixture()?;
    let ticket = app.voice.ticket();
    assert!(app.voice.revoke_call().is_none());
    assert!(
        app.voice_action_at("voice.begin", &begin(), ticket)
            .is_err()
    );
    let newer = app.voice.ticket();
    let _next = start(&app)?;
    assert!(app.voice_action_at("voice.begin", &begin(), newer).is_err());
    app.voice.revoke_all();
    assert!(app.voice_action_at("voice.begin", &begin(), newer).is_err());
    Ok(())
}

fn select(app: &Service, chat: &str) -> Result<()> {
    app.store("chat.select", &json!({"project":PROJECT,"chat":chat}))?;
    Ok(())
}

fn confirm_cancelled(app: &Service, receipt: &Value) -> Result<()> {
    let db = app.conn()?;
    let job = id(receipt, "id")?;
    let message = id(receipt, "message")?;
    assert!(db.has_row(
        "SELECT 1 FROM jobs j
         JOIN messages a ON a.id=json_extract(j.spec,'$.message') AND a.chat=j.chat
         JOIN messages u ON u.id=json_extract(j.spec,'$.user') AND u.chat=j.chat
         WHERE j.id=? AND j.chat=? AND j.status='cancelled' AND j.attempt=0
         AND a.id=? AND a.role='assistant' AND a.status='cancelled'
         AND u.role='user' AND u.status='done' AND u.text=?",
        [job, CHAT, message, LAST],
    )?);
    let count: i64 = db.query_row(
        "SELECT COUNT(*) FROM events WHERE job=? AND status='cancelled'",
        [job],
        |r| r.get(0),
    )?;
    assert_eq!(count, 1);
    Ok(())
}

#[test]
fn returning_to_a_chat_never_resurrects_a_caption_or_active_worker() -> Result<()> {
    let (_dir, app) = fixture()?;
    let recording = start(&app)?;
    let (cancel, end) = app.voice.start(PROJECT, &recording, true)?;
    let task = Task {
        app: &app,
        project: PROJECT,
        cancel,
        end,
    };
    select(&app, OTHER)?;
    select(&app, CHAT)?;
    assert!(task.cancel.load(SeqCst));
    assert!(app.voice.remember(&recording, &task, LAST).is_err());
    drop(task);

    let stale = prepared(&app)?;
    select(&app, OTHER)?;
    select(&app, CHAT)?;
    assert!(app.voice_action("voice.call.send", &stale).is_err());
    empty(&app)?;

    let current = prepared(&app)?;
    select(&app, CHAT)?; // reselecting the same chat preserves the grant
    assert!(select(&app, &new_id()).is_err());
    let receipt = app.voice_action("voice.call.send", &current)?;
    let (job, active) = queued(&app, &receipt)?;
    app.register_voice_turn(&job, &active)?;
    select(&app, OTHER)?;
    select(&app, CHAT)?;
    assert_eq!(active.flag.load(SeqCst), 2);
    assert!(
        app.authorize_voice_inference(PROJECT, &active.flag, None, LAST, &job["spec"]["settings"],)
            .is_err()
    );
    Ok(())
}

#[test]
fn stop_covers_a_commit_during_stop_and_does_not_consume_the_next_utterance() -> Result<()> {
    let (_dir, app) = fixture()?;
    let mut op = prepared(&app)?;
    let stale = op.clone();
    // Simulate enqueue winning the session mutex just before Workspace::stop.
    let receipt = app.with_voice_cleanup(|| {
        let receipt = app.voice_action("voice.call.send", &op)?;
        app.voice.stop(PROJECT, &op, false)?;
        Ok(receipt)
    })?;
    confirm_cancelled(&app, &receipt)?;
    advance(&mut op);
    recognize(&app, &mut op, "Seconda frase")?;
    let next = app.voice_action("voice.call.send", &op)?;
    app.voice_action("voice.stop", &stale)?;
    queued(&app, &next)?;
    confirm_cancelled(&app, &receipt)?;
    Ok(())
}

#[test]
fn retiring_a_queued_voice_turn_preserves_other_jobs_and_user_history() -> Result<()> {
    for action in [
        "voice.stop",
        "voice.revoke",
        "manual",
        "chat.new",
        "chat.select",
        "project",
        "blur",
        "pause",
    ] {
        let (_dir, app) = fixture()?;
        let regular = app.send(&json!({
            "project":PROJECT, "chat":OTHER, "text":"Ordinary", "refs":[],
        }))?;
        let op = prepared(&app)?;
        let voice = app.voice_action("voice.call.send", &op)?;
        let (job, active) = queued(&app, &voice)?;
        match action {
            "voice.stop" | "voice.revoke" => {
                app.voice_action(action, &op)?;
                app.voice_action(action, &op)?;
            }
            "manual" => {
                app.voice_action(
                    "voice.begin",
                    &json!({
                        "project":PROJECT, "input":false, "output":true, "consent":true,
                    }),
                )?;
            }
            "chat.new" => {
                app.store("chat.new", &json!({"project":PROJECT}))?;
                select(&app, CHAT)?;
            }
            "chat.select" => {
                select(&app, OTHER)?;
                select(&app, CHAT)?;
            }
            "project" => {
                let other = new_id();
                app.conn()?.execute(
                    "INSERT INTO projects(id,space,name,created,modified) VALUES(?,?,'B',1,1)",
                    [other.as_str(), SPACE],
                )?;
                app.store("project.select", &json!({"project":other}))?;
                app.store("project.select", &json!({"project":PROJECT}))?;
            }
            "blur" => {
                let pending = app.voice.revoke_call().context("missing receipt")?;
                assert!(app.voice.session.try_lock().is_ok());
                assert!(app.register_voice_turn(&job, &active).is_err());
                pending.finish(&app)?;
            }
            "pause" => {
                app.job_action("global", &json!({"action":"pause"}))?;
                app.job_action("global", &json!({"action":"resume"}))?;
            }
            _ => unreachable!(),
        }
        confirm_cancelled(&app, &voice)?;
        assert!(app.register_voice_turn(&job, &active).is_err(), "{action}");
        queued(&app, &regular)?;
        assert!(!app.paused.load(SeqCst));
        assert!(!app.emergency.load(SeqCst));
        let next = prepared(&app)?;
        let next_receipt = app.voice_action("voice.call.send", &next)?;
        app.voice_action("voice.revoke", &op)?; // delayed callback from the previous call
        queued(&app, &next_receipt)?;
    }
    Ok(())
}

#[test]
fn stale_stop_bad_token_and_rejected_replacement_cannot_cancel_the_current_turn() -> Result<()> {
    let (_dir, app) = fixture()?;
    let op = prepared(&app)?;
    let receipt = app.voice_action("voice.call.send", &op)?;
    let mut stale = op.clone();
    stale["sequence"] = json!(1);
    app.voice_action("voice.stop", &stale)?;
    stale["session"] = json!(new_id());
    app.voice_action("voice.revoke", &stale)?;
    assert!(
        app.voice_action(
            "voice.begin",
            &json!({
                "project":PROJECT, "input":true, "consent":false,
            })
        )
        .is_err()
    );
    let (job, active) = queued(&app, &receipt)?;
    app.register_voice_turn(&job, &active)?;
    assert_eq!(active.flag.load(SeqCst), 0);
    Ok(())
}

#[test]
fn late_cleanup_never_overwrites_a_claimed_finished_or_mismatched_job() -> Result<()> {
    for change in [
        "status='running',attempt=1",
        "status='done'",
        "spec=json_set(spec,'$.message','replacement')",
        "spec=json_set(spec,'$.user','replacement')",
        "spec=json_remove(spec,'$.voiceCall')",
        "spec='malformed'",
    ] {
        let (_dir, app) = fixture()?;
        let op = prepared(&app)?;
        let receipt = app.voice_action("voice.call.send", &op)?;
        let pending = app.voice.revoke_call().context("missing receipt")?;
        let job = id(&receipt, "id")?;
        app.conn()?
            .execute(&format!("UPDATE jobs SET {change} WHERE id=?"), [job])?;
        pending.finish(&app)?;
        let db = app.conn()?;
        assert!(!db.has_row(
            "SELECT 1 FROM events WHERE job=? AND status='cancelled'",
            [job]
        )?);
        assert!(db.has_row(
            "SELECT 1 FROM messages WHERE id=? AND status='queued'",
            [id(&receipt, "message")?],
        )?);
    }
    Ok(())
}

#[test]
fn queue_expiry_only_retires_the_due_receipt_behind_an_unrelated_job() -> Result<()> {
    let (_dir, app) = fixture()?;
    let clock = app.voice.queue_clock.attach().context("clock")?;
    assert!(app.voice.queue_clock.attach().is_none());
    let other = app.send(&json!({
        "project":PROJECT, "chat":OTHER, "text":"Ordinary", "refs":[],
    }))?;
    let (_, active) = queued(&app, &other)?;
    app.conn()?.execute(
        "UPDATE jobs SET status='running', attempt=1 WHERE id=?",
        [&active.id],
    )?;
    *app.active.lock().unwrap() = Some(active.clone());

    let op = prepared(&app)?;
    let receipt = app.voice_action("voice.call.send", &op)?;
    let (job, due) = clock.borrow().clone().context("missing alarm")?;
    assert_eq!(job, id(&receipt, "id")?);
    let early = due - Duration::from_millis(1);
    assert!(!app.expire_queued_voice_turn(&job, due, early)?);
    assert!(!app.expire_queued_voice_turn(&job, early, due)?);
    queued(&app, &receipt)?;
    assert!(app.expire_queued_voice_turn(&job, due, due)?);
    assert!(clock.borrow().is_none());
    assert!(!app.expire_queued_voice_turn(&job, due, due)?);
    confirm_cancelled(&app, &receipt)?;
    assert_eq!(active.flag.load(SeqCst), 0);
    assert!(app.conn()?.has_row(
        "SELECT 1 FROM jobs WHERE id=? AND status='running' AND attempt=1",
        [&active.id],
    )?);

    // The expired row no longer blocks admission. A late alarm cannot cancel
    // or disarm the next receipt, even when both share one session end.
    let op = prepared(&app)?;
    let next = app.voice_action("voice.call.send", &op)?;
    let (next_job, next_due) = clock.borrow().clone().context("missing alarm")?;
    assert_eq!(next_job, id(&next, "id")?);
    assert!(!app.expire_queued_voice_turn(&job, next_due, next_due)?);
    app.voice.queue_clock.disarm(&job);
    assert_eq!(*clock.borrow(), Some((next_job, next_due)));
    queued(&app, &next)?;
    Ok(())
}

#[test]
fn queue_expiry_never_takes_over_a_claimed_or_registered_turn() -> Result<()> {
    for registered in [false, true] {
        let (_dir, app) = fixture()?;
        let clock = app.voice.queue_clock.attach().context("clock")?;
        let op = prepared(&app)?;
        let receipt = app.voice_action("voice.call.send", &op)?;
        let (job, due) = clock.borrow().clone().context("missing alarm")?;
        let (row, active) = queued(&app, &receipt)?;
        if registered {
            // Leave the synthetic row queued to exercise the in-memory guard
            // independently from the SQL guard on a claimed job.
            app.register_voice_turn(&row, &active)?;
            assert!(clock.borrow().is_none());
        } else {
            app.conn()?.execute(
                "UPDATE jobs SET status='running', attempt=1 WHERE id=?",
                [&job],
            )?;
        }
        assert!(!app.expire_queued_voice_turn(&job, due, due)?);
        assert_eq!(active.flag.load(SeqCst), 0);
        assert!(!app.conn()?.has_row(
            "SELECT 1 FROM events WHERE job=? AND status='cancelled'",
            [&job],
        )?);
    }
    Ok(())
}
