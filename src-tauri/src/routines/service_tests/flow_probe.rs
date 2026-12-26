//! Node Studio, from a real reviewed note to a durable, versioned report.
use super::{
    cpu_probe::{Trial, exercise},
    *,
};

const TITLE: &str = "Synthetic flow report";
const PROMPT: &str = "Read the note. Reply with only the identifier it contains.";

fn graph(model: &str) -> Value {
    let mut nodes = Vec::new();
    for (key, kind, value, x, y) in [
        ("01", "input", "Da nota", 0, 0),
        ("02", "model", "Dal progetto", 0, 180),
        ("03", "memory", "Note selezionate", 0, 360),
        ("04", "agent", "Ricerca", 300, 160),
        ("05", "check", "Controlla fonti", 600, 0),
        ("06", "approve", "Revisione umana", 600, 180),
        ("07", "dest", "Report Markdown", 600, 360),
    ] {
        let mut data = json!({"kind":kind,"value":value});
        if kind == "model" {
            data["model"] = json!(model);
        }
        nodes.push(json!({"id":key,"type":"carbon","position":{"x":x,"y":y},"data":data}));
    }
    let edges: Vec<_> = [
        ("01", "04", "text"),
        ("02", "04", "model"),
        ("03", "04", "memory"),
        ("04", "05", "text"),
        ("05", "06", "text"),
        ("06", "07", "text"),
    ]
    .into_iter()
    .map(|(from, to, port)| {
        json!({
            "id":format!("{from}-{port}-{to}"),"type":"wire","source":from,"target":to,
            "sourceHandle":port,"targetHandle":port
        })
    })
    .collect();
    json!({"schemaVersion":1,"context":1024,"nodes":nodes,"edges":edges})
}

fn prepare(trial: &Trial, input: &Value) -> Result<Value> {
    let review = trial.app.dispatch("flow.prepare", input)?;
    let ticket = id(&review, "ticket")?;
    let mut settings = trial.snapshot()?["settings"].clone();
    settings["task"] = json!("Ricerca");
    ensure!(review["project"] == trial.project && review["name"] == TITLE);
    ensure!(
        review["model"] == trial.model
            && review["context"] == 1024
            && review["limit"] == 48
            && review["budget"] == 2048
    );
    ensure!(review["sources"] == 1 && review["destination"] == "Report Markdown");
    ensure!(review["instructions"] == jobs::task_prompt(&settings));
    ensure!(
        review["inputEstimate"]
            .as_u64()
            .is_some_and(|tokens| tokens > 0)
    );
    ensure!(
        review["expiresIn"]
            .as_u64()
            .is_some_and(|seconds| seconds > 0 && seconds <= 300)
    );
    let mut request = input.clone();
    request["ticket"] = json!(ticket);
    Ok(request)
}

fn only_source(view: &Value, source: &str) -> Result<()> {
    let notes = view["notes"].as_array().context("Missing note list")?;
    ensure!(
        notes.len() == 1 && notes[0]["id"] == source && notes[0]["rev"] == 1,
        "The draft must not create or alter a note before approval"
    );
    Ok(())
}

