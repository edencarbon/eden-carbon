//! Controlled, serial measurement through the same token counter and streaming path as chat.
use crate::{
    Service,
    jobs::{Active, queue},
    runtime::Inference,
    store,
    util::*,
};
use anyhow::{Context, Result, ensure};
use rusqlite::params;
use serde_json::{Value, json};
use std::sync::atomic::Ordering::SeqCst;

pub(crate) const PROMPT: &str = "Elenca i numeri interi positivi in ordine, da 1 a 200, separati da virgole. Inizia da 1 e non aggiungere premesse.";
const RUNS: usize = 3;
const OUTPUT: u64 = 64;
fn median(mut values: Vec<f64>) -> f64 {
    values.sort_by(f64::total_cmp);
    values[values.len() / 2]
}
pub(crate) fn summarize(samples: &[Value]) -> Result<Value> {
    ensure!(samples.len() == RUNS, "Campione incompleto");
    let metric = |key: &str| -> Result<f64> {
        Ok(median(
            samples
                .iter()
                .map(|m| {
                    m[key]
                        .as_f64()
                        .filter(|n| n.is_finite() && *n >= 0.)
                        .context("Una metrica non è disponibile")
                })
                .collect::<Result<Vec<_>>>()?,
        ))
    };
    let rate = metric("tps")?;
    ensure!(
        rate > 0.0
            && samples.iter().all(|m| m["output"] == OUTPUT
                && m["estimated"] == false
                && m["prompt"] == samples[0]["prompt"]),
        "Risultati non confrontabili"
    );
    let ttft = metric("ttft")?;
    let ms = median(
        samples
            .iter()
            .map(|v| v["duration"].as_f64().unwrap_or(f64::MAX))
            .collect(),
    );
    Ok(
        json!({"ttft":ttft,"tps":rate,"prefill":metric("prefill").ok(),"elapsed":ms,"input":samples[0]["prompt"],"output":OUTPUT,"runs":samples}),
    )
}
// An exact tie at the precision recorded by the runtime cannot name a winner.
// Errors are kept for display but cannot be used to break a tie.
pub(crate) fn fastest(rows: &[Value]) -> Option<&str> {
    let mut measurements = rows
        .iter()
        .filter(|row| row["error"].is_null())
        .map(|r| Some((r["elapsed"].as_f64()?, r["id"].as_str()?)))
        .collect::<Option<Vec<_>>>()?;
    measurements.sort_by(|a, b| a.0.total_cmp(&b.0));
    (measurements.len() >= 2 && measurements[0].0 > 0. && measurements[0].0 < measurements[1].0)
        .then(|| measurements[0].1)
}

fn current_scope(db: &rusqlite::Connection, project: &str, a: &Value, cfg: &Value) -> Result<()> {
    const STALE: &str = "La configurazione è cambiata. Rileva di nuovo i dispositivi.";
    ensure_project(db, project)?;
    ensure!(setting(db, "project") == project, STALE);
    if a.get("chat").is_some() {
        ensure!(
            setting(db, &format!("chat:{project}")) == id(a, "chat")?,
            STALE
        );
    }
    if let Some(review) = a.get("review") {
        ensure!(
            review.is_object()
                && ["model", "context", "limit", "budget"]
                    .iter()
                    .all(|&key| review.get(key).is_some_and(|value| value == &cfg[key])),
            STALE
        );
    }
    Ok(())
}

