use super::*;
fn open(root: &Path) -> Result<std::sync::Arc<Service>> {
    Service::open(
        root.join("Dati"),
        root.join("engine"),
        false,
        Box::new(|_| {}),
    )
}
fn example(root: &Path) -> Result<PathBuf> {
    let d = root.join("Città");
    for part in ["A", "B", ".obsidian/plugins", "Allegati", "scripts"] {
        fs::create_dir_all(d.join(part))?;
    }
    fs::write(
        d.join("A/Tè.md"),
        "Nota prima [[../B/Tè#Inizio|vedi]]\n\n![file](../Allegati/Foto%20uno.png)",
    )?;
    fs::write(d.join("B/Tè.md"), "## Inizio\nSeconda nota")?;
    fs::write(
        d.join("Indice.md"),
        "[[Tè]] e [seconda](B/T%C3%A8.md)\n```\n[[A/Tè]]\n```\n",
    )?;
    fs::write(
        d.join("Mappa.canvas"),
        serde_json::to_vec(
            &json!({"nodes":[{"id":"a","type":"file","file":"B/Tè.md","x":0,"y":0,"width":200,"height":120,"ignored":true}],"edges":[]}),
        )?,
    )?;
    fs::write(
        d.join("Allegati/Foto uno.png"),
        b"\x89PNG\r\n\x1a\nTEST-ONLY",
    )?;
    fs::write(d.join("Allegati/indice.txt"), "Testo semplice")?;
    fs::write(d.join("Allegati/errore.pdf"), "Documento non valido")?;
    fs::write(d.join("bad.canvas"), r#"{"nodes":[null]}"#)?;
    fs::write(d.join("script.js"), "do not use")?;
    fs::write(d.join("scripts/ignored.md"), "do not import")?;
    fs::write(d.join(".obsidian/plugins/ignored.md"), "do not import")?;
    Ok(d)
}
fn copy(app: &Service, p: &str, preview: &Value) -> Result<Value> {
    app.vault_action(
        "vault.copy",
        &json!({"ticket":preview["ticket"],"project":p,"name":preview["name"],"consent":true}),
    )
}

#[test]
fn vault_copy_keeps_the_preview_and_desktop_until_an_explicit_stop() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let app = open(temp.path())?;
    let result = (|| -> Result<()> {
        let dir = example(temp.path())?;
        let before = app.snapshot()?;
        let project = id(&before, "project")?;
        app.simulate_running_desktop()?;
        let preview = app.vault_preview(project, &dir)?;
        let error = copy(&app, project, &preview).unwrap_err();
        assert_eq!(
            error.to_string(),
            "Termina prima il lavoro sui desktop Linux e fermali per continuare."
        );
        assert!(app.has_running_virtual_desktops());
        let after = app.snapshot()?;
        assert_eq!(before["project"], after["project"]);
        assert_eq!(before["projects"], after["projects"]);
        app.close_virtual_desktops();
        let imported = copy(&app, project, &preview)?;
        assert_ne!(id(&imported, "project")?, project);
        Ok(())
    })();
    app.close();
    app.wait_for_worker_exit(std::time::Duration::from_secs(3));
    drop(app);
    result?;
    temp.close()?;
    Ok(())
}

