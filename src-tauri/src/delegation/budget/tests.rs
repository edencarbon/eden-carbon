//! Synthetic identifiers and the real SQLite schema. No model or worker.
use super::*;

fn settings(individual: u64) -> Value {
    json!({"model":"fixture","backend":"CPU","context":512,"limit":48,
        "temperature":0.0,"budget":individual})
}

fn fixture(db: &Connection, cap: u64) -> Result<(String, String, Value)> {
    let p = setting(db, "project")
        .as_str()
        .context("Missing project")?
        .to_owned();
    let team = new_id();
    let lead = new_id();
    let data = json!({"version":1,"goal":"Synthetic","teamBudget":cap,"steps":[
        {"id":lead,"parent":"","agent":"A01","task":"Read","priority":5,"needs":[]},
        {"id":new_id(),"parent":lead,"agent":"A02","task":"Review","priority":3,"needs":[]}
    ]});
    crate::delegation::validate(&data)?;
    db.execute(
        "INSERT INTO objects VALUES(?1,?2,'delegation','Synthetic',?3,1,1)",
        params![team, p, data.to_string()],
    )?;
    Ok((p, team, data))
}

fn enqueue(
    db: &Connection,
    p: &str,
    team: &str,
    data: &Value,
    n: usize,
    cfg: &Value,
) -> Result<(String, Value)> {
    let cap = data["teamBudget"].as_u64().unwrap();
    let (_, grant) = quote(db, p, team, cap, cfg, None)?;
    let spec = json!({"settings":cfg,"step":data["steps"][n]["id"],
        "teamBudget":cap,"teamReserve":grant});
    let id = jobs::queue(db, p, None, "agent", "Test", &spec, "queued", 5, Some(team))?;
    reserve(db, &id, 1, grant)?;
    Ok((id, spec))
}

fn claim(db: &Connection, job: &str) -> Result<()> {
    jobs::record(db, job, "running", "Test")?;
    db.execute("UPDATE jobs SET attempt=attempt+1 WHERE id=?", [job])?;
    Ok(())
}

#[test]
fn mismatched_input_keeps_the_larger_of_the_reservation_and_receipt() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let mut db = store::init(temp.path())?;
    let (p, t, plan) = fixture(&db, 560)?;
    let cfg = settings(1_024);
    for (n, reported) in [5, 75].into_iter().enumerate() {
        let (job, spec) = enqueue(&db, &p, &t, &plan, n, &cfg)?;
        claim(&db, &job)?;
        admit(&mut db, &p, &job, 12, 48)?;
        settle(
            &db,
            &job,
            &spec,
            &json!({
                "model":"fixture","prompt":reported,"output":5,"total":reported+5,"estimated":false
            }),
        )?;
        jobs::record(&db, &job, "done", "Test")?;
    }
    let ledger = summary(&db, &p, &t, 560)?;
    assert_eq!(ledger["used"], 90);
    assert_eq!(ledger["withheld"], 50);
    assert_eq!(ledger["remaining"], 420);
    assert_eq!(ledger["reserved"], 0);
    Ok(())
}

#[test]
fn reservations_reconcile_exact_usage_and_isolate_projects_and_teams() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let mut db = store::init(temp.path())?;
    let (p, t, plan) = fixture(&db, 560)?;
    let (_, other, _) = fixture(&db, 560)?;
    let cfg = settings(1_024);
    let (a, spec) = enqueue(&db, &p, &t, &plan, 0, &cfg)?;
    assert_eq!(spec["teamReserve"], 504);
    let (b, second) = enqueue(&db, &p, &t, &plan, 1, &cfg)?;
    assert_eq!(second["teamReserve"], 56);
    assert!(quote(&db, &p, &t, 560, &cfg, None).is_err());
    let full = summary(&db, &p, &t, 560)?;
    assert!(full["remaining"] == 0 && full["reserved"] == 560 && full["warning"] == true);
    assert_eq!(summary(&db, &p, &other, 560)?["remaining"], 560);
    assert_eq!(summary(&db, "other", &t, 560)?["remaining"], 560);
    jobs::record(&db, &b, "cancelled", "Test")?;
    claim(&db, &a)?;
    admit(&mut db, &p, &a, 12, 48)?;
    assert_eq!(summary(&db, &p, &t, 560)?["reserved"], 60);
    assert!(admit(&mut db, &p, &a, 12, 48).is_err());
    let usage = json!({"model":"fixture","prompt":12,"output":5,"total":17,"estimated":false});
    settle(&db, &a, &spec, &usage)?;
    jobs::record(&db, &a, "done", "Test")?;
    assert_eq!(
        summary(&db, &p, &t, 560)?,
        json!({
            "limit":560,"used":17,"input":12,"output":5,"reserved":0,"withheld":0,
            "remaining":543,"warning":false
        })
    );
    db.execute("DELETE FROM events WHERE job=?", [&a])?;
    db.execute("DELETE FROM jobs WHERE id=?", [&a])?;
    assert!(!db.has_row("SELECT 1 FROM team_usage", [])?);
    Ok(())
}

