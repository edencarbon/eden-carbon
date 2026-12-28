//! A project may have a selected GGUF even while its chat uses Basalt.
//! Persist only the pending decision. It is not a connection or a launch grant.
use super::*;
use crate::models::digest_id;
use rusqlite::Transaction;
use std::sync::atomic::Ordering::SeqCst;

#[cfg(test)]
mod tests;

const CHANGED: &str = "Connessione scaduta. Controlla il motore prima di inviare";

fn key(project: &str) -> String {
    format!("previousManaged:{project}")
}

pub(crate) fn record(tx: &Transaction<'_>, project: &str, ticket: &str, model: &str) -> Result<()> {
    // Only the plan's package digest is eligible. The server's model label,
    // generation, connection ID and secret are never used as fallbacks.
    let model = digest_id(model).unwrap_or_default();
    set(tx, &key(project), &json!({"ticket":ticket,"model":model}))
}

struct Choice {
    ticket: String,
    model: String,
}

fn pending(db: &Connection, project: &str) -> Result<Option<Choice>> {
    // SQL errors must not be interpreted as permission to use a GGUF.
    let Some(raw) = db
        .query_row(
            "SELECT value FROM settings WHERE key=?",
            [key(project)],
            |r| r.get::<_, String>(0),
        )
        .optional()?
    else {
        return Ok(None);
    };
    let data = parse(&raw);
    let ticket = string(&data, "ticket");
    if ticket.len() != 32 || !ticket.bytes().all(|b| b.is_ascii_hexdigit()) {
        // A damaged record still requires an explicit decision. Give it a
        // stable opaque identity without exposing it or writing on snapshot.
        return Ok(Some(Choice {
            ticket: hash(format!("damaged:{project}:{raw}").as_bytes())[..32].to_owned(),
            model: String::new(),
        }));
    }
    Ok(Some(Choice {
        ticket: ticket.to_owned(),
        model: digest_id(string(&data, "model")).unwrap_or_default().into(),
    }))
}

// An automated voice turn can never confirm a change of destination.
pub(crate) fn require_local_choice(db: &Connection, project: &str) -> Result<()> {
    ensure!(
        !db.has_row("SELECT 1 FROM settings WHERE key=?", [key(project)])?,
        CHANGED
    );
    Ok(())
}

fn known_package(transfers: &Value, digest: &str) -> bool {
    !digest.is_empty()
        && transfers.as_array().is_some_and(|rows| {
            rows.iter().any(|row| {
                let item = &row["meta"];
                row["id"] == digest
                    && row["state"] == "done"
                    && row["size"] == row["done"]
                    && item["bytes"] == row["size"]
                    && item["id"] == digest
                    && item["container"] == "Basalt"
                    && crate::hub::validate_item(item).is_ok()
            })
        })
}

impl Service {
    pub(crate) fn add_managed_choice(
        &self,
        db: &Connection,
        project: &str,
        state: &mut Value,
    ) -> Result<()> {
        let link = &state["connection"];
        let passive =
            link["active"] == false && link["pending"] == false && link["managed"] != true;
        if !link.is_null() && !passive && link["managed"] != true {
            return Ok(());
        }
        let Some(mut choice) = pending(db, project)? else {
            return Ok(());
        };
        if !link.is_null()
            && !passive
            && !self.owns_managed_choice(project, string(link, "id"), &choice.ticket)
        {
            return Ok(());
        }
        // This is a label hint only. Actual launch still verifies the files.
        if !known_package(&state["transfers"], &choice.model) {
            choice.model.clear();
        }
        state["previousManaged"] = json!({"ticket":choice.ticket,"model":choice.model});
        Ok(())
    }

    fn consume_choice(
        &self,
        tx: &Transaction<'_>,
        project: &str,
        opts: &Value,
        args: &Value,
        choice: &Choice,
        ticket: &Value,
    ) -> Result<()> {
        let model = digest_id(string(args, "model")).map_err(|_| anyhow::anyhow!(CHANGED))?;
        ensure!(
            ticket.as_str() == Some(choice.ticket.as_str())
                && !self.closing.load(SeqCst)
                && !self.emergency.load(SeqCst)
                && args["project"] == project
                && setting(tx, "project") == project
                && opts["model"] == model
                && tx.has_row("SELECT 1 FROM models WHERE id=?", [model])?,
            CHANGED
        );
        if let Some(chat) = args.get("chat") {
            ensure!(
                chat.is_string() && setting(tx, &format!("chat:{project}")) == *chat,
                CHANGED
            );
        }
        // Same order as linking. The database guard serializes concurrent
        // decisions, including a reconnect to the very same model.
        let links = self.connections.lock().unwrap();
        ensure!(
            links.get(project).is_none_or(|link| link.allows_local()),
            CHANGED
        );
        ensure!(
            tx.execute("DELETE FROM settings WHERE key=?", [key(project)])? == 1,
            CHANGED
        );
        Ok(())
    }

    pub(crate) fn confirm_local_send(
        &self,
        tx: &Transaction<'_>,
        project: &str,
        opts: &Value,
        args: &Value,
    ) -> Result<()> {
        // model.use disconnects the chat, but the managed process may still
        // own its memory. Keep the draft and refuse before queuing any GGUF.
        ensure!(
            !self.managed.busy(),
            "Ferma Basalt prima di caricare un altro modello"
        );
        let ticket = &args["confirmedManagedTicket"];
        let Some(choice) = pending(tx, project)? else {
            ensure!(ticket.is_null(), CHANGED);
            return Ok(());
        };
        self.consume_choice(tx, project, opts, args, &choice, ticket)
    }

    pub(crate) fn accept_local(&self, args: &Value) -> Result<Value> {
        ensure!(
            args.as_object().is_some_and(|obj| obj
                .keys()
                .all(|key| { matches!(key.as_str(), "project" | "chat" | "model" | "ticket") })),
            CHANGED
        );
        let project = id(args, "project")?;
        let mut db = self.conn()?;
        let tx = db.transaction()?;
        ensure_project(&tx, project)?;
        let choice = pending(&tx, project)?.context(CHANGED)?;
        let opts = options(&tx, project);
        self.consume_choice(&tx, project, &opts, args, &choice, &args["ticket"])?;
        tx.commit()?;
        Ok(Value::Null)
    }
}
