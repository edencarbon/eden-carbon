use super::*;
use crate::{store, util::rows};
use rusqlite::params;
use std::{fs, time::Duration};

fn record(c: &Connection, id: &str, state: &str) -> Result<()> {
    let meta = json!({"id":id, "name":"Test", "external":id=="pack"});
    c.execute(
        "INSERT OR REPLACE INTO transfers VALUES(?,?,12,12,100,'',?)",
        params![id, state, meta.to_string()],
    )?;
    Ok(())
}

fn entries(c: &Connection) -> Result<Vec<Value>> {
    rows(c, "SELECT id,entry FROM download_history ORDER BY id", [])
}

#[test]
fn upgrade_and_clear_preserve_installed_files_across_restart() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path().join("Data");
    fs::create_dir(&root)?;
    {
        let c = Connection::open(root.join("carbon.sqlite"))?;
        c.execute_batch(include_str!("../../schema.sql"))?;
        c.execute(
            "INSERT INTO models(id,name,bytes,source,installed) VALUES('gguf','Test',12,'test',1)",
            [],
        )?;
        record(&c, "gguf", "done")?;
        record(&c, "pack", "done")?;
        record(&c, "later", "paused")?;
        record(&c, "failed", "error")?;
    }
    let app = Service::open(
        root.clone(),
        tmp.path().join("unused"),
        true,
        Box::new(|_| {}),
    )?;
    let file = root.join("Modelli").join("fixture.gguf");
    fs::write(&file, b"example file")?;
    let before = rows(&*app.conn()?, "SELECT * FROM transfers ORDER BY id", [])?;
    let list = entries(&*app.conn()?)?;
    assert_eq!(list.len(), 3);
    assert_eq!(list[1]["id"], "gguf");
    let clear = |ids: Value| {
        app.dispatch(
            "download.clearHistory",
            &json!({"entries":ids, "consent":true}),
        )
    };
    assert_eq!(clear(json!([list[1]["entry"]]))?["removed"], 1);
    let snap = app.snapshot()?;
    let all = snap["transfers"].as_array().unwrap();
    assert_eq!(all.len(), 4);
    let get = |id: &str| all.iter().find(|t| t["id"] == id).unwrap();
    assert_eq!(get("gguf")["historyEntry"], Value::Null);
    assert_eq!(get("pack")["historyEntry"], list[2]["entry"]);
    assert_eq!(get("pack")["meta"]["external"], true);
    assert_eq!(snap["models"][0]["id"], "gguf");
    let rest = json!([list[0]["entry"], list[2]["entry"]]);
    assert_eq!(clear(rest.clone())?["removed"], 2);
    assert_eq!(clear(rest)?["removed"], 0);
    app.close();
    ensure!(app.wait_for_worker_exit(Duration::from_secs(5)));
    drop(app);
    let c = store::init(&root)?;
    assert!(entries(&c)?.is_empty());
    assert_eq!(before, rows(&c, "SELECT * FROM transfers ORDER BY id", [])?);
    assert!(c.has_row("SELECT 1 FROM models WHERE id='gguf'", [])?);
    assert_eq!(fs::read(file)?, b"example file");
    record(&c, "gguf", "queued")?;
    record(&c, "gguf", "done")?;
    let fresh = entries(&c)?;
    assert_eq!(fresh.len(), 1);
    assert_ne!(fresh[0]["entry"], list[1]["entry"]);
    Ok(())
}

#[test]
fn stale_and_unconfirmed_history_requests_cannot_affect_a_retry_or_the_queue() -> Result<()> {
    let c = Connection::open_in_memory()?;
    c.execute_batch(include_str!("../../schema.sql"))?;
    init_history(&c)?;
    for state in ["queued", "running", "checking", "paused"] {
        record(&c, state, state)?;
    }
    assert!(entries(&c)?.is_empty());
    for state in ["done", "cancelled", "error", "removed"] {
        record(&c, state, state)?;
    }
    let previous = entries(&c)?;
    assert_eq!(previous.len(), 4);
    for args in [
        json!({}),
        json!({"entries":[1]}),
        json!({"entries":[1], "consent":false}),
        json!({"entries":["1"], "consent":true}),
        json!({"entries":[], "consent":true}),
        json!({"entries":[1, -2], "consent":true}),
    ] {
        assert!(clear(&c, &args).is_err());
    }
    assert_eq!(entries(&c)?, previous);
    let ids: Vec<_> = previous.iter().map(|r| &r["entry"]).collect();
    record(&c, "error", "queued")?;
    record(&c, "error", "running")?;
    assert_eq!(entries(&c)?.len(), 3);
    record(&c, "error", "done")?;
    record(&c, "new", "done")?;
    assert_eq!(clear(&c, &json!({"entries":ids, "consent":true}))?, 3);
    let remaining = entries(&c)?;
    assert_eq!(remaining.len(), 2);
    assert_eq!(remaining[0]["id"], "error");
    assert_eq!(remaining[1]["id"], "new");
    assert_eq!(rows(&c, "SELECT id FROM transfers", [])?.len(), 9);
    Ok(())
}
