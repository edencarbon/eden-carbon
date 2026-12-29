//! Delete one conversation in the caller's store transaction. Only a change
//! of the active chat needs the same session revocations as chat.select.
use crate::{
    store,
    util::{DbQuery, ensure_chat, id, set, setting},
};
use anyhow::{Context, Result, ensure};
use rusqlite::{OptionalExtension, Transaction};
use serde_json::{Value, json};

const STALE: &str = "La chat è cambiata. Riapri la cronologia e riprova.";
const BUSY: &str = "La chat ha una richiesta in corso. Attendi o interrompila prima di eliminarla.";

pub(crate) fn delete(tx: &Transaction<'_>, a: &Value) -> Result<Value> {
    let project = id(a, "project")?;
    let chat = id(a, "chat")?;
    ensure!(a["consent"] == true, "Conferma l’eliminazione della chat");
    ensure!(
        !tx.query_row("PRAGMA query_only", [], |row| row.get::<_, bool>(0))?,
        "Archivio in sola lettura"
    );
    ensure!(
        setting(tx, "project") == project
            && tx.has_row(
                "SELECT 1 FROM projects p JOIN spaces s ON s.id=p.space
                 WHERE p.id=? AND p.archived=0
                   AND NOT EXISTS (SELECT 1 FROM space_bin b WHERE b.space=s.id)",
                [project],
            )?,
        "Progetto non disponibile"
    );
    let (title, modified): (String, Option<i64>) = tx
        .query_row(
            "SELECT title,modified FROM chats WHERE project=? AND id=?",
            [project, chat],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?
        .context("Chat esterna al progetto")?;
    ensure!(
        a.get("title")
            .is_none_or(|v| v.as_str() == Some(title.as_str()))
            && a.get("modified")
                .is_none_or(|v| v.as_i64().is_some_and(|stamp| Some(stamp) == modified)),
        STALE
    );
    let key = format!("chat:{project}");
    let current = setting(tx, &key);
    let current = current.as_str().context(STALE)?;
    if current != chat {
        ensure_chat(tx, project, current)?;
    }

    // Check the whole queue, including jobs outside the UI's recent window.
    // An unfinished message also blocks removal if its worker record is absent.
    ensure!(
        !tx.has_row(
            "SELECT 1 FROM jobs WHERE project=?1 AND chat=?2
               AND status IN ('queued','starting','running','writing','paused')
             UNION ALL
             SELECT 1 FROM messages WHERE chat=?2
               AND status IN ('queued','starting','running','streaming','writing','paused')",
            [project, chat],
        )?,
        BUSY
    );

    // Foreign keys cascade to messages and context_controls. Chat search reads
    // those live rows. The FTS index belongs to notes, and jobs retain activity.
    ensure!(
        tx.execute("DELETE FROM chats WHERE project=? AND id=?", [project, chat])? == 1
            && !tx.has_row(
                "SELECT 1 FROM messages WHERE chat=?1
                 UNION ALL SELECT 1 FROM context_controls WHERE chat=?1",
                [chat],
            )?,
        STALE
    );
    let selected = if current == chat {
        let next: Option<String> = tx
            .query_row(
                "SELECT id FROM chats WHERE project=? ORDER BY modified DESC,rowid DESC LIMIT 1",
                [project],
                |row| row.get(0),
            )
            .optional()?;
        Some(match next {
            Some(id) => {
                set(tx, &key, &json!(id))?;
                id
            }
            None => store::new_chat(tx, project)?,
        })
    } else {
        None
    };
    Ok(json!({
        "id": chat,
        "chat": selected.as_deref().unwrap_or(current),
        "selected": selected,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    const PROJECT: &str = "11111111111111111111111111111111";
    const OTHER: &str = "22222222222222222222222222222222";

    fn fixture() -> Result<(Connection, String, String)> {
        let db = Connection::open_in_memory()?;
        db.execute_batch(include_str!("schema.sql"))?;
        db.execute(
            "INSERT INTO spaces(id,name,icon) VALUES('s','Fixture','book')",
            [],
        )?;
        for project in [PROJECT, OTHER] {
            db.execute(
                "INSERT INTO projects(id,space,name,created,modified) VALUES(?1,'s',?1,1,1)",
                [project],
            )?;
        }
        set(&db, "project", &json!(PROJECT))?;
        let chat = store::new_chat(&db, PROJECT)?;
        let other = store::new_chat(&db, OTHER)?;
        db.execute(
            "INSERT INTO messages(id,chat,role,text,created,status)
             VALUES('m',?,'user','Fixture message',1,'done')",
            [&chat],
        )?;
        db.execute("INSERT INTO context_controls VALUES(?,1,1)", [&chat])?;
        db.execute(
            "INSERT INTO jobs(id,project,chat,kind,title,status,priority,created,modified,spec)
             VALUES('j',?,?,'chat','Fixture','done',1,1,1,'{}')",
            [PROJECT, chat.as_str()],
        )?;
        db.execute(
            "INSERT INTO events(job,status,at,info) VALUES('j','done',1,'')",
            [],
        )?;
        Ok((db, chat, other))
    }

    fn request(chat: &str) -> Value {
        json!({"project":PROJECT,"chat":chat,"consent":true})
    }

    fn commit(db: &mut Connection, args: &Value) -> Result<Value> {
        let tx = db.transaction()?;
        let out = delete(&tx, args)?;
        tx.commit()?;
        Ok(out)
    }

    #[test]
    fn inactive_removal_keeps_selection_activity_notes_and_other_projects() -> Result<()> {
        let (mut db, chat, other) = fixture()?;
        let selected = store::new_chat(&db, PROJECT)?;
        // A note may have an identical identifier in its own table.
        db.execute(
            "INSERT INTO notes(id,project,title,kind,content,modified,rev,hash)
             VALUES(?,?,'Note','note','Fixture message',1,1,'fixture')",
            [chat.as_str(), PROJECT],
        )?;
        db.execute(
            "INSERT INTO search(id,project,title,content) VALUES(?,?,'Note','Fixture message')",
            [chat.as_str(), PROJECT],
        )?;
        let out = commit(&mut db, &request(&chat))?;
        assert!(out["selected"].is_null());
        assert_eq!(out["chat"], selected);
        assert_eq!(setting(&db, &format!("chat:{PROJECT}")), selected);
        assert_eq!(setting(&db, "project"), PROJECT);
        ensure_chat(&db, OTHER, &other)?;
        assert!(!db.has_row("SELECT 1 FROM chats WHERE id=?", [&chat])?);
        assert!(!db.has_row("SELECT 1 FROM messages WHERE chat=?", [&chat])?);
        assert!(!db.has_row("SELECT 1 FROM context_controls WHERE chat=?", [&chat])?);
        assert!(db.has_row(
            "SELECT 1 FROM jobs j JOIN events e ON e.job=j.id WHERE j.chat=?",
            [&chat],
        )?);
        assert!(db.has_row("SELECT 1 FROM notes WHERE id=?", [&chat])?);
        assert!(db.has_row("SELECT 1 FROM search WHERE id=?", [&chat])?);
        assert!(commit(&mut db, &request(&chat)).is_err());
        Ok(())
    }

    #[test]
    fn active_removal_selects_a_sibling_then_creates_a_fresh_last_chat() -> Result<()> {
        let (mut db, chat, other) = fixture()?;
        let second = store::new_chat(&db, PROJECT)?;
        let out = commit(&mut db, &request(&second))?;
        assert_eq!(out["selected"], chat);
        assert_eq!(setting(&db, &format!("chat:{PROJECT}")), chat);
        let out = commit(&mut db, &request(&chat))?;
        let fresh = id(&out, "selected")?;
        assert!(fresh != chat && fresh != second && fresh != other);
        assert_eq!(out["chat"], fresh);
        assert_eq!(setting(&db, &format!("chat:{PROJECT}")), fresh);
        assert!(db.has_row(
            "SELECT 1 FROM chats WHERE project=? AND id=? AND title='Nuova chat'
             AND draft='' AND refs='[]'",
            [PROJECT, fresh],
        )?);
        Ok(())
    }

    #[test]
    fn project_scope_consent_staleness_and_read_only_are_enforced() -> Result<()> {
        let (mut db, chat, other) = fixture()?;
        let valid = request(&chat);
        for args in [
            json!({"project":PROJECT,"chat":chat}),
            request(&other),
            json!({"project":OTHER,"chat":other,"consent":true}),
            json!({"project":PROJECT,"chat":chat,"consent":true,"title":"Changed"}),
            json!({"project":PROJECT,"chat":chat,"consent":true,"modified":0}),
        ] {
            assert!(commit(&mut db, &args).is_err());
        }
        for state in [1, 2, 3] {
            db.execute("UPDATE projects SET archived=?", [state])?;
            assert!(commit(&mut db, &valid).is_err());
        }
        db.execute("UPDATE projects SET archived=0", [])?;
        db.execute("INSERT INTO space_bin VALUES('s',1)", [])?;
        assert!(commit(&mut db, &valid).is_err());
        db.execute("DELETE FROM space_bin", [])?;
        db.execute_batch("PRAGMA query_only=ON")?;
        assert!(commit(&mut db, &valid).is_err());
        ensure_chat(&db, PROJECT, &chat)?;
        ensure_chat(&db, OTHER, &other)?;
        Ok(())
    }

    #[test]
    fn pending_jobs_and_unfinished_writes_block_deletion() -> Result<()> {
        let (mut db, chat, _) = fixture()?;
        let args = request(&chat);
        for state in ["queued", "starting", "running", "writing", "paused"] {
            db.execute("UPDATE jobs SET status=?", [state])?;
            assert_eq!(commit(&mut db, &args).unwrap_err().to_string(), BUSY);
        }
        db.execute("UPDATE jobs SET status='done'", [])?;
        db.execute("UPDATE messages SET status='streaming'", [])?;
        assert_eq!(commit(&mut db, &args).unwrap_err().to_string(), BUSY);
        ensure_chat(&db, PROJECT, &chat)?;
        Ok(())
    }

    #[test]
    fn failure_to_create_a_replacement_rolls_back_the_cascade() -> Result<()> {
        let (mut db, chat, _) = fixture()?;
        db.execute_batch(
            "CREATE TRIGGER fail_new BEFORE INSERT ON chats
             BEGIN SELECT RAISE(ABORT,'fixture'); END;",
        )?;
        assert!(commit(&mut db, &request(&chat)).is_err());
        assert_eq!(setting(&db, &format!("chat:{PROJECT}")), chat);
        assert!(db.has_row(
            "SELECT 1 FROM chats c JOIN messages m ON m.chat=c.id
             JOIN context_controls k ON k.chat=c.id WHERE c.id=? AND k.revoked=1",
            [&chat],
        )?);
        Ok(())
    }
}
