use super::*;

const A: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const B: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
fn time(value: &str) -> i64 {
    DateTime::parse_from_rfc3339(value)
        .unwrap()
        .timestamp_millis()
}
fn setup(db: &Connection) -> Result<()> {
    db.execute_batch(include_str!("../schema.sql"))?;
    db.execute(
        "INSERT INTO spaces(id,name,icon) VALUES('s','test','folder')",
        [],
    )?;
    for p in [A, B] {
        db.execute(
            "INSERT INTO projects(id,name,space,created,modified) VALUES(?1,?1,'s',1,1)",
            [p],
        )?;
    }
    set(db, "project", &json!(A))?;
    Ok(())
}
fn fixture() -> Result<Connection> {
    let db = Connection::open_in_memory()?;
    setup(&db)?;
    Ok(db)
}
fn config() -> Value {
    json!({"project":A,"rev":0,"consent":true,"enabled":true,"time":"08:00","zone":"Europe/Rome"})
}

#[test]
fn explicit_permission_and_stale_review() -> Result<()> {
    let mut db = fixture()?;
    let ms = time("2026-03-28T07:00:00Z");
    let empty = request(&mut db, "daily.read", &json!({"project":A}), ms, false)?;
    assert_eq!(empty["enabled"], false);
    assert_eq!(empty["next"], Value::Null);
    assert_eq!(empty["history"], json!([]));
    db.execute("INSERT INTO objects(id,project,name,kind,data,rev,modified) VALUES('x',?,'example','schedule',?,1,1)",params![A,config().to_string()])?;
    assert!(tick(&mut db, ms)?.is_empty());
    for (key, value) in [
        ("project", json!(B)),
        ("rev", json!(1)),
        ("consent", json!(false)),
        ("zone", json!("invalid")),
        ("time", json!("8:00")),
        ("time", json!("24:00")),
        ("enabled", json!(1)),
    ] {
        let mut a = config();
        a[key] = value;
        assert!(request(&mut db, "daily.configure", &a, ms, false).is_err());
    }
    assert!(request(&mut db, "daily.configure", &config(), ms, true).is_err());
    let saved = request(&mut db, "daily.configure", &config(), ms, false)?;
    assert_eq!(saved["next"], time("2026-03-29T06:00:00Z"));
    assert_eq!(saved["rev"], 1);
    assert!(request(&mut db, "daily.configure", &config(), ms, false).is_err());
    let disabled = request(
        &mut db,
        "daily.configure",
        &json!({"project":A,"rev":1,"enabled":false}),
        ms,
        true,
    )?;
    assert_eq!(disabled["next"], Value::Null);
    assert!(tick(&mut db, ms + 86400000)?.is_empty());
    Ok(())
}

#[test]
fn spring_gap_and_autumn_overlap_run_once() -> Result<()> {
    for (begin, first, later, second) in [
        (
            "2026-03-28T09:00:00Z",
            "2026-03-29T01:00:00Z",
            "2026-03-29T02:05:00Z",
            "2026-03-30T00:30:00Z",
        ),
        (
            "2026-10-24T09:00:00Z",
            "2026-10-25T00:30:00Z",
            "2026-10-25T01:30:00Z",
            "2026-10-26T01:30:00Z",
        ),
    ] {
        let mut db = fixture()?;
        let mut a = config();
        a["time"] = json!("02:30");
        let s = request(&mut db, "daily.configure", &a, time(begin), false)?;
        assert_eq!(s["next"], time(first));
        assert!(tick(&mut db, time(first) - 1)?.is_empty());
        assert_eq!(tick(&mut db, time(first))?, vec![A]);
        assert!(tick(&mut db, time(later))?.is_empty());
        assert_eq!(plan(&db, A)?.next, Some(time(second)));
        assert_eq!(tick(&mut db, time(second))?, vec![A]);
        assert_eq!(
            status(&db, A, time(second))?["history"]
                .as_array()
                .unwrap()
                .len(),
            2
        );
    }
    Ok(())
}

