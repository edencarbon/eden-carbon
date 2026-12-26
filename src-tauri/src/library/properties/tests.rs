use super::*;

fn parse(s: &str) -> (Vec<String>, bool) {
    let v = Properties::from_header(s.as_bytes());
    (v.tags.into_iter().collect(), v.partial)
}

#[test]
fn only_simple_top_level_tags_from_the_first_header() {
    assert_eq!(
        parse(
            "\u{feff}---\r\ntitle: journal\r\ntags: [Job, 'Caffè', HOME/Work, job]\r\n---\r\nbody #other"
        ),
        (
            vec!["caffè".into(), "home/work".into(), "job".into()],
            false
        )
    );
    assert_eq!(
        parse("---\nTitle: Example\nTags:\n  - HOME\n  - \"New Topic\"\n  - 'home'\n---"),
        (vec!["home".into(), "new topic".into()], false)
    );
    assert_eq!(
        parse("---\ntags: '#work'\n---\n"),
        (vec!["work".into()], false)
    );
    assert_eq!(parse("---\ntags: #comment\n---\n"), (vec![], false));
    for raw in [
        "tags: work",
        "---\ntitle: Test\n---\ntags: work",
        "---\naliases:\n  tags: work\n---",
        "A\n---\ntags: work\n---",
        "---\ntags: []\n---",
    ] {
        assert_eq!(parse(raw), (vec![], false));
    }
}

#[test]
fn malformed_or_oversize_metadata_is_identifiable_and_bounded() {
    for raw in [
        "---\ntags: [unfinished\n---",
        "---\ntags: name\ntags: another\n---",
        "---\ntags: secret",
        "---\ntags: *alias\n---",
        "---\ntags: [https://invalid.test]\n---",
        "---\ntags: {key: value}\n---",
    ] {
        assert_eq!(parse(raw), (vec![], true));
    }
    let long = format!("---\ntags: example\ncomment: {}\n---", "à".repeat(8192));
    assert_eq!(parse(&long), (vec![], true));
    let lots = (0..35)
        .map(|k| format!("tag{k}"))
        .collect::<Vec<_>>()
        .join(",");
    let (tags, partial) = parse(&format!("---\ntags: [{lots}]\n---"));
    assert_eq!(tags.len(), 32);
    assert!(partial);
    assert_eq!(
        parse(&format!("---\ntags: {}\n---", "a".repeat(65))),
        (vec![], true)
    );
}

#[test]
fn metadata_queries_require_active_project_and_current_revisions() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = Service::open(
        dir.path().join("Data"),
        dir.path().join("engine"),
        false,
        Box::new(|_| {}),
    )?;
    let project = app.snapshot()?["project"].clone();
    let note=app.save_note(&json!({"project":project,"title":"Test","content":"---\ntags: [first]\n---\nBody, not in side panel","kind":"note"}))?;
    let n = &note["id"];
    let valid = json!({"id":n,"rev":1});
    let wrong = json!({"id":new_id(),"rev":1});
    let ask = |entries: Value| {
        app.dispatch(
            "note.properties",
            &json!({"project":project,"entries":entries}),
        )
    };
    let got = ask(json!([wrong, valid]))?;
    assert_eq!(
        got,
        json!({"project":project,"entries":[{"id":n,"rev":1,"tags":["first"],"partial":false}]})
    );
    assert!(ask(json!([valid, valid])).is_err());
    assert!(ask(json!([])).is_err());
    assert!(ask(json!([{"id":"invalid","rev":1}])).is_err());
    assert!(ask(json!(vec![valid.clone(); 97])).is_err());
    assert_eq!(ask(json!([{"id":n,"rev":2}]))?["entries"], json!([]));
    app.dispatch(
        "project.create",
        &json!({"name":"Other","space":app.snapshot()?["spaces"][0]["id"]}),
    )?;
    assert!(ask(json!([valid])).is_err());
    let other = app.snapshot()?["project"].clone();
    assert_eq!(
        app.dispatch(
            "note.properties",
            &json!({"project":other,"entries":[valid]})
        )?["entries"],
        json!([])
    );
    app.close();
    Ok(())
}

#[test]
fn content_matches_beyond_global_search_cutoff_without_body_or_archived_notes() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = Service::open(
        dir.path().join("Data"),
        dir.path().join("engine"),
        false,
        Box::new(|_| {}),
    )?;
    let state = app.snapshot()?;
    let project = id(&state, "project")?;
    {
        let mut c = app.conn()?;
        let tx = c.transaction()?;
        for i in 1..=127 {
            let key = format!("{i:032x}");
            let title = format!("Test {i}");
            let text = "Caffè e zucchero";
            tx.execute("INSERT INTO notes(id,project,title,content,kind,modified,rev,hash,archived,favorite)
                VALUES(?,?,?,?,'note',?,1,'',?,?)",params![key,project,title,text,i,i==1,i==2])?;
            tx.execute(
                "INSERT INTO search(id,project,title,content) VALUES(?,?,?,?)",
                params![key, project, title, text],
            )?;
        }
        tx.commit()?;
    }
    let ask = |q: &str| app.dispatch("note.matches", &json!({"project":project,"q":q}));
    let results = ask("caffe zuc")?;
    assert_eq!(results["partial"], false);
    let ids = results["ids"].as_array().unwrap();
    assert_eq!(ids.len(), 126);
    assert_eq!(ids.first().unwrap(), &format!("{:032x}", 2));
    assert!(!ids.contains(&json!(format!("{:032x}", 1))));
    assert!(!results.to_string().contains("zucchero"));
    assert!(ask(&"a".repeat(513)).is_err());
    assert_eq!(ask("!??")?["ids"], json!([]));
    assert_eq!(ask(&"caffe ".repeat(17))?["partial"], true);
    app.close();
    Ok(())
}
