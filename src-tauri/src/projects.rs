//! Project lifecycle. Active = 0, archived = 1, in the local bin = 2.
//! Only a second, explicit request can purge an item already in the bin.
mod spaces;
use crate::{Service, library, store, util::*};
use anyhow::{Context, Result, bail, ensure};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
};

fn switch_if_current(app: &Service, c: &Connection, p: &str, space: &str) -> Result<()> {
    if setting(c, "project") != p {
        return Ok(());
    }
    app.check_desktop_project_change()?;
    // Never reveal a private space by automatically selecting one from elsewhere.
    let next:Option<String>=c.query_row("SELECT p.id FROM projects p JOIN spaces s ON s.id=p.space WHERE p.archived=0 AND p.id<>?1 AND (p.space=?2 OR s.private=0) ORDER BY (p.space=?2) DESC,p.favorite DESC,p.modified DESC,p.rowid LIMIT 1",[p,space],|r|r.get(0)).optional()?;
    let target = match next {
        Some(id) => id,
        None => {
            let mut title = "Generale".to_owned();
            let mut n = 1;
            while c.has_row(
                "SELECT 1 FROM projects WHERE space=? AND name=?",
                [space, &title],
            )? {
                n += 1;
                title = format!("Generale {n}");
            }
            let uid = new_id();
            store::project(&app.root, c, space, &uid, &title)?;
            uid
        }
    };
    set(c, "project", &json!(target))
}

struct Deletion {
    dir: PathBuf,
    files: Vec<(PathBuf, String)>,
}
impl Deletion {
    // All candidate paths are derived from internal IDs. Never delete an imported
    // path, an unrecognized file, a changed Markdown file or a directory tree.
    fn plan(root: &Path, c: &Connection, p: &str, space: &str, name: &str) -> Result<Self> {
        let dir = store::project_path(root, c, p)?;
        ensure!(
            dir.canonicalize()?.starts_with(root.canonicalize()?),
            "Percorso non valido"
        );
        let mut files = vec![(
            Path::new("Home").join("Indice.md"),
            hash(store::index_md(p, space, name).as_bytes()),
        )];
        for n in rows(c, "SELECT id,kind,hash FROM notes WHERE project=?", [p])? {
            files.push((
                Path::new(library::folder(string(&n, "kind"))?)
                    .join(format!("{}.md", id(&n, "id")?)),
                required(&n, "hash", 64)?.into(),
            ));
        }
        for f in rows(c, "SELECT id,hash,kind FROM assets WHERE project=?", [p])? {
            files.push((
                Path::new("Allegati").join(crate::vault::asset_name(&f)?),
                required(&f, "hash", 64)?.into(),
            ));
        }
        Ok(Self { dir, files })
    }
    fn finish(self) -> bool {
        use std::os::windows::fs::MetadataExt;
        let normal = |dir: &Path| {
            fs::symlink_metadata(dir).is_ok_and(|m| m.is_dir() && m.file_attributes() & 0x400 == 0)
        };
        if !normal(&self.dir) {
            return true;
        }
        for (rel, want) in self.files {
            let path = self.dir.join(rel);
            if path.parent().is_some_and(normal)
                && checked_file(&path).is_ok()
                && file_hash(&path).is_ok_and(|digest| digest == want)
            {
                let _ = fs::remove_file(path);
            }
        }
        for dir in store::PROJECT_DIRS {
            let path = self.dir.join(dir);
            if normal(&path) {
                let _ = fs::remove_dir(path);
            }
        }
        fs::remove_dir(self.dir).is_err()
    }
}

