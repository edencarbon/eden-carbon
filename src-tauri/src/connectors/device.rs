//! Apply a GGUF device preference without silently revoking the project's service.
//! The inventory is ephemeral. Selecting a device never starts another probe.
use super::{ConnectionInfo, checks};
use crate::{Service, benchmark, devices::is_local_backend, store, util::*};
use anyhow::{Context, Result, ensure};
use rusqlite::{Connection, params};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, atomic::Ordering::SeqCst};
use std::time::{Duration, Instant};

#[cfg(test)]
mod tests;

const STALE: &str = "La configurazione è cambiata. Rileva di nuovo i dispositivi.";
const SESSION: &str = "La connessione è cambiata";
const MODEL: &str = "Scegli un GGUF prima di scollegare il servizio.";
const TTL: Duration = Duration::from_secs(600);

#[derive(Default)]
pub(crate) struct Choices(Mutex<Option<Inventory>>);

struct Inventory {
    ticket: String,
    expires: Instant,
    project: String,
    model: String,
    context: u64,
    previous: String,
    energy: String,
    key: String,
    evidence: String,
    devices: Vec<String>,
    automatic: Option<String>,
}

fn backend(cfg: &Value) -> &str {
    match string(cfg, "backend") {
        "" => "auto",
        device => device,
    }
}

// The cache records the per-device samples as well as a proposed winner.
// Confirm an unambiguous lead from the comparable, still available devices.
// Explicit manual choices do not depend on having a successful benchmark.
pub(crate) fn verified_advice(
    cfg: &Value,
    saved: &Value,
    adapters: &Value,
    threads: usize,
    devices: Option<&[String]>,
) -> Option<String> {
    if saved.is_null() {
        return Some("CPU".into());
    }
    let winner = saved["best"].as_str()?;
    let rows = saved["rows"].as_array()?;
    if saved["model"] != cfg["model"]
        || saved["context"] != cfg["context"]
        || saved["threads"].as_u64()? != threads as u64
        || threads == 0
        || saved["engine"] != "llama.cpp b13665"
        || saved["prompt"] != benchmark::PROMPT
        || &saved["hardware"]["adapters"] != adapters
        || !adapters.is_array()
        || saved["fitMiB"] != 1024
        || saved["seed"] != 42
        || saved["samples"] != 3
        || saved["maxTokens"] != 64
        || saved["at"].as_u64()? == 0
        || !(2..=12).contains(&rows.len())
    {
        return None;
    }
    let mut ids = HashSet::new();
    let mut input = None;
    for row in rows {
        let id = row["id"].as_str()?;
        if !ids.insert(id) || id.is_empty() || id == "auto" || !is_local_backend(id) {
            return None;
        }
        if row["error"].is_string() {
            continue;
        }
        let count = row["input"].as_u64()?;
        if !row["error"].is_null()
            || devices.is_some_and(|ids| !ids.iter().any(|d| d == id))
            || count == 0
            || count.checked_add(64)? > cfg["context"].as_u64()?
            || input.replace(count).is_some_and(|first| first != count)
        {
            return None;
        }
        let runs = row["runs"].as_array()?;
        if runs.len()!=3 || runs.iter().any(|run|
            run["backend"]!=id || run["model"]!=saved["model"] || run["context"]!=saved["context"]
            || run["engine"]!=saved["engine"] || run["prompt"]!=count || run["total"]!=count+64
            || run["external"]==true || run["cloud"]==true || run["skipped"]!=0
            || !matches!((run["ttft"].as_u64(),run["duration"].as_u64()),(Some(t),Some(d)) if d>0 && t<=d)
            || !run["tps"].as_f64().is_some_and(|rate|rate.is_finite() && rate>0.)
        ) {return None}
        let calculated = benchmark::summarize(runs).ok()?;
        if ["input", "output", "elapsed", "ttft", "tps"]
            .iter()
            .any(|&field| row[field] != calculated[field])
        {
            return None;
        }
    }
    (benchmark::fastest(rows)? == winner).then(|| winner.to_owned())
}

impl Inventory {
    fn issue(
        project: &str,
        cfg: &Value,
        energy: &str,
        key: String,
        data: &Value,
        threads: usize,
    ) -> Result<Self> {
        let mut devices = Vec::new();
        for row in data["items"].as_array().context(STALE)? {
            let code = string(row, "id");
            ensure!(
                !code.is_empty()
                    && code != "auto"
                    && is_local_backend(code)
                    && !devices.iter().any(|id: &String| id == code),
                STALE
            );
            devices.push(code.to_owned());
        }
        ensure!(devices.iter().any(|d| d == "CPU"), STALE);
        Ok(Self {
            ticket: new_id(),
            expires: Instant::now() + TTL,
            project: project.to_owned(),
            model: string(cfg, "model").to_owned(),
            context: cfg["context"].as_u64().context(STALE)?,
            previous: backend(cfg).to_owned(),
            energy: energy.to_owned(),
            key,
            evidence: hash(data["advice"].to_string().as_bytes()),
            automatic: verified_advice(
                cfg,
                &data["advice"],
                &data["adapters"],
                threads,
                Some(&devices),
            ),
            devices,
        })
    }

