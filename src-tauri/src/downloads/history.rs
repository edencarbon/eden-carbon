//! A transfer also serves as the installation record for external weights
//! and managed components. Only its entry in this index can be cleared.
use crate::{Service, util::DbQuery};
use anyhow::{Context, Result, ensure};
use rusqlite::Connection;
use serde_json::{Value, json};

const INVALID: &str = "Selezione della cronologia non valida";
const FINISHED: &str = "('done','cancelled','error','removed')";

// Called inside the store's startup transaction. An empty table is a valid
// state after clearing history. Never seed it again on a subsequent open.
pub(crate) fn init_history(db: &Connection) -> Result<()> {
    if !db.has_row(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='download_history'",
        [],
    )? {
        // IDs are never reused, even if the user clears every entry and
        // downloads the exact same file again while a confirmation is open.
        db.execute_batch(&format!(
            "CREATE TABLE download_history(
                entry INTEGER PRIMARY KEY AUTOINCREMENT,
                id TEXT NOT NULL UNIQUE REFERENCES transfers(id) ON DELETE CASCADE
             );
             INSERT INTO download_history(id)
             SELECT id FROM transfers WHERE state IN {FINISHED} ORDER BY updated, id;"
        ))?;
    }
    // transfer_update uses INSERT OR REPLACE. The foreign key drops the
    // previous entry on retry. Only a terminal state produces a new entry.
    db.execute_batch(&format!(
        "CREATE TRIGGER IF NOT EXISTS record_download_history
         AFTER INSERT ON transfers WHEN NEW.state IN {FINISHED}
         BEGIN
            INSERT INTO download_history(id) VALUES(NEW.id);
         END;"
    ))?;
    Ok(())
}

impl Service {
    pub(crate) fn clear_download_history(&self, args: &Value) -> Result<Value> {
        let c = self.conn()?;
        let removed = clear(&c, args)?;
        Ok(json!({"removed":removed}))
    }
}

fn clear(db: &Connection, args: &Value) -> Result<usize> {
    let entries = args["entries"].as_array().context(INVALID)?;
    ensure!(
        args["consent"] == true
            && !entries.is_empty()
            && entries.iter().all(|v| v.as_i64().is_some_and(|id| id > 0)),
        INVALID
    );
    // A single atomic statement handles both one entry and the exact list
    // the user reviewed. Never broaden a stale selection to "all".
    Ok(db.execute(
        &format!(
            "DELETE FROM download_history
             WHERE entry IN (SELECT value FROM json_each(?1))
             AND id IN (SELECT id FROM transfers WHERE state IN {FINISHED})"
        ),
        [args["entries"].to_string()],
    )?)
}

#[cfg(test)]
mod tests;
