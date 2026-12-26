use super::*;
use crate::{connectors, delegation, store};

const MODEL: &str = "Modello mancante o contesto superiore al limite dichiarato";
const FORWARD: &str = "Il testo supera il limite della routine. Riduci la nota o la risposta.";

fn model(db: &Connection, cfg: &Value) -> Result<Value> {
    rows(
        db,
        "SELECT id,name,bytes,installed,context,architecture FROM models WHERE id=? AND context>=?",
        params![string(cfg, "model"), cfg["context"].as_i64()],
    )?
    .pop()
    .context(MODEL)
}

// Do not propagate arbitrary profile fields (tools, URLs, credentials, etc.).
fn local_settings(source: &Value) -> Result<Value> {
    let mut cfg = json!({"mode":"Diretta"});
    for key in [
        "model",
        "context",
        "limit",
        "budget",
        "temperature",
        "seed",
        "backend",
        "preset",
        "task",
        "locale",
        "instructions",
    ] {
        if let Some(value) = source.get(key) {
            ensure!(
                value.is_string() || value.is_number() || value.is_null(),
                BAD
            );
            cfg[key] = value.clone();
        }
    }
    store::validate_options(&cfg)?;
    Ok(cfg)
}

pub(super) fn build(db: &Connection, p: &str, a: &Value, note: Value) -> Result<Value> {
    let goal = required(a, "goal", 8000).context(BAD)?;
    let save = a["saveNote"].as_bool().context(BAD)?;
    let steps = a["steps"].as_array().context(BAD)?;
    ensure!((1..=8).contains(&steps.len()), BAD);
    ensure!(
        if a["note"].is_null() {
            note.is_null()
        } else {
            a["note"] == note["id"] && note["text"].is_string()
        },
        REVIEW
    );
    let mut cards = Vec::new();
    let mut settings = Vec::new();
    let mut models = Vec::new();
    for entry in steps {
        ensure!(entry.as_object().is_some_and(|o| o.len() == 2), BAD);
        let task = required(entry, "task", 4000).context(BAD)?;
        let agent = required(entry, "agent", 32).context(BAD)?;
        if !matches!(agent, "A01" | "A02" | "A03" | "A04" | "A05" | "A06") {
            id(entry, "agent").context(BAD)?;
        }
        let (name, source) = delegation::profile(db, p, agent)?;
        let cfg = local_settings(&source)?;
        let meta = model(db, &cfg)?;
        ensure!(
            cfg["limit"].as_u64().context(BAD)? < cfg["budget"].as_u64().context(BAD)?,
            BUDGET
        );
        cards.push(json!({
            "agent":agent,"name":name,"task":task,"model":cfg["model"],"modelName":meta["name"],
            "context":cfg["context"],"limit":cfg["limit"],"system":jobs::task_prompt(&cfg)
        }));
        settings.push(cfg);
        models.push(meta);
    }
    Ok(json!({
        "header":{"project":p, "goal":goal, "note":note, "saveNote":save,
                  "budget":settings[0]["budget"],"priority":PRIORITY,"steps":cards},
        "settings":settings,"models":models,
        "format":1, "permissions":{"network":false,"tools":false,"overwrite":false,
                                 "input":"step-one","handoff":"previous-only","newReport":save}
    }))
}

pub(super) fn fingerprint(plan: &Value) -> String {
    hash(plan.to_string().as_bytes())
}

fn message(head: &Value, index: usize, previous: Option<&str>) -> Result<String> {
    let request = format!(
        "{}\n\n{}",
        string(head, "goal"),
        string(&head["steps"][index], "task")
    );
    let mut sources = Vec::new();
    if let Some(body) = previous {
        ensure!(
            index > 0 && !body.trim().is_empty() && body.len() <= 256_000,
            FORWARD
        );
        sources.push(json!({"name":format!("Step {index}"),"text":body}));
    } else {
        ensure!(index == 0, BAD);
        let note = &head["note"];
        if !note.is_null() {
            sources.push(json!({"name":note["title"],"text":note["text"]}));
        }
    }
    // Same JSON framing and untrusted-data instruction as ordinary attachments.
    // Previous output can never become a system message, agent or file name.
    let text = connectors::reference_prompt(&request, &sources);
    ensure!(text.len() <= 256_000 && !text.contains('\0'), FORWARD);
    Ok(text)
}

pub(super) fn start(
    db: &Connection,
    p: &str,
    mut plan: Value,
    digest: &str,
    epoch: u64,
) -> Result<String> {
    current(db, p)?;
    ensure!(
        plan["header"]["project"] == p && fingerprint(&plan) == digest,
        REVIEW
    );
    ensure!(
        !db.has_row(
            "SELECT 1 FROM jobs WHERE project=? AND kind='routine' AND
                 status IN ('queued','running','writing') AND json_extract(spec,'$.chainKey')=?",
            [p, digest],
        )?,
        DUPLICATE
    );
    let run = new_id();
    let prompt = message(&plan["header"], 0, None)?;
    // The full approved note belongs only to the first prompt. Later steps only
    // need the public source locator and frozen agent settings.
    if let Some(note) = plan["header"]["note"].as_object_mut() {
        note.remove("text");
    }
    for card in plan["header"]["steps"].as_array_mut().context(BAD)? {
        card.as_object_mut().context(BAD)?.remove("system");
    }
    let spec = json!({"routine":run,"routineEpoch":epoch,"chainKey":digest});
    enqueue(db, &plan, &spec, 0, 0, prompt)?;
    Ok(run)
}

