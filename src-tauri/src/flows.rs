//! Server-side workflow validation. Only explicit text capabilities can be executed.
mod approval;
use crate::{Service, jobs::queue, store, util::*};
use anyhow::{Context, Result, bail, ensure};
pub(crate) use approval::Review;
use rusqlite::params;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::atomic::Ordering::SeqCst;

fn kind(n: &Value) -> &str {
    string(&n["data"], "kind")
}
fn output(n: &Value) -> &str {
    match kind(n) {
        "model" => "model",
        "memory" => "memory",
        "tool" => "tool",
        "dest" => "none",
        _ => "text",
    }
}
// Keep the stored graph language-neutral at the UI boundary. Version 1 uses
// the original Italian enum values. Never trust an imported client payload.
fn valid_id(id: &str) -> bool {
    (1..=60).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

fn valid_choice(k: &str, v: &str) -> bool {
    match k {
        "input" => matches!(v, "Messaggio" | "Da nota"),
        "model" => v == "Dal progetto",
        "memory" => matches!(v, "Note selezionate" | "Solo sessione"),
        "tool" => matches!(
            v,
            "Cerca nelle note" | "Leggi diff" | "Leggi riferimenti" | "OmniParser"
        ),
        "agent" => matches!(
            v,
            "Ricerca" | "Codice" | "Visione" | "Verifica" | "Coordinatore" | "Tutor"
        ),
        "check" => matches!(
            v,
            "Controlla fonti" | "Testo non vuoto" | "Controlla campi" | "JSON valido"
        ),
        "approve" => v == "Revisione umana",
        "dest" => matches!(v, "Report Markdown" | "Bozza Markdown" | "Risposta chat"),
        "direct" => v == "Modello del progetto",
        _ => false,
    }
}

fn object_with_keys(obj: &Value, allowed: &[&str]) -> bool {
    obj.as_object()
        .is_some_and(|entries| entries.keys().all(|key| allowed.contains(&key.as_str())))
}

fn valid_config(n: &Value) -> bool {
    let d = &n["data"];
    let mid = &d["model"];
    object_with_keys(n, &["id", "position", "data", "type"])
        && (n.get("type").is_none() || n["type"] == "carbon")
        && object_with_keys(&n["position"], &["x", "y"])
        && ["x", "y"].iter().all(|&axis| {
            n["position"][axis]
                .as_f64()
                .is_some_and(|v| v.is_finite() && v.abs() < 100_000.0)
        })
        && object_with_keys(d, &["kind", "value", "model"])
        && valid_choice(kind(n), string(d, "value"))
        && (d.get("model").is_none()
            || kind(n) == "model"
                && mid.as_str().is_some_and(|v| {
                    v.is_empty()
                        || v.len() == 64
                            && v.bytes()
                                .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
                }))
}

fn capability_blockers(nodes: &[Value]) -> Vec<&'static str> {
    let mut blockers = Vec::new();
    if nodes
        .iter()
        .any(|n| kind(n) == "tool" && n["data"]["value"] == "OmniParser")
    {
        blockers.push(
            "Strumento non disponibile per l’esecuzione locale. Scegli un’operazione testuale.",
        );
    }
    if nodes.iter().any(|n| {
        kind(n) == "agent" && matches!(string(&n["data"], "value"), "Visione" | "Coordinatore")
    }) {
        blockers.push("Questo ruolo è disponibile solo in simulazione. Scegli un agente testuale.");
    }
    // The local worker supports one output rule and one explicit approval.
    // Never present a partially executed chain as a successful run.
    if nodes.iter().filter(|n| kind(n) == "check").count() > 1 {
        blockers.push("Mantieni una sola verifica per eseguire il flusso.");
    }
    if nodes.iter().filter(|n| kind(n) == "approve").count() > 1 {
        blockers.push("Mantieni una sola approvazione per eseguire il flusso.");
    }
    let needs_source = nodes
        .iter()
        .any(|n| n["data"]["value"] == "Controlla fonti" || n["data"]["value"] == "Da nota");
    let readable = nodes
        .iter()
        .any(|n| kind(n) == "tool" || n["data"]["value"] == "Note selezionate");
    if needs_source && !readable {
        blockers.push("Per usare le note, collega Memoria e scegli Note selezionate.");
    }
    blockers
}

// A local sample exercises only the output contract. It never uses project
// files, starts a model or authorizes a run.
fn test_output(rule: &str, sample: &str, has_note: bool) -> Result<()> {
    ensure!(
        sample.len() <= 128_000 && !sample.contains('\0'),
        "Campione troppo grande o non testuale"
    );
    ensure!(!sample.trim().is_empty(), "Il testo di prova è vuoto");
    match rule {
        "JSON valido" => {
            let v = serde_json::from_str::<Value>(sample).context("Risposta JSON non valida")?;
            ensure!(v.is_object(), "Atteso un oggetto JSON");
        }
        "Controlla campi" => ensure!(
            sample.lines().any(|l| l.contains(':')),
            "Nessun campo strutturato nell’output"
        ),
        "Controlla fonti" => ensure!(has_note, "Aggiungi una fonte di prova"),
        "" | "Testo non vuoto" => (),
        _ => bail!("Regola non disponibile"),
    }
    Ok(())
}

