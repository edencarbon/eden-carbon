//! Real, temporary SQLite schema only. No worker, server or model required.
use super::*;
use crate::store;

const SENTINEL: &str = "synthetic input/output must not enter the journal";
const SAVING: &str = "Salvataggio interrotto. Verifica la destinazione prima di ripetere.";

// Include an actual assistant row for each of the chat transitions covered
// by cancel_waiting or startup. Other jobs have no related message.
fn seed(db: &Connection, status: &str) -> Result<String> {
    let project = setting(db, "project");
    let p = project.as_str().context("Missing fixture project")?;
    let mut spec = json!({"prompt": SENTINEL});
    let mut chat = None;
    let kind = match status {
        "queued" | "running" | "paused" => {
            let c = store::new_chat(db, p)?;
            let message = new_id();
            let state = if status == "running" {
                "streaming"
            } else {
                status
            };
            db.execute(
                "INSERT INTO messages(id,chat,role,text,created,status)
                 VALUES(?,?,'assistant',?,1,?)",
                params![message, c, SENTINEL, state],
            )?;
            spec["message"] = json!(message);
            chat = Some(c);
            "chat"
        }
        "writing" => "routine",
        _ => "agent",
    };
    let job = queue(
        db,
        p,
        chat.as_deref(),
        kind,
        SENTINEL,
        &spec,
        status,
        5,
        None,
    )?;
    db.execute(
        "UPDATE jobs SET result=?,modified=1,attempt=? WHERE id=?",
        params![
            json!({"text": SENTINEL}).to_string(),
            attempts(status),
            &job
        ],
    )?;
    Ok(job)
}

fn attempts(status: &str) -> i64 {
    match status {
        "queued" | "draft" | "starting" => 0,
        _ => 1,
    }
}

fn check(db: &Connection, job: &str, before: &str, after: &str) -> Result<()> {
    let entry = rows(
        db,
        "SELECT status,modified,attempt,result result_json FROM jobs WHERE id=?",
        [job],
    )?
    .pop()
    .context("Missing job")?;
    ensure!(entry["status"] == after && entry["attempt"] == attempts(before));
    ensure!(entry["result"]["text"] == SENTINEL);
    let events = rows(
        db,
        "SELECT status,at,info FROM events WHERE job=? ORDER BY seq",
        [job],
    )?;
    ensure!(events.first().is_some_and(|e| e["status"] == before));
    ensure!(events.iter().all(|e| !string(e, "info").contains(SENTINEL)));
    if before == after {
        ensure!(events.len() == 1 && entry["modified"] == 1);
    } else {
        ensure!(events.len() == 2 && events[1]["status"] == after);
        let info = match (before, after) {
            ("writing", "interrupted") => SAVING,
            (_, "interrupted") => "Lavoro interrotto alla chiusura precedente.",
            (_, "cancelled") => "Interrotto su richiesta",
            _ => anyhow::bail!("Unexpected fixture transition"),
        };
        ensure!(events[1]["info"] == info);
        if before == "writing" {
            ensure!(entry["modified"] == 1 && entry["result"]["error"] == SAVING);
        } else {
            ensure!(events[1]["at"] == entry["modified"] && entry["modified"] != 1);
        }
    }
    if matches!(before, "queued" | "running" | "paused") {
        let state: String = db.query_row(
            "SELECT status FROM messages WHERE id=(SELECT json_extract(spec,'$.message') FROM jobs WHERE id=?)",
            [job],
            |r| r.get(0),
        )?;
        let expected = if after == "running" {
            "streaming"
        } else {
            after
        };
        ensure!(state == expected);
    }
    Ok(())
}

fn cancel_once(db: &mut Connection) -> Result<()> {
    let tx = db.transaction()?;
    cancel_waiting(&tx)?;
    tx.commit()?;
    Ok(())
}

#[test]
fn stop_records_only_pending_cancellations_and_rolls_back_together() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let mut db = store::init(temp.path())?;
    let mut jobs = vec![];
    for status in [
        "queued",
        "paused",
        "running",
        "draft",
        "approval",
        "done",
        "cancelled",
    ] {
        jobs.push((status, seed(&db, status)?));
    }
    // Fail after the bulk insert. Neither the message updates nor the new
    // events may outlive the rejected job transition.
    db.execute_batch(
        "CREATE TEMP TRIGGER stop_fault BEFORE UPDATE OF status ON jobs
         WHEN NEW.status='cancelled' BEGIN SELECT RAISE(ABORT,'test failure'); END;",
    )?;
    ensure!(cancel_once(&mut db).is_err());
    for (before, job) in &jobs {
        check(&db, job, before, before)?;
    }
    db.execute_batch("DROP TRIGGER stop_fault;")?;
    cancel_once(&mut db)?;
    cancel_once(&mut db)?;
    for (before, job) in jobs {
        let after = if matches!(before, "queued" | "paused") {
            "cancelled"
        } else {
            before
        };
        check(&db, &job, before, after)?;
    }
    Ok(())
}

#[test]
fn startup_records_interrupted_jobs_once_and_preserves_partial_results() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let db = store::init(temp.path())?;
    let mut jobs = vec![];
    for status in [
        "queued",
        "starting",
        "running",
        "writing",
        "paused",
        "draft",
        "approval",
        "done",
        "interrupted",
        "cancelled",
        "error",
    ] {
        jobs.push((status, seed(&db, status)?));
    }
    db.execute_batch(
        "CREATE TRIGGER recovery_fault BEFORE UPDATE OF status ON jobs
         WHEN NEW.status='interrupted' BEGIN SELECT RAISE(ABORT,'test failure'); END;",
    )?;
    drop(db);
    ensure!(store::init(temp.path()).is_err());
    let unchanged = Connection::open(temp.path().join("carbon.sqlite"))?;
    for (before, job) in &jobs {
        check(&unchanged, job, before, before)?;
    }
    unchanged.execute_batch("DROP TRIGGER recovery_fault;")?;
    drop(unchanged);
    for _ in 0..2 {
        let db = store::init(temp.path())?;
        for (before, job) in &jobs {
            let after = match *before {
                "queued" | "running" | "starting" | "writing" => "interrupted",
                _ => *before,
            };
            check(&db, job, before, after)?;
        }
    }
    Ok(())
}
