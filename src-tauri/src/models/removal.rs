//! Summarise a removal blocker without exposing another project's records.
//! Approval is separate. Repeat the checks inside the deletion transaction.
use super::*;
use rusqlite::{Connection, OptionalExtension};
const STALE: &str = "Elenco cambiato. Aggiorna i file locali e riprova.";

pub(super) fn check(db: &Connection, a: &Value, confirm: bool) -> Result<Option<&'static str>> {
    let mid = digest_id(string(a, "id"))?;
    ensure!(
        a.as_object()
            .is_some_and(|o| o.len() == if confirm { 7 } else { 6 })
            && (!confirm || a["consent"] == true)
            && setting(db, "profile")["id"] == id(a, "profile")?,
        STALE
    );
    library::scope(db, &json!({"project":a["project"],"chat":a["chat"]}), false)?;
    ensure!(
        db.has_row(
            "SELECT 1 FROM models WHERE id=? AND installed=? AND bytes=?",
            params![
                mid,
                a["installed"].as_i64().context(STALE)?,
                a["bytes"].as_i64().context(STALE)?
            ],
        )?,
        STALE
    );
    if crate::storage::relocate::uses_secondary(db, mid)? {
        return Ok(Some("drive"));
    }
    // Prefer a dependency the current project can resolve. Other projects,
    // including the archive and trash, contribute only one generic reason.
    // Agents and presets use a top-level model override. An instruction may
    // quote a digest. Keep a conservative check for legacy or malformed rows.
    let blocker = db
        .query_row(
            "SELECT CASE WHEN project=?1 THEN kind ELSE 'other' END FROM (
            SELECT project, 'job' AS kind, 0 AS priority FROM jobs
             WHERE status IN ('queued','running','paused','starting','approval') AND instr(spec,?2)
            UNION ALL
            SELECT project,kind,1 FROM objects
             WHERE kind IN ('agent','flow','preset') AND
               CASE WHEN kind='flow' OR NOT json_valid(data) THEN instr(data,?2)
                    WHEN json_type(data)='object' AND
                         coalesce(json_type(data,'$.model'),'null') IN ('text','null')
                      THEN json_extract(data,'$.model')=?2
                    ELSE instr(data,?2) END
         ) ORDER BY (project=?1) DESC,priority,kind LIMIT 1",
            params![string(a, "project"), mid],
            |r| r.get::<_, String>(0),
        )
        .optional()?;
    match blocker.as_deref() {
        None => Ok(None),
        Some("job") => Ok(Some("job")),
        Some("agent") => Ok(Some("agent")),
        Some("flow") => Ok(Some("flow")),
        Some("preset") => Ok(Some("preset")),
        Some("other") => Ok(Some("other")),
        Some(_) => bail!(STALE),
    }
}

// Never accept a replacement preset body from this dialog. Remove only
// the binding confirmed by the user, keeping prior versions and settings.
pub(super) fn unpin(db: &mut Connection, a: &Value) -> Result<Value> {
    let preset = id(a, "preset")?;
    let rev = a["rev"].as_i64().filter(|n| *n > 0).context(STALE)?;
    let mut args = a.clone();
    let map = args.as_object_mut().context(STALE)?;
    map.remove("preset");
    map.remove("rev");
    let tx = db.transaction()?;
    ensure!(check(&tx, &args, true)? == Some("preset"), STALE);
    let project = string(a, "project");
    let raw: String = tx
        .query_row(
            "SELECT data FROM objects WHERE id=? AND project=? AND rev=? AND kind='preset'",
            params![preset, project, rev],
            |r| r.get(0),
        )
        .context(STALE)?;
    let mut data: Value = serde_json::from_str(&raw).context(STALE)?;
    ensure!(data["model"] == a["id"], STALE);
    data.as_object_mut().context(STALE)?.remove("model");
    let timestamp = now();
    tx.execute(
        "INSERT INTO versions(id,rev,modified,data) VALUES(?,?,?,?)",
        params![preset, rev, timestamp, raw],
    )?;
    ensure!(tx.execute("UPDATE objects SET data=?,rev=rev+1,modified=? WHERE id=? AND project=? AND rev=? AND kind='preset'",
        params![data.to_string(),timestamp,preset,project,rev])?==1,STALE);
    tx.commit()?;
    Ok(Value::Null)
}

pub(super) fn require_clear(db: &Connection, a: &Value) -> Result<()> {
    match check(db, a, true)? {
        Some("drive") => bail!(crate::storage::relocate::RETURN_FIRST),
        Some("job") => bail!("Un lavoro utilizza ancora questo modello"),
        Some("other") => {
            bail!("Un altro progetto usa questo modello. Controlla anche Archivio e Cestino.")
        }
        Some(_) => bail!("Rimuovi prima il riferimento nei flussi, agenti o preset"),
        None => Ok(()),
    }
}

