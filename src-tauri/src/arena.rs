//! Side-by-side responses. Each entry is an independent job in the serial
//! inference queue. Room metadata carries no credentials and never triggers a run.
use crate::{Service, connectors, gguf, jobs, store, util::*};
use anyhow::{Context, Result, bail, ensure};
use rusqlite::{Connection, params};
use serde_json::{Value, json};
use std::sync::atomic::Ordering::SeqCst;

fn load(db: &Connection, p: &str, room: &str) -> Result<Value> {
    let mut item=rows(db,"SELECT id,name,rev,modified,data data_json FROM objects WHERE project=? AND id=? AND kind='arena'",[p,room])?.pop().context("Confronto non trovato")?;
    item["jobs"] = json!(rows(
        db,
        "SELECT id,kind,title,status,priority,created,modified,spec spec_json,result result_json,attempt,parent FROM jobs WHERE project=? AND parent=? AND kind='arena' ORDER BY rowid",
        [p, room]
    )?);
    Ok(item)
}
fn terminal(job: &Value) -> bool {
    matches!(
        string(job, "status"),
        "done" | "error" | "cancelled" | "interrupted"
    )
}

// llama.cpp reserves UINT32_MAX (-1) for random sampling. An omitted seed
// keeps the previous Arena default, while an explicit invalid value is an error.
fn gguf_seed(entry: &Value) -> Result<u64> {
    let Some(seed) = entry.get("seed") else {
        return Ok(42);
    };
    seed.as_u64()
        .filter(|&n| n < u64::from(u32::MAX))
        .context("Inserisci un seed intero da 0 a 4294967294.")
}

// Match ConnectionInfo::request. A manual Basalt connection sends "none"
// explicitly. Only a managed binding can select another effort.
pub(crate) fn basalt_effort(info: &Value) -> Result<Option<&str>> {
    if info["engine"] != "Basalt" || info["cloud"] != false {
        return Ok(None);
    }
    if info["managed"] != true {
        return Ok(Some("none"));
    }
    let effort = string(info, "reasoning");
    ensure!(
        matches!(effort, "none" | "high")
            || (info["hybrid"] == true && effort == "max")
            || (info["hybrid"] != true && effort == "medium"),
        "Livello di ragionamento non valido"
    );
    Ok(Some(effort))
}

