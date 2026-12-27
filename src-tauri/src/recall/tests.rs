use super::*;
use crate::{
    components::pin,
    local_cpu,
    media::locked_local_input,
    util::{file_hash, string},
};
use anyhow::{Context, Result, ensure};
use std::time::{Duration, Instant};

#[test]
#[ignore = "Explicit isolated E5 weights and verified CPU runtime. No project data."]
fn multilingual_cpu() -> Result<()> {
    let dir = std::env::var_os("EDEN_E5_FIXTURE").context("Missing E5 test fixture")?;
    let root = std::path::PathBuf::from(dir);
    ensure!(root.is_absolute() && root.ends_with(".local"));
    let item = pin(PACKAGE)?;
    let model = root.join("test-models").join(string(item, "file"));
    let locked = locked_local_input(&model)?;
    ensure!(file_hash(&model)? == item["id"], NOT_READY);
    let start = Instant::now();
    local_cpu::embeddings(
        &root.join("target/release/engine"),
        &model,
        &locked,
        start + Duration::from_secs(45),
        &|| false,
        |worker| {
            let notes = vector::encode(
                worker,
                &[
                    "The battery of the electric vehicle is recharged overnight using solar energy.",
                    "La biblioteca è aperta dal lunedì al venerdì dalle nove alle diciotto.",
                    "Wash the tomatoes, add garlic and basil, then simmer for fifteen minutes.",
                    "The telescope is used to photograph distant planets.",
                ],
                false,
            )?;
            let q = vector::encode(worker, &["Come si alimenta un'auto elettrica?"], true)?;
            let ranked = notes
                .iter()
                .map(|v| v.similarity(&q[0]))
                .collect::<Vec<_>>();
            println!(
                "Multilingual E5 · ranks {:?} in {} ms",
                ranked,
                start.elapsed().as_millis()
            );
            ensure!(ranked.iter().skip(1).all(|score| ranked[0] > *score));
            Ok(())
        },
    )?;
    exercise_project(&root, &model)
}

use crate::util::{new_id, now};
use std::path::Path;
fn start(path: &Path, engine: &Path) -> Result<Arc<Service>> {
    Service::open(
        path.join("Dati"),
        engine.to_path_buf(),
        false,
        Box::new(|_| {}),
    )
}
fn sample(app: &Service, s: &Value, title: &str, text: &str) -> Result<Value> {
    app.save_note(&json!({"project":s["project"],"title":title,"content":text}))
}
fn args(s: &Value) -> Value {
    json!({"project":s["project"],"chat":s["chat"],"operation":new_id()})
}
fn status(app: &Service, s: &Value) -> Result<Value> {
    Ok(app.recall_action("recall.status", &args(s))?["index"].clone())
}
fn snapshot_text(app: &Service, s: &Value, word: &str) -> Result<Value> {
    let mut a = args(s);
    a["query"] = json!(word);
    a["semantic"] = json!(false);
    app.recall_action("recall.find", &a)
}
fn take(app: &Service, s: &Value, hit: &Value) -> Result<Value> {
    let mut a = hit.clone();
    a["project"] = s["project"].clone();
    a["chat"] = s["chat"].clone();
    a["consent"] = json!(true);
    app.recall_action("recall.take", &a)
}

fn exercise_project(root: &Path, model: &Path) -> Result<()> {
    let dir = tempfile::tempdir()?;
    let engine = root.join("target/release/engine");
    let app = start(dir.path(), &engine)?;
    let dest = app.download_path(pin(PACKAGE)?)?;
    assert!(!dest.try_exists()?);
    std::fs::copy(model, &dest)?;
    let s = app.snapshot()?;
    let correct = sample(
        &app,
        &s,
        "Charging",
        "The battery of the electric vehicle is recharged overnight using solar energy.\n\t𝒜",
    )?;
    sample(
        &app,
        &s,
        "Orari",
        "La biblioteca apre alle nove il lunedì e chiude alle diciotto il venerdì.",
    )?;
    sample(
        &app,
        &s,
        "Pasta",
        "Garlic, tomatoes, olive oil and basil go into this traditional family recipe.",
    )?;
    let hidden = sample(&app, &s, "Veicolo", "Come si alimenta un'auto elettrica?")?;
    app.library(
        "note.toggle",
        &json!({"project":s["project"],"id":hidden["id"],"field":"excluded"}),
    )?;
    let mut a = args(&s);
    let initial = status(&app, &s)?;
    assert_eq!(initial["eligible"], 3);
    a["revision"] = initial["revision"].clone();
    a["consent"] = json!(true);
    a["days"] = json!(30);
    let indexed = app
        .recall_action("recall.index", &a)
        .context("Index three eligible passages")?;
    assert_eq!(indexed["complete"], 3);
    drop(app);
    let app = start(dir.path(), &engine)?;
    let s = app.snapshot()?;
    assert_eq!(status(&app, &s)?, indexed);
    let mut query = args(&s);
    query["semantic"] = json!(true);
    query["revision"] = indexed["revision"].clone();
    query["query"] = json!("Come si alimenta un'auto elettrica?");
    let result = app
        .recall_action("recall.find", &query)
        .context("Retrieve after restart")?;
    let first = &result["hits"][0];
    assert_eq!(first["id"], correct["id"]);
    assert!(
        !result["hits"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["id"] == hidden["id"])
    );
    assert_eq!(take(&app, &s, first)?["text"], first["text"]);
    a["revision"] = indexed["revision"].clone();
    assert_eq!(app.recall_action("recall.clear", &a)?["removed"], 3);
    assert_eq!(status(&app, &s)?["passages"], 0);
    assert!(take(&app, &s, first).is_err());
    let mut disguised = first.clone();
    disguised["similarity"] = Value::Null;
    assert!(take(&app, &s, &disguised).is_err());
    println!(
        "Actual index, offline reopen, Italian to English retrieval, exclusion and clearing OK"
    );
    Ok(())
}