#[test]
fn shortage_pauses_before_generation_and_uncertain_attempts_keep_their_ceiling() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let mut db = store::init(temp.path())?;
    let (p, t, mut plan) = fixture(&db, 80)?;
    let cfg = settings(160);
    assert!(quote(&db, &p, &t, 48, &cfg, None).is_err());
    let (job, spec) = enqueue(&db, &p, &t, &plan, 0, &cfg)?;
    claim(&db, &job)?;
    assert!(
        admit(&mut db, &p, &job, 40, 48)
            .unwrap_err()
            .is::<Exhausted>()
    );
    jobs::record(&db, &job, "paused", "Test")?;
    assert_eq!(summary(&db, &p, &t, 80)?["remaining"], 80);
    // The tokenizer discovered a minimum of 88. No new claim is possible
    // with an unchanged total, including through an older generic Resume.
    assert!(reserve_again(&db, &p, &job, "paused").is_err());
    assert!(
        db.execute("UPDATE jobs SET status='queued' WHERE id=?", [&job])
            .is_err()
    );
    for bad in [
        json!(0),
        json!(100_000_001),
        json!(-1),
        json!(null),
        json!(4.5),
        json!("100"),
    ] {
        plan["teamBudget"] = bad;
        assert!(crate::delegation::validate(&plan).is_err());
    }
    plan["teamBudget"] = json!(79);
    assert!(crate::delegation::check_save(&db, &p, &t, &plan).is_err());
    plan.as_object_mut().unwrap().remove("teamBudget");
    assert!(crate::delegation::check_save(&db, &p, &t, &plan).is_err());
    plan["teamBudget"] = json!(300);
    crate::delegation::check_save(&db, &p, &t, &plan)?;
    db.execute(
        "UPDATE objects SET data=?1,rev=2 WHERE id=?2",
        params![plan.to_string(), t],
    )?;
    reserve_again(&db, &p, &job, "paused")?;
    jobs::record(&db, &job, "queued", "Test")?;
    assert_eq!(summary(&db, &p, &t, 300)?["reserved"], 160);
    claim(&db, &job)?;
    admit(&mut db, &p, &job, 40, 48)?;
    for invalid in [
        json!({"model":"fixture","prompt":40,"output":1,"total":41,"estimated":true}),
        json!({"model":"other","prompt":40,"output":1,"total":41,"estimated":false}),
        json!({"model":"fixture","prompt":40,"output":1,"total":1,"estimated":false}),
        json!({"model":"fixture","prompt":40,"total":41,"estimated":false}),
    ] {
        settle(&db, &job, &spec, &invalid)?;
    }
    jobs::record(&db, &job, "paused", "Test")?;
    let report = summary(&db, &p, &t, 300)?;
    assert!(report["used"] == 0 && report["withheld"] == 88 && report["remaining"] == 212);
    // The per-assignment ceiling is still 160. Only 72 are free on that
    // assignment, regardless of the raised shared cap.
    assert_eq!(
        reserve_again(&db, &p, &job, "paused")
            .unwrap_err()
            .to_string(),
        ITEM
    );
    assert_eq!(quote(&db, &p, &t, 300, &cfg, None)?.1, 160);
    Ok(())
}

#[test]
fn older_database_gains_no_work_or_retroactive_charges_on_upgrade() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let db = store::init(temp.path())?;
    let (p, legacy, mut old) = fixture(&db, 500)?;
    old.as_object_mut().unwrap().remove("teamBudget");
    db.execute(
        "UPDATE objects SET data=? WHERE id=?",
        params![old.to_string(), legacy],
    )?;
    jobs::queue(
        &db,
        &p,
        None,
        "agent",
        "Old",
        &json!({"step":old["steps"][0]["id"]}),
        "done",
        5,
        Some(&legacy),
    )?;
    // Remove only this new feature from this disposable database to
    // reconstruct the existing v1 schema with legacy assignments.
    db.execute_batch(
        "DROP TRIGGER release_team_reservation;
        DROP TRIGGER require_team_reservation;
        DROP INDEX team_usage_jobs;
        DROP TABLE team_usage;",
    )?;
    drop(db);
    let mut db = store::init(temp.path())?;
    assert_eq!(crate::storage::relocate::check_store(&db)?, 1);
    assert!(!db.has_row("SELECT 1 FROM team_usage", [])?);
    crate::delegation::check_save(&db, &p, &legacy, &old)?;
    old["teamBudget"] = json!(500);
    assert!(crate::delegation::check_save(&db, &p, &legacy, &old).is_err());

    let (_, team, data) = fixture(&db, 1200)?;
    let cfg = settings(1024);
    let (started, _) = enqueue(&db, &p, &team, &data, 0, &cfg)?;
    let (waiting, _) = enqueue(&db, &p, &team, &data, 1, &cfg)?;
    claim(&db, &started)?;
    admit(&mut db, &p, &started, 12, 48)?;
    drop(db);
    for _ in 0..2 {
        let db = store::init(temp.path())?;
        let budget = summary(&db, &p, &team, 1200)?;
        assert!(budget["remaining"] == 1140 && budget["reserved"] == 0 && budget["withheld"] == 60);
        for id in [&started, &waiting] {
            assert!(db.has_row(
                "SELECT 1 FROM jobs WHERE id=? AND status='interrupted'",
                [id]
            )?);
        }
        assert!(!db.has_row("SELECT 1 FROM team_usage WHERE job=?", [&waiting])?);
    }
    Ok(())
}