fn verify_report(trial: &Trial, job: &str, report: &str, expected: &str, rev: i64) -> Result<()> {
    let app = &trial.app;
    let project = trial.project.as_str();
    let source = id(&trial.input, "note")?;
    ensure!(source != report);
    let view = trial.snapshot()?;
    let jobs = view["jobs"].as_array().context("Missing jobs")?;
    ensure!(jobs.len() == 1 && jobs[0]["id"] == job && jobs[0]["status"] == "done");
    ensure!(jobs[0]["result"]["note"] == report && jobs[0]["attempt"] == 1);
    ensure!(
        view["notes"]
            .as_array()
            .is_some_and(|notes| notes.len() == 2)
    );
    let before = app.dispatch("note.read", &json!({"project":project,"id":source}))?;
    ensure!(before["rev"] == 1 && before["content"] == SOURCE);
    let saved = app.dispatch("note.read", &json!({"project":project,"id":report}))?;
    ensure!(saved["kind"] == "report" && saved["rev"] == rev && saved["title"] == TITLE);
    ensure!(saved["content"] == expected);
    let links = app.dispatch("note.links", &json!({"project":project}))?;
    ensure!(
        links.as_array().is_some_and(|edges| edges
            .iter()
            .any(|edge| edge["from"] == report && edge["to"] == source)),
        "Missing report backlink to source"
    );
    let path = library::path(&app.root, &*app.conn()?, project, report, "report")?;
    ensure!(path.starts_with(&app.root));
    checked_file(&path)?;
    ensure!(file_hash(&path)? == saved["hash"]);
    let markdown = fs::read_to_string(path)?;
    ensure!(markdown.starts_with(&format!("---\nid: {report}\nprogetto_id: {project}\n")));
    ensure!(markdown.contains(&format!("\nversione: {rev}\n")));
    ensure!(markdown.ends_with(&format!("\n{expected}\n")));
    trial.events(job, &["queued", "running", "approval", "done"])
}

