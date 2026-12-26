use super::*;
use std::sync::Arc;
fn start(root: &Path) -> Result<Arc<Service>> {
    Service::open(
        root.join("Dati"),
        root.join("engine"),
        false,
        Box::new(|_| {}),
    )
}
fn consent(app: &Service, sid: &str) -> Result<Value> {
    let report = app.space_management("space.inspect", &json!({"space":sid}))?;
    Ok(json!({"space":sid,"digest":report["digest"],"confirmed":true,"name":report["name"]}))
}
#[test]
fn space_roundtrip_preserves_child_lifecycles_and_foreign_files() -> Result<()> {
    let d = tempfile::tempdir()?;
    let s = start(d.path())?;
    let first = s.snapshot()?;
    let sid = string(&first["spaces"][0], "id");
    let a = string(&first, "project");
    let b = s.store("project.create", &json!({"space":sid,"name":"Archivio"}))?["id"].clone();
    let c = s.store("project.create", &json!({"space":sid,"name":"Cestino"}))?["id"].clone();
    s.project_management("project.archive", &json!({"project":b,"archived":true}))?;
    s.project_management("project.trash", &json!({"project":c,"confirmed":true}))?;
    s.store("project.select", &json!({"project":a}))?;
    let note =
        s.save_note(&json!({"project":a,"title":"Documento","content":"contenuto speciale"}))?;
    let folder = store::project_path(&s.root, &*s.conn()?, a)?;
    let file = folder
        .join("Memoria")
        .join(format!("{}.md", string(&note, "id")));
    fs::write(folder.join("outside.txt"), "untouched")?;
    let mut data = consent(&s, sid)?;
    data["confirmed"] = json!(false);
    assert!(s.space_management("space.trash", &data).is_err());
    data["confirmed"] = json!(true);
    s.space_management("space.trash", &data)?;
    let state = s.snapshot()?;
    assert_ne!(state["project"], a);
    assert_eq!(state["removedSpaces"], 1);
    assert!(
        !state["spaces"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["id"] == sid)
    );
    assert!(
        s.store("project.create", &json!({"space":sid,"name":"Other"}))
            .is_err()
    );
    assert!(
        s.project_management("project.restore", &json!({"project":c}))
            .is_err()
    );
    assert!(s.store("project.select", &json!({"project":a})).is_err());
    assert!(
        s.store("space.create", &json!({"name":data["name"]}))
            .is_err()
    );
    assert!(s.space_management("space.purge", &data).is_err());
    let bin = s.space_management("space.bin", &json!({}))?;
    assert_eq!(bin[0]["projects"], 3);
    assert_eq!(bin[0]["notes"], 1);
    assert!(file.is_file());
    s.space_management("space.restore", &consent(&s, sid)?)?;
    assert_eq!(s.snapshot()?["removedSpaces"], 0);
    assert_eq!(
        s.project_management("project.bin", &json!({"space":sid}))?[0]["id"],
        c
    );
    let state: i64 = s.conn()?.query_row(
        "SELECT archived FROM projects WHERE id=?",
        [b.as_str().unwrap()],
        |r| r.get(0),
    )?;
    assert_eq!(state, 1);
    s.store("project.select", &json!({"project":a}))?;
    assert_eq!(s.snapshot()?["notes"][0]["id"], note["id"]);
    s.space_management("space.trash", &consent(&s, sid)?)?;
    let mut remove = consent(&s, sid)?;
    remove["name"] = json!("wrong");
    assert!(s.space_management("space.purge", &remove).is_err());
    assert!(file.is_file());
    assert_eq!(
        s.space_management("space.purge", &consent(&s, sid)?)?["kept"],
        true
    );
    assert!(!file.exists());
    assert_eq!(fs::read_to_string(folder.join("outside.txt"))?, "untouched");
    assert!(
        !s.conn()?
            .has_row("SELECT 1 FROM search WHERE project=?", [a])?
    );
    assert!(
        !s.conn()?
            .has_row("SELECT 1 FROM projects WHERE space=?", [sid])?
    );
    assert_eq!(s.snapshot()?["removedSpaces"], 0);
    s.store("space.create", &json!({"name":data["name"]}))?;
    s.close();
    Ok(())
}
#[test]
fn space_cannot_remove_changed_preview_busy_or_unconfirmed_content() -> Result<()> {
    let d = tempfile::tempdir()?;
    let s = start(d.path())?;
    let first = s.snapshot()?;
    let sid = string(&first["spaces"][0], "id");
    let a = string(&first, "project");
    let preview = consent(&s, sid)?;
    s.save_note(&json!({"project":a,"title":"Documento","content":"test"}))?;
    assert!(s.space_management("space.trash", &preview).is_err());
    s.conn()?.execute("INSERT INTO jobs(id,project,kind,title,status,priority,created,modified,spec) VALUES(?,?,'chat','QA','paused',0,1,1,'{}')",[&new_id(),a])?;
    assert!(
        s.space_management("space.trash", &consent(&s, sid)?)
            .is_err()
    );
    assert_eq!(s.snapshot()?["project"], a);
    s.conn()?
        .execute("UPDATE jobs SET status='cancelled' WHERE project=?", [a])?;
    let lock = s.backup.busy.lock().unwrap();
    assert!(
        s.space_management("space.trash", &consent(&s, sid)?)
            .is_err()
    );
    drop(lock);
    s.conn()?.execute("UPDATE projects SET archived=1 WHERE space<>? AND space IN (SELECT id FROM spaces WHERE private=0)",[sid])?;
    s.space_management("space.trash", &consent(&s, sid)?)?;
    let next = s.snapshot()?;
    let current = string(&next, "project");
    assert!(s.conn()?.has_row("SELECT 1 FROM spaces s JOIN projects p ON p.space=s.id WHERE p.id=? AND s.private=0 AND p.archived=0",[current])?);
    s.close();
    Ok(())
}
#[test]
fn space_with_no_children_can_be_removed() -> Result<()> {
    let d = tempfile::tempdir()?;
    let s = start(d.path())?;
    let sid = new_id();
    s.conn()?
        .execute("INSERT INTO spaces VALUES(?,'a','folder',0)", [&sid])?;
    let path = directory(&s.root, store::space_relative(&*s.conn()?, &sid)?)?;
    s.space_management("space.trash", &consent(&s, &sid)?)?;
    assert!(path.exists());
    s.space_management("space.purge", &consent(&s, &sid)?)?;
    assert!(!path.exists());
    s.close();
    Ok(())
}