fn purge(c: &Connection, p: &str) -> Result<()> {
    for sql in [
        "DELETE FROM versions WHERE id IN (SELECT id FROM objects WHERE project=?1 UNION SELECT id FROM notes WHERE project=?1)",
        "DELETE FROM events WHERE job IN (SELECT id FROM jobs WHERE project=?)",
        "DELETE FROM jobs WHERE project=?",
        "DELETE FROM search WHERE project=?",
        "DELETE FROM notes WHERE project=?",
        "DELETE FROM assets WHERE project=?",
        "DELETE FROM objects WHERE project=?",
        "DELETE FROM chats WHERE project=?",
        "DELETE FROM settings WHERE key='chat:'||?1 OR key='options:'||?1 OR key='managedAuto:'||?1 OR key='managedEffort:'||?1 OR key='previousManaged:'||?1",
        "DELETE FROM projects WHERE id=? AND archived=2",
    ] {
        c.execute(sql, [p])?;
    }
    Ok(())
}
impl Service {
    pub fn project_management(&self, method: &str, a: &Value) -> Result<Value> {
        if method == "project.bin" {
            let c = self.conn()?;
            let space = id(a, "space")?;
            return Ok(json!(rows(
                &c,
                "SELECT p.id,p.name,p.space,p.modified,(SELECT count(*) FROM chats WHERE project=p.id) chats,(SELECT count(*) FROM notes WHERE project=p.id) notes,(SELECT count(*) FROM assets WHERE project=p.id) assets,(SELECT count(*) FROM objects WHERE project=p.id) objects FROM projects p WHERE p.archived=2 AND p.space=? ORDER BY p.modified DESC",
                [space]
            )?));
        }
        let _guard = self
            .backup
            .busy
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Operazione di backup già attiva"))?;
        let p = id(a, "project")?;
        let mut db = self.conn()?;
        let c = db.transaction()?;
        let previous = setting(&c, "project");
        let (space, name, state, stamp): (String, String, i64, i64) = c
            .query_row(
                "SELECT space,name,archived,modified FROM projects WHERE id=?",
                [p],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?
            .context("Progetto non disponibile")?;
        ensure!((0..=2).contains(&state), "Ripristina prima lo spazio");
        ensure!(!c.has_row("SELECT 1 FROM jobs WHERE project=? AND status IN ('queued','starting','running','writing','paused')",[p])?,"Il progetto ha lavori attivi");
        let mut removal = None;
        let next = match method {
            "project.trash" => {
                ensure!(
                    matches!(state, 0 | 1) && a["confirmed"] == true,
                    "Conferma la rimozione del progetto"
                );
                2
            }
            "project.restore" => {
                ensure!(state == 2, "Il progetto non è nel cestino");
                0
            }
            "project.archive" => {
                ensure!(
                    state != 2 && a["archived"].is_boolean(),
                    "Progetto non disponibile"
                );
                if a["archived"] == true { 1 } else { 0 }
            }
            "project.purge" => {
                ensure!(
                    state == 2
                        && a["modified"].as_i64() == Some(stamp)
                        && a["name"] == name
                        && a["confirmed"] == true
                        && setting(&c, "project") != p,
                    "Verifica il nome del progetto nel cestino"
                );
                removal = Some(Deletion::plan(&self.root, &c, p, &space, &name)?);
                purge(&c, p)?;
                2
            }
            _ => bail!("Operazione non disponibile"),
        };
        if removal.is_none() {
            if next != 0 {
                switch_if_current(self, &c, p, &space)?;
            }
            c.execute(
                "UPDATE projects SET archived=?,modified=? WHERE id=?",
                params![next, now().max(stamp + 1), p],
            )?;
        }
        let active = setting(&c, "project");
        c.commit()?;
        if previous != active {
            self.end_tool_sessions();
        }
        if next != 0 {
            self.remote.revoke_project(p);
            self.generation.revoke_project(p);
            self.mcp.revoke_project(p);
            self.forget_connection(p);
        }
        let kept = removal.is_some_and(Deletion::finish);
        Ok(json!({"project":active,"kept":kept}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    #[test]
    fn purge_forgets_only_the_managed_choice_for_the_removed_project() -> Result<()> {
        let (_dir, app) = crate::voice::isolated_voice_fixture()?;
        let db = app.conn()?;
        let selected = setting(&db, "project");
        let p = selected.as_str().unwrap();
        let kept = format!("previousManaged:{}", new_id());
        let removed = format!("previousManaged:{p}");
        let marker = json!({"ticket":new_id(),"model":""});
        set(&db, &kept, &marker)?;
        set(&db, &removed, &marker)?;
        db.execute("UPDATE projects SET archived=2 WHERE id=?", [p])?;
        purge(&db, p)?;
        assert!(setting(&db, &removed).is_null());
        assert_eq!(setting(&db, &kept), marker);
        Ok(())
    }

    fn start(dir: &Path) -> Result<Arc<Service>> {
        Service::open(
            dir.join("Dati"),
            Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/engine"),
            false,
            Box::new(|_| {}),
        )
    }
    #[test]
    fn project_trash_restore_and_confirmed_removal() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let app = start(temp.path())?;
        let state = app.snapshot()?;
        let space = &state["spaces"][0]["id"];
        let p =
            app.store("project.create", &json!({"space":space,"name":"È nuovo"}))?["id"].clone();
        let other = &state["project"];
        let pstr = p.as_str().unwrap();
        let path = {
            let c = app.conn()?;
            store::project_path(&app.root, &c, pstr)?
        };
        let note = app.save_note(&json!({"project":p,"title":"Prima","content":"orig"}))?;
        app.save_note(
            &json!({"project":p,"title":"Prima","content":"ultimo","rev":1,"id":note["id"]}),
        )?;
        app.library(
            "asset.add",
            &json!({"project":p,"name":"test.txt","text":"dati"}),
        )?;
        app.store(
            "object.save",
            &json!({"project":p,"kind":"canvas","name":"Board","data":{"nodes":[]}}),
        )?;
        let a = json!({"project":p,"confirmed":true});
        assert!(
            app.project_management("project.trash", &json!({"project":p}))
                .is_err()
        );
        assert!(app.project_management("project.purge", &a).is_err());
        app.project_management("project.trash", &a)?;
        let snap = app.snapshot()?;
        assert_eq!(snap["project"], *other);
        assert!(
            snap["projects"]
                .as_array()
                .unwrap()
                .iter()
                .all(|v| v["id"] != p)
        );
        assert!(app.store("project.select", &a).is_err());
        assert!(
            app.project_management("project.archive", &json!({"project":p,"archived":false}))
                .is_err()
        );
        assert!(
            app.library("note.read", &json!({"project":p,"id":note["id"]}))
                .is_err()
        );
        assert!(
            app.backup_action("backup.plan", &json!({"projects":[p],"weights":[]}))
                .is_err()
        );
        app.close();
        assert!(
            app.wait_for_worker_exit(std::time::Duration::from_secs(8)),
            "Queue worker did not finish before reopening the test archive"
        );
        assert_eq!(Arc::strong_count(&app), 1);
        // Worker shutdown alone must never release the active owner's lock.
        let conflict = start(temp.path())
            .err()
            .context("The archive admitted a second owner")?;
        assert_eq!(
            conflict.to_string(),
            "Archivio già aperto in un’altra finestra di EDEN Carbon"
        );
        drop(app);
        let app = start(temp.path())?;
        let old = app.project_management("project.bin", &json!({"space":space}))?[0].clone();
        assert_eq!(old["notes"], 1);
        assert_eq!(old["chats"], 1);
        assert_eq!(old["assets"], 1);
        app.project_management("project.restore", &a)?;
        app.store("project.select", &a)?;
        assert_eq!(app.snapshot()?["notes"][0]["excerpt"], "ultimo");
        app.project_management("project.trash", &a)?;
        let item = app.project_management("project.bin", &json!({"space":space}))?[0].clone();
        let mut confirm =
            json!({"project":p,"name":"È nuovo","confirmed":true,"modified":old["modified"]});
        assert!(app.project_management("project.purge", &confirm).is_err());
        confirm["modified"] = item["modified"].clone();
        confirm["name"] = json!("altro");
        assert!(app.project_management("project.purge", &confirm).is_err());
        confirm["name"] = item["name"].clone();
        assert_eq!(
            app.project_management("project.purge", &confirm)?["kept"],
            false
        );
        assert!(!path.exists());
        assert!(app.project_management("project.restore", &a).is_err());
        assert_eq!(app.snapshot()?["project"], *other);
        let c = app.conn()?;
        assert!(!c.has_row("SELECT 1 FROM search WHERE project=?", [pstr])?);
        assert!(!c.has_row(
            "SELECT 1 FROM versions WHERE id=?",
            [note["id"].as_str().unwrap()]
        )?);
        assert!(!c.has_row("PRAGMA foreign_key_check", [])?);
        assert!(setting(&c, &format!("chat:{pstr}")).is_null());
        drop(c);
        app.close();
        assert!(app.wait_for_worker_exit(std::time::Duration::from_secs(8)));
        Ok(())
    }
    #[test]
    fn project_preserves_foreign_files_and_active_work() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let app = start(temp.path())?;
        let state = app.snapshot()?;
        let p = string(&state, "project");
        let space = &state["spaces"][0]["id"];
        let n = app.save_note(&json!({"project":p,"title":"Nota","content":"Prova"}))?;
        let a = json!({"project":p,"confirmed":true});
        let path = {
            let c = app.conn()?;
            c.execute("INSERT INTO jobs(id,project,kind,title,status,priority,created,modified,spec) VALUES(?,?,'chat','QA','paused',0,1,1,'{}')",[&new_id(),p])?;
            store::project_path(&app.root, &c, p)?
        };
        assert!(app.project_management("project.trash", &a).is_err());
        assert_eq!(app.snapshot()?["project"], p);
        app.conn()?
            .execute("UPDATE jobs SET status='cancelled' WHERE project=?", [p])?;
        let original = path
            .join("Memoria")
            .join(format!("{}.md", string(&n, "id")));
        fs::write(&original, "changed elsewhere")?;
        fs::write(path.join("personal.txt"), "untouched")?;
        app.project_management("project.trash", &a)?;
        let item = app.project_management("project.bin", &json!({"space":space}))?[0].clone();
        let confirm =
            json!({"project":p,"name":item["name"],"confirmed":true,"modified":item["modified"]});
        assert_eq!(
            app.project_management("project.purge", &confirm)?["kept"],
            true
        );
        assert_eq!(fs::read_to_string(original)?, "changed elsewhere");
        assert_eq!(fs::read_to_string(path.join("personal.txt"))?, "untouched");
        assert!(!path.join("Home/Indice.md").exists());
        Ok(())
    }
    #[test]
    fn project_last_active_has_fallback_without_disclosing_private_space() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let app = start(temp.path())?;
        let state = app.snapshot()?;
        let p = string(&state, "project");
        app.conn()?.execute("UPDATE projects SET archived=1 WHERE id<>? AND space IN (SELECT id FROM spaces WHERE private=0)",[p])?;
        app.project_management("project.archive", &json!({"project":p,"archived":true}))?;
        let active = app.snapshot()?;
        assert_ne!(active["project"], p);
        let next = active["projects"]
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["id"] == active["project"])
            .unwrap();
        assert_eq!(next["space"], state["spaces"][0]["id"]);
        assert_eq!(next["name"], "Generale 2");
        assert!(active["chat"].is_string());
        Ok(())
    }
}
