//! Request limits belong to this particular connection. A local GGUF has
//! its own persistent context and output budget, including during a call.
use super::*;
use crate::store::{MAX_CONTEXT, options, validate_options};
use rusqlite::{Connection, Transaction};

const CHANGED: &str = "La connessione è cambiata";

pub(crate) fn chat_options(db: &Connection, p: &str, link: &Value) -> Value {
    let mut cfg = options(db, p);
    if link["active"] != true || link["pending"] == true {
        return cfg;
    }
    let saved = &link["requestLimits"];
    let context = saved["context"]
        .as_u64()
        .or_else(|| cfg["context"].as_u64());
    let limit = saved["limit"].as_u64().or_else(|| cfg["limit"].as_u64());
    if let (Some(ctx), Some(out)) = (context, limit) {
        // A newly attached service inherits at most its resident window.
        // An explicit choice, validated below, is never silently truncated.
        let cap = link["residentContext"]
            .as_u64()
            .unwrap_or(MAX_CONTEXT)
            .min(MAX_CONTEXT);
        let ctx = ctx.min(cap);
        cfg["context"] = json!(ctx);
        cfg["limit"] = json!(out.min(ctx.saturating_sub(128)));
    }
    cfg
}

impl Service {
    pub(crate) fn save_service_options(
        &self,
        tx: Transaction<'_>,
        p: &str,
        a: &Value,
    ) -> Result<Value> {
        ensure!(
            a.as_object()
                .is_some_and(|o| o.len() == 4 + usize::from(o.contains_key("reasoning"))
                    && o.contains_key("value"))
                && p == id(a, "project")?
                && setting(&tx, "project") == p
                && setting(&tx, &format!("chat:{p}")) == id(a, "chat")?,
            CHANGED
        );
        ensure_chat(&tx, p, string(a, "chat"))?;
        let expected = id(a, "connection")?;
        let mut next = a["value"].clone();
        validate_options(&next)?;
        let ctx = next["context"].as_u64().context(CHANGED)?;
        let limit = next["limit"].as_u64().context(CHANGED)?;
        let local = options(&tx, p);
        ensure!(next["model"] == local["model"], CHANGED);

        // Only project-wide settings are written to the project. Local jobs,
        // automations, backups and later sessions keep the local model limits.
        next["context"] = local["context"].clone();
        next["limit"] = local["limit"].clone();
        validate_options(&next)?;
        let mut slots = self.connections.lock().unwrap();
        let link = slots
            .get_mut(p)
            .filter(|c| c.id == expected && c.active && !c.pending)
            .context(CHANGED)?;
        ensure!(
            link.managed.as_ref().is_none_or(|b| ctx <= b.context),
            "Contesto superiore alla finestra del modello collegato."
        );
        if next != local {
            set(&tx, &format!("options:{p}"), &next)?;
        }
        // A reviewed chat request is bound to the exact effort. A regular
        // limit save can still proceed when the effort has not changed.
        let mut new_effort = None;
        if let Some(level) = a.get("reasoning") {
            let level = level.as_str().context(CHANGED)?;
            let binding = link.managed.as_ref().context(CHANGED)?;
            if binding.reasoning != level {
                checks::require_idle(&tx, p, &link.id)?;
                binding.save_effort(&tx, p, level)?;
                new_effort = Some(level.to_owned());
            }
        }
        tx.commit()?;
        if let (Some(level), Some(binding)) = (new_effort, link.managed.as_mut()) {
            binding.reasoning = level;
        }
        link.request_limits = Some([ctx, limit]);
        Ok(json!({}))
    }
}

#[cfg(test)]
mod tests;