#[test]
fn snapshot_includes_only_eligible_counts_and_survives_repeat() -> Result<()> {
    let mut db = fixture()?;
    let ms = time("2026-10-26T18:00:00Z");
    let start = time("2026-10-24T22:00:00Z");
    let end = time("2026-10-25T23:00:00Z");
    // Active project, another project, wrong day, excluded or archived.
    for (i, (p, kind, modified, skip, archived)) in [
        (A, "note", start, 0, 0),
        (A, "report", end - 1, 0, 0),
        (B, "note", start, 0, 0),
        (A, "note", end, 0, 0),
        (A, "note", start - 1, 0, 0),
        (A, "note", start, 1, 0),
        (A, "note", start, 0, 1),
    ]
    .iter()
    .enumerate()
    {
        db.execute(
            "INSERT INTO notes(id,project,title,kind,content,modified,rev,hash,excluded,archived)
           VALUES(?,?, 'never disclose',?, 'private',?,1,'x',?,?)",
            params![i as i64, p, kind, modified, skip, archived],
        )?;
    }
    for (i, state) in [
        "done",
        "error",
        "interrupted",
        "cancelled",
        "running",
        "queued",
    ]
    .iter()
    .enumerate()
    {
        db.execute(
            "INSERT INTO jobs(id,project,kind,title,status,priority,created,modified,spec)
            VALUES(?,?,'test','never disclose',?,0,1,?,'{}')",
            params![i as i64, A, state, start],
        )?;
    }
    db.execute(
        "INSERT INTO chats(id,project,title) VALUES('c',?,'never disclose')",
        [A],
    )?;
    db.execute("INSERT INTO messages(id,chat,role,text,created,status) VALUES('m','c','user','private',?1,'done'),('n','c','assistant','private',?1,'done')",[start])?;
    db.execute("INSERT INTO assets(id,project,name,kind,hash,created,bytes) VALUES('a',?,'private','file','x',?,1)",params![A,start])?;
    let mut a = json!({"project":A,"rev":0,"day":"2026-10-24","consent":true});
    assert!(request(&mut db, "daily.run", &a, ms, false).is_err());
    a["day"] = json!("2026-10-25");
    assert!(request(&mut db, "daily.run", &a, ms, true).is_err());
    a["consent"] = json!(false);
    assert!(request(&mut db, "daily.run", &a, ms, false).is_err());
    a["consent"] = json!(true);
    let s = request(&mut db, "daily.run", &a, ms, false)?;
    let row = &s["history"][0];
    assert_eq!(
        row,
        &json!({"created":ms,"zone":"Europe/Rome","manual":true,"day":"2026-10-25","done":1,"failed":1,"stopped":2,"messages":1,"notes":1,"reports":1,"files":1})
    );
    db.execute("DELETE FROM notes", [])?;
    let again = request(&mut db, "daily.run", &a, ms + 1000, false)?;
    assert_eq!(again, s);
    assert_eq!(s["enabled"], false);
    assert_eq!(status(&db, B, ms)?["history"], json!([]));
    Ok(())
}

#[test]
fn late_start_previous_due_day_and_archive_revocation() -> Result<()> {
    let root = tempfile::tempdir()?;
    let path = root.path().join("test.sqlite");
    let mut db = Connection::open(&path)?;
    setup(&db)?;
    request(
        &mut db,
        "daily.configure",
        &config(),
        time("2026-12-01T10:00:00Z"),
        false,
    )?;
    drop(db);
    let mut db = Connection::open(&path)?;
    db.execute_batch(include_str!("../schema.sql"))?;
    let early = time("2026-12-12T06:00:00Z");
    assert_eq!(tick(&mut db, early)?, [A]);
    let row = status(&db, A, early)?;
    assert_eq!(row["history"][0]["day"], "2026-12-10");
    assert_eq!(row["history"][0]["manual"], false);
    assert_eq!(row["history"].as_array().unwrap().len(), 1);
    assert_eq!(row["next"], time("2026-12-12T07:00:00Z"));
    let manual = json!({"project":A,"rev":1,"day":"2026-12-11","consent":true});
    request(&mut db, "daily.run", &manual, early, false)?;
    assert!(tick(&mut db, time("2026-12-12T07:00:00Z"))?.is_empty());
    db.execute("UPDATE projects SET archived=3 WHERE id=?", [A])?;
    assert!(request(&mut db, "daily.read", &manual, early, false).is_err());
    db.execute("UPDATE projects SET archived=0 WHERE id=?", [A])?;
    let disabled = status(&db, A, early)?;
    assert_eq!(disabled["enabled"], false);
    assert_eq!(disabled["rev"], 2);
    assert!(tick(&mut db, time("2026-12-20T07:00:00Z"))?.is_empty());
    assert!(request(&mut db, "daily.run", &manual, early, false).is_err());
    db.execute("DELETE FROM projects WHERE id=?", [A])?;
    for name in ["daily_results", "daily_plans"] {
        assert!(!db.has_row(&format!("SELECT 1 FROM {name}"), [])?);
    }
    Ok(())
}

#[test]
fn write_failure_retries_without_duplicates_and_caps_history() -> Result<()> {
    let mut db = fixture()?;
    let ms = time("2026-06-01T00:00:00Z");
    let first = request(&mut db, "daily.configure", &config(), ms, false)?;
    db.execute_batch("CREATE TRIGGER broken BEFORE UPDATE OF next_run ON daily_plans BEGIN SELECT RAISE(ABORT,'disk full'); END;")?;
    let due = first["next"].as_i64().unwrap();
    assert!(tick(&mut db, due).is_err());
    assert_eq!(status(&db, A, due)?["history"], json!([]));
    assert_eq!(plan(&db, A)?.next, Some(due));
    db.execute_batch("DROP TRIGGER broken")?;
    for days in 0..35 {
        let when = due + days * 86400000;
        assert_eq!(tick(&mut db, when)?, [A]);
        assert!(tick(&mut db, when)?.is_empty());
    }
    let history = status(&db, A, due + 34 * 86400000)?;
    assert_eq!(history["history"].as_array().unwrap().len(), 30);
    assert_eq!(history["history"][0]["day"], "2026-07-04");
    Ok(())
}
