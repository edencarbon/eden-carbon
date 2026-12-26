//! Reconstruct the database from validated records. Never interpret SQL or paths
//! from an archive. No restored item is placed on an execution queue.
use super::*;

fn flag(row: &Value, key: &str) -> bool {
    row[key] == 1 || row[key] == true
}
fn count(row: &Value, key: &str) -> Result<i64> {
    let n = numeric(row, key)?;
    ensure!((1..=1_000_000_000).contains(&n), "Versione non valida");
    Ok(n)
}
fn note_title(row: &Value) -> Result<&str> {
    let name = required(row, "title", 384)?;
    ensure!(
        name.chars().count() <= 96 && !name.chars().any(char::is_control),
        "Titolo non valido"
    );
    Ok(name)
}
fn text<'a>(row: &'a Value, key: &str, limit: usize) -> Result<&'a str> {
    let v = row[key].as_str().context("Testo mancante nel backup")?;
    ensure!(
        v.len() <= limit && !v.contains('\0'),
        "Testo non valido nel backup"
    );
    Ok(v)
}
fn chat_data(db: &Connection, p: &str, item: &Value) -> Result<()> {
    let mut chats = BTreeSet::new();
    for row in array(item, "chats")? {
        let uid = id(row, "id")?;
        ensure!(chats.insert(uid), "Conversazione duplicata");
        ensure!(
            row["refs"].is_array() && row["refs"].to_string().len() <= 20000,
            "Riferimento non valido"
        );
        db.execute(
            "INSERT INTO chats(id,project,title,draft,created,modified,refs) VALUES(?,?,?,?,?,?,?)",
            params![
                uid,
                p,
                required(row, "title", 1024)?,
                text(row, "draft", 256000)?,
                numeric(row, "created")?,
                numeric(row, "modified")?,
                row["refs"].to_string()
            ],
        )?;
        crate::context::restore_control(db, uid, row)?;
    }
    let chat = id(item, "chat")?;
    ensure!(chats.contains(chat), "Chat attiva mancante nel backup");
    set(db, &format!("chat:{p}"), &json!(chat))?;
    for m in array(item, "messages")? {
        let ch = id(m, "chat")?;
        let role = string(m, "role");
        ensure!(
            chats.contains(ch) && matches!(role, "user" | "assistant") && m["meta"].is_object(),
            "Messaggio non valido nel backup"
        );
        let state = match string(m, "status") {
            "done" => "done",
            "cancelled" => "cancelled",
            "error" => "error",
            _ => "interrupted",
        };
        db.execute(
            "INSERT INTO messages(id,chat,role,text,created,status,meta) VALUES(?,?,?,?,?,?,?)",
            params![
                id(m, "id")?,
                ch,
                role,
                text(m, "text", 16_000_000)?,
                numeric(m, "created")?,
                state,
                m["meta"].to_string()
            ],
        )?;
    }
    Ok(())
}
fn notes_and_files(root: &Path, db: &Connection, p: &str, space: &str, item: &Value) -> Result<()> {
    for n in array(item, "notes")? {
        let uid = id(n, "id")?;
        let kind = string(n, "kind");
        let name = note_title(n)?;
        let content = text(n, "content", 2_000_000)?;
        let rev = count(n, "rev")?;
        let body = library::markdown(p, space, uid, kind, name, content, rev);
        let path = library::path(root, db, p, uid, kind)?;
        ensure!(!path.try_exists()?, "Nota duplicata");
        atomic(&path, body.as_bytes())?;
        db.execute("INSERT INTO notes(id,project,title,content,kind,modified,rev,hash,excluded,favorite,archived) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
          params![uid,p,name,content,kind,numeric(n,"modified")?,rev,hash(body.as_bytes()),flag(n,"excluded"),flag(n,"favorite"),flag(n,"archived")])?;
        db.execute(
            "INSERT INTO search(id,project,title,content) VALUES(?,?,?,?)",
            [uid, p, name, content],
        )?;
    }
    let folder = directory(&store::project_path(root, db, p)?, "Allegati")?;
    for f in array(item, "assets")? {
        let uid = id(f, "id")?;
        let content = crate::vault::decode_attachment(f)?;
        let size = numeric(f, "bytes")?;
        let digest = hash(&content);
        ensure!(
            content.len() as i64 == size && digest == f["hash"],
            "Allegato non valido"
        );
        let path = folder.join(crate::vault::asset_name(f)?);
        ensure!(!path.try_exists()?, "Allegato duplicato");
        atomic(&path, &content)?;
        db.execute(
            "INSERT INTO assets VALUES(?,?,?,?,?,?,?)",
            params![
                uid,
                p,
                title(f, "name")?,
                string(f, "kind"),
                digest,
                size,
                numeric(f, "created")?
            ],
        )?;
    }
    Ok(())
}
fn project_objects(db: &Connection, p: &str, item: &Value) -> Result<()> {
    let mut teams = BTreeSet::new();
    let mut templates = BTreeMap::new();
    for o in array(item, "objects")? {
        let kind = string(o, "kind");
        ensure!(
            matches!(
                kind,
                "preset"
                    | "agent"
                    | "delegation"
                    | "routineTemplate"
                    | "flow"
                    | "bookmark"
                    | "canvas"
                    | "arena"
                    | "benchmark"
                    | "layout"
                    | "research"
                    | "studio"
                    | "vault"
                    | "extension"
            ),
            "Tipo di documento non supportato"
        );
        let sanitized;
        let data = if kind == "extension" {
            sanitized = crate::extensions::restored(&o["data"])?;
            &sanitized
        } else {
            &o["data"]
        };
        ensure!(
            data.is_object() && data.to_string().len() <= 8_000_000,
            "Documento non valido"
        );
        if kind == "routineTemplate" {
            let name = required(o, "name", 200)?;
            crate::routines::validate_template(name, data)?;
            templates.insert(id(o, "id")?, name);
        }
        if kind == "delegation" {
            crate::delegation::validate(data)?;
            teams.insert(id(o, "id")?);
        }
        if kind == "arena" {
            ensure!(
                data["ratings"].is_object() && (2..=12).contains(&array(data, "jobs")?.len()),
                "Confronto non valido"
            );
        }
        db.execute(
            "INSERT INTO objects VALUES(?,?,?,?,?,?,?)",
            params![
                id(o, "id")?,
                p,
                kind,
                required(o, "name", 500)?,
                data.to_string(),
                count(o, "rev")?,
                numeric(o, "modified")?
            ],
        )?;
    }
    for old in array(item, "versions")? {
        let uid = id(old, "id")?;
        let rev = count(old, "rev")?;
        ensure!(db.has_row("SELECT 1 FROM notes WHERE id=?1 AND project=?2 AND rev>?3 UNION SELECT 1 FROM objects WHERE id=?1 AND project=?2 AND kind!='extension' AND rev>?3",params![uid,p,rev])?,"Versione senza documento");
        if let Some(name) = templates.get(uid) {
            crate::routines::validate_template(name, &old["data"])?;
        }
        if teams.contains(uid) {
            crate::delegation::validate(&old["data"])?;
        }
        db.execute(
            "INSERT INTO versions VALUES(?,?,?,?)",
            params![uid, rev, numeric(old, "modified")?, old["data"].to_string()],
        )?;
    }
    for row in array(item, "arena")? {
        let parent = id(row, "parent")?;
        let spec = &row["spec"];
        ensure!(
            db.has_row(
                "SELECT 1 FROM objects WHERE kind='arena' AND project=? AND id=?",
                [p, parent]
            )? && spec["arena"] == parent
                && spec["settings"].is_object()
                && spec["refs"].is_array(),
            "Risposta senza confronto"
        );
        let status = match string(row, "status") {
            "done" => "done",
            "error" => "error",
            _ => "cancelled",
        };
        // Expired or failed responses remain historical. They must be retried
        // via a fresh preview and never inherit approval to contact a service.
        db.execute("INSERT INTO jobs(id,project,kind,title,status,priority,created,modified,spec,result,attempt,parent) VALUES(?,?,'arena',?,?,5,?,?,?,?,3,?)",
            params![id(row,"id")?,p,required(row,"title",500)?,status,numeric(row,"created")?,numeric(row,"modified")?,spec.to_string(),row["result"].to_string(),parent])?;
    }
    Ok(())
}
pub(super) fn materialize(s: &Service, root: &Path, data: &Value, locale: &str) -> Result<()> {
    s.backup_active()?;
    let mut db = Connection::open(root.join("carbon.sqlite"))?;
    db.execute_batch(include_str!("../schema.sql"))?;
    let tx = db.transaction()?;
    // A restore always owns its local GGUF copies, never the source mappings.
    tx.pragma_update(None, "user_version", 1_i64)?;
    let mut active = String::new();
    for area in array(data, "spaces")? {
        tx.execute(
            "INSERT INTO spaces VALUES(?,?,?,?)",
            params![
                id(area, "id")?,
                title(area, "name")?,
                cut(string(area, "icon"), 20),
                flag(area, "private")
            ],
        )?;
    }
    for m in array(data, "models")? {
        if m["included"] != true {
            continue;
        }
        let mid = models::digest_id(string(m, "id"))?;
        let info = gguf::inspect(&root.join("Modelli").join(format!("{mid}.gguf")))?;
        tx.execute("INSERT INTO models(id,name,bytes,source,installed,context,architecture) VALUES(?,?,?,'Backup',?,?,?)",
            params![mid,required(m,"name",1024)?,info.bytes as i64,now(),info.context as i64,info.arch])?;
    }
    for item in array(data, "projects")? {
        s.backup_active()?;
        let space = id(item, "space")?;
        let p = id(item, "id")?;
        let name = title(item, "name")?;
        store::project(root, &tx, space, p, &name)?;
        tx.execute("DELETE FROM chats WHERE project=?", [p])?;
        let archived = flag(item, "archived");
        ensure!(
            item["data"].is_object() && item["data"].to_string().len() <= 15000,
            "Progetto non valido"
        );
        tx.execute(
            "UPDATE projects SET created=?,modified=?,data=?,favorite=?,archived=? WHERE id=?",
            params![
                numeric(item, "created")?,
                numeric(item, "modified")?,
                item["data"].to_string(),
                flag(item, "favorite"),
                archived,
                p
            ],
        )?;
        if !archived && (active.is_empty() || data["project"] == p) {
            active = p.to_owned();
        }
        let mut settings = item["settings"].clone();
        store::validate_options(&settings)?;
        if !tx.has_row(
            "SELECT 1 FROM models WHERE id=?",
            [string(&settings, "model")],
        )? {
            settings["model"] = json!("");
        }
        // Re-select on the destination machine. A GPU ordinal is not portable.
        settings["backend"] = json!("auto");
        set(&tx, &format!("options:{p}"), &settings)?;
        chat_data(&tx, p, item)?;
        notes_and_files(root, &tx, p, space, item)?;
        project_objects(&tx, p, item)?;
    }
    if active.is_empty() {
        active = id(&array(data, "projects")?[0], "id")?.to_owned();
        tx.execute("UPDATE projects SET archived=0 WHERE id=?", [&active])?;
    }
    set(
        &tx,
        "profile",
        &json!({"id":new_id(),"name":"EDEN","greeting":"Bentornato","locale":locale,
        "offline":true,"theme":"system","zoom":100,"density":"normal","mode":"simple","energy":"balanced","timezone":"Europe/Rome","start":"home"}),
    )?;
    set(&tx, "project", &json!(active))?;
    set(&tx, "intro", &json!(true))?;
    set(&tx, "restored", &json!(true))?;
    set(&tx, "restoredModels", &data["models"])?;
    tx.commit()?;
    ensure!(
        db.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))? == "ok"
            && !db.has_row("PRAGMA foreign_key_check", [])?,
        "Verifica archivio non riuscita"
    );
    db.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
    db.close().map_err(|(_, e)| e)?;
    s.backup_active()
}
