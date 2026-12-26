use super::*;

// An isolated SQLite database in memory. No real app, listener, worker,
// profile, credentials, GPU, model launch or local files are involved.
fn fixture() -> Connection {
    let db = Connection::open_in_memory().unwrap();
    db.execute_batch(include_str!("../../schema.sql")).unwrap();
    db.execute_batch("
        INSERT INTO spaces(id,name,icon) VALUES('space','Example','icon');
        INSERT INTO projects(id,space,name,created,modified) VALUES('a','space','A',1,1);
        INSERT INTO projects(id,space,name,created,modified) VALUES('b','space','B',1,1);
        INSERT INTO chats(id,project,title,created,modified) VALUES('old','a','Existing',1,1);
        INSERT INTO messages(id,chat,role,text,created,status)
            VALUES('old-answer','old','assistant','Existing private answer',1,'done');
        INSERT INTO settings(key,value) VALUES('options:a','{\"instructions\":\"Existing private setting\"}');
    ").unwrap();
    db.execute(
        "INSERT INTO models(id,name,bytes,source,installed) VALUES(?,'Test',1,'fixture',1)",
        ["e".repeat(64)],
    )
    .unwrap();
    db
}

#[test]
fn local_approval_creates_a_fresh_chat_without_existing_context() {
    let db = fixture();
    let job = queue_chat(&db, "a", &"e".repeat(64), "A new prompt").unwrap();
    assert_ne!(job.chat, "old");
    let spec: String = db
        .query_row("SELECT spec FROM jobs WHERE id=?", [&job.id], |r| r.get(0))
        .unwrap();
    assert!(!spec.contains("Existing private"));
    let data: Value = serde_json::from_str(&spec).unwrap();
    assert!(data.get("connection").is_none());
    assert_eq!(data["settings"]["instructions"], "");
    assert_eq!(data["settings"]["limit"], 512);
    assert_eq!(data["refs"], json!([]));
    assert!(poll_answer(&db, "a", &job).unwrap().is_none());
    assert!(matches!(
        poll_answer(&db, "b", &job).unwrap(),
        Some(Phase::Failed)
    ));
    db.execute("UPDATE jobs SET status='done' WHERE id=?", [&job.id])
        .unwrap();
    db.execute(
        "UPDATE messages SET status='done',text='Fresh answer' WHERE id=?",
        [&job.message],
    )
    .unwrap();
    assert!(
        matches!(poll_answer(&db,"a",&job).unwrap(),Some(Phase::Review(s)) if s == "Fresh answer")
    );
    let unrelated = Dispatch {
        message: "old-answer".into(),
        ..job
    };
    assert!(matches!(
        poll_answer(&db, "a", &unrelated).unwrap(),
        Some(Phase::Failed)
    ));
}

#[test]
fn approved_resume_rechecks_the_team_budget_in_the_local_transaction() -> Result<()> {
    let mut db = fixture();
    let team = new_id();
    let step = new_id();
    let plan = json!({"version":1,"goal":"Synthetic","teamBudget":48,"steps":[
        {"id":step,"parent":"","agent":"A01","task":"Task","needs":[],"priority":5}
    ]});
    db.execute(
        "INSERT INTO objects VALUES(?1,'a','delegation','Test',?2,1,1)",
        params![team, plan.to_string()],
    )?;
    let spec = json!({"step":step,"teamBudget":48,"settings":{
        "context":512,"limit":48,"budget":320,"temperature":0.0,"backend":"CPU"
    }});
    let job = crate::jobs::queue(
        &db,
        "a",
        None,
        "agent",
        "A",
        &spec,
        "paused",
        5,
        Some(&team),
    )?;
    {
        let tx = db.transaction()?;
        assert!(queue_action(&tx, "a", &job, Kind::Resume).is_err());
    }
    assert!(db.has_row("SELECT 1 FROM jobs WHERE id=? AND status='paused'", [&job])?);
    assert!(!db.has_row("SELECT 1 FROM team_usage", [])?);
    db.execute(
        "UPDATE objects SET data=json_set(data,'$.teamBudget',800) WHERE id=?",
        [&team],
    )?;
    let tx = db.transaction()?;
    queue_action(&tx, "a", &job, Kind::Resume)?;
    tx.commit()?;
    assert!(db.has_row(
        "SELECT 1 FROM team_usage WHERE job=? AND reserved=320",
        [&job]
    )?);
    queue_action(&db, "a", &job, Kind::Pause)?;
    assert!(!db.has_row("SELECT 1 FROM team_usage", [])?);
    Ok(())
}

#[test]
fn approval_cannot_start_a_provider_or_redirect_an_agent_to_another_project() {
    let db = fixture();
    assert!(queue_chat(&db, "a", "cloud", "test").is_err());
    let agent =
        crate::jobs::queue(&db, "a", None, "agent", "A", &json!({}), "queued", 5, None).unwrap();
    let linked = crate::jobs::queue(
        &db,
        "a",
        None,
        "agent",
        "B",
        &json!({"connection":"demo"}),
        "queued",
        5,
        None,
    )
    .unwrap();
    let busy =
        crate::jobs::queue(&db, "a", None, "agent", "C", &json!({}), "running", 5, None).unwrap();
    assert!(queue_action(&db, "b", &agent, Kind::Pause).is_err());
    assert!(queue_action(&db, "a", &linked, Kind::Pause).is_err());
    assert!(queue_action(&db, "a", &busy, Kind::Pause).is_err());
    assert!(queue_action(&db, "a", &agent, Kind::Pause).is_ok());
    assert!(queue_action(&db, "a", &agent, Kind::Pause).is_err());
    assert!(queue_action(&db, "a", &agent, Kind::Resume).is_ok());
    db.execute(
        "UPDATE jobs SET status='paused',attempt=3 WHERE id=?",
        [&agent],
    )
    .unwrap();
    assert!(queue_action(&db, "a", &agent, Kind::Resume).is_err());
}