fn run(trial: &mut Trial) -> Result<()> {
    let project = trial.project.clone();
    let source = id(&trial.input, "note")?.to_owned();
    let note = trial
        .app
        .dispatch("note.read", &json!({"project":project,"id":source}))?;
    ensure!(note["content"] == SOURCE && note["rev"] == 1 && note["title"] == "Fixture");
    let refs = json!([{"id":source,"type":"note","name":note["title"],"rev":note["rev"]}]);
    let graph = graph(&trial.model);
    let preview = trial.app.dispatch("flow.validate", &json!({
        "project":project, "graph":graph, "sample":"Synthetic result", "sampleSource":true, "measure":refs
    }))?;
    ensure!(preview["blockers"] == json!([]) && preview["sample"]["ok"] == true);
    ensure!(preview["order"] == json!(["01", "02", "03", "04", "05", "06", "07"]));
    ensure!(preview["sourceBytes"] == SOURCE.len() as u64 && preview["approval"] == true);
    ensure!(preview["destination"] == "Report Markdown");
    let view = trial.snapshot()?;
    only_source(&view, &source)?;
    let cfg = &view["settings"];
    let mut review = json!({});
    for key in [
        "model",
        "limit",
        "budget",
        "temperature",
        "backend",
        "context",
        "instructions",
    ] {
        review[key] = cfg[key].clone();
    }
    let input = json!({"project":project,"graph":graph,"refs":refs,
        "name":TITLE,"review":review,"prompt":PROMPT});
    let mut stale = input.clone();
    stale["refs"][0]["rev"] = json!(2);
    ensure!(
        trial.app.dispatch("flow.prepare", &stale).is_err(),
        "Stale source accepted"
    );
    let mut changed = input.clone();
    changed["review"]["limit"] = json!(49);
    ensure!(
        trial.app.dispatch("flow.prepare", &changed).is_err(),
        "Unreviewed limit accepted"
    );
    changed["review"] = Value::Null;
    ensure!(
        trial.app.dispatch("flow.prepare", &changed).is_err(),
        "Missing review accepted"
    );
    let unconfirmed = prepare(trial, &input)?;
    ensure!(
        trial.app.dispatch("flow.submit", &unconfirmed).is_err(),
        "Missing launch consent"
    );
    let mut unticketed = input.clone();
    unticketed["consent"] = json!(true);
    ensure!(
        trial.app.dispatch("flow.submit", &unticketed).is_err(),
        "Missing review ticket"
    );
    let mut substituted = prepare(trial, &input)?;
    substituted["prompt"] = json!("Different synthetic request.");
    substituted["consent"] = json!(true);
    ensure!(
        trial.app.dispatch("flow.submit", &substituted).is_err(),
        "Prompt changed after review"
    );
    let mut confirmed = prepare(trial, &input)?;
    confirmed["consent"] = json!(true);
    trial.idle()?;
    let submitted = trial.app.dispatch("flow.submit", &confirmed)?;
    let job = id(&submitted, "id")?;
    let pending = trial.wait(job, "flow", "approval")?;
    ensure!(pending["spec"]["graph"] == graph && pending["spec"]["steps"] == preview["steps"]);
    ensure!(pending["spec"]["reviewedRefs"] == refs);
    ensure!(
        pending["spec"]["destination"] == "Report Markdown" && pending["spec"]["approval"] == true
    );
    ensure!(pending["spec"]["rule"] == "Controlla fonti" && pending["spec"]["role"] == "Ricerca");
    let request = connectors::reference_prompt(PROMPT, &[json!({"name":"Fixture","text":SOURCE})]);
    ensure!(
        pending["spec"]["digest"] == connectors::digest(&request, &pending["spec"]["settings"])
    );
    ensure!(pending["result"]["note"].is_null());
    let generated = required(&pending["result"], "text", 2_000_000)?;
    let mut commit = json!({"project":project,"id":job});
    ensure!(
        trial.app.dispatch("flow.commit", &commit).is_err(),
        "Missing destination consent"
    );
    let draft = trial.snapshot()?;
    only_source(&draft, &source)?;
    ensure!(
        draft["jobs"]
            .as_array()
            .is_some_and(|jobs| jobs.len() == 1 && jobs[0] == pending)
    );
    ensure!(!draft.to_string().contains(string(&confirmed, "ticket")));
    trial.events(job, &["queued", "running", "approval"])?;

    commit["consent"] = json!(true);
    let output = trial.app.dispatch("flow.commit", &commit)?;
    let report = id(&output, "note")?;
    ensure!(
        output["text"] == pending["result"]["text"]
            && output["metrics"] == pending["result"]["metrics"]
    );
    ensure!(
        trial.app.dispatch("flow.commit", &commit).is_err(),
        "Approval was reusable"
    );
    ensure!(
        trial.app.dispatch("flow.submit", &confirmed).is_err(),
        "Launch ticket was reusable"
    );
    let saved = trial
        .app
        .dispatch("note.read", &json!({"project":project,"id":report}))?;
    let original = string(&saved, "content");
    ensure!(original.contains(&format!(
        "## Goal\n\n{}\n\n## Result\n\n{}\n\n",
        crate::library::report_literal(PROMPT).unwrap(),
        crate::library::report_literal(generated).unwrap()
    )));
    ensure!(original.contains(&format!("- [[{source}|Fixture]]")));
    ensure!(original.contains(&format!("- Job {job}\n")));
    ensure!(original.contains(&format!(
        "- Measured tokens {}\n",
        output["metrics"]["total"]
    )));
    verify_report(trial, job, report, original, 1)?;

    // An explicit edit in the disposable project exercises the version archive
    // as well as the current Markdown file. The job output remains unchanged.
    let revised = format!("{original}\nReviewed in the synthetic workspace.\n");
    let edit = json!({"project":project,"id":report,"rev":1,"kind":"report",
        "title":TITLE,"content":revised});
    ensure!(trial.app.dispatch("note.save", &edit)?["rev"] == 2);
    ensure!(
        trial.app.dispatch("note.save", &edit).is_err(),
        "Stale note edit accepted"
    );
    trial.reopen()?;
    verify_report(trial, job, report, &revised, 2)?;
    let previous = trial.app.dispatch(
        "note.history",
        &json!({
            "project":project,"id":report,"rev":2,"version":1
        }),
    )?;
    ensure!(previous["content"] == original && previous["rev"] == 1 && previous["title"] == TITLE);
    ensure!(trial.snapshot()?["jobs"][0]["result"] == output);
    ensure!(trial.app.dispatch("flow.commit", &commit).is_err());
    ensure!(trial.app.runtime.status().is_null());
    Ok(())
}

#[test]
#[ignore = "Explicit reviewed flow, approved GGUF and one local CPU thread. See cpu_probe."]
fn reviewed_note_to_report_cpu() -> Result<()> {
    exercise(run)
}