#[test]
fn literal_results_enforce_provenance_after_an_edit_or_project_change() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = start(dir.path(), dir.path())?;
    let s = app.snapshot()?;
    let n = sample(
        &app,
        &s,
        "Città",
        &format!("{}Tisana e limone", "🙂 prova\n".repeat(150)),
    )?;
    sample(&app, &s, "Diverso", "Bianco")?;
    let result = snapshot_text(&app, &s, "limone")?;
    let row = &result["hits"][0];
    assert_eq!(row["id"], n["id"]);
    assert!(row["start"].as_u64().unwrap() > 0);
    assert!(string(row, "text").contains("limone"));
    assert_eq!(take(&app, &s, row)?["text"], row["text"]);
    let mut different = row.clone();
    different["start"] = json!(0);
    assert!(take(&app, &s, &different).is_err());
    let mut other = s.clone();
    other["project"] = json!(new_id());
    assert!(snapshot_text(&app, &other, "limone").is_err());
    assert!(take(&app, &other, row).is_err());
    app.save_note(&json!({"project":s["project"],"id":n["id"],"rev":1,"kind":"note","title":"Città","content":"new"}))?;
    assert!(take(&app, &s, row).is_err());
    assert!(
        snapshot_text(&app, &s, "limone")?["hits"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    assert!(
        snapshot_text(&app, &s, "*** OR + ()")?["hits"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    Ok(())
}

fn fake(input: &[&str]) -> Result<Value> {
    let mut v = vec![0.; 384];
    v[0] = 1.;
    let rows = input
        .iter()
        .enumerate()
        .map(|(i, _)| json!({"index":i,"embedding":v}))
        .collect::<Vec<_>>();
    Ok(json!({"data":rows}))
}
#[test]
fn expiry_clear_exclusion_and_reindex_do_not_retain_stale_vectors() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = start(dir.path(), dir.path())?;
    let s = app.snapshot()?;
    let p = id(&s, "project")?;
    let item = sample(&app, &s, "Fonte", "contesto ".repeat(120).as_str())?;
    let mut a = args(&s);
    a["days"] = json!(0);
    assert!(app.recall_action("recall.index", &a).is_err());
    let mut db = app.conn()?;
    let build = |db: &Connection| index::Batch::prepare(&app, db, p, index::inventory(db, p)?, 30);
    let batch = build(&db)?;
    let vectors = batch.encode(&mut fake)?;
    assert!(batch.commit(&app, &mut db, p, &vectors, || true).is_err());
    let first = build(&db)?.commit(&app, &mut db, p, &vectors, || false)?;
    assert_eq!(first["complete"], 1);
    assert_eq!(first["bytes"], first["covered"]);
    assert!(first["passages"].as_u64().unwrap() > 1);
    db.execute("UPDATE recall_vectors SET expires=?", [now() - 1])?;
    assert_eq!(index::inventory(&db, p)?.status()["passages"], 0);
    build(&db)?.commit(&app, &mut db, p, &vectors, || false)?;
    drop(db);
    app.library(
        "note.toggle",
        &json!({"project":p,"id":item["id"],"field":"excluded"}),
    )?;
    assert_eq!(status(&app, &s)?["passages"], 0);
    assert!(
        snapshot_text(&app, &s, "contesto")?["hits"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    let db = app.conn()?;
    assert_eq!(
        db.query_row("SELECT count(*) FROM recall_vectors", [], |row| row
            .get::<_, i64>(0))?,
        0
    );
    Ok(())
}
#[test]
fn update_or_disk_change_during_a_batch_invalidates_the_commit() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = start(dir.path(), dir.path())?;
    let s = app.snapshot()?;
    let p = id(&s, "project")?;
    let note = sample(&app, &s, "Riferimento", "Esempio uno")?;
    let db = app.conn()?;
    let batch = index::Batch::prepare(&app, &db, p, index::inventory(&db, p)?, 0)?;
    let vectors = batch.encode(&mut fake)?;
    drop(db);
    sample(&app, &s, "Nuova nota", "Esempio due")?;
    let mut db = app.conn()?;
    assert!(batch.commit(&app, &mut db, p, &vectors, || false).is_err());
    let retry = index::Batch::prepare(&app, &db, p, index::inventory(&db, p)?, 0)?;
    let vectors = retry.encode(&mut fake)?;
    let path = crate::library::path(&app.root, &db, p, id(&note, "id")?, "note")?;
    std::fs::write(path, "External edit")?;
    assert!(retry.commit(&app, &mut db, p, &vectors, || false).is_err());
    assert_eq!(index::inventory(&db, p)?.status()["passages"], 0);
    Ok(())
}