fn enqueue(
    db: &Connection,
    plan: &Value,
    run: &Value,
    index: usize,
    spent: u64,
    prompt: String,
) -> Result<()> {
    let header = &plan["header"];
    let project = id(header, "project")?;
    let parent = id(run, "routine")?;
    let card = &header["steps"][index];
    let mut settings = plan["settings"][index].clone();
    let remaining = header["budget"]
        .as_u64()
        .context(BAD)?
        .checked_sub(spent)
        .context(BUDGET)?;
    ensure!(remaining > settings["limit"].as_u64().context(BAD)?, BUDGET);
    // runtime::generate checks the exact tokenized prompt and maximum output
    // against this remaining amount immediately before inference.
    settings["budget"] = json!(remaining);
    store::validate_options(&settings)?;
    let identity = &plan["models"][index];
    ensure!(model(db, &settings)? == *identity, MODEL);
    ensure!(
        !db.has_row(
            "SELECT 1 FROM jobs WHERE project=? AND parent=? AND kind='routine'
               AND json_extract(spec,'$.routineIndex')=?",
            params![project, parent, index as i64],
        )?,
        DUPLICATE
    );
    let mut spec = json!({
        "routine":parent,"routineIndex":index,"routineEpoch":run["routineEpoch"],
        "chainKey":run["chainKey"],"spent":spent,"identity":identity,
        "agent":card["agent"],"name":card["name"],"settings":settings,
        "prompt":prompt,"refs":[]
    });
    if index == 0 {
        spec["frozen"] = plan.clone();
    }
    jobs::queue(
        db,
        project,
        None,
        "routine",
        string(card, "task"),
        &spec,
        "queued",
        PRIORITY,
        Some(parent),
    )?;
    Ok(())
}

pub(super) fn check_model(db: &Connection, spec: &Value) -> Result<()> {
    let cfg = &spec["settings"];
    ensure!(model(db, cfg)? == spec["identity"], MODEL);
    ensure!(
        !spec["connection"].is_string()
            && spec["refs"] == json!([])
            && spec["message"].is_null()
            && spec["history"].is_null(),
        BAD
    );
    Ok(())
}

pub(super) fn advance(db: &Connection, job: &Value, result: &Value) -> Result<bool> {
    let spec = &job["spec"];
    let p = id(job, "project")?;
    let run = id(spec, "routine")?;
    let frozen: String = db.query_row(
        "SELECT json_extract(spec,'$.frozen') FROM jobs WHERE project=? AND parent=? AND kind='routine'
           AND json_extract(spec,'$.routineIndex')=0 AND json_extract(spec,'$.chainKey')=?",
        params![p, run, string(spec, "chainKey")],
        |r| r.get(0),
    )?;
    let plan = parse(&frozen);
    let header = &plan["header"];
    let index = spec["routineIndex"].as_u64().context(BAD)? as usize;
    let count = header["steps"].as_array().context(BAD)?.len();
    ensure!(
        plan["format"] == 1 && header["project"] == p && index < count && count <= 8,
        BAD
    );
    let body = string(result, "text");
    ensure!(
        !body.trim().is_empty() && body.len() <= 2_000_000 && !body.contains('\0'),
        FORWARD
    );
    let metrics = &result["metrics"];
    ensure!(metrics["model"] == spec["settings"]["model"], MODEL);
    ensure!(
        matches!(string(metrics, "finish"), "" | "stop" | "eos"),
        "Risposta incompleta. Nessun altro passaggio avviato."
    );
    let used = metrics["total"]
        .as_u64()
        .filter(|n| *n > 0)
        .context(BUDGET)?;
    let prompt = metrics["prompt"].as_u64().context(BUDGET)?;
    let output = metrics["output"].as_u64().unwrap_or(0);
    ensure!(
        output <= spec["settings"]["limit"].as_u64().context(BAD)?
            && prompt.checked_add(output).context(BUDGET)? <= used,
        BUDGET
    );
    let spent = spec["spent"]
        .as_u64()
        .context(BAD)?
        .checked_add(used)
        .context(BUDGET)?;
    ensure!(spent <= header["budget"].as_u64().context(BAD)?, BUDGET);
    if index + 1 == count {
        return Ok(header["saveNote"] == true && plan["permissions"]["newReport"] == true);
    }
    let prompt = message(header, index + 1, Some(body))?;
    enqueue(db, &plan, spec, index + 1, spent, prompt)?;
    Ok(false)
}