impl Service {
    pub fn start_benchmark(&self, a: &Value) -> Result<Value> {
        ensure!(
            a["consent"] == true && !self.emergency.load(SeqCst),
            "Conferma il test e disattiva lo stop globale"
        );
        let p = id(a, "project")?;
        let cfg = {
            let db = self.conn()?;
            let cfg = store::options(&db, p);
            current_scope(&db, p, a, &cfg)?;
            cfg
        };
        self.check_model(&cfg)?;
        ensure!(
            cfg["limit"].as_u64().unwrap_or_default() >= OUTPUT,
            "Imposta almeno 64 token di risposta"
        );
        let devices = self.devices()?;
        let mut selected = Vec::new();
        for id in a["devices"].as_array().context("Scegli i dispositivi")? {
            ensure!(
                devices["items"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|d| d["id"] == *id)
                    && !selected.contains(id),
                "Dispositivo assente o duplicato"
            );
            selected.push(id.clone());
        }
        ensure!(
            (1..=12).contains(&selected.len()),
            "Scegli da uno a dodici dispositivi"
        );
        let spec =
            json!({"name":"Benchmark","devices":selected,"settings":cfg,"prompt":PROMPT,"refs":[]});
        let mut c = self.conn()?;
        let tx = c.transaction()?;
        // Device discovery happens outside the transaction. Recheck before
        // queuing so a later project or configuration cannot inherit consent.
        let current = store::options(&tx, p);
        current_scope(&tx, p, a, &current)?;
        ensure!(
            current == cfg
                && !self.emergency.load(SeqCst)
                && !self.paused.load(SeqCst)
                && !self.closing.load(SeqCst),
            "La configurazione è cambiata. Rileva di nuovo i dispositivi."
        );
        ensure!(!tx.has_row("SELECT 1 FROM jobs WHERE kind IN ('benchmark','servicebench') AND status IN ('queued','running','starting')",[])?,"Un confronto è già in corso");
        let j = queue(
            &tx,
            p,
            None,
            "benchmark",
            "Confronto motori locali",
            &spec,
            "queued",
            4,
            None,
        )?;
        tx.commit()?;
        drop(c);
        self.wake();
        Ok(json!({"id":j}))
    }
    pub fn run_benchmark(&self, job: &Value, active: &Active) -> Result<Value> {
        let spec = &job["spec"];
        let cfg = &spec["settings"];
        let devices = spec["devices"].as_array().context("Elenco assente")?;
        let mut totals = Vec::new();
        let mut used = 0;
        let threads = self.threads();
        let stopped = || active.flag.load(SeqCst) != 0 || self.emergency.load(SeqCst);
        let progress = |info: &str| -> Result<()> {
            self.conn()?.execute(
                "INSERT INTO events(job,status,at,info) VALUES(?,'running',?,?)",
                params![active.id, now(), info],
            )?;
            self.emit(json!({"kind":"chunk","id":active.id,"project":active.project,"text":format!("{info}\n\n")}));
            Ok(())
        };
        for id in devices {
            ensure!(!stopped(), "Misura interrotta");
            let dev = id.as_str().context("Nome del dispositivo assente")?;
            self.runtime.unload();
            let data = (|| -> Result<Value> {
                let mut samples = vec![];
                let mut memory = Vec::new();
                let mut cold = Value::Null;
                let mut v = cfg.clone();
                v["backend"] = id.clone();
                v["temperature"] = json!(0.0);
                v["seed"] = json!(42);
                v["measurement"] = json!(true);
                let path = self.check_model(&v)?;
                for trial in 0..=RUNS {
                    ensure!(
                        !stopped() && self.threads() == threads,
                        "Misura interrotta o profilo cambiato"
                    );
                    progress(&if trial == 0 {
                        format!("{dev} · riscaldamento")
                    } else {
                        format!("{dev} · prova {trial} di {RUNS}")
                    })?;
                    v["limit"] = json!(if trial == 0 { 8 } else { OUTPUT });
                    let result = self.generate(
                        Inference {
                            settings: &v,
                            messages: vec![json!({"role":"user","content":PROMPT})],
                            flag: &active.flag,
                            previous: used,
                            model_path: path.clone(),
                        },
                        |_, _| Ok(()),
                    )?;
                    memory.push(self.memory_sample());
                    used += result.metrics["total"].as_u64().unwrap_or_default();
                    if trial == 0 {
                        cold = result.metrics;
                    } else {
                        samples.push(result.metrics);
                    }
                }
                let mut row = summarize(&samples)?;
                row["coldMs"] = cold["loadMs"].clone();
                row["memory"] = json!(memory);
                row["firstColdMs"] = cold["duration"].clone();
                row["id"] = id.clone();
                Ok(row)
            })();
            self.runtime.unload();
            ensure!(!stopped(), "Misura interrotta");
            match data {
                Ok(row) => {
                    let elapsed = row["elapsed"].as_f64().unwrap();
                    progress(&format!(
                        "{dev} · {:.1} token/s · {:.0} ms",
                        row["tps"].as_f64().unwrap(),
                        elapsed
                    ))?;
                    totals.push(row)
                }
                Err(e) => {
                    let raw = e.to_string();
                    let safe = if raw.contains(":\\") || raw.contains("http") {
                        String::from("Controlla il driver, i file e la memoria disponibile")
                    } else {
                        cut(&raw, 190)
                    };
                    progress(&format!("{dev} · {safe}"))?;
                    totals.push(json!({"id":dev,"error":safe}))
                }
            }
        }
        let successes = totals.iter().filter(|x| x["error"].is_null()).count();
        let best = fastest(&totals);
        let summary = json!({"at":now(),"hardware":self.benchmark_hardware(),"fitMiB":1024,"model":cfg["model"],"threads":threads,"context":cfg["context"],"engine":"llama.cpp b13665","seed":42,"samples":RUNS,"maxTokens":OUTPUT,"prompt":PROMPT,"rows":totals,"best":best,"used":used});
        if successes >= 2 && self.threads() == threads {
            // Clear only this configuration's advice on a tie. Manual device
            // preferences and other GGUF/context combinations are independent.
            self.save_advice(
                cfg,
                if best.is_some() {
                    &summary
                } else {
                    &Value::Null
                },
            )?;
        }
        let text = match best {
            Some(dev) => format!(
                "Il tempo mediano più basso per 64 token è di {dev}. Apri Motori per i risultati."
            ),
            None if successes >= 2 => {
                "Stesso tempo mediano per i dispositivi più veloci. Nessun vincitore.".into()
            }
            None if successes == 1 => {
                "Una sola misura riuscita. Servono due dispositivi per un confronto.".into()
            }
            _ => "Nessuna misura valida. Consulta gli errori in Motori.".into(),
        };
        Ok(
            json!({"text":text,"benchmark":summary,"error":if successes == 0 {Some(&text)} else {None}}),
        )
    }
}

