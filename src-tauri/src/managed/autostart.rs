//! An opt-in grant belongs to one project and one previously loaded plan.
//! Reading status, switching projects, and opening a restored copy cannot use it.
use super::{BUSY, EXPIRED, Plan, STOPPED, Service, current};
use crate::util::*;
use anyhow::{Context, Result, ensure};
use rusqlite::Connection;
use serde_json::Value;
use std::sync::Arc;

fn key(project: &str) -> String {
    format!("managedAuto:{project}")
}
fn safe_id(s: &str) -> bool {
    s.len() == 32 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

pub(super) fn allowed(db: &Connection, p: &str, prefs: &Value) -> bool {
    safe_id(p)
        && Plan::read(prefs).is_ok_and(|plan| plan.save() == *prefs)
        && setting(db, &key(p)) == *prefs
}

fn read(db: &Connection) -> Option<(String, String, Value)> {
    if setting(db, "intro") != true || setting(db, "restored") == true {
        return None;
    }
    let project = setting(db, "project").as_str()?.to_owned();
    if !safe_id(&project) {
        return None;
    }
    let plan = setting(db, "managedBasalt");
    if !allowed(db, &project, &plan) {
        return None;
    }
    let chat = setting(db, &format!("chat:{project}")).as_str()?.to_owned();
    if !safe_id(&chat) || current(db, &project, &chat).is_err() {
        return None;
    }
    Some((project, chat, plan))
}

// Fail closed across interrupted start-up. Re-arm only after successful
// verification and binding. The file, credentials, command line and URL
// are never part of a grant.
pub(super) fn consume(db: &Connection, p: &str, ch: &str, plan: &Plan) -> Result<()> {
    let (project, chat, approved) = read(db).context(EXPIRED)?;
    ensure!(
        project == p && chat == ch && approved == plan.save(),
        EXPIRED
    );
    set(db, &key(p), &Value::Null)
}

pub(super) fn rearm(db: &Connection, p: &str, plan: &Plan) -> Result<()> {
    let prefs = plan.save();
    ensure!(setting(db, "managedBasalt") == prefs, EXPIRED);
    set(db, &key(p), &prefs)
}

impl Service {
    pub(super) fn managed_autostart(&self, p: &str, ch: &str, a: &Value) -> Result<()> {
        let enable = a["enabled"].as_bool().context(EXPIRED)?;
        ensure!(
            a["consent"] == true
                && a.as_object().is_some_and(|v| v
                    .keys()
                    .all(|k| matches!(k.as_str(), "project" | "chat" | "consent" | "enabled"))),
            EXPIRED
        );
        let db = self.conn()?;
        current(&db, p, ch)?;
        let mut slot = self.managed.inner.lock().unwrap();
        ensure!(slot.pending.is_none(), BUSY);
        if !enable {
            return set(&db, &key(p), &Value::Null);
        }
        ensure!(
            !slot.stopping && self.can_run_managed() && setting(&db, "restored") != true,
            STOPPED
        );
        let live = slot.live.as_mut().context(STOPPED)?;
        ensure!(
            live.child.try_wait()?.is_none() && self.is_managed_link(p, &live.model.generation),
            STOPPED
        );
        rearm(&db, p, &live.plan)
    }
    // Called only by native application setup, after successful window placement.
    pub(crate) fn managed_at_open(self: &Arc<Self>) {
        let Some((project, chat, plan)) = self.conn().ok().and_then(|db| read(&db)) else {
            return;
        };
        if !self.managed_installed() || !self.can_run_managed() {
            return;
        }
        let svc = self.clone();
        let _ = std::thread::Builder::new()
            .name("eden-local-start".into())
            .spawn(move || {
                if svc.launch_managed(&project, &chat, &plan, true).is_err() {
                    svc.emit(serde_json::json!({"kind":"refresh"}));
                }
            });
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn only_a_confirmed_plan_in_the_current_project_can_open() -> Result<()> {
        let db = Connection::open_in_memory()?;
        db.execute_batch(
            "CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);
            CREATE TABLE projects(id TEXT PRIMARY KEY,archived INTEGER);
            CREATE TABLE chats(id TEXT PRIMARY KEY,project TEXT);",
        )?;
        let p = new_id();
        let ch = new_id();
        db.execute("INSERT INTO projects VALUES(?,0)", [&p])?;
        db.execute("INSERT INTO chats VALUES(?,?)", [&ch, &p])?;
        let prefs = json!({"id":"b".repeat(64),"parallel":2,"context":8192,"reasoning":"none"});
        let plan = Plan::read(&prefs)?;
        set(&db, "intro", &json!(true))?;
        set(&db, "project", &json!(p))?;
        set(&db, &format!("chat:{p}"), &json!(ch))?;
        set(&db, "managedBasalt", &prefs)?;
        assert!(read(&db).is_none());
        rearm(&db, &p, &plan)?;
        assert!(read(&db).is_some());
        assert!(!allowed(&db, &new_id(), &prefs));
        assert!(consume(&db, &p, &new_id(), &plan).is_err());
        let mut forged = prefs.clone();
        forged["parallel"] = json!(3);
        assert!(consume(&db, &p, &ch, &Plan::read(&forged)?).is_err());
        set(&db, "managedBasalt", &forged)?;
        assert!(read(&db).is_none());
        set(&db, "managedBasalt", &prefs)?;
        set(&db, "restored", &json!(true))?;
        assert!(read(&db).is_none());
        set(&db, "restored", &json!(false))?;
        consume(&db, &p, &ch, &plan)?;
        assert!(consume(&db, &p, &ch, &plan).is_err());
        assert!(read(&db).is_none());
        rearm(&db, &p, &plan)?;
        db.execute("UPDATE projects SET archived=1", [])?;
        assert!(read(&db).is_none());
        Ok(())
    }
}
