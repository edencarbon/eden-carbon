//! EDEN Remote is opt-in and ephemeral. The HTTP workers own no Service,
//! database connection, model settings, IPC router or filesystem authority.
//! Only the local approval handlers can put a proposal into the normal queue.
use crate::{
    Service,
    util::{ensure_project, id, new_id, now, setting, string},
};
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    net::{Ipv4Addr, SocketAddrV4},
    sync::{
        Arc, Mutex, Weak,
        atomic::{AtomicBool, Ordering::SeqCst},
    },
    time::{Duration, Instant},
};

mod approvals;
mod host;
mod http;
mod sessions;
#[cfg(test)]
mod tests;
mod transport;

use sessions::{Host, Kind, Log, Scope};

const BAD: &str = "Controlla i parametri di EDEN Remote";
const BLOCKED: &str = "Sblocca Windows e verifica progetto, pausa e modalità offline";
const OFF: &str = "Questa sessione di EDEN Remote non è più attiva";
const EXPIRED: &str = "Richiesta scaduta o già gestita";
const CONSENT: &str = "Controlla e conferma i dati sul PC";
const BUSY: &str = "EDEN Remote è già attivo o in fase di avvio";
const START: &str = "Avvio di EDEN Remote non riuscito. Verifica indirizzo, porta e certificato";
const CERT: &str = "Scegli un certificato PFX o P12 locale valido e verifica la password";
const ADDRESS: &str = "Scegli 127.0.0.1 o un indirizzo IPv4 privato di questo PC";
const SCOPES: &str = "Seleziona almeno un permesso richiesto dal dispositivo";
const JOB: &str = "Scegli un lavoro locale idoneo e verifica il suo stato";
const MODEL: &str = "Scegli un modello locale installato con almeno 4096 token di contesto";
const REPLY: &str = "La risposta è cambiata. Controllala sul PC prima di condividerla";

#[derive(Default)]
pub(crate) struct Workspace {
    state: Arc<Mutex<State>>,
}

#[derive(Default)]
struct State {
    // Stops and project switches also invalidate an open certificate picker.
    opening: Option<(String, String)>,
    host: Option<Host>,
    log: Log,
}

impl State {
    fn stop(&mut self, project: Option<&str>, event: &'static str) {
        let matches = |p: &str| project.is_none_or(|v| v == p);
        if self.opening.as_ref().is_some_and(|(p, _)| matches(p)) {
            self.opening = None;
        }
        if self.host.as_ref().is_some_and(|h| matches(&h.project))
            && let Some(h) = self.host.take()
        {
            h.gate.close();
            self.log.add(&h.project, *h.addr.ip(), event);
        }
    }

    fn stop_run(&mut self, run: &str, event: &'static str) {
        if self.host.as_ref().is_some_and(|h| h.run == run) {
            self.stop(None, event);
        }
    }

    fn expire(&mut self) {
        if self.host.as_ref().is_some_and(|h| h.expires.over()) {
            self.stop(None, "expire");
        } else if let Some(h) = &mut self.host {
            h.expire(&mut self.log);
        }
    }

    fn selected(&mut self, project: &str) -> Result<(&mut Host, &mut Log)> {
        self.expire();
        let host = self
            .host
            .as_mut()
            .filter(|h| h.project == project)
            .context(OFF)?;
        Ok((host, &mut self.log))
    }

    fn snapshot(&mut self, project: &str, signal: bool) -> Value {
        self.expire();
        let live = self.host.as_ref().filter(|h| h.project == project);
        if signal {
            return json!({
                "running": live.is_some(),
                "expires": live.map(|h| h.expires.at),
                "pending": live.map_or(0, Host::pending)
            });
        }
        let mut data = live.map(Host::snapshot).unwrap_or_else(|| {
            json!({"running":false, "origin":null, "expires":null, "pairing":null,
                   "sessions":[], "proposals":[]})
        });
        data["audit"] = self.log.view(project);
        data
    }
}

impl Workspace {
    pub(crate) fn revoke_all(&self) {
        self.state.lock().unwrap().stop(None, "stop");
    }

    pub(crate) fn revoke_project(&self, project: &str) {
        self.state.lock().unwrap().stop(Some(project), "stop");
    }
}