pub fn validate(graph: &Value) -> Result<Vec<String>> {
    ensure!(
        graph["schemaVersion"] == 1,
        "Versione del flusso non supportata"
    );
    ensure!(
        object_with_keys(graph, &["schemaVersion", "context", "nodes", "edges"])
            && graph["context"]
                .as_u64()
                .is_some_and(|v| (512..=store::MAX_CONTEXT).contains(&v)),
        "Formato o dimensioni del flusso non validi"
    );
    let nodes = graph["nodes"].as_array().context("Nodi assenti")?;
    let edges = graph["edges"].as_array().context("Collegamenti assenti")?;
    ensure!(
        (3..=128).contains(&nodes.len()) && edges.len() <= 256,
        "Servono da 3 a 128 nodi e al massimo 256 cavi"
    );
    let mut by = BTreeMap::new();
    let mut inputs: BTreeSet<(&str, &str)> = BTreeSet::new();
    let mut arcs: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
    let mut incoming = BTreeMap::new();
    for n in nodes {
        let id = string(n, "id");
        ensure!(valid_id(id), "Identificatore del nodo non valido");
        ensure!(by.insert(id, n).is_none(), "Nodo duplicato · {id}");
        ensure!(
            matches!(
                kind(n),
                "input"
                    | "model"
                    | "memory"
                    | "tool"
                    | "agent"
                    | "direct"
                    | "check"
                    | "approve"
                    | "dest"
            ),
            "Tipo di nodo non previsto · {id}"
        );
        ensure!(
            valid_config(n),
            "Verifica tipo, posizione e configurazione del nodo · {id}"
        );
        incoming.insert(id, 0usize);
    }
    let mut wire_ids = BTreeSet::new();
    for e in edges {
        let s = string(e, "source");
        let t = string(e, "target");
        ensure!(
            object_with_keys(
                e,
                &[
                    "id",
                    "type",
                    "source",
                    "target",
                    "sourceHandle",
                    "targetHandle"
                ]
            ) && (e.get("type").is_none() || e["type"] == "wire")
                && valid_id(s)
                && valid_id(t),
            "Cavo non valido"
        );
        let from = by.get(s).context("Origine del cavo assente")?;
        let to = by.get(t).context("Destinazione del cavo assente")?;
        let port = string(e, "targetHandle");
        ensure!(
            s != t
                && output(from) == port
                && string(e, "sourceHandle") == port
                && match kind(to) {
                    "agent" => matches!(port, "text" | "model" | "tool" | "memory"),
                    "direct" => matches!(port, "text" | "model" | "memory"),
                    "check" | "approve" | "dest" => port == "text",
                    _ => false,
                },
            "Porte incompatibili · {s} → {t}"
        );
        let wire_id = format!("{s}-{port}-{t}");
        ensure!(
            (e.get("id").is_none() || e["id"] == wire_id) && wire_ids.insert(wire_id),
            "Cavo non valido"
        );
        ensure!(
            inputs.insert((t, port)),
            "Ingresso {port} già occupato · {t}"
        );
        arcs.entry(s).or_default().push(t);
        *incoming.get_mut(t).unwrap() += 1;
    }
    let mut ready = incoming
        .iter()
        .filter(|(_, count)| **count == 0)
        .map(|(&id, _)| id)
        .collect::<Vec<_>>();
    // Keep independent input nodes in ascending order in the step preview.
    ready.reverse();
    let mut order = vec![];
    while let Some(id) = ready.pop() {
        order.push(id.to_owned());
        for t in arcs.get(id).into_iter().flatten() {
            let count = incoming.get_mut(t).unwrap();
            *count -= 1;
            if *count == 0 {
                ready.push(*t)
            }
        }
    }
    ensure!(
        order.len() == nodes.len(),
        "Ciclo rilevato. Rimuovi il collegamento di ritorno"
    );
    for (&id, n) in &by {
        let k = kind(n);
        if k != "dest" {
            ensure!(arcs.contains_key(id), "Nodo senza destinazione · {id}");
        }
        if matches!(k, "direct" | "agent" | "check" | "approve" | "dest") {
            ensure!(
                inputs.contains(&(id, "text")),
                "Collega l’ingresso testo · {id}"
            );
        }
        if k == "agent" {
            ensure!(
                inputs.contains(&(id, "model")),
                "Collega un modello all’agente · {id}"
            );
        }
    }
    for k in ["input", "dest"] {
        ensure!(
            nodes.iter().filter(|n| kind(n) == k).count() == 1,
            "Il flusso richiede una sola richiesta e una destinazione"
        );
    }
    ensure!(
        nodes
            .iter()
            .filter(|n| matches!(kind(n), "agent" | "direct"))
            .count()
            == 1,
        "Il percorso di testo richiede una generazione o un agente"
    );
    let mut seen = false;
    for id in &order {
        match kind(by[id.as_str()]) {
            "agent" | "direct" => seen = true,
            "check" | "approve" | "dest" => {
                ensure!(seen, "Verifica e uscita devono seguire la generazione")
            }
            _ => (),
        }
    }
    Ok(order)
}
// Optional preflight uses SQLite metadata only after the user picks a source.
// The real run validates the content, project, revision and disk integrity again.
pub(crate) fn source_bytes(c: &rusqlite::Connection, p: &str, items: &Value) -> Result<u64> {
    let list = items.as_array().context("Riferimento non supportato")?;
    ensure!(list.len() <= 12, "Seleziona al massimo 12 riferimenti");
    let mut keys = BTreeSet::new();
    let mut total = 0_u64;
    for item in list {
        let key = id(item, "id")?;
        ensure!(keys.insert(key), "Fonte duplicata");
        let (bytes,name,rev):(i64,String,i64)=match string(item,"type"){
            "note"=>c.query_row("SELECT length(CAST(content AS BLOB)),title,rev FROM notes WHERE project=? AND id=? AND archived=0 AND excluded=0",
                [p,key],|row|Ok((row.get(0)?,row.get(1)?,row.get(2)?))).context("Fonte non disponibile nel progetto")?,
            "file"=>c.query_row("SELECT bytes,name FROM assets WHERE project=? AND id=? AND kind='text'",
                [p,key],|row|Ok((row.get(0)?,row.get(1)?,0))).context("Fonte non disponibile nel progetto")?,
            _=>bail!("Riferimento non supportato"),
        };
        ensure!(
            item["name"] == name && (rev == 0 || item["rev"] == rev),
            "Le fonti sono cambiate. Prepara un nuovo avvio"
        );
        total = total
            .saturating_add(u64::try_from(bytes).context("Fonte non disponibile nel progetto")?);
    }
    ensure!(
        total <= 1_200_000,
        "Allegati troppo grandi per la richiesta"
    );
    Ok(total)
}

