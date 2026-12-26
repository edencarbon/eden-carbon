use super::*;
use manifest::Operation;

fn db() -> Result<Connection> {
    let c = Connection::open_in_memory()?;
    c.execute_batch("CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);CREATE TABLE objects(id TEXT PRIMARY KEY,project TEXT NOT NULL,kind TEXT NOT NULL,name TEXT NOT NULL,data TEXT NOT NULL,rev INTEGER NOT NULL,modified INTEGER NOT NULL);")?;
    Ok(c)
}
fn apply(plan: &Value) -> Value {
    json!({"action":plan["action"],"kind":plan["manifest"]["kind"],"id":string(&plan["previous"],"id"),
   "rev":plan["previous"]["rev"].as_i64().unwrap_or(0),"text":plan["manifest"].to_string(),
   "consent":true,"sha256":plan["manifest"]["sha256"]})
}
fn enable(row: &Value) -> Value {
    json!({"id":row["id"],"rev":row["rev"],"enabled":true,"consent":true,"sha256":row["manifest"]["sha256"]})
}
fn run_request(row: &Value) -> Value {
    json!({"id":row["id"],"rev":row["rev"],"input":"First line\nSecond line"})
}

#[test]
fn catalog_checksums_and_operations() -> Result<()> {
    let plugins = manifest::catalog(Kind::Plugin)?;
    let skills = manifest::catalog(Kind::Skill)?;
    assert_eq!(plugins.len(), 4);
    assert_eq!(skills.len(), 2);
    for item in &plugins {
        validate_package(item)?;
        let text = "uno due\r\nuno due\r\ntre";
        let out = runner::run(item, text, "it")?;
        match item.operation.unwrap() {
            Operation::Statistics => {
                assert_eq!(out["statistics"]["words"], 5);
                assert_eq!(out["statistics"]["lines"], 3);
                assert!(string(&out, "text").contains("Parole"));
            }
            Operation::Deduplicate => assert_eq!(out["text"], "uno due\ntre"),
            Operation::Checklist => {
                assert_eq!(out["text"], "- [ ] uno due\n- [ ] uno due\n- [ ] tre")
            }
            Operation::Template => assert!(string(&out, "text").contains("uno due\nuno due\ntre")),
        }
        assert!(runner::run(item, &"x".repeat(65_537), "en").is_err());
        assert!(runner::run(item, "   ", "en").is_err());
    }
    for item in &skills {
        validate_package(item)?;
        let input = "literal {{input}} & <script>";
        let out = runner::run(item, input, "en")?;
        assert_eq!(string(&out, "text").matches(input).count(), 1);
        assert!(!string(&runner::run(item, "", "en")?, "text").contains("{{input}}"))
    }
    Ok(())
}

