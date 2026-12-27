//! Whole-space operations preserve each child's original lifecycle.
//! 3, 4 and 5 are the active, archived and removed states inside a removed space.
//! A separate marker supports even completely empty spaces.
use super::*;

fn summary(db: &Connection, sid: &str) -> Result<Value> {
    let mut item=rows(db,"SELECT s.id,s.name,s.icon,s.private,b.stamp,
        (SELECT count(*) FROM projects WHERE space=s.id) projects,
        (SELECT count(*) FROM projects WHERE space=s.id AND archived IN (1,4)) archived,
        (SELECT count(*) FROM projects WHERE space=s.id AND archived IN (2,5)) removed,
        (SELECT count(*) FROM chats t JOIN projects p ON t.project=p.id WHERE p.space=s.id) chats,
        (SELECT count(*) FROM notes n JOIN projects p ON n.project=p.id WHERE p.space=s.id) notes,
        (SELECT count(*) FROM assets a JOIN projects p ON a.project=p.id WHERE p.space=s.id) assets,
        (SELECT count(*) FROM objects o JOIN projects p ON o.project=p.id WHERE p.space=s.id) objects,
        (SELECT count(*) FROM jobs j JOIN projects p ON j.project=p.id WHERE p.space=s.id AND j.status IN ('queued','starting','running','writing','paused')) busy
        FROM spaces s LEFT JOIN space_bin b ON b.space=s.id WHERE s.id=?",[sid])?.pop().context("Spazio non disponibile")?;
    let children = rows(
        db,
        "SELECT id,archived,modified FROM projects WHERE space=? ORDER BY id",
        [sid],
    )?;
    item["digest"] = json!(hash(serde_json::to_string(&(&item, children))?.as_bytes()));
    Ok(item)
}
fn fallback(app: &Service, db: &Connection, sid: &str) -> Result<()> {
    let active = setting(db, "project");
    if !db.has_row(
        "SELECT 1 FROM projects WHERE id=? AND space=?",
        params![active.as_str(), sid],
    )? {
        return Ok(());
    }
    app.check_desktop_project_change()?;
    // Avoid selecting another private project, even in a profile with no public projects.
    let candidate:Option<String>=db.query_row("SELECT p.id FROM projects p JOIN spaces s ON s.id=p.space WHERE p.space<>? AND s.private=0 AND p.archived=0 ORDER BY p.favorite DESC,p.modified DESC,p.rowid LIMIT 1",[sid],|r|r.get(0)).optional()?;
    let next = if let Some(pid) = candidate {
        pid
    } else {
        let mut name = "Generale".to_owned();
        let mut suffix = 1;
        while db.has_row("SELECT 1 FROM spaces WHERE name=?", [&name])? {
            suffix += 1;
            name = format!("Generale {suffix}");
        }
        let space = new_id();
        db.execute(
            "INSERT INTO spaces VALUES(?,?,'folder',0)",
            params![space, name],
        )?;
        let p = new_id();
        store::project(&app.root, db, &space, &p, "Generale")?;
        p
    };
    set(db, "project", &json!(next))
}

impl Service {
    pub fn space_management(&self, method: &str, a: &Value) -> Result<Value> {
        if method == "space.bin" {
            let db = self.conn()?;
            let mut list = Vec::new();
            for entry in rows(&db, "SELECT space FROM space_bin ORDER BY stamp DESC", [])? {
                list.push(summary(&db, id(&entry, "space")?)?)
            }
            return Ok(json!(list));
        }
        let sid = id(a, "space")?;
        if method == "space.inspect" {
            return summary(&*self.conn()?, sid);
        }
        let _guard = self
            .backup
            .busy
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Operazione di backup già attiva"))?;
        let mut db = self.conn()?;
        let tx = db.transaction()?;
        let info = summary(&tx, sid)?;
        ensure!(
            info["digest"] == a["digest"],
            "Lo spazio è cambiato. Controlla di nuovo il contenuto"
        );
        ensure!(
            info["busy"] == 0,
            "Termina i lavori in questo spazio prima di rimuoverlo"
        );
        let previous = setting(&tx, "project");
        let removed = info["stamp"].is_number();
        let children = rows(
            &tx,
            "SELECT id,name,archived FROM projects WHERE space=? ORDER BY id",
            [sid],
        )?;
        for p in &children {
            let state = p["archived"].as_i64().unwrap_or(-1);
            ensure!(
                if removed {
                    (3..=5).contains(&state)
                } else {
                    (0..=2).contains(&state)
                },
                "Stato dello spazio non valido"
            );
        }
        let mut plans = Vec::new();
        let mut dir = None;
        match method {
            "space.trash" => {
                ensure!(
                    !removed && a["confirmed"] == true,
                    "Conferma la rimozione dello spazio"
                );
                fallback(self, &tx, sid)?;
                tx.execute("INSERT INTO space_bin VALUES(?,?)", params![sid, now()])?;
                tx.execute(
                    "UPDATE projects SET archived=archived+3 WHERE space=?",
                    [sid],
                )?;
            }
            "space.restore" => {
                ensure!(removed, "Lo spazio non è nel cestino");
                tx.execute(
                    "UPDATE projects SET archived=archived-3 WHERE space=?",
                    [sid],
                )?;
                tx.execute("DELETE FROM space_bin WHERE space=?", [sid])?;
            }
            "space.purge" => {
                ensure!(
                    removed && a["confirmed"] == true && a["name"] == info["name"],
                    "Verifica il nome dello spazio nel cestino"
                );
                let relative = store::space_relative(&tx, sid)?;
                dir = Some(directory(&self.root, relative)?);
                for p in &children {
                    let pid = id(p, "id")?;
                    ensure!(setting(&tx, "project") != pid, "Progetto ancora aperto");
                    plans.push(Deletion::plan(
                        &self.root,
                        &tx,
                        pid,
                        sid,
                        string(p, "name"),
                    )?);
                    tx.execute("UPDATE projects SET archived=2 WHERE id=?", [pid])?;
                    purge(&tx, pid)?;
                }
                ensure!(
                    tx.execute("DELETE FROM spaces WHERE id=?", [sid])? == 1,
                    "Spazio non disponibile"
                );
            }
            _ => bail!("Operazione non disponibile"),
        }
        let changed = previous != setting(&tx, "project");
        tx.commit()?;
        if changed {
            self.end_tool_sessions();
        }
        drop(db);
        let mut ids = Vec::new();
        for p in &children {
            let pid = string(p, "id");
            self.remote.revoke_project(pid);
            self.mcp.revoke_project(pid);
            self.forget_connection(pid);
            ids.push(pid);
        }
        let mut kept = false;
        for plan in plans {
            kept |= plan.finish()
        }
        if let Some(dir) = dir {
            kept |= fs::remove_dir(dir).is_err()
        }
        Ok(json!({"kept":kept,"projects":ids}))
    }
}

#[cfg(test)]
mod tests;
