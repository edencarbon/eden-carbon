//! Check a custom agent in the same transaction as object.delete.
use crate::util::{DbQuery, setting};
use anyhow::{Result, ensure};
use rusqlite::{OptionalExtension, Transaction};
use serde_json::Value;

pub(crate) fn check(tx: &Transaction<'_>, p: &str, oid: &str, a: &Value) -> Result<()> {
    // Generic object deletion accepts an omitted kind. Inspect the stored row
    // before deciding whether the agent-specific checks are required.
    let Some(rev) = tx
        .query_row(
            "SELECT rev FROM objects WHERE project=? AND id=? AND kind='agent'",
            [p, oid],
            |row| row.get::<_, i64>(0),
        )
        .optional()?
    else {
        return Ok(());
    };
    ensure!(setting(tx, "project") == p, "Progetto non disponibile");
    ensure!(
        a["kind"] == "agent" && a["rev"].as_i64() == Some(rev),
        "Elemento assente o aggiornato. Riapri e riprova."
    );
    ensure!(a["consent"] == true, "Conferma l’eliminazione dell’agente");

    // Only the current assignment identifies the active agent. A routine's
    // frozen plan also contains snapshots of the other steps.
    ensure!(
        !tx.has_row(
            "SELECT 1 FROM jobs WHERE project=?1 AND kind IN ('agent','routine')
               AND status IN ('queued','starting','running','writing','paused')
               AND json_extract(spec,'$.agent')=?2",
            [p, oid],
        )?,
        "Termina i lavori attivi dell’agente prima di eliminarlo."
    );
    ensure!(
        !tx.has_row(
            "SELECT 1 FROM objects o, json_each(o.data,'$.steps') s
             WHERE o.project=?1 AND o.kind='routineTemplate'
               AND json_extract(s.value,'$.agent')=?2",
            [p, oid],
        )?,
        "Sostituisci l’agente nelle automazioni salvate prima di eliminarlo."
    );

    // A recorded team assignment is immutable. Retries reuse its saved
    // settings. Only steps without a job still need to resolve the profile.
    ensure!(
        !tx.has_row(
            "SELECT 1 FROM objects o, json_each(o.data,'$.steps') s
             WHERE o.project=?1 AND o.kind='delegation'
               AND json_extract(s.value,'$.agent')=?2
               AND NOT EXISTS (
                 SELECT 1 FROM jobs j
                 WHERE j.project=o.project AND j.parent=o.id AND j.kind='agent'
                   AND json_extract(j.spec,'$.step')=json_extract(s.value,'$.id')
               )",
            [p, oid],
        )?,
        "Sostituisci l’agente negli incarichi della squadra ancora da assegnare."
    );
    Ok(())
}
