use super::super::tests::{item, setup};
use super::*;

const BYTES: &[u8] = b"synthetic model data";

fn request(s: &Arc<Service>, scope: &Value, data: &Value) -> Result<Value> {
    let mid = string(data, "id");
    s.transfer_update(data, BYTES.len() as u64, "done", "", 0.)?;
    let db = s.conn()?;
    let profile = setting(&db, "profile");
    let entry: i64 = db.query_row(
        "SELECT entry FROM download_history WHERE id=?",
        [mid],
        |row| row.get(0),
    )?;
    drop(db);
    s.dispatch(
        "download.clearHistory",
        &json!({"entries":[entry],"consent":true}),
    )?;
    let status = s.dispatch("model.inventory", scope)?;
    assert_eq!(status["missing"], json!([mid]));
    assert_eq!(status["restorePackages"][0]["id"], mid);
    Ok(json!({
        "id":mid, "project":scope["project"], "chat":scope["chat"], "profile":profile["id"],
        "updated":status["restorePackages"][0]["updated"], "source":"local",
        "review":reviewed(data), "consent":true
    }))
}

#[test]
fn restores_moved_engines_offline_without_modifying_source_chat_or_history() -> Result<()> {
    for engine in ["Basalt", "Strata"] {
        let (dir, s, scope) = setup()?;
        let data = item(BYTES, engine);
        let dest = s.model_package_path(&data)?;
        let name = string(&data, "id");
        let a = request(&s, &scope, &data)?;
        assert!(!dest.parent().unwrap().exists());
        let src = dir.path().join(format!("Renamed copy.{engine}"));
        fs::write(&src, BYTES)?;
        let before = rows(&*s.conn()?, "SELECT * FROM transfers", [])?;
        let key = format!("options:{}", string(&scope, "project"));
        let settings = setting(&*s.conn()?, &key);
        let mut network = a.clone();
        network["source"] = json!("download");
        assert_eq!(
            s.dispatch("model.restorePackage", &network)
                .unwrap_err()
                .to_string(),
            "Solo locale attivo"
        );
        assert!(!dest.exists());
        assert_eq!(s.restore_selected(&a, &src)?["id"], name);
        assert!(s.restore_selected(&a, &src).is_err());
        assert_eq!(fs::read(&src)?, BYTES);
        assert_eq!(fs::read(&dest)?, BYTES);
        assert_eq!(
            s.dispatch("model.inventory", &scope)?,
            json!({"missing":[],"recoverable":[]})
        );
        assert_eq!(before, rows(&*s.conn()?, "SELECT * FROM transfers", [])?);
        assert_eq!(settings, setting(&*s.conn()?, &key));
        assert!(!s.conn()?.has_row("SELECT 1 FROM models", [])?);
        assert!(!s.conn()?.has_row("SELECT 1 FROM download_history", [])?);
        assert!(s.transfers.lock().unwrap().is_empty());
        s.close();
    }
    Ok(())
}

#[test]
fn changed_reviews_scopes_unsafe_sources_and_busy_transfers_are_refused() -> Result<()> {
    let (dir, s, scope) = setup()?;
    let data = item(BYTES, "Basalt");
    let dest = s.model_package_path(&data)?;
    let a = request(&s, &scope, &data)?;
    let src = dir.path().join("model.basalt");
    fs::write(&src, BYTES)?;
    for (field, value) in [
        ("consent", json!(false)),
        ("source", json!("url")),
        ("profile", json!(new_id())),
        ("project", json!(new_id())),
        ("chat", json!(new_id())),
        ("updated", json!(-1)),
        ("id", json!("../other")),
        ("path", json!("untrusted")),
    ] {
        let mut stale = a.clone();
        stale[field] = value;
        assert!(s.restore_selected(&stale, &src).is_err());
    }
    for field in ["repo", "revision", "file", "license", "bytes", "container"] {
        let mut stale = a.clone();
        stale["review"][field] = json!("different");
        assert!(s.restore_selected(&stale, &src).is_err());
    }
    let mid = string(&data, "id");
    s.transfers
        .lock()
        .unwrap()
        .insert(mid.into(), Arc::new(AtomicU8::new(0)));
    assert!(s.restore_selected(&a, &src).is_err());
    s.transfers.lock().unwrap().remove(mid);
    let linked = dir.path().join("other.basalt");
    fs::hard_link(&src, &linked)?;
    assert!(s.restore_selected(&a, &src).is_err());
    fs::remove_file(linked)?;
    fs::write(&src, vec![b'x'; BYTES.len()])?;
    assert_eq!(
        s.restore_selected(&a, &src).unwrap_err().to_string(),
        INVALID
    );
    assert!(!dest.exists());
    assert_eq!(fs::read_dir(dest.parent().unwrap())?.count(), 0);
    assert!(s.transfers.lock().unwrap().is_empty());
    assert!(!s.conn()?.has_row("SELECT 1 FROM download_history", [])?);
    s.close();
    Ok(())
}

#[test]
fn a_new_destination_or_partial_never_becomes_permission_to_overwrite() -> Result<()> {
    let (dir, s, scope) = setup()?;
    let data = item(BYTES, "Strata");
    let a = request(&s, &scope, &data)?;
    let src = dir.path().join("fixture.strata");
    fs::write(&src, BYTES)?;
    let dest = s.external_file(&data)?;
    let partial = s.partial_path(&data)?;
    for path in [&dest, &partial] {
        fs::write(path, b"preserve")?;
        assert!(s.dispatch("model.inventory", &scope)?["restorePackages"].is_null());
        assert!(s.restore_selected(&a, &src).is_err());
        assert_eq!(fs::read(path)?, b"preserve");
        fs::remove_file(path)?;
    }
    fs::create_dir(&dest)?;
    assert!(s.dispatch("model.inventory", &scope)?["restorePackages"].is_null());
    assert!(s.restore_selected(&a, &src).is_err());
    assert!(dest.is_dir());
    assert_eq!(fs::read(&src)?, BYTES);
    assert!(!s.can_restore_package(&item(BYTES, "GGUF")));
    assert!(!s.can_restore_package(&item(BYTES, "ONNX")));
    let mut recipe = data.clone();
    recipe["weightkit"] = json!(true);
    assert!(!s.can_restore_package(&recipe));
    s.close();
    Ok(())
}