fn finish_flow(c: &rusqlite::Connection, p: &str, j: &str, output: &Value) -> Result<()> {
    ensure!(c.execute(
        "UPDATE jobs SET status='done',result=?,modified=? WHERE id=? AND project=? AND status='writing'",
        params![output.to_string(),now(),j,p],
    )?==1, "Output già salvato o non pronto");
    c.execute(
        "INSERT INTO events(job,status,at,info) VALUES(?,'done',?,'Destinazione confermata')",
        params![j, now()],
    )?;
    Ok(())
}

fn report_body(spec: &Value, output: &Value, j: &str, text: &str) -> Result<String> {
    let labels = match string(&spec["settings"], "locale") {
        "en" => [
            "Goal",
            "Result",
            "Selected sources",
            "Local run",
            "Job",
            "Measured tokens",
            "File",
            "Chat",
        ],
        "es" => [
            "Objetivo",
            "Resultado",
            "Fuentes seleccionadas",
            "Ejecución local",
            "Trabajo",
            "Tokens medidos",
            "Archivo",
            "Conversación",
        ],
        "fr" => [
            "Objectif",
            "Résultat",
            "Sources sélectionnées",
            "Exécution locale",
            "Tâche",
            "Jetons mesurés",
            "Fichier",
            "Conversation",
        ],
        "de" => [
            "Ziel",
            "Ergebnis",
            "Ausgewählte Quellen",
            "Lokaler Lauf",
            "Auftrag",
            "Gemessene Token",
            "Datei",
            "Chat",
        ],
        _ => [
            "Obiettivo",
            "Risultato",
            "Fonti selezionate",
            "Prova locale",
            "Lavoro",
            "Token misurati",
            "File",
            "Chat",
        ],
    };
    let [goal, result, sources, proof, job, tokens, file, chat] = labels;
    let links = spec["refs"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|r| {
            // Only the stored note ID identifies the reviewed source. Keep
            // names readable without allowing them to inject a second link.
            let name: String = string(r, "name")
                .chars()
                .map(|ch| match ch {
                    '[' => '［',
                    ']' => '］',
                    '|' => '｜',
                    '\\' => '＼',
                    '`' => '｀',
                    '<' => '‹',
                    '>' => '›',
                    c if c.is_control() => ' ',
                    c => c,
                })
                .collect();
            let name = name.trim();
            match (string(r, "type"), id(r, "id")) {
                ("note", Ok(uid)) if uid == string(r, "id") => {
                    if name.is_empty() {
                        format!("- [[{uid}]]")
                    } else {
                        format!("- [[{uid}|{name}]]")
                    }
                }
                ("file", _) => format!("- {file} · `{name}`"),
                ("chat", _) => format!("- {chat} · `{name}`"),
                _ => format!("- `{name}`"),
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    let too_large = "Nota troppo grande o dati non testuali";
    let prompt = crate::library::report_literal(string(spec, "prompt")).context(too_large)?;
    let response = crate::library::report_literal(text).context(too_large)?;
    Ok(format!(
        "## {goal}\n\n{prompt}\n\n## {result}\n\n{response}\n\n## {sources}\n\n{links}\n\n## {proof}\n\n- {job} {j}\n- {}\n- {tokens} {}\n",
        iso(),
        output["metrics"]["total"]
    ))
}

impl Service {
    pub fn flow(&self, method: &str, a: &Value) -> Result<Value> {
        let p = id(a, "project")?;
        if method == "flow.discard" {
            return Ok(json!(self.flow_review.discard(p, id(a, "ticket")?)));
        }
        if method == "flow.commit" {
            return self.commit_flow(p, a);
        }
        let graph = &a["graph"];
        let order = validate(graph)?;
        let nodes = graph["nodes"].as_array().unwrap();
        let find = |k: &str| nodes.iter().find(|n| kind(n) == k);
        let value = |k: &str| find(k).map(|n| string(&n["data"], "value")).unwrap_or("");
        let as_text = order
            .iter()
            .map(|id| nodes.iter().find(|n| n["id"] == *id).unwrap()["data"]["value"].clone())
            .collect::<Vec<_>>();
        let blockers = capability_blockers(nodes);
        if method == "flow.validate" {
            let mut preview = json!({"order":order,"steps":as_text,"blockers":blockers,"destination":value("dest"),"approval":find("approve").is_some()});
            if let Some(sample) = a.get("sample") {
                let text = sample
                    .as_str()
                    .context("Campione troppo grande o non testuale")?;
                let result = test_output(value("check"), text, a["sampleSource"] == true);
                preview["sample"] = match result {
                    Ok(()) => json!({"ok":true}),
                    Err(e) => json!({"ok":false,"message":e.to_string()}),
                };
            }
            if let Some(items) = a.get("measure") {
                let c = self.conn()?;
                ensure_project(&c, p)?;
                preview["sourceBytes"] = json!(source_bytes(&c, p, items)?);
            }
            return Ok(preview);
        }
        let prepare = method == "flow.prepare";
        ensure!(
            prepare || method == "flow.submit",
            "Operazione non disponibile"
        );
        ensure!(
            blockers.is_empty(),
            "Questo flusso contiene funzioni non disponibili"
        );
        ensure!(
            (prepare || a["consent"] == true) && !self.emergency.load(SeqCst),
            "Conferma l’avvio e disattiva l’arresto globale"
        );
        let text = required(a, "prompt", 128000)?;
        let name = required(a, "name", 140)?;
        let mut c = self.conn()?;
        let tx = c.transaction()?;
        ensure_project(&tx, p)?;
        ensure!(setting(&tx, "project") == p, approval::EXPIRED);
        ensure!(
            !self.paused.load(SeqCst) && !self.emergency.load(SeqCst),
            "Riprendi la coda prima di iniziare"
        );
        let mut cfg = store::options(&tx, p);
        if let Some(model) = find("model") {
            let m = string(&model["data"], "model");
            if !m.is_empty() {
                cfg["model"] = json!(m);
            }
        }
        if let Some(ctx) = graph["context"].as_u64() {
            cfg["context"] = json!(ctx);
        }
        store::validate_options(&cfg)?;
        ensure!(
            cfg["budget"].as_u64().unwrap_or(0) > cfg["limit"].as_u64().unwrap_or(0),
            "Budget insufficiente. Aumenta il budget o riduci la risposta massima"
        );
        // Refuse to silently change a model, limit or local backend while
        // the confirmation dialog is open.
        {
            let review = a
                .get("review")
                .filter(|v| v.is_object())
                .context(approval::EXPIRED)?;
            ensure!(
                [
                    "model",
                    "context",
                    "limit",
                    "temperature",
                    "budget",
                    "backend",
                    "instructions"
                ]
                .iter()
                .all(|&k| review[k] == cfg[k]),
                "Le impostazioni sono cambiate. Prepara un nuovo avvio"
            );
        }
        ensure!(
            tx.has_row(
                "SELECT 1 FROM models WHERE id=? AND context>=?",
                params![string(&cfg, "model"), cfg["context"].as_i64()]
            )?,
            "Scegli un modello installato e un contesto supportato"
        );
        source_bytes(&tx, p, &a["refs"])?;
        let refs = self.references(&tx, p, &a["refs"])?;
        if !refs.is_empty() {
            ensure!(
                value("memory") == "Note selezionate" || find("tool").is_some(),
                "Aggiungi Memoria per leggere gli allegati"
            );
        }
        if value("check") == "Controlla fonti"
            || value("tool") == "Cerca nelle note"
            || (value("input") == "Da nota" && value("tool") != "Leggi diff")
        {
            ensure!(
                refs.iter().any(|r| r["type"] == "note"),
                "Scegli almeno una nota come fonte"
            );
        }
        if value("tool") == "Leggi diff" {
            ensure!(
                !refs.is_empty() || text.contains("@@"),
                "Allega una diff oppure incollala nel testo"
            );
        }
        if value("tool") == "Leggi riferimenti" {
            ensure!(!refs.is_empty(), "Seleziona almeno un riferimento");
        }
        let role = value("agent");
        if !role.is_empty() {
            cfg["task"] = json!(match role {
                "Codice" => "Codice",
                "Tutor" => "Studio",
                "Ricerca" => "Ricerca",
                _ => "Chat",
            });
        }
        let rule = value("check");
        let mut instructions = Vec::new();
        if rule == "JSON valido" {
            instructions.push("Return a valid JSON object without Markdown code fences.");
        }
        if role == "Verifica" {
            instructions.push("Review the supplied material. Identify unsupported statements, inconsistencies and missing evidence. Never claim to run tests or check sources you cannot access.");
        }
        if !instructions.is_empty() {
            instructions.push(string(&cfg, "instructions"));
            let combined = instructions.join("\n");
            ensure!(
                combined.chars().count() <= 4000,
                "Configurazione troppo lunga"
            );
            cfg["instructions"] = json!(combined);
            store::validate_options(&cfg)?;
        }
        let attached = refs
            .iter()
            .map(|r| json!({"id":r["id"],"type":r["type"],"name":r["name"]}))
            .collect::<Vec<_>>();
        let prompt = crate::connectors::reference_prompt(text, &refs);
        let digest = crate::connectors::digest(&prompt, &cfg);
        let reviewed: Vec<_> = a["refs"]
            .as_array()
            .context(approval::EXPIRED)?
            .iter()
            .map(
                |r| json!({"id":r["id"],"type":r["type"],"name":r["name"],"rev":r["rev"].as_u64()}),
            )
            .collect();
        let spec = json!({"settings":cfg,"name":name,"prompt":text,"refs":attached,"reviewedRefs":reviewed,"flow":name,"graph":graph,"steps":as_text,"destination":value("dest"),"rule":rule,"approval":find("approve").is_some(),"role":role,"digest":digest});
        let fingerprint = hash(spec.to_string().as_bytes());
        if prepare {
            let instructions = crate::jobs::task_prompt(&cfg);
            let estimate = (prompt.len() + instructions.len()).div_ceil(3) + 16;
            let ticket = self.flow_review.prepare(p, fingerprint)?;
            return Ok(
                json!({"ticket":ticket,"expiresIn":approval::SECONDS,"project":p,
                "name":name,"model":cfg["model"],"context":cfg["context"],"limit":cfg["limit"],
                "budget":cfg["budget"],"sources":refs.len(),"destination":value("dest"),
                "inputEstimate":estimate,"instructions":instructions}),
            );
        }
        self.flow_review
            .consume(p, id(a, "ticket")?, &fingerprint)?;
        ensure!(
            !self.emergency.load(SeqCst) && !self.paused.load(SeqCst) && !self.closing.load(SeqCst),
            approval::EXPIRED
        );
        let j = queue(&tx, p, None, "flow", name, &spec, "queued", 5, None)?;
        tx.commit()?;
        drop(c);
        self.wake();
        Ok(json!({"id":j}))
    }
    fn commit_flow(&self, p: &str, a: &Value) -> Result<Value> {
        let j = id(a, "id")?;
        ensure!(
            a["consent"] == true && !self.emergency.load(SeqCst),
            "Conferma la scrittura"
        );
        let (mut output, spec) = {
            let mut c = self.conn()?;
            let tx = c.transaction()?;
            ensure_project(&tx, p)?;
            ensure!(setting(&tx, "project") == p, approval::EXPIRED);
            let rec=rows(&tx,"SELECT result result_json,spec spec_json,status FROM jobs WHERE id=? AND project=? AND kind='flow'",[j,p])?.pop().context("Esecuzione non trovata")?;
            ensure!(
                rec["status"] == "approval",
                "Output già salvato o non pronto"
            );
            if a["reject"] == true {
                tx.execute(
                    "UPDATE jobs SET status='cancelled',modified=? WHERE id=?",
                    params![now(), j],
                )?;
                tx.commit()?;
                return Ok(Value::Null);
            }
            let spec = &rec["spec"];
            self.flow_sources(&tx, p, spec)?;
            tx.execute(
                "UPDATE jobs SET status='writing',modified=? WHERE id=?",
                params![now(), j],
            )?;
            tx.commit()?;
            (rec["result"].clone(), rec["spec"].clone())
        };
        let res = (|| -> Result<()> {
            ensure!(!self.emergency.load(SeqCst), "Arresto globale attivo");
            let text = required(&output, "text", 2_000_000)?;
            let name = string(&spec, "name");
            let dest = string(&spec, "destination");
            if dest == "Risposta chat" {
                let mut c = self.conn()?;
                let tx = c.transaction()?;
                self.flow_sources(&tx, p, &spec)?;
                let chat = store::new_chat(&tx, p)?;
                tx.execute("UPDATE chats SET title=? WHERE id=?", [name, &chat])?;
                tx.execute("INSERT INTO messages(id,chat,role,text,created,status,meta) VALUES(?,?,'user',?,?,'done',?)",params![new_id(),chat,string(&spec,"prompt"),now(),json!({"refs":spec["refs"]}).to_string()])?;
                tx.execute("INSERT INTO messages(id,chat,role,text,created,status,meta) VALUES(?,?,'assistant',?,?,'done',?)",params![new_id(),chat,text,now(),output["metrics"].to_string()])?;
                // The chat and the completion event share one transaction.
                output["chat"] = json!(chat);
                finish_flow(&tx, p, j, &output)?;
                ensure!(!self.emergency.load(SeqCst), "Arresto globale attivo");
                if let Some(turn) = self
                    .voice
                    .revoke_call_if(|project, old| project == p && old != chat.as_str())
                {
                    turn.cancel_in(&tx)?;
                }
                tx.commit()?;
                self.desktop.select_chat(p, &chat);
                self.vision.select_chat(p, &chat);
                self.parallel.select_chat(p, &chat);
                self.recall.stop();
                self.managed_media.select_chat(p, &chat);
                self.cancel_managed_start();
            } else {
                let report = dest == "Report Markdown";
                ensure!(
                    report || dest == "Bozza Markdown",
                    "Destinazione non consentita"
                );
                let body = if report {
                    report_body(&spec, &output, j, text)?
                } else {
                    text.to_owned()
                };
                // A stable destination prevents a repeated confirmation after an
                // interrupted write from creating a second copy. No revision
                // is supplied, so save_note can never overwrite an existing note.
                let note_id = hash(format!("flow/{p}/{j}").as_bytes())[..32].to_owned();
                ensure!(!self.emergency.load(SeqCst), "Arresto globale attivo");
                self.save_note_checked(&json!({"project":p,"id":note_id,"title":cut(name,80),"content":body,"kind":if report{"report"}else{"note"}}),|tx,note|{
                    self.flow_sources(tx,p,&spec)?;
                    output["note"] = note["id"].clone();
                    finish_flow(tx,p,j,&output)?;
                    ensure!(!self.emergency.load(SeqCst),"Arresto globale attivo");
                    Ok(())
                })?;
            }
            Ok(())
        })();
        if let Err(e) = res {
            self.conn()?.execute(
                "UPDATE jobs SET status='approval' WHERE id=? AND project=? AND status='writing'",
                [j, p],
            )?;
            bail!("Scrittura non completata. {e}")
        }
        Ok(output)
    }
    fn flow_sources(&self, db: &rusqlite::Connection, p: &str, spec: &Value) -> Result<()> {
        ensure_project(db, p)?;
        ensure!(
            setting(db, "project") == p && !self.closing.load(SeqCst),
            approval::EXPIRED
        );
        if let Some(reviewed) = spec.get("reviewedRefs") {
            source_bytes(db, p, reviewed)?;
        }
        if spec["digest"].is_string() {
            let refs = self.references(db, p, &spec["refs"])?;
            let prompt = crate::connectors::reference_prompt(string(spec, "prompt"), &refs);
            ensure!(
                spec["digest"] == crate::connectors::digest(&prompt, &spec["settings"]),
                "Le fonti sono cambiate. Prepara un nuovo avvio"
            );
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn node(id: &str, k: &str, v: &str) -> Value {
        json!({"id":id,"type":"carbon","position":{"x":0,"y":0},"data":{"kind":k,"value":v}})
    }
    fn cable(s: &str, t: &str, port: &str) -> Value {
        json!({"id":format!("{s}-{port}-{t}"),"type":"wire","source":s,"target":t,"sourceHandle":port,"targetHandle":port})
    }
    fn direct() -> Value {
        json!({"schemaVersion":1,"context":4096,
            "nodes":[node("i","input","Messaggio"),node("g","direct","Modello del progetto"),node("d","dest","Risposta chat")],
            "edges":[cable("i","g","text"),cable("g","d","text")]})
    }
    #[test]
    fn typed_graph_and_malformed_imports() -> Result<()> {
        let g = direct();
        assert_eq!(validate(&g)?, ["i", "g", "d"]);
        let mut wide = g.clone();
        wide["context"] = json!(1_048_576);
        assert_eq!(validate(&wide)?, ["i", "g", "d"]);
        for (pointer, value) in [
            ("/schemaVersion", json!(2)),
            ("/context", json!(0)),
            ("/context", json!(i32::MAX as u64 + 1)),
            ("/nodes/0/id", json!(" i")),
            ("/nodes/1/id", json!("i")),
            ("/nodes/0/data/value", json!("run")),
            ("/nodes/1/data/kind", json!("unsupported")),
            (
                "/nodes/1/data",
                json!({"kind":"direct","value":"Modello del progetto","secret":"not allowed"}),
            ),
            ("/nodes/0/position/y", json!(1e8)),
            ("/nodes/1/position", Value::Null),
            ("/edges/0", cable("i", "g", "model")),
            ("/edges/0", cable("a", "g", "text")),
            ("/edges/0/sourceHandle", json!("memory")),
            ("/edges/0/id", json!("forged")),
            ("/edges/1", cable("i", "g", "text")),
            ("/edges/1/target", json!("g")),
            ("/nodes/1/data", json!({"kind":"agent","value":"Ricerca"})),
        ] {
            let mut bad = g.clone();
            *bad.pointer_mut(pointer).unwrap() = value;
            assert!(validate(&bad).is_err(), "unexpectedly accepted {pointer}");
        }
        let mut cycle = g.clone();
        cycle["nodes"].as_array_mut().unwrap().extend([
            node("x", "check", "JSON valido"),
            node("y", "approve", "Revisione umana"),
        ]);
        cycle["edges"]
            .as_array_mut()
            .unwrap()
            .extend([cable("x", "y", "text"), cable("y", "x", "text")]);
        assert!(validate(&cycle).unwrap_err().to_string().contains("Ciclo"));
        let mut orphan = g.clone();
        orphan["nodes"]
            .as_array_mut()
            .unwrap()
            .push(node("m", "memory", "Solo sessione"));
        assert!(
            validate(&orphan)
                .unwrap_err()
                .to_string()
                .contains("senza destinazione")
        );
        Ok(())
    }
    #[test]
    fn unavailable_and_ambiguous_routes_never_run() -> Result<()> {
        let mut graph = direct();
        graph["nodes"].as_array_mut().unwrap().extend([
            node("a", "check", "Testo non vuoto"),
            node("b", "check", "JSON valido"),
        ]);
        graph["edges"] = json!([
            cable("i", "g", "text"),
            cable("g", "a", "text"),
            cable("a", "b", "text"),
            cable("b", "d", "text")
        ]);
        validate(&graph)?;
        assert_eq!(
            capability_blockers(graph["nodes"].as_array().unwrap()).len(),
            1
        );
        assert!(capability_blockers(&[node("t", "tool", "OmniParser")]).len() == 1);
        assert!(capability_blockers(&[node("g", "agent", "Visione")]).len() == 1);
        assert!(capability_blockers(&[node("g", "agent", "Tutor")]).is_empty());
        assert!(!valid_config(
            &json!({"id":"m","position":{"x":0,"y":0},"type":"carbon","data":{"kind":"model","value":"Dal progetto","model":"offline"}})
        ));
        Ok(())
    }
    #[test]
    fn output_contracts_work_without_a_model() {
        assert!(test_output("JSON valido", r#"{"value":12}"#, false).is_ok());
        assert!(test_output("JSON valido", "[]", false).is_err());
        assert!(test_output("JSON valido", "bad", false).is_err());
        assert!(test_output("Controlla campi", "Titolo: Esempio", false).is_ok());
        assert!(test_output("Controlla campi", "Nessun campo", false).is_err());
        assert!(test_output("Testo non vuoto", " \n\t", false).is_err());
        assert!(test_output("Controlla fonti", "Test", false).is_err());
        assert!(test_output("Controlla fonti", "Test", true).is_ok());
    }
    #[test]
    fn preflight_counts_utf8_and_rejects_stale_or_other_project_sources() -> Result<()> {
        let c = rusqlite::Connection::open_in_memory()?;
        c.execute_batch("CREATE TABLE notes(id TEXT,project TEXT,rev INTEGER,title TEXT,content TEXT,archived INTEGER,excluded INTEGER);
            CREATE TABLE assets(id TEXT,project TEXT,kind TEXT,name TEXT,bytes INTEGER);")?;
        let key = "f".repeat(32);
        c.execute(
            "INSERT INTO notes VALUES(?,'p',1,'Example','caffè',0,0)",
            [&key],
        )?;
        let r = json!({"id":key,"type":"note","rev":1,"name":"Example"});
        let refs = json!([r]);
        assert_eq!(source_bytes(&c, "p", &refs)?, 6);
        assert!(source_bytes(&c, "other", &refs).is_err());
        assert!(source_bytes(&c, "p", &json!([r, r])).is_err());
        assert!(source_bytes(&c, "p", &json!([{"id":key,"type":"chat","name":"wrong"}])).is_err());
        assert!(source_bytes(&c, "p", &json!(vec![r; 13])).is_err());
        c.execute("UPDATE notes SET rev=2", [])?;
        assert!(source_bytes(&c, "p", &refs).is_err());
        c.execute("UPDATE notes SET rev=1,excluded=1", [])?;
        assert!(source_bytes(&c, "p", &refs).is_err());
        c.execute(
            "INSERT INTO assets VALUES(?,'p','text','A',1200001)",
            [&key],
        )?;
        assert!(source_bytes(&c, "p", &json!([{"id":key,"type":"file","name":"A"}])).is_err());
        Ok(())
    }
    #[test]
    fn report_and_job_roll_back_together_on_event_failure() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let service = Service::open(
            temp.path().join("Data"),
            temp.path().join("no-engine"),
            true,
            Box::new(|_| {}),
        )?;
        let app = service.clone();
        let p = setting(&*app.conn()?, "project");
        let p = p.as_str().unwrap();
        let spec = json!({"name":"Atomic report","prompt":"testing","destination":"Report Markdown","refs":[],"reviewedRefs":[],"settings":{"locale":"en"}});
        let (j, n, path) = {
            let db = app.conn()?;
            let job = queue(
                &db,
                p,
                None,
                "flow",
                "Atomic report",
                &spec,
                "approval",
                5,
                None,
            )?;
            let id = hash(format!("flow/{p}/{job}").as_bytes())[..32].to_owned();
            let path = crate::library::path(&app.root, &db, p, &id, "report")?;
            db.execute(
                "UPDATE jobs SET result=? WHERE id=?",
                params![json!({"text":"Fixture output"}).to_string(), job],
            )?;
            db.execute_batch("CREATE TRIGGER broken_event BEFORE INSERT ON events WHEN NEW.status='done' BEGIN SELECT RAISE(ABORT,'write failure'); END;")?;
            (job, id, path)
        };
        let request = json!({"project":p,"id":j,"consent":true});
        assert!(app.dispatch("flow.commit", &request).is_err());
        assert!(!path.try_exists()?);
        {
            let db = app.conn()?;
            assert!(!db.has_row("SELECT 1 FROM notes WHERE id=?", [&n])?);
            assert!(!db.has_row("SELECT 1 FROM search WHERE id=?", [&n])?);
            assert!(db.has_row("SELECT 1 FROM jobs WHERE id=? AND status='approval'", [&j])?);
            db.execute_batch("DROP TRIGGER broken_event")?;
        }
        assert_eq!(app.dispatch("flow.commit", &request)?["note"], n);
        assert!(path.try_exists()?);
        assert!(app.dispatch("flow.commit", &request).is_err());
        assert_eq!(
            app.conn()?.query_row(
                "SELECT count(*) FROM events WHERE job=? AND status='done'",
                [&j],
                |r| r.get::<_, i64>(0)
            )?,
            1
        );
        app.close();
        ensure!(app.wait_for_worker_exit(std::time::Duration::from_secs(2)));
        Ok(())
    }

    #[test]
    fn approvals_have_exactly_one_completion_event() -> Result<()> {
        let c = rusqlite::Connection::open_in_memory()?;
        c.execute_batch(
            "CREATE TABLE jobs(id TEXT,project TEXT,result TEXT,modified INTEGER,status TEXT);
            CREATE TABLE events(job TEXT,status TEXT,at INTEGER,info TEXT);
            INSERT INTO jobs VALUES('j','p','{}',0,'writing');",
        )?;
        assert!(finish_flow(&c, "other", "j", &json!({})).is_err());
        finish_flow(&c, "p", "j", &json!({"note":"n"}))?;
        assert!(finish_flow(&c, "p", "j", &json!({})).is_err());
        assert_eq!(
            c.query_row("SELECT count(*) FROM events", [], |row| row
                .get::<_, i64>(0))?,
            1
        );
        let spec = json!({"prompt":"QA","refs":[{"name":"Glossario"}],"settings":{"locale":"en"}});
        assert!(
            report_body(&spec, &json!({"metrics":{"total":12}}), "j", "sample")?.contains(
                "## Result\n\n```text\nsample\n```\n\n## Selected sources\n\n- `Glossario`"
            )
        );
        Ok(())
    }
    #[test]
    fn reports_link_only_known_notes_and_preserve_distinct_sources() {
        let a = "a".repeat(32);
        let b = "b".repeat(32);
        let c = "c".repeat(32);
        let spec = json!({"prompt":"[[Fake]]\n```ts","settings":{"locale":"en"},"refs":[
            {"type":"note","id":a,"name":"Tè"},
            {"type":"note","id":b,"name":"Tè"},
            {"type":"note","id":c,"name":"Serie [A]|B]]\n[[Falsa]]"},
            {"type":"file","id":a,"name":"Tè.txt"},
            {"type":"chat","id":b,"name":"[[Tè]]"},
            {"type":"note","name":"Glossario"},
            {"type":"note","id":"broken","name":"Legacy"},
            {"id":a,"name":"Unknown type"}
        ]});
        let body = report_body(
            &spec,
            &json!({"metrics":{"total":12}}),
            "j",
            "sample\n````\n[[Invented]]\n[Fake](False.md)\n~~~",
        )
        .unwrap();
        assert!(body.contains("`````text\nsample"));
        assert!(body.contains(&format!("- [[{a}|Tè]]\n- [[{b}|Tè]]")));
        assert!(body.contains(&format!("[[{c}|Serie ［A］｜B］］ ［［Falsa］］]]")));
        assert!(body.contains("- File · `Tè.txt`\n- Chat · `［［Tè］］`"));
        assert!(body.contains("- `Glossario`\n- `Legacy`\n- `Unknown type`"));
        let mut targets = Vec::new();
        crate::vault::visit_note_links(&body, |target, _| {
            targets.push(target.to_owned());
            true
        });
        assert_eq!(targets, [a, b, c]);
    }
}
