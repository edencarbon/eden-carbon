use super::*;
use std::sync::Arc;

fn start(home: &std::path::Path) -> Result<Arc<Service>> {
    Service::open(
        home.join("Dati"),
        home.join("engine"),
        false,
        Box::new(|_| {}),
    )
}

#[test]
fn review_rename_all_links_then_reject_stale_or_unapproved_changes() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = start(dir.path())?;
    let s = app.snapshot()?;
    let project = id(&s, "project")?;
    let subject = app.save_note(&json!({"project":project,"title":"Tè","content":"originale"}))?;
    let uid = id(&subject, "id")?;
    let body = format!(
        "{}[[Tè#Origine|leggi]] [scheda](T%C3%A8.md#Origine) [[Infuso]] [[{uid}|fisso]]\n`[[Tè]]` [esterno](https://example.invalid/Tè.md) \n```\n[[Tè]]\n```\n\\[[Tè]]",
        "[[Altro]] ".repeat(201)
    );
    let source = app.save_note(&json!({"project":project,"title":"Indice","content":body}))?;
    let hidden = app.save_note(&json!({"project":project,"title":"Storico","content":"[[Tè]]"}))?;
    app.library(
        "note.toggle",
        &json!({"project":project,"id":hidden["id"],"field":"archived"}),
    )?;
    let mut arg = json!({"project":project,"id":uid,"kind":"note","title":"Infuso","rev":1,"content":"nuovo"});
    let plan = app.library("note.rename.preview", &arg)?;
    assert_eq!(plan["lost"], 3);
    assert_eq!(plan["gained"], 1);
    assert_eq!(plan["archived"], 1);
    assert_eq!(plan["affected"], 2);
    assert!(app.save_note(&arg).is_err());
    arg["rename"] = json!({"digest":plan["digest"],"consent":false});
    assert!(app.save_note(&arg).is_err());
    arg["rename"]["consent"] = json!(true);
    arg["content"] = json!("un altro testo");
    assert!(app.save_note(&arg).is_err());
    arg["content"] = json!("nuovo");
    let edit = json!({"project":project,"id":source["id"],"kind":"note","title":"Indice","rev":1,"content":format!("{body}\nAltra riga")});
    app.save_note(&edit)?;
    assert!(app.save_note(&arg).is_err());
    assert_eq!(app.library("note.read", &arg)?, subject);
    let next = app.library("note.rename.preview", &arg)?;
    assert_ne!(plan["digest"], next["digest"]);
    arg["rename"]["digest"] = next["digest"].clone();
    let file = path(
        &app.root,
        &*app.conn()?,
        project,
        id(&source, "id")?,
        "note",
    )?;
    let bytes = fs::read(&file)?;
    fs::write(&file, b"Updated outside")?;
    assert!(app.save_note(&arg).is_err());
    assert_eq!(fs::read(&file)?, b"Updated outside");
    assert_eq!(app.library("note.read", &arg)?["rev"], 1);
    fs::write(&file, &bytes)?;
    assert_eq!(app.save_note(&arg)?["rev"], 2);
    assert_eq!(fs::read(&file)?, bytes);
    let graph = app.library("note.links", &json!({"project":project,"summary":true}))?;
    assert_eq!(graph["truncated"], false);
    let refs = graph["links"].as_array().unwrap();
    assert_eq!(refs.len(), 205);
    assert_eq!(refs[201]["to"], Value::Null);
    assert_eq!(refs[203]["to"], uid);
    assert_eq!(refs[204]["to"], uid);
    assert_eq!(
        app.library("search", &json!({"project":project,"q":"nuovo"}))?["notes"][0]["id"],
        uid
    );
    Ok(())
}

#[test]
fn collision_preview_sequence_and_project_isolation() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = start(dir.path())?;
    let s = app.snapshot()?;
    let p = id(&s, "project")?;
    let other = s["projects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] != p)
        .unwrap();
    let target = app.save_note(&json!({"project":p,"title":"A","content":"first"}))?;
    let uid = id(&target, "id")?;
    app.save_note(&json!({"project":p,"title":"A","content":"second"}))?;
    app.save_note(&json!({"project":p,"title":uid,"content":"not the ID"}))?;
    app.save_note(&json!({"project":p,"title":"B","content":format!("[[A]] [[{uid}]] [[Memoria/{uid}.md]] [l](../Memoria/{uid}.md) [[C]]")}))?;
    app.save_note(&json!({"project":other["id"],"title":"B","content":"[[A]]"}))?;
    let mut args =
        json!({"project":p,"id":uid,"title":"C","kind":"note","rev":1,"content":"first"});
    let plan = app.library("note.rename.preview", &args)?;
    assert_eq!(plan["count"], 2);
    assert_eq!(plan["gained"], 2);
    assert_eq!(plan["affected"], 1);
    let links = app.library("note.links", &args)?;
    assert_eq!(links[0]["to"], Value::Null);
    for i in 1..=3 {
        assert_eq!(links[i]["to"], uid);
    }
    args["project"] = other["id"].clone();
    assert!(app.library("note.rename.preview", &args).is_err());
    assert!(app.library("note.history", &args).is_err());
    Ok(())
}

#[test]
fn history_paginates_and_restores_as_a_new_revision_after_restart() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = start(dir.path())?;
    let s = app.snapshot()?;
    let p = id(&s, "project")?;
    let first = app.save_note(&json!({"project":p,"title":"Origine","content":"tè verde"}))?;
    let uid = id(&first, "id")?;
    let mut arg = json!({"project":p,"id":uid,"kind":"note","title":"Modificata"});
    for i in 1..=27 {
        arg["rev"] = json!(i);
        arg["content"] = json!(format!("Versione {}", i + 1));
        app.save_note(&arg)?;
    }
    app.close();
    assert!(app.wait_for_worker_exit(std::time::Duration::from_secs(2)));
    drop(app);
    let app = start(dir.path())?;
    assert!(app.library("note.history", &arg).is_err());
    arg["rev"] = json!(28);
    let page = app.library("note.history", &arg)?;
    assert_eq!(page["items"].as_array().unwrap().len(), 20);
    assert_eq!(page["more"], true);
    assert!(page["items"][0].get("content").is_none());
    arg["before"] = page["items"][19]["rev"].clone();
    let older = app.library("note.history", &arg)?;
    assert_eq!(older["more"], false);
    assert_eq!(older["items"][6]["title"], first["title"]);
    assert_eq!(older["items"][6]["modified"], first["modified"]);
    arg["version"] = json!(1);
    let old = app.library("note.history", &arg)?;
    assert_eq!(old["content"], first["content"]);
    arg["content"] = old["content"].clone();
    arg["title"] = old["title"].clone();
    let saved = app.save_note(&arg)?;
    assert_eq!(saved["rev"], 29);
    assert_eq!(saved["title"], first["title"]);
    assert!(app.library("note.history", &arg).is_err());
    arg["rev"] = json!(29);
    arg["version"] = json!(28);
    assert_eq!(app.library("note.history", &arg)?["content"], "Versione 28");
    Ok(())
}