#[test]
fn unknown_keys_integrity_permissions_and_compatibility() -> Result<()> {
    let src = manifest::CATALOG[0];
    for mutation in [
        src.replace("Text statistics", "Edited"),
        src.replacen('{', r#"{"script":"ignore","#, 1),
        src.replacen('{', r#"{"schema":1,"#, 1),
        src.replace("text.transform", "network"),
        src.replace("statistics\"", "shell\""),
        src.replace("0.3.1", "999.0.0"),
        src.replace("1.0.0", "preview"),
        src.replace("eden.text-statistics", "../file"),
        src.replace("[]", "[\"dependency\"]"),
        src.replace("  \"sha256\"", "  \"instructions\": null, \"sha256\""),
    ] {
        assert!(Manifest::parse(&mutation).is_err())
    }
    let mut edited = Manifest::parse(src)?;
    edited.permissions = vec!["filesystem".into()];
    assert!(
        edited
            .verify()
            .is_err_and(|e| e.to_string() == manifest::PERMISSIONS)
    );
    assert!(
        Manifest::parse(&src.replace("Text statistics", "Edited"))
            .is_err_and(|e| e.to_string() == manifest::INTEGRITY)
    );
    assert!(Manifest::parse(&"x".repeat(manifest::FILE_LIMIT + 1)).is_err());
    Ok(())
}

#[test]
fn skill_markdown_is_text_only() -> Result<()> {
    let raw = include_str!("../../../docs/extensions/SKILL.md");
    let m = Manifest::markdown(raw)?;
    assert_eq!(m.name, "release-check");
    assert_eq!(m.kind, Kind::Skill);
    assert_eq!(m.permissions, ["chat.draft"]);
    assert!(m.instructions.as_ref().unwrap().contains("{{input}}"));
    for input in [
        raw.replace("name:", "script: blocked\nname:"),
        raw.replace("name:", "name: duplicate\nname:"),
        raw.replace("description:", "description: |\n"),
        raw.replace("name:", "missing:"),
        raw.replace("{{input}}", "{{input}}{{input}}"),
        "---\nname: no-description\n---\ntext".into(),
    ] {
        assert!(Manifest::markdown(&input).is_err())
    }
    let c = db()?;
    assert!(
        proposed(
            &c,
            "a",
            &json!({"source":"markdown","kind":"plugin","text":raw})
        )
        .is_err()
    );
    Ok(())
}

#[test]
fn lifecycle_isolation_revocation_and_restore() -> Result<()> {
    let c = db()?;
    let plan = proposed(
        &c,
        "a",
        &json!({"source":"json","kind":"plugin","text":manifest::CATALOG[0]}),
    )?;
    let options = json!({"kind":"plugin","activeOnly":true});
    assert_eq!(list(&c, "a", &options, false)?, json!([]));
    let mut req = apply(&plan);
    req["consent"] = json!(false);
    assert!(commit(&c, "a", &req).is_err());
    let row = commit(&c, "a", &apply(&plan))?;
    assert!(commit(&c, "a", &apply(&plan)).is_err());
    assert_eq!(row["enabled"], false);
    assert!(action(&c, "a", "extension.run", &run_request(&row)).is_err());
    let mut req = enable(&row);
    req["sha256"] = json!("wrong");
    assert!(action(&c, "a", "extension.enable", &req).is_err());
    assert!(action(&c, "b", "extension.enable", &enable(&row)).is_err());
    let active = action(&c, "a", "extension.enable", &enable(&row))?;
    assert_eq!(list(&c, "a", &options, false)?[0]["enabled"], true);
    assert_eq!(list(&c, "b", &options, false)?, json!([]));
    let run = run_request(&active);
    assert!(action(&c, "b", "extension.run", &run).is_err());
    assert_eq!(
        action(&c, "a", "extension.run", &run)?["statistics"]["lines"],
        2
    );
    let stored = lookup(&c, "a", string(&row, "id"))?;
    let backup = restored(&serde_json::to_value(stored.data)?)?;
    assert_eq!(backup["enabled"], false);
    let mut off = enable(&active);
    off["enabled"] = json!(false);
    let disabled = action(&c, "a", "extension.enable", &off)?;
    assert!(action(&c, "a", "extension.run", &run).is_err());
    assert!(action(&c, "a", "extension.run", &run_request(&disabled)).is_err());
    let delete = enable(&disabled);
    assert!(action(&c, "b", "extension.remove", &delete).is_err());
    action(&c, "a", "extension.remove", &delete)?;
    assert!(lookup(&c, "a", string(&row, "id")).is_err());
    Ok(())
}

#[test]
fn edit_upgrade_rollback_and_stale_grants() -> Result<()> {
    let c = db()?;
    let mut skill = json!({"kind":"skill","source":"local","name":"First","description":"Example","instructions":"Read the supplied text."});
    let created = commit(&c, "a", &apply(&proposed(&c, "a", &skill)?))?;
    let old = created["manifest"].clone();
    let active = action(&c, "a", "extension.enable", &enable(&created))?;
    skill["id"] = active["id"].clone();
    skill["rev"] = active["rev"].clone();
    skill["name"] = json!("Second");
    let update = proposed(&c, "a", &skill)?;
    assert_eq!(update["action"], "update");
    let row = commit(&c, "a", &apply(&update))?;
    assert_eq!(row["manifest"]["version"], "1.0.1");
    assert_eq!(row["enabled"], false);
    assert_eq!(row["history"][0]["sha256"], old["sha256"]);
    assert!(action(&c, "a", "extension.run", &run_request(&active)).is_err());
    let request = json!({"source":"rollback","id":row["id"],"rev":row["rev"],"kind":"skill","sha256":old["sha256"]});
    let rollback = proposed(&c, "a", &request)?;
    let restored = commit(&c, "a", &apply(&rollback))?;
    assert_eq!(restored["enabled"], false);
    assert_eq!(restored["manifest"], old);
    assert_eq!(restored["history"][0]["version"], "1.0.1");
    assert!(commit(&c, "a", &apply(&rollback)).is_err());
    skill["rev"] = restored["rev"].clone();
    assert_eq!(proposed(&c, "a", &skill)?["manifest"]["version"], "1.0.2");
    c.execute(
        "UPDATE objects SET data='{}' WHERE id=?",
        [string(&row, "id")],
    )?;
    assert!(action(&c, "a", "extension.run", &run_request(&restored)).is_err());
    assert_eq!(
        list(&c, "a", &json!({"kind":"skill"}), true)?[0]["id"],
        row["id"]
    );
    Ok(())
}

#[test]
fn service_blocks_run_while_stopped_and_never_sends() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let app = Service::open(
        temp.path().join("data"),
        temp.path().join("engine"),
        true,
        Box::new(|_| {}),
    )?;
    let p = app.snapshot()?["project"].clone();
    let call = |method: &str, mut args: Value| {
        args["project"] = p.clone();
        app.extension_action(method, &args)
    };
    let plan = call(
        "extension.preview",
        json!({"source":"markdown","kind":"skill","text":include_str!("../../../docs/extensions/SKILL.md")}),
    )?;
    let row = call("extension.install", apply(&plan))?;
    let active = call("extension.enable", enable(&row))?;
    let start = app.snapshot()?;
    let result = call("extension.run", run_request(&active))?;
    assert!(string(&result, "text").contains("First line"));
    assert_eq!(start["messages"], app.snapshot()?["messages"]);
    assert_eq!(start["chats"], app.snapshot()?["chats"]);
    for flag in [&app.paused, &app.emergency] {
        flag.store(true, SeqCst);
        assert!(call("extension.run", run_request(&active)).is_err());
        flag.store(false, SeqCst);
    }
    app.close();
    Ok(())
}