    fn describe(&self) -> Value {
        json!({"ticket":self.ticket,"model":self.model,"context":self.context,
            "previous":self.previous,"automatic":self.automatic})
    }

    fn matches(&self, cfg: &Value) -> bool {
        string(cfg, "model") == self.model
            && cfg["context"] == self.context
            && backend(cfg) == self.previous
    }
}

// Called with the DB, then connections, then inventory locked. An active or
// pending request is never cancelled as a side effect of a device selection.
fn commit_choice(
    db: &mut Connection,
    slots: &mut HashMap<String, ConnectionInfo>,
    gate: &mut Option<Inventory>,
    a: &Value,
    key: &str,
) -> Result<Value> {
    let project = id(a, "project")?;
    let ticket = id(a, "ticket")?;
    let device = required(a, "backend", 12)?;
    let offer = gate.as_ref().context(STALE)?;
    ensure!(
        a["consent"] == true
            && offer.project == project
            && offer.ticket == ticket
            && Instant::now() < offer.expires
            && offer.key == key,
        STALE
    );
    ensure!(
        if device == "auto" {
            offer.automatic.is_some()
        } else {
            offer.devices.iter().any(|d| d == device)
        },
        STALE
    );
    let tx = db.transaction()?;
    ensure_project(&tx, project)?;
    ensure!(
        setting(&tx, "project") == project
            && setting(&tx, &format!("chat:{project}")) == id(a, "chat")?,
        STALE
    );
    let mut cfg = store::options(&tx, project);
    ensure!(
        offer.matches(&cfg)
            && string(&setting(&tx, "profile"), "energy") == offer.energy
            && hash(setting(&tx, key).to_string().as_bytes()) == offer.evidence,
        STALE
    );
    if let Some(service) = slots.get(project) {
        ensure!(
            a["disconnect"] == true
                && a["connection"] == service.id
                && !service.pending
                && service.tested > 0
                && a["active"] == service.active,
            SESSION
        );
        ensure!(!offer.model.is_empty(), MODEL);
        checks::require_idle(&tx, project, &service.id)?;
    } else {
        ensure!(
            a["disconnect"] == false
                && a.get("connection") == Some(&Value::Null)
                && a["active"] == false,
            SESSION
        );
    }
    cfg["backend"] = json!(device);
    store::validate_options(&cfg)?;
    if !offer.model.is_empty() {
        ensure!(
            tx.has_row(
                "SELECT 1 FROM models WHERE id=? AND context>=?",
                params![&offer.model, offer.context as i64]
            )?,
            "Modello mancante o contesto superiore al limite dichiarato"
        );
    }
    set(&tx, &format!("options:{project}"), &cfg)?;
    tx.commit()?;
    // No fallible work follows commit. The old session remains intact on
    // every validation, write, busy or commit failure above.
    slots.remove(project);
    *gate = None;
    Ok(Value::Null)
}

impl Service {
    pub(crate) fn prepare_device_choice(
        &self,
        project: &str,
        cfg: &Value,
        data: &mut Value,
    ) -> Result<()> {
        // benchmark_key and threads take their own DB lock. Never call them
        // inside a transaction or while holding the connection/inventory locks.
        let key = self.benchmark_key(cfg);
        let threads = self.threads();
        let db = self.conn()?;
        let profile = setting(&db, "profile");
        let offer = Inventory::issue(project, cfg, string(&profile, "energy"), key, data, threads)?;
        ensure!(
            setting(&db, "project") == project
                && offer.matches(&store::options(&db, project))
                && setting(&db, &offer.key) == data["advice"],
            STALE
        );
        data["selection"] = offer.describe();
        *self
            .runtime
            .choices
            .0
            .lock()
            .map_err(|_| anyhow::anyhow!(STALE))? = Some(offer);
        Ok(())
    }

    pub(crate) fn select_device(&self, a: &Value) -> Result<Value> {
        let project = id(a, "project")?;
        let ticket = id(a, "ticket")?;
        let cfg = {
            let gate = self
                .runtime
                .choices
                .0
                .lock()
                .map_err(|_| anyhow::anyhow!(STALE))?;
            let offer = gate.as_ref().context(STALE)?;
            ensure!(
                a["consent"] == true && offer.project == project && offer.ticket == ticket,
                STALE
            );
            json!({"model":offer.model,"context":offer.context})
        };
        let key = self.benchmark_key(&cfg);
        let mut db = self.conn()?;
        let mut slots = self
            .connections
            .lock()
            .map_err(|_| anyhow::anyhow!(SESSION))?;
        let mut gate = self
            .runtime
            .choices
            .0
            .lock()
            .map_err(|_| anyhow::anyhow!(STALE))?;
        ensure!(
            !self.emergency.load(SeqCst) && !self.paused.load(SeqCst) && !self.closing.load(SeqCst),
            STALE
        );
        commit_choice(&mut db, &mut slots, &mut gate, a, &key)
    }
}
