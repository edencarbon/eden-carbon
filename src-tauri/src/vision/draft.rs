//! An analysis can grant exactly one append to the reviewed local draft.
//! No pixels, result text, model credential or prompt survives in a receipt.
use super::*;
use crate::{
    desktop::{self, BLOCKED, CHANGED},
    managed::LocalModel,
    util::DbQuery,
};
use std::sync::Mutex;

#[cfg(test)]
mod tests;
mod text;
pub(super) use text::preview;

const LIMIT: usize = 16_000;

struct Receipt {
    project: String,
    chat: String,
    locale: String,
    token: String,
    digest: String,
    deadline: Instant,
    ends_ms: i64,
}

impl Receipt {
    fn matches(&self, p: &str, ch: &str, token: &str) -> bool {
        self.project == p && self.chat == ch && self.token == token
    }

    fn live(&self) -> bool {
        Instant::now() < self.deadline && now() < self.ends_ms
    }
}

#[derive(Default)]
pub(super) struct Review(Mutex<Option<Receipt>>);

impl Review {
    pub(super) fn clear(&self) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).take();
    }

    pub(super) fn select_chat(&self, p: &str, ch: &str) {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take_if(|r| r.project == p && r.chat != ch);
    }

    pub(super) fn revoke(&self, p: &str, ch: &str, token: &str) {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take_if(|r| r.matches(p, ch, token));
    }

    pub(super) fn issue(&self, p: &str, ch: &str, locale: &str, text: &str) -> Result<String> {
        ensure!(
            text.len() <= LIMIT && !text.trim().is_empty() && plain(text),
            BAD_RESULT
        );
        let token = new_id();
        *self.0.lock().map_err(|_| anyhow::anyhow!(FAILED))? = Some(Receipt {
            project: p.into(),
            chat: ch.into(),
            locale: locale.into(),
            token: token.clone(),
            digest: hash(text.as_bytes()),
            deadline: Instant::now() + LIFETIME,
            ends_ms: now() + LIFETIME.as_millis() as i64,
        });
        Ok(token)
    }

    fn append(
        &self,
        db: &mut Connection,
        p: &str,
        ch: &str,
        a: &Value,
        local: impl Fn() -> bool,
        blocked: impl Fn() -> bool,
    ) -> Result<()> {
        let token = key(a, "session")?;
        // As with image approval, the first matching attempt spends the
        // capability even when the caller edits the reviewed bytes.
        let tx = db.transaction()?;
        let mut slot = self.0.lock().map_err(|_| anyhow::anyhow!(FAILED))?;
        let r = slot.take_if(|r| r.matches(p, ch, token)).context(DENIED)?;
        fields(a, &["session", "confirm", "text", "locale", "expected"])?;
        let text = string(a, "text");
        ensure!(
            r.live()
                && a["confirm"] == true
                && a["locale"] == r.locale
                && a["project"] == p
                && a["chat"] == ch
                && !text.is_empty()
                && text.len() <= LIMIT
                && hash(text.as_bytes()) == r.digest,
            DENIED
        );
        scope(&tx, p, ch, Some(&r.locale))?;
        ensure!(!blocked() && local(), BLOCKED);
        let expected = &a["expected"];
        check_destination(expected)?;
        ensure!(
            !tx.has_row(
                "SELECT 1 FROM jobs WHERE project=? AND chat=?
                 AND status IN ('queued','starting','running','paused','approval','writing')",
                [p, ch],
            )?,
            BUSY
        );
        let snippet = Zeroizing::new(text::quote(&r.locale, text));
        desktop::append(&tx, p, ch, expected, &snippet)?;
        // The DB lock excludes chat selection and activation of any new
        // external connection. Also check for a managed runtime shutting down.
        ensure!(local(), BLOCKED);
        ensure!(r.live() && !blocked(), DENIED);
        tx.commit()?;
        drop(slot);
        Ok(())
    }
}

fn check_destination(expected: &Value) -> Result<()> {
    let map = expected.as_object().context(CHANGED)?;
    let draft = expected["draft"].as_str().context(CHANGED)?;
    let refs = expected["refs"].as_array().context(CHANGED)?;
    ensure!(
        map.len() == 3
            && expected["title"].is_string()
            && draft.len() <= 256_000
            && !desktop::clean(draft).starts_with('/'),
        CHANGED
    );
    ensure!(
        refs.iter()
            .all(|item| matches!(string(item, "type"), "note" | "file" | "chat")),
        BLOCKED
    );
    Ok(())
}

fn local_destination(link: &Value, live: impl FnOnce() -> Option<LocalModel>) -> bool {
    link.is_null()
        || (link["active"] == true
            && link["pending"] == false
            && link["cloud"] == false
            && link["managed"] == true
            && link["engine"] == "Basalt"
            && key(link, "id").is_ok()
            && live().is_some_and(|model| {
                !model.id.is_empty()
                    && !model.generation.is_empty()
                    && !model.token.is_empty()
                    && model.pid != 0
                    && model.port != 0
                    && link["port"] == model.port
                    && link["model"] == model.id
            }))
}

impl Service {
    pub(super) fn save_vision_draft(&self, p: &str, ch: &str, a: &Value) -> Result<Value> {
        let mut db = self.conn()?;
        self.vision.draft.append(
            &mut db,
            p,
            ch,
            a,
            || {
                local_destination(&self.connection_info(p), || {
                    // Checks the local child and the native generation binding for p.
                    self.managed_team_info(p).ok().map(|(model, ..)| model)
                })
            },
            || self.vision_blocked(),
        )?;
        Ok(Value::Null)
    }
}