#[test]
fn removing_a_preset_binding_cannot_remove_a_file_or_edit_another_project() -> Result<()> {
    let mut db = Connection::open_in_memory()?;
    db.execute_batch(include_str!("../schema.sql"))?;
    let (here, there, chat, preset, mid) =
        (new_id(), new_id(), new_id(), new_id(), hash(b"record only"));
    db.execute(
        "INSERT INTO spaces(id,name,icon) VALUES('space','fixture','folder')",
        [],
    )?;
    for (p, archived) in [(&here, false), (&there, true)] {
        db.execute("INSERT INTO projects(id,space,name,created,modified,archived) VALUES(?1,'space',?1,1,1,?2)",params![p,archived])?;
    }
    db.execute(
        "INSERT INTO chats(id,project,title) VALUES(?,?,'fixture')",
        params![chat, here],
    )?;
    db.execute(
        "INSERT INTO models(id,name,bytes,source,installed) VALUES(?,'test',1,'fixture',1)",
        [&mid],
    )?;
    set(&db, "profile", &json!({"id":new_id()}))?;
    set(&db, "project", &json!(here))?;
    set(&db, &format!("chat:{here}"), &json!(chat))?;
    let old = json!({"model":mid,"temperature":0.5,"instructions":mid});
    db.execute(
        "INSERT INTO objects VALUES(?,?,'preset','Example',?,3,1)",
        params![preset, there, old.to_string()],
    )?;
    let mut args = fixture(&db, &mid)?;
    assert_eq!(check(&db, &args, false)?, Some("other"));
    args["consent"] = json!(true);
    let remove = args.clone();
    args["preset"] = json!(preset);
    args["rev"] = json!(3);
    assert!(unpin(&mut db, &args).is_err());
    db.execute(
        "UPDATE objects SET project=? WHERE id=?",
        params![here, preset],
    )?;
    assert!(require_clear(&db, &remove).is_err());
    for (field, val) in [
        ("consent", json!(false)),
        ("preset", json!(new_id())),
        ("chat", json!(new_id())),
        ("rev", json!(2)),
        ("extra", json!(true)),
    ] {
        let mut stale = args.clone();
        stale[field] = val;
        assert!(unpin(&mut db, &stale).is_err());
    }
    assert!(!db.has_row("SELECT 1 FROM versions", [])?);
    unpin(&mut db, &args)?;
    assert!(unpin(&mut db, &args).is_err());
    require_clear(&db, &remove)?;
    let data: String = db.query_row(
        "SELECT data FROM objects WHERE rev=4 AND name='Example' AND kind='preset'",
        [],
        |r| r.get(0),
    )?;
    let prior: String = db.query_row("SELECT data FROM versions WHERE rev=3", [], |r| r.get(0))?;
    assert_eq!(parse(&prior), old);
    assert_eq!(parse(&data), json!({"temperature":0.5,"instructions":mid}));
    assert!(db.has_row("SELECT 1 FROM models WHERE id=?", [&mid])?);
    Ok(())
}

#[test]
fn agent_text_never_pins_a_model_but_a_real_override_blocks_removal() -> Result<()> {
    let db = Connection::open_in_memory()?;
    db.execute_batch(include_str!("../schema.sql"))?;
    let (here, there, chat, agent, mid) = (
        new_id(),
        new_id(),
        new_id(),
        new_id(),
        hash(b"only the registration"),
    );
    let space = new_id();
    db.execute(
        "INSERT INTO spaces(id,name,icon) VALUES(?,'fixture','folder')",
        [&space],
    )?;
    for (p, archived) in [(&here, false), (&there, true)] {
        db.execute(
            "INSERT INTO projects(id,space,name,created,modified,archived)
             VALUES(?1,?2,?1,1,1,?3)",
            params![p, space, archived],
        )?;
    }
    db.execute(
        "INSERT INTO chats(id,project,title) VALUES(?,?,'fixture')",
        params![chat, here],
    )?;
    db.execute(
        "INSERT INTO models(id,name,bytes,source,installed) VALUES(?,'test',1,'fixture',1)",
        [&mid],
    )?;
    set(&db, "profile", &json!({"id":new_id()}))?;
    set(&db, "project", &json!(here))?;
    set(&db, &format!("chat:{here}"), &json!(chat))?;
    let args = fixture(&db, &mid)?;
    let mut confirmed = args.clone();
    confirmed["consent"] = json!(true);
    let inherited = json!({"model":"","instructions":mid});
    let custom = json!({"model":hash(b"unrelated"),"instructions":mid});
    let linked = json!({"model":mid,"instructions":"Example"});
    for (project, data, expected) in [
        (&here, inherited.to_string(), None),
        (&there, custom.to_string(), None),
        (&here, json!({"instructions":mid}).to_string(), None),
        (&here, linked.to_string(), Some("agent")),
        (&there, linked.to_string(), Some("other")),
        (&here, format!("invalid {mid}"), Some("agent")),
        (&there, json!([mid]).to_string(), Some("other")),
    ] {
        db.execute(
            "INSERT OR REPLACE INTO objects VALUES(?,?,'agent','Example',?,1,1)",
            params![agent, project, data],
        )?;
        assert_eq!(check(&db, &args, false)?, expected);
        assert_eq!(require_clear(&db, &confirmed).is_ok(), expected.is_none());
    }
    Ok(())
}

#[cfg(test)]
pub(crate) fn fixture(db: &Connection, mid: &str) -> Result<Value> {
    let project = setting(db, "project");
    let chat = setting(db, &format!("chat:{}", project.as_str().context(STALE)?));
    let (installed, bytes): (i64, i64) = db.query_row(
        "SELECT installed,bytes FROM models WHERE id=?",
        [mid],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    Ok(
        json!({"project":project,"chat":chat,"profile":setting(db,"profile")["id"],"id":mid,"installed":installed,"bytes":bytes}),
    )
}
