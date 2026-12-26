//! Restore a failed local request as editable text. The guard and draft write
//! share a transaction. No attachment, provider or delivery consent is copied.
use super::*;
use std::sync::atomic::Ordering::Acquire;

const CHANGED: &str = "La chat o la bozza è cambiata. Controlla prima di recuperare la richiesta.";

impl Service {
    pub(super) fn validate_recovery(
        &self,
        db: &Connection,
        project: &str,
        chat: &str,
        draft: &Value,
        recovery: &Value,
    ) -> Result<()> {
        let connection = self.connection_info(project);
        ensure!(
            !self.closing.load(Acquire)
                && !self.emergency.load(Acquire)
                && !self.paused.load(Acquire)
                && connection["active"] != true
                && connection["pending"] != true
                && setting(db, "project") == project
                && setting(db, &format!("chat:{project}")) == chat
                && recovery["consent"] == true
                && draft.get("expectedMcpDraft").is_none()
                && draft["refs"].as_array().is_some_and(Vec::is_empty),
            CHANGED
        );
        let job = id(recovery, "job").context(CHANGED)?;
        let user = id(recovery, "user").context(CHANGED)?;
        let message = id(recovery, "message").context(CHANGED)?;
        let text = required(draft, "text", 256_000).context(CHANGED)?;
        ensure!(draft["text"] == text, CHANGED);
        // A regeneration can add a second assistant message to the same user
        // turn. Check the last user and last message separately.
        ensure!(
            db.has_row(
                "SELECT 1 FROM chats c
             JOIN jobs j ON j.project=c.project AND j.chat=c.id
             JOIN messages u ON u.chat=c.id AND u.id=json_extract(j.spec,'$.user')
             JOIN messages m ON m.chat=c.id AND m.id=json_extract(j.spec,'$.message')
             WHERE c.id=? AND c.project=? AND c.draft='' AND c.refs='[]'
             AND j.id=? AND j.kind='chat' AND j.status IN ('error','cancelled','interrupted')
             AND json_type(j.spec,'$.connection') IS NULL
             AND json_type(j.spec,'$.consented') IS NULL
             AND coalesce(json_extract(j.result,'$.metrics.external'),0)=0
             AND coalesce(json_extract(j.result,'$.metrics.cloud'),0)=0
             AND u.id=? AND u.role='user' AND u.status='done' AND u.text=?
             AND m.id=? AND m.role='assistant' AND m.status=j.status AND m.seq>u.seq
             AND coalesce(json_extract(m.meta,'$.external'),0)=0
             AND coalesce(json_extract(m.meta,'$.cloud'),0)=0
             AND m.seq=(SELECT max(seq) FROM messages WHERE chat=c.id)
             AND u.seq=(SELECT max(seq) FROM messages WHERE chat=c.id AND role='user')",
                params![chat, project, job, user, text, message],
            )?,
            CHANGED
        );
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recovery_only_fills_a_vacant_local_draft_for_the_latest_failed_turn() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let app = Service::open(
            temp.path().join("Data"),
            temp.path().join("unused"),
            true,
            Box::new(|_| {}),
        )?;
        let user = new_id();
        let assistant = new_id();
        let job = new_id();
        let prompt = "Riassumi il resoconto\ncon tre punti.";
        let (p, ch) = {
            let db = app.conn()?;
            let p = setting(&db, "project");
            let p = p.as_str().unwrap();
            let ch = setting(&db, &format!("chat:{p}"));
            let ch = ch.as_str().unwrap();
            let spec = json!({"user":user, "message":assistant, "refs":[{"name":"old.txt"}]});
            db.execute(
                "INSERT INTO jobs(id,project,chat,kind,title,status,priority,created,modified,spec)
                        VALUES(?,?,?,'chat','Test','error',7,1,1,?)",
                params![job, p, ch, spec.to_string()],
            )?;
            db.execute(
                "INSERT INTO messages(id,chat,role,text,created,status,meta)
                        VALUES(?,?,'user',?,1,'done',?), (?,?,'assistant','',2,'error','{}')",
                params![
                    user,
                    ch,
                    prompt,
                    json!({"refs":spec["refs"]}).to_string(),
                    assistant,
                    ch
                ],
            )?;
            (p.to_string(), ch.to_string())
        };
        let req = json!({"project":p,"chat":ch,"text":prompt,"refs":[],
            "expectedRecovery":{"consent":true,"job":job,"user":user,"message":assistant}});
        let attempt = |a: &Value| app.dispatch("draft", a);
        for (field, bad) in [
            ("consent", json!(false)),
            ("user", json!(new_id())),
            ("job", json!(new_id())),
            ("message", json!(new_id())),
        ] {
            let mut other = req.clone();
            other["expectedRecovery"][field] = bad;
            assert!(attempt(&other).is_err());
        }
        for (field, bad) in [
            ("text", json!(format!("{prompt} "))),
            ("refs", json!([{"id":user}])),
            ("expectedMcpDraft", json!("")),
        ] {
            let mut other = req.clone();
            other[field] = bad;
            assert!(attempt(&other).is_err());
        }
        let write =
            |s: &str, refs: Value| attempt(&json!({"project":p,"chat":ch,"text":s,"refs":refs}));
        write("unsent", json!([]))?;
        assert!(attempt(&req).is_err());
        write("", json!([{"name":"other.txt"}]))?;
        assert!(attempt(&req).is_err());
        write("", json!([]))?;
        app.conn()?.execute(
            "UPDATE jobs SET spec=json_set(spec,'$.connection','external') WHERE id=?",
            [&job],
        )?;
        assert!(attempt(&req).is_err());
        app.conn()?.execute(
            "UPDATE jobs SET spec=json_remove(spec,'$.connection') WHERE id=?",
            [&job],
        )?;
        for state in ["error", "cancelled", "interrupted"] {
            app.conn()?
                .execute("UPDATE jobs SET status=? WHERE id=?", [state, &job])?;
            app.conn()?.execute(
                "UPDATE messages SET status=? WHERE id=?",
                [state, &assistant],
            )?;
            attempt(&req)?;
            assert!(attempt(&req).is_err());
            assert!(app.conn()?.has_row(
                "SELECT 1 FROM chats WHERE id=? AND draft=? AND refs='[]'",
                [&ch, prompt]
            )?);
            write("", json!([]))?;
        }
        app.conn()?.execute(
            "INSERT INTO messages(id,chat,role,text,created,status)
                             VALUES(?,?,'assistant','Later',3,'done')",
            params![new_id(), ch],
        )?;
        assert!(attempt(&req).is_err());
        assert_eq!(
            app.conn()?
                .query_row("SELECT count(*) FROM jobs", [], |row| row.get::<_, i64>(0))?,
            1
        );
        assert!(app.conn()?.has_row(
            "SELECT 1 FROM chats WHERE id=? AND draft='' AND refs='[]'",
            [&ch]
        )?);
        app.close();
        ensure!(app.wait_for_worker_exit(std::time::Duration::from_secs(2)));
        Ok(())
    }
}