impl Drop for Workspace {
    fn drop(&mut self) {
        if let Ok(mut state) = self.state.lock() {
            state.stop(None, "stop");
        }
    }
}

fn keys(method: &str, a: &Value) -> Result<()> {
    let allowed: &[&str] = match method {
        "remote.start" => &["ip", "port", "password", "consent", "keyNotice"],
        "remote.stop" | "remote.status" | "remote.signal" | "remote.cancelInvite" => &[],
        "remote.invite" => &["consent"],
        "remote.pair" => &["session", "allow", "scopes", "reviewed"],
        "remote.revoke" => &["session"],
        "remote.decide" => &[
            "request", "kind", "text", "allow", "reviewed", "model", "target",
        ],
        "remote.reply" => &["request", "reply", "allow", "reviewed"],
        _ => bail!(BAD),
    };
    let fields = a.as_object().context(BAD)?;
    ensure!(
        fields
            .keys()
            .all(|k| { matches!(k.as_str(), "project" | "chat") || allowed.contains(&k.as_str()) }),
        BAD
    );
    if matches!(method, "remote.start" | "remote.invite") {
        ensure!(a["consent"] == true, CONSENT);
    }
    if method == "remote.start" {
        ensure!(a["keyNotice"] == true, CONSENT);
    }
    if matches!(method, "remote.pair" | "remote.decide" | "remote.reply") {
        ensure!(a["allow"].is_boolean() && a["reviewed"] == true, CONSENT);
    }
    Ok(())
}

fn current(db: &rusqlite::Connection, project: &str) -> Result<()> {
    ensure_project(db, project).context(BLOCKED)?;
    ensure!(
        setting(db, "project") == project && setting(db, "profile")["offline"] != true,
        BLOCKED
    );
    Ok(())
}

impl Service {
    fn remote_enabled(&self) -> bool {
        !self.closing.load(SeqCst)
            && !self.emergency.load(SeqCst)
            && !self.paused.load(SeqCst)
            && !self.offline.load(SeqCst)
    }

    pub(crate) fn remote_action(self: &Arc<Self>, method: &str, a: &Value) -> Result<Value> {
        keys(method, a)?;
        let project = id(a, "project")?;
        if method == "remote.stop" {
            self.remote.revoke_project(project);
            return Ok(Value::Null);
        }
        if matches!(method, "remote.status" | "remote.signal") {
            let db = self.conn()?;
            ensure!(setting(&db, "project") == project, OFF);
            let mut state = self.remote.state.lock().unwrap();
            if !self.remote_enabled() {
                state.stop(None, "stop");
            }
            return Ok(state.snapshot(project, method == "remote.signal"));
        }
        if !self.remote_enabled() || !host::unlocked() {
            self.remote.revoke_all();
            bail!(BLOCKED);
        }
        if method == "remote.start" {
            return self.remote_start(project, a);
        }
        if method == "remote.decide" {
            return self.remote_decide(project, a);
        }
        // The global lock order is database, then Remote state. Never acquire
        // a database lock from inside a Remote worker or state callback.
        let db = self.conn()?;
        current(&db, project)?;
        let mut state = self.remote.state.lock().unwrap();
        ensure!(self.remote_enabled(), BLOCKED);
        let (h, log) = state.selected(project)?;
        match method {
            "remote.invite" => return h.invite(log),
            "remote.cancelInvite" => h.clear_invite(log),
            "remote.pair" => {
                let scopes =
                    Vec::<Scope>::deserialize(&a["scopes"]).map_err(|_| anyhow::anyhow!(SCOPES))?;
                h.approve_device(id(a, "session")?, a["allow"] == true, scopes, log)?;
            }
            "remote.revoke" => h.revoke(id(a, "session")?, log),
            "remote.reply" => h.release(
                id(a, "request")?,
                required_text(a, "reply")?,
                a["allow"] == true,
                log,
            )?,
            _ => bail!(BAD),
        }
        Ok(Value::Null)
    }
}

fn required_text<'a>(a: &'a Value, key: &str) -> Result<&'a str> {
    a.get(key).and_then(Value::as_str).context(BAD)
}