#[test]
fn vault_roundtrip_isolated_renames_links_attachments_and_rollback() -> Result<()> {
    let t = tempfile::tempdir()?;
    let app = open(t.path())?;
    let dir = example(t.path())?;
    let snap = app.snapshot()?;
    let p = id(&snap, "project")?;
    let preview = app.vault_preview(p, &dir)?;
    assert_eq!(preview["notes"], 3);
    assert_eq!(preview["canvases"], 1);
    assert_eq!(preview["attachments"], 2);
    assert_eq!(preview["skipped"], 5);
    assert_eq!(preview["renamed"], 2);
    assert_eq!(preview["unresolved"], 1);
    assert!(
        app.vault_action(
            "vault.copy",
            &json!({"project":p,"ticket":preview["ticket"]})
        )
        .is_err()
    );
    let imported = copy(&app, p, &preview)?;
    let target = id(&imported, "project")?;
    assert_ne!(target, p);
    assert!(copy(&app, p, &preview).is_err());
    let data = app.snapshot()?;
    assert_eq!(data["project"], target);
    let links = app.library("note.links", &json!({"project":target}))?;
    assert!(
        links
            .as_array()
            .unwrap()
            .iter()
            .any(|e| e["target"] == "Tè · 2")
    );
    let asset = data["assets"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["kind"] == "png")
        .unwrap();
    let board = data["objects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["kind"] == "canvas")
        .unwrap();
    let n = data["notes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|n| n["title"] == "Tè · 2")
        .unwrap();
    assert_eq!(
        board["data"]["nodes"][0]["file"],
        format!("Memoria/{}.md", id(n, "id")?)
    );
    assert!(board["data"]["nodes"][0].get("ignored").is_none());
    assert!(
        app.references(
            &*app.conn()?,
            target,
            &json!([{"id":asset["id"],"type":"file"}])
        )
        .is_err()
    );
    let count = app.library("search", &json!({"project":target,"q":"Seconda"}))?;
    assert!(!count["notes"].as_array().unwrap().is_empty());
    assert!(
        app.library("search", &json!({"project":p,"q":"Seconda"}))?["notes"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    let destination = directory(t.path(), "Exports")?;
    let exported = app.vault_export(target, &destination)?;
    let folder = destination.join(string(&exported, "folder"));
    let text = fs::read_to_string(folder.join("Tè · 1.md"))?;
    assert!(text.contains("[[Tè · 2#Inizio|vedi]]"), "{text}");
    assert!(text.contains("Allegati/Foto%20uno.png"), "{text}");
    assert!(fs::read_to_string(folder.join("Indice.md"))?.contains("```\n[[A/Tè]]\n```"));
    assert_eq!(
        fs::read(folder.join("Allegati/Foto uno.png"))?,
        fs::read(dir.join("Allegati/Foto uno.png"))?
    );
    assert!(fs::read_to_string(folder.join("Mappa.canvas"))?.contains("Tè · 2.md"));
    let verified = app.vault_preview(target, &folder)?;
    assert_eq!(verified["files"], 6);
    let copy_2 = copy(&app, target, &verified)?;
    let again = id(&copy_2, "project")?;
    assert_eq!(app.snapshot()?["notes"].as_array().unwrap().len(), 3);
    app.project_management("project.trash", &json!({"project":again,"confirmed":true}))?;
    assert_ne!(app.snapshot()?["project"], again);
    assert!(fs::read_to_string(dir.join("A/Tè.md"))?.contains("[[../B/Tè#Inizio|vedi]]"));
    app.close();
    Ok(())
}
#[test]
fn vault_changed_source_cancellation_and_file_limits() -> Result<()> {
    let t = tempfile::tempdir()?;
    let app = open(t.path())?;
    let dir = example(t.path())?;
    let snap = app.snapshot()?;
    let p = id(&snap, "project")?;
    assert!(app.vault_preview(p, &app.root).is_err());
    let preview = app.vault_preview(p, &dir)?;
    fs::write(dir.join("Indice.md"), "Mutato")?;
    assert!(copy(&app, p, &preview).is_err());
    let state = app.snapshot()?;
    assert_eq!(state["projects"], snap["projects"]);
    assert_eq!(state["project"], p);
    let new = app.vault_preview(p, &dir)?;
    assert!(copy(&app, p, &preview).is_err());
    app.vault_action("vault.cancel", &json!({}))?;
    assert!(copy(&app, p, &new).is_err());
    assert!(scan::read(&dir, "../escape.txt", 4).is_err());
    assert!(scan::read(&dir, "Indice.md", 1).is_err());
    assert!(decode_attachment(&json!({"kind":"dll","base64":"QUJD"})).is_err());
    assert!(decode_attachment(&json!({"kind":"pdf","base64":"QUJD"})).is_err());
    assert_eq!(scan::safe_title("CON"), "_CON");
    app.close();
    Ok(())
}

#[test]
fn shared_parser_keeps_code_escapes_urls_and_preserves_destinations() {
    let tail = concat!(
        "````markdown\n```\n[[Tè]]\n```` still code\n[[Tè]]\n````\n",
        "  ~~~~\n  ~~~\n[[Tè]]\n  ~~~~~\n",
        "    [[Tè]]\n\t[[Tè]]\n``text ` [[Tè]]`` and `[[Tè]]`\n",
        "\\[[Tè]] \\[scheda](T%C3%A8.md) \\![[Tè]]\n",
        "[a](https://example.invalid/T%C3%A8.md) [b](//example.invalid/A.md) ",
        "[x](#heading) [[#local]] [c](file:///Tè.md)\n",
        "````\n[[Tè]]\n"
    );
    let source = format!(
        "α [[Tè#Origine|leggi]] [scheda](T%C3%A8.md#Origine) [x](<T%C3%A8.MARKDOWN#one>)\r\n\
        [[../Fonti/Libro.md|fonte]] ![[Allegati/test.png]] [[Manca]]\n{tail}"
    );
    let mut found = vec![];
    visit_note_links(&source, |target, at| {
        assert!(source[at..].starts_with('['));
        found.push(target.to_owned());
        true
    });
    assert_eq!(found, ["Tè", "Tè", "Tè", "../Fonti/Libro", "Manca"]);
    let mut first = None;
    visit_note_links(&source, |_, at| {
        assert!(first.replace(at).is_none());
        false
    });
    assert_eq!(first, source.find("[[Tè"));
    let mut index = Index::default();
    index.add("Tè.md", "Tea.md");
    index.add("Fonti/Libro.md", "Book.md");
    index.add("Allegati/test.png", "Allegati/photo.png");
    let (body, missing) = index.rewrite("Report/Index.md", &source, false);
    assert_eq!(missing, 1);
    assert_eq!(
        body,
        format!(
            "α [[Tea#Origine|leggi]] [scheda](Tea.md#Origine) [x](<Tea.md#one>)\r\n\
        [[Book|fonte]] ![[Allegati/photo.png]] [[Manca]]\n{tail}"
        )
    );
}

#[test]
fn note_names_reserve_normalized_roots_and_keep_suffixes_on_reimport() {
    let long = "è".repeat(46);
    let a = format!("{long}a");
    let b = format!("{long}b");
    let reserved = format!("{} · 1", "è".repeat(42));
    let mut used = std::collections::BTreeSet::new();
    let names = scan::note_names(
        ["Q/A", "Q?A", "Q_A · 1", "q_a · 2", "Q_A", &a, &b, &reserved],
        &mut used,
    );
    assert_eq!(
        &names[..5],
        &["Q_A · 3", "Q_A · 4", "Q_A · 1", "q_a · 2", "Q_A · 5"]
    );
    assert_eq!(names[7], reserved);
    assert_ne!(names[5], names[6]);
    assert!(names.iter().all(|v| v.chars().count() <= 46 && v != &long));
    assert_eq!(
        names,
        scan::note_names(names.iter().map(String::as_str), &mut Default::default())
    );
}

#[test]
fn export_respects_project_paths_ids_and_literal_extensions() -> Result<()> {
    let c = Connection::open_in_memory()?;
    c.execute_batch(
        "CREATE TABLE notes(project TEXT,id TEXT,title TEXT,kind TEXT,archived INTEGER)",
    )?;
    let a = "a".repeat(32);
    let b = "b".repeat(32);
    let d = "d".repeat(32);
    let files = [
        (&a, "Q/A", "Q_A · 3.md"),
        (&b, "A", "A.md"),
        (&d, "A.md", "A.md.md"),
    ];
    for (uid, title, _) in files {
        c.execute(
            "INSERT INTO notes VALUES('p',?,?,'note',0)",
            params![uid, title],
        )?;
    }
    let mut idx = Index::exporting(library::NoteIndex::build(&c, "p", None)?);
    for (uid, _, dest) in files {
        idx.by_id.insert(uid.to_owned(), dest.to_owned());
    }
    assert_eq!(idx.resolve("Memoria/X.md", "Q/A"), Some("Q_A · 3.md"));
    assert_eq!(idx.resolve("Memoria/X.md", "A"), Some("A.md"));
    assert_eq!(
        idx.resolve("Memoria/X.md", &format!("./{a}.md")),
        Some("Q_A · 3.md")
    );
    assert_eq!(idx.resolve("Fonti/X.md", &format!("./{a}.md")), None);
    assert_eq!(
        idx.resolve("Fonti/X.md", &format!("../Memoria/{a}.md")),
        Some("Q_A · 3.md")
    );
    let (body, missing) = idx.rewrite(
        "Report/X.md",
        &format!("[[{d}|file]] [[A.md.md]] [[A.md]] [[Q/A]]"),
        false,
    );
    assert_eq!(missing, 0);
    assert_eq!(body, "[[A.md.md|file]] [[A.md.md]] [[A]] [[Q_A · 3]]");
    Ok(())
}

#[test]
fn vault_export_duplicate_titles_never_capture_links_on_round_trip() -> Result<()> {
    for reverse in [false, true] {
        let t = tempfile::tempdir()?;
        let app = open(t.path())?;
        let snap = app.snapshot()?;
        let p = id(&snap, "project")?;
        let a = "a".repeat(32);
        let b = "b".repeat(32);
        let other = "c".repeat(32);
        let hidden = "d".repeat(32);
        let mut sources = [(&a, "Tè", "note", "first"), (&b, "Tè", "source", "second")];
        if reverse {
            sources.reverse();
        }
        for (uid, title, kind, body) in sources {
            app.save_note(&json!({"project":p,"id":uid,"title":title,"kind":kind,"content":body}))?;
        }
        // A title that looks exactly like another note's known ID must not
        // shadow that note, even when it lives in the same folder.
        app.save_note(&json!({"project":p,"id":other,"title":a,"content":"decoy"}))?;
        app.save_note(&json!({"project":p,"id":hidden,"title":"Hidden","content":"private"}))?;
        app.library(
            "note.toggle",
            &json!({"project":p,"id":hidden,"field":"archived"}),
        )?;
        app.save_note(&json!({"project":p,"title":hidden,"content":"other decoy"}))?;
        for title in ["Tè · 1", "Tè · 2"] {
            app.save_note(&json!({"project":p,"title":title,"content":"reserved"}))?;
        }
        let ambiguous =
            format!("[[Tè#Origine|leggi]] e [scheda](T%C3%A8.md#Origine) [[./{a}]] [[{hidden}]]");
        let content = format!(
            "{ambiguous}\n[[{a}#Origine|A]] [B](../Fonti/{b}.md#H) [[{other}|C]] [[Tè · 1]]"
        );
        let original = app
            .save_note(&json!({"project":p,"kind":"report","title":"Indice","content":content}))?;
        let board = json!({"nodes":[
            {"id":"a","type":"file","file":format!("Memoria/{a}.md"),"x":0,"y":0,"width":200,"height":120},
            {"id":"b","type":"file","file":format!("Fonti/{b}.md"),"x":0,"y":0,"width":200,"height":120}
        ],"edges":[]});
        app.conn()?.execute(
            "INSERT INTO objects VALUES(?,?,'canvas',?,?,1,?)",
            params![new_id(), p, "Mappa", board.to_string(), now()],
        )?;
        let destination = directory(t.path(), "Exports")?;
        let exported = app.vault_export(p, &destination)?;
        assert_eq!(exported["unresolved"], 4);
        assert_eq!(exported["renamed"], 4);
        let folder = destination.join(string(&exported, "folder"));
        let (first, second) = if reverse { (4, 3) } else { (3, 4) };
        assert!(!folder.join("Tè.md").try_exists()?);
        assert_eq!(
            fs::read_to_string(folder.join(format!("Tè · {first}.md")))?,
            "first"
        );
        assert_eq!(
            fs::read_to_string(folder.join(format!("Tè · {second}.md")))?,
            "second"
        );
        assert!(!folder.join(format!("{a}.md")).try_exists()?);
        assert!(!folder.join(format!("{hidden}.md")).try_exists()?);
        assert!(!folder.join("Hidden.md").try_exists()?);
        assert_eq!(
            fs::read_to_string(folder.join(format!("{a} · 1.md")))?,
            "decoy"
        );
        assert_eq!(
            fs::read_to_string(folder.join(format!("{hidden} · 1.md")))?,
            "other decoy"
        );
        assert_eq!(fs::read_to_string(folder.join("Tè · 1.md"))?, "reserved");
        let expected = format!(
            "{ambiguous}\n[[Tè · {first}#Origine|A]] [B](Tè%20·%20{second}.md#H) [[{a} · 1|C]] [[Tè · 1]]"
        );
        assert_eq!(fs::read_to_string(folder.join("Indice.md"))?, expected);
        let preview = app.vault_preview(p, &folder)?;
        assert_eq!(preview["unresolved"], 4);
        assert_eq!(preview["renamed"], 0);
        let imported = copy(&app, p, &preview)?;
        let p2 = id(&imported, "project")?;
        let snapshot = app.snapshot()?;
        let map = snapshot["objects"]
            .as_array()
            .unwrap()
            .iter()
            .find(|o| o["kind"] == "canvas")
            .unwrap();
        let db = app.conn()?;
        let notes = rows(
            &db,
            "SELECT id,title,content FROM notes WHERE project=?",
            [p2],
        )?;
        assert!(notes.iter().all(|n| n["title"] != "Tè"));
        assert!(
            notes
                .iter()
                .any(|n| n["title"] == "Indice" && n["content"] == expected)
        );
        for (slot, content) in ["first", "second"].into_iter().enumerate() {
            let note = notes.iter().find(|n| n["content"] == content).unwrap();
            assert_eq!(
                map["data"]["nodes"][slot]["file"],
                format!("Memoria/{}.md", id(note, "id")?)
            );
        }
        assert_eq!(
            library::find(&db, p, id(&original, "id")?)?["content"],
            content
        );
        drop(db);
        app.close();
    }
    Ok(())
}