impl Service {
    pub(crate) fn memory_sample(&self) -> Value {
        let mut sys = self.system.lock().unwrap();
        sys.refresh_memory();
        let card = self.machine().sample();
        json!({"ramUsed":sys.used_memory(),"vramUsed":card.as_ref().map(|g| &g["used"]),"watts":card.as_ref().map(|g| &g["watts"]),"gpu":card.as_ref().map(|g| &g["name"])})
    }
    fn benchmark_hardware(&self) -> Value {
        let mut sys = self.system.lock().unwrap();
        sys.refresh_memory();
        if sys.cpus().is_empty() {
            sys.refresh_cpu_all();
        }
        json!({"cpu":sys.cpus().first().map(|c|c.brand()),"logicalCores":sys.cpus().len(),"ram":sys.total_memory(),"adapters":self.machine().adapters,"os":sysinfo::System::long_os_version().ok(),"app":env!("CARGO_PKG_VERSION")})
    }
    pub fn start_service_benchmark(&self, a: &Value) -> Result<Value> {
        let p = id(a, "project")?;
        ensure!(
            a["consent"] == true
                && !self.emergency.load(SeqCst)
                && !self.offline.load(SeqCst)
                && !self.paused.load(SeqCst),
            "Verifica connessione e conferma della prova"
        );
        let label = required(a, "variant", 124)?;
        let version = required(a, "version", 64)?;
        ensure!(
            !label.chars().chain(version.chars()).any(char::is_control),
            "Identificatore non valido"
        );
        let mut c = self.conn()?;
        let tx = c.transaction()?;
        let mut cfg = store::options(&tx, p);
        current_scope(&tx, p, a, &cfg)?;
        let link = self.connection_info(p);
        ensure!(
            link["active"] == true
                && link["pending"] != true
                && link["cloud"] != true
                && a["connection"] == link["id"],
            "Prima verifica e seleziona un servizio"
        );
        ensure!(!tx.has_row("SELECT 1 FROM jobs WHERE kind IN ('benchmark','servicebench') AND status IN ('queued','running','starting')",[])?,"Un confronto è già in corso");
        ensure!(
            cfg["limit"].as_u64().unwrap_or_default() >= OUTPUT,
            "Imposta almeno 64 token di risposta"
        );
        cfg["model"] = link["model"].clone();
        cfg["temperature"] = json!(0);
        cfg["measurement"] = json!(true);
        cfg["instructions"] = json!("");
        let spec = json!({"name":"Misura del servizio","variant":label,"version":version,"connection":link["id"],"engine":link["engine"],"settings":cfg,"prompt":PROMPT,"consented":now(),"refs":[]});
        let j = queue(
            &tx,
            p,
            None,
            "servicebench",
            "Misura del servizio",
            &spec,
            "queued",
            4,
            None,
        )?;
        tx.commit()?;
        drop(c);
        self.wake();
        Ok(json!({"id":j}))
    }
    pub fn run_service_benchmark(&self, job: &Value, active: &Active) -> Result<Value> {
        let mut spec = job["spec"].clone();
        let mut samples = Vec::new();
        let mut memory = Vec::new();
        let mut used = 0;
        let mut warm = Value::Null;
        let display = string(&spec, "engine").to_owned();
        for n in 0..=RUNS {
            ensure!(
                active.flag.load(SeqCst) == 0 && !self.emergency.load(SeqCst),
                "Misura interrotta"
            );
            let info = if n == 0 {
                format!("{display} · riscaldamento")
            } else {
                format!("{display} · prova {n} di {RUNS}")
            };
            self.conn()?.execute(
                "INSERT INTO events(job,status,at,info) VALUES(?,'running',?,?)",
                params![active.id, now(), info],
            )?;
            self.emit(json!({"kind":"chunk","id":active.id,"project":active.project,"text":format!("{info}\n\n")}));
            spec["settings"]["limit"] = json!(if n == 0 { 8 } else { OUTPUT });
            spec["digest"] = json!(crate::connectors::digest(PROMPT, &spec["settings"]));
            let out = self.connector_generate(
                &active.project,
                &spec,
                PROMPT,
                used,
                &active.flag,
                |_, _| Ok(()),
            )?;
            used += out.metrics["total"].as_u64().unwrap_or_default();
            if n == 0 {
                warm = out.metrics;
                continue;
            }
            memory.push(self.memory_sample());
            samples.push(out.metrics);
        }
        let status = service_summary(&samples)?;
        let info = if status["valid"] == true {
            "Prova completata. Consulta i tempi in Motori e GPU."
        } else {
            "Tempi disponibili. Quantità di token incompleta o differente, prova esclusa dalla classifica."
        };
        let data = json!({"at":now(),"hardware":self.benchmark_hardware(),"model":spec["settings"]["model"],"variant":spec["variant"],"version":spec["version"],"engine":spec["engine"],"context":spec["settings"]["context"],"temperature":0,"prompt":PROMPT,"samples":RUNS,"maxTokens":OUTPUT,"runs":samples,"warmup":warm,"memory":memory,"used":used,"summary":status});
        Ok(json!({"service":data,"text":info}))
    }
}
fn service_summary(runs: &[Value]) -> Result<Value> {
    ensure!(runs.len() == RUNS, "Numero di prove incompleto");
    let typical = |key: &str| -> Result<f64> {
        Ok(median(
            runs.iter()
                .map(|r| {
                    r[key]
                        .as_f64()
                        .filter(|v| v.is_finite() && *v >= 0.)
                        .context("Tempo non disponibile")
                })
                .collect::<Result<Vec<_>>>()?,
        ))
    };
    let elapsed = typical("duration")?;
    let valid = elapsed > 0.
        && runs.iter().all(|v| {
            v["output"] == OUTPUT
                && v["estimated"] == false
                && v["prompt"].as_u64().is_some_and(|x| x > 0)
                && v["prompt"] == runs[0]["prompt"]
        });
    Ok(
        json!({"valid":valid,"elapsed":elapsed,"ttft":typical("ttft")?,"input":runs[0]["prompt"],"tps":if valid{Some(1000.*OUTPUT as f64/elapsed)}else{None}}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn benchmark_review_is_scoped_to_the_current_chat_and_limits() -> Result<()> {
        let c = rusqlite::Connection::open_in_memory()?;
        c.execute_batch(
            "CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);
            CREATE TABLE projects(id TEXT PRIMARY KEY,archived INTEGER DEFAULT 0);",
        )?;
        let p = new_id();
        c.execute("INSERT INTO projects(id) VALUES(?)", [&p])?;
        let cfg = json!({"model":"fixture","context":4096,"limit":512,"budget":9999});
        let a = json!({"chat":new_id(),"review":cfg});
        set(&c, "project", &json!(p))?;
        set(&c, &format!("chat:{p}"), &a["chat"])?;
        current_scope(&c, &p, &a, &cfg)?;
        for field in ["model", "context", "limit", "budget"] {
            let mut changed = cfg.clone();
            changed[field] = Value::Null;
            assert!(current_scope(&c, &p, &a, &changed).is_err());
        }
        set(&c, &format!("chat:{p}"), &json!(new_id()))?;
        assert!(current_scope(&c, &p, &a, &cfg).is_err());
        set(&c, &format!("chat:{p}"), &a["chat"])?;
        set(&c, "project", &json!(new_id()))?;
        assert!(current_scope(&c, &p, &a, &cfg).is_err());
        Ok(())
    }
    #[test]
    fn exact_ties_are_never_resolved_by_device_order() {
        let mut rows = vec![
            json!({"id":"CPU","elapsed":200.0}),
            json!({"id":"Vulkan0","elapsed":200.0}),
            json!({"id":"CUDA0","error":"fixture"}),
        ];
        assert_eq!(fastest(&rows), None);
        rows.reverse();
        assert_eq!(fastest(&rows), None);
        rows[1]["elapsed"] = json!(199.0);
        assert_eq!(fastest(&rows), Some("Vulkan0"));
        rows[2] = json!({"id":"CPU","error":"fixture"});
        assert_eq!(fastest(&rows), None);
    }
    #[test]
    fn measured_services_reject_unequal_outputs_and_estimates() {
        let mut rows =
            vec![json!({"duration":158,"ttft":14,"prompt":21,"output":64,"estimated":false}); 3];
        rows[0]["duration"] = json!(212);
        assert_eq!(service_summary(&rows).unwrap()["elapsed"], 158.);
        assert_eq!(service_summary(&rows).unwrap()["valid"], true);
        rows[2]["estimated"] = json!(true);
        assert_eq!(service_summary(&rows).unwrap()["valid"], false);
        rows[2]["estimated"] = json!(false);
        rows[2]["output"] = json!(47);
        assert_eq!(service_summary(&rows).unwrap()["valid"], false);
    }
}
