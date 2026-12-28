use super::*;
use crate::models::library::tests::{item, setup};

const DATA: &[u8] = b"synthetic registration only";

fn registered(s: &Arc<Service>) -> Result<(PathBuf, Value)> {
    let data = item(DATA, "GGUF");
    let mid = string(&data, "id");
    let path = s.model_file(mid)?;
    fs::write(&path, DATA)?;
    s.transfer_update(&data, DATA.len() as u64, "done", "", 0.)?;
    let db = s.conn()?;
    db.execute(
        "INSERT INTO models(id,name,bytes,source,installed) VALUES(?,'test',?,'test',1)",
        params![mid, DATA.len() as i64],
    )?;
    db.execute("DELETE FROM download_history WHERE id=?", [mid])?;
    let mut args = crate::models::removal::fixture(&db, mid)?;
    args["consent"] = json!(true);
    set(&db, "defaultModel", &json!(mid))?;
    set(
        &db,
        &format!("options:{}", string(&args, "project")),
        &json!({"model":mid,"temperature":0.5}),
    )?;
    Ok((path, args))
}

fn unchanged(s: &Service, path: &Path, args: &Value) -> Result<()> {
    assert_eq!(fs::read(path)?, DATA);
    assert!(s.transfers.lock().unwrap().is_empty());
    let mid = string(args, "id");
    let db = s.conn()?;
    assert!(db.has_row("SELECT 1 FROM models WHERE id=?", [mid])?);
    assert!(db.has_row(
        "SELECT 1 FROM transfers WHERE id=? AND state='done' AND done=size",
        [mid]
    )?);
    assert!(!db.has_row("SELECT 1 FROM download_history WHERE id=?", [mid])?);
    assert_eq!(setting(&db, "defaultModel"), mid);
    assert_eq!(
        setting(&db, &format!("options:{}", string(args, "project"))),
        json!({"model":mid,"temperature":0.5})
    );
    Ok(())
}

#[test]
fn read_only_gguf_stays_registered_under_its_original_name() -> Result<()> {
    let (_dir, s, _) = setup()?;
    let (path, args) = registered(&s)?;
    let original = path.metadata()?.permissions();
    let mut readonly = original.clone();
    readonly.set_readonly(true);
    fs::set_permissions(&path, readonly)?;
    let result = s.dispatch("model.remove", &args);
    let still_read_only = path.metadata()?.permissions().readonly();
    fs::set_permissions(&path, original)?;
    assert!(still_read_only);
    assert_eq!(result.unwrap_err().to_string(), READ_ONLY);
    assert!(absent(&path.with_extension("removing")));
    unchanged(&s, &path, &args)?;
    s.close();
    Ok(())
}

#[test]
fn failed_gguf_commit_revokes_disposition_and_allows_explicit_retry() -> Result<()> {
    let (_dir, s, _) = setup()?;
    let (path, args) = registered(&s)?;
    // Fail at COMMIT, after Windows accepted the deletion mark.
    s.conn()?.execute_batch(
        "PRAGMA foreign_keys=ON;
         CREATE TABLE gguf_parent(id INTEGER PRIMARY KEY);
         CREATE TABLE gguf_child(id INTEGER REFERENCES gguf_parent(id)
            DEFERRABLE INITIALLY DEFERRED);
         CREATE TRIGGER gguf_fail AFTER DELETE ON models
            BEGIN INSERT INTO gguf_child(id) VALUES(1); END;",
    )?;
    let error = s.dispatch("model.remove", &args).unwrap_err();
    assert!(error.to_string().contains("FOREIGN KEY"), "{error}");
    assert!(absent(&path.with_extension("removing")));
    unchanged(&s, &path, &args)?;
    s.conn()?.execute_batch("DROP TRIGGER gguf_fail")?;
    s.dispatch("model.remove", &args)?;
    assert!(absent(&path));
    assert!(absent(&path.with_extension("removing")));
    let mid = string(&args, "id");
    let db = s.conn()?;
    assert!(!db.has_row("SELECT 1 FROM models WHERE id=?", [mid])?);
    assert!(db.has_row(
        "SELECT 1 FROM transfers WHERE id=? AND state='removed' AND done=0",
        [mid]
    )?);
    assert!(!db.has_row("SELECT 1 FROM download_history WHERE id=?", [mid])?);
    assert_eq!(setting(&db, "defaultModel"), "");
    assert_eq!(
        setting(&db, &format!("options:{}", string(&args, "project"))),
        json!({"model":"","temperature":0.5})
    );
    drop(db);
    s.close();
    Ok(())
}

#[test]
fn prior_gguf_removal_residue_is_never_replaced_or_adopted() -> Result<()> {
    let (_dir, s, _) = setup()?;
    let (path, args) = registered(&s)?;
    let residue = path.with_extension("removing");
    fs::write(&residue, b"preserve")?;
    let error = s.dispatch("model.remove", &args).unwrap_err();
    assert_eq!(error.to_string(), RESIDUE);
    assert_eq!(fs::read(&residue)?, b"preserve");
    unchanged(&s, &path, &args)?;
    s.close();
    Ok(())
}
