use super::*;
use std::sync::Arc;
fn setup() -> Result<(tempfile::TempDir, Arc<Service>)> {
    let dir = tempfile::tempdir()?;
    let s = Service::open(
        dir.path().join("Dati"),
        dir.path().join("engine"),
        false,
        Box::new(|_| {}),
    )?;
    Ok((dir, s))
}
#[test]
fn storage_counts_managed_data_without_disclosing_other_projects() -> Result<()> {
    let (_dir, s) = setup()?;
    let p = s.snapshot()?["project"].as_str().unwrap().to_owned();
    let other: String = s.conn()?.query_row(
        "SELECT p.id FROM projects p JOIN spaces s ON s.id=p.space WHERE s.private=1",
        [],
        |row| row.get(0),
    )?;
    let extra = "user-provided-attachment";
    let doc = |p: &str| {
        s.library(
            "asset.add",
            &json!({"project":p,"text":extra,"name":"not-shared.md"}),
        )
    };
    doc(&p)?;
    let second = doc(&other)?;
    let unmanaged = directory(&s.root, "unknown")?.join("large.gguf");
    fs::write(&unmanaged, [1u8; 123])?;
    fs::write(s.root.join("Modelli/sample.part"), [1u8; 17])?;
    let info = s.dispatch("storage.scan", &json!({}))?;
    assert_eq!(info["meter"]["groups"]["partial"], 17);
    assert_eq!(info["meter"]["groups"]["models"], 0);
    assert_eq!(info["packages"], json!([]));
    assert_eq!(info["meter"]["skipped"], 1);
    let report = s.dispatch("storage.duplicates", &json!({}))?;
    assert_eq!(report["extra"], extra.len());
    assert_eq!(report["groups"][0]["projects"], 2);
    assert!(!report.to_string().contains("not-shared") && !report.to_string().contains(&other));
    let folder = store::project_path(&s.root, &*s.conn()?, &other)?.join("Allegati");
    let file = folder.join(format!("{}.txt", string(&second, "id")));
    fs::write(&file, vec![2u8; extra.len()])?;
    let changed = s.dispatch("storage.duplicates", &json!({}))?;
    assert_eq!(changed["skipped"], 1);
    assert_eq!(changed["extra"], 0);
    assert!(file.is_file() && unmanaged.is_file());
    s.close();
    Ok(())
}
#[test]
fn storage_rejects_unknown_or_modified_packages_and_models() -> Result<()> {
    let (_dir, s) = setup()?;
    let item = components::pin("typing-extensions")?;
    let file = s.download_path(item)?;
    let size = item["bytes"].as_u64().unwrap();
    fs::write(&file, vec![0u8; size as usize])?;
    s.transfer_update(item, size, "done", "", 0.)?;
    let info = s.dispatch("storage.scan", &json!({}))?;
    assert_eq!(info["meter"]["groups"]["packages"], size);
    assert_eq!(info["packages"][0]["uses"].as_array().unwrap().len(), 2);
    for id in [json!("../x"), item["id"].clone(), json!(hash(b"private"))] {
        assert!(s.dispatch("storage.preview", &json!({"ids":[id]})).is_err());
    }
    assert!(
        s.dispatch("storage.clean", &json!({"ticket":new_id(),"consent":true}))
            .is_err()
    );
    assert_eq!(file.metadata()?.len(), size);
    let mid = hash(b"original");
    let path = s.model_file(&mid)?;
    fs::write(&path, b"changed!")?;
    s.conn()?.execute(
        "INSERT INTO models(id,name,bytes,source,installed) VALUES(?,'test',8,'test',1)",
        [&mid],
    )?;
    let review = crate::models::removal::fixture(&*s.conn()?, &mid)?;
    let delete = |a: &Value| {
        let mut confirmed = a.clone();
        confirmed["consent"] = json!(true);
        s.dispatch("model.remove", &confirmed)
    };
    let remove = || delete(&review);
    assert!(remove().is_err());
    assert_eq!(fs::read(&path)?, b"changed!");
    assert_eq!(
        s.dispatch("storage.scan", &json!({}))?["models"][0]["id"],
        mid
    );
    fs::write(&path, b"original")?;
    for key in ["id", "profile", "project", "chat", "installed", "bytes"] {
        let mut wrong = review.clone();
        wrong[key] = Value::Null;
        assert!(s.dispatch("model.removalCheck", &wrong).is_err());
        assert!(delete(&wrong).is_err());
    }
    assert!(s.dispatch("model.remove", &review).is_err());
    let p = string(&review, "project");
    let check = || s.dispatch("model.removalCheck", &review);
    assert!(check()?["blocked"].is_null());
    for kind in ["agent", "flow", "preset"] {
        let object = new_id();
        s.conn()?.execute("INSERT INTO objects(id,project,kind,name,data,rev,modified) VALUES(?,?,?,'Fixture',?,1,1)",
            rusqlite::params![object,p,kind,json!({"model":mid}).to_string()])?;
        assert_eq!(check()?["blocked"], kind);
        assert!(remove().is_err());
        s.conn()?
            .execute("DELETE FROM objects WHERE id=?", [object])?;
    }
    // A reference can appear after a clear review but before confirmation.
    assert!(check()?["blocked"].is_null());
    let job = crate::jobs::queue(
        &*s.conn()?,
        p,
        None,
        "agent",
        "Fixture",
        &json!({"model":mid}),
        "paused",
        1,
        None,
    )?;
    assert_eq!(check()?["blocked"], "job");
    assert!(remove().is_err());
    assert_eq!(fs::read(&path)?, b"original");
    s.conn()?
        .execute("UPDATE jobs SET status='done' WHERE id=?", [job])?;
    assert!(check()?["blocked"].is_null());
    remove()?;
    assert!(!path.exists());
    s.close();
    Ok(())
}
#[test]
#[ignore = "Uses previously approved offline Python dependency packages"]
fn storage_approved_cache_rechecks_consent_lock_and_bytes() -> Result<()> {
    let (_dir, s) = setup()?;
    let input = PathBuf::from(std::env::var_os("EDEN_TEST_PACKAGES").context("No test bundles")?);
    let mut ids = Vec::new();
    for code in ["filelock", "typing-extensions"] {
        let item = components::pin(code)?;
        let dest = s.download_path(item)?;
        fs::copy(input.join(string(item, "file")), &dest)?;
        let n = dest.metadata()?.len();
        s.transfer_update(item, n, "done", "", 0.)?;
        ids.push(string(item, "id").to_owned())
    }
    ids.sort();
    let paths: Vec<_> = ids
        .iter()
        .map(|id| s.download_path(&models::catalog_item(id)?))
        .collect::<Result<_>>()?;
    let preview = || s.dispatch("storage.preview", &json!({"ids":ids}));
    let clean = |v: &Value, yes: bool| {
        s.dispatch(
            "storage.clean",
            &json!({"ticket":v["ticket"],"consent":yes}),
        )
    };
    let first = preview()?;
    assert!(clean(&first, false).is_err());
    let guard = s.installation.lane.lock().unwrap();
    assert!(clean(&first, true).is_err());
    drop(guard);
    let original = fs::read(&paths[1])?;
    fs::write(&paths[1], vec![0u8; original.len()])?;
    assert!(clean(&first, true).is_err());
    assert!(paths.iter().all(|p| p.is_file()));
    assert_eq!(file_hash(&paths[0])?, ids[0]);
    assert_eq!(
        s.dispatch("storage.scan", &json!({}))?["packages"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    fs::write(&paths[1], original)?;
    let valid = preview()?;
    assert_eq!(clean(&valid, true)?["bytes"], valid["bytes"]);
    assert!(clean(&valid, true).is_err());
    assert!(paths.iter().all(|p| !p.exists()));
    assert_eq!(
        s.dispatch("storage.scan", &json!({}))?["packages"],
        json!([])
    );
    s.close();
    Ok(())
}