impl Service {
    fn prepare_arena(&self, db: &Connection, p: &str, request: &Value) -> Result<Value> {
        let prompt = required(request, "prompt", 128000)?;
        let refs = self.references(db, p, &request["refs"])?;
        let text = connectors::reference_prompt(prompt, &refs);
        let attachments = refs
            .iter()
            .map(|r| json!({"id":r["id"],"type":r["type"],"name":r["name"]}))
            .collect::<Vec<_>>();
        let entries = request["entries"]
            .as_array()
            .context("Scegli i modelli da confrontare")?;
        ensure!(
            (2..=12).contains(&entries.len()),
            "Scegli da 2 a 12 risposte per confronto"
        );
        let project = store::options(db, p);
        let limit = request["limit"]
            .as_u64()
            .context("Manca il limite di risposta")?;
        let budget =
            project["budget"].as_u64().context("Budget mancante")? / (entries.len() as u64);
        ensure!(budget > limit, "Budget insufficiente per tutte le risposte");
        let info = self.connection_info(p);
        let mut plans = Vec::new();
        let mut requests = 0;
        for entry in entries {
            let model = required(entry, "model", 180)?;
            let temperature = entry["temperature"]
                .as_f64()
                .context("Temperatura mancante")?;
            let mut cfg = json!({"temperature":temperature,"limit":limit,"budget":budget,
                "context":project["context"],"backend":"auto","model":model,"seed":null});
            let mut plan = match string(entry, "source") {
                "gguf" => {
                    cfg["backend"] = json!(required(entry, "backend", 24)?);
                    cfg["seed"] = json!(gguf_seed(entry)?);
                    store::validate_options(&cfg)?;
                    let (name, ctx, bytes): (String, i64, i64) = db
                        .query_row(
                            "SELECT name,context,bytes FROM models WHERE id=?",
                            [model],
                            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                        )
                        .context("Modello non installato")?;
                    ensure!(
                        ctx >= cfg["context"].as_i64().unwrap_or(i64::MAX),
                        "Riduci il contesto per questo modello"
                    );
                    // This caller already holds the database connection.
                    let target = self.registered_model_in(db, model)?;
                    let meta = gguf::inspect(target.path())?;
                    ensure!(meta.bytes == bytes as u64, "Verifica integrità del modello");
                    json!({"source":"gguf","name":name,"quant":meta.quant,"bytes":bytes})
                }
                "service" => {
                    ensure!(
                        entry["seed"].is_null(),
                        "Il seed è disponibile solo per i modelli GGUF."
                    );
                    ensure!(
                        !self.offline.load(SeqCst)
                            && info["active"] == true
                            && entry["connection"] == info["id"],
                        "Attiva il servizio e controlla la destinazione"
                    );
                    ensure!(
                        info["model"] == model
                            || (info["cloud"] == true
                                && info["models"]
                                    .as_array()
                                    .is_some_and(|v| v.iter().any(|m| m == model))),
                        "Scegli un modello restituito dal servizio"
                    );
                    store::validate_options(&cfg)?;
                    // Each entry has its own share of the room budget. Run the
                    // same provider-specific preflight at preview and submit,
                    // before any entry is enqueued, including local entries.
                    let reserve = connectors::reserve(string(&info, "engine"), &text, &cfg, 0)?;
                    if let Some(effort) = basalt_effort(&info)? {
                        ensure!(
                            info["managed"] != true
                                || reserve <= info["residentContext"].as_u64().unwrap_or(0),
                            "Il confronto supera il contesto attivo di Basalt. Riduci il testo, gli allegati o i token per risposta."
                        );
                        // Include the effective value in the reviewed plan and
                        // the persisted settings, independently of later edits.
                        cfg["reasoning"] = json!(effort);
                    }
                    requests += 1;
                    if info["cloud"] == true {
                        cfg["temperature"] = Value::Null;
                    }
                    json!({"source":"service","name":model,"connection":info["id"],"cloud":info["cloud"],"engine":info["engine"],"host":info["host"],"port":info["port"]})
                }
                _ => bail!("Origine non riconosciuta"),
            };
            plan["settings"] = cfg;
            plans.push(plan);
        }
        let blind = request["blind"] == true;
        let digest = hash(
            json!([p, &text, &plans, &attachments, blind])
                .to_string()
                .as_bytes(),
        );
        Ok(
            json!({"prompt":prompt,"text":text,"refs":attachments,"entries":plans,"blind":blind,"digest":digest,"requests":requests,"budget":budget,"limit":limit,"context":project["context"]}),
        )
    }
    pub fn arena(&self, method: &str, a: &Value) -> Result<Value> {
        let p = id(a, "project")?;
        let mut db = self.conn()?;
        ensure_project(&db, p)?;
        if method == "arena.preview" {
            return self.prepare_arena(&db, p, a);
        }
        if method == "arena.start" {
            let tx = db.transaction()?;
            ensure!(
                !self.emergency.load(SeqCst) && !self.paused.load(SeqCst),
                "Riprendi la coda prima di iniziare"
            );
            let plan = self.prepare_arena(&tx, p, a)?;
            ensure!(
                a["consent"] == true && a["digest"] == plan["digest"],
                "Controlla una nuova anteprima del confronto"
            );
            let room = new_id();
            let prompt = string(&plan, "prompt");
            let mut entries = plan["entries"]
                .as_array()
                .context("Richiesta mancante")?
                .clone();
            let blind = plan["blind"] == true;
            if blind {
                entries.sort_by_cached_key(|_| new_id());
            }
            let mut ids = Vec::new();
            for (i, entry) in entries.into_iter().enumerate() {
                let slot = char::from(b'A' + i as u8).to_string();
                let mut spec = json!({"arena":room,"slot":slot,"name":entry["name"],"quant":entry["quant"],"source":entry["source"],
                 "settings":entry["settings"],"refs":plan["refs"],"prompt":prompt,
                 "digest":connectors::digest(string(&plan,"text"),&entry["settings"])});
                if entry["source"] == "service" {
                    spec["connection"] = entry["connection"].clone();
                    spec["engine"] = entry["engine"].clone();
                    spec["serviceModel"] = entry["name"].clone();
                    spec["cloud"] = entry["cloud"].clone();
                    spec["consented"] = json!(now());
                }
                let job = jobs::queue(
                    &tx,
                    p,
                    None,
                    "arena",
                    &format!("Model Arena · {slot}"),
                    &spec,
                    "queued",
                    5,
                    Some(&room),
                )?;
                ids.push(job);
            }
            let data = json!({"blind":blind,"revealed":!blind,"ratings":{},"jobs":ids,"created":now(),"limit":plan["limit"],"context":plan["context"]});
            tx.execute(
                "INSERT INTO objects VALUES(?,?,'arena',?,?,1,?)",
                params![
                    room,
                    p,
                    cut(prompt.lines().next().unwrap_or(prompt), 100),
                    data.to_string(),
                    now()
                ],
            )?;
            tx.commit()?;
            drop(db);
            self.wake();
            return Ok(json!({"id":room}));
        }
        let room = id(a, "id")?;
        if method == "arena.get" {
            return load(&db, p, room);
        }
        let tx = db.transaction()?;
        let mut item = load(&tx, p, room)?;
        let entries = item["jobs"].as_array().context("Confronto non trovato")?;
        match method {
            "arena.rate" => {
                let j = id(a, "job")?;
                let rating = a["rating"]
                    .as_u64()
                    .filter(|n| *n <= 5)
                    .context("Valutazione non valida")?;
                ensure!(
                    entries.iter().all(terminal)
                        && entries
                            .iter()
                            .any(|r| r["id"] == j && r["status"] == "done"),
                    "Attendi la conclusione del confronto"
                );
                item["data"]["ratings"][j] = json!(rating);
            }
            "arena.reveal" => {
                ensure!(
                    entries.iter().all(terminal),
                    "Attendi la conclusione del confronto"
                );
                item["data"]["revealed"] = json!(true);
            }
            "arena.cancel" => {
                for j in entries.iter().filter(|j| !terminal(j)) {
                    if j["status"] == "running" {
                        if let Some(active) = self
                            .active
                            .lock()
                            .unwrap()
                            .as_ref()
                            .filter(|r| r.id == j["id"])
                        {
                            active.flag.store(2, SeqCst);
                            if j["spec"]["connection"].is_null() {
                                self.runtime.unload();
                            }
                        }
                    } else {
                        tx.execute("UPDATE jobs SET status='cancelled',modified=? WHERE id=? AND project=? AND parent=? AND status IN ('queued','paused','starting')",params![now(),string(j,"id"),p,room])?;
                    }
                }
            }
            _ => bail!("Comando Arena sconosciuto"),
        }
        tx.execute("UPDATE objects SET data=?,rev=rev+1,modified=? WHERE project=? AND id=? AND kind='arena'",params![item["data"].to_string(),now(),p,room])?;
        tx.commit()?;
        Ok(Value::Null)
    }
}
