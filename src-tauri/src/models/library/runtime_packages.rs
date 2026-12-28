//! Synthetic checks only. No weights, installer execution or network.
use super::tests::setup;
use super::*;
use crate::components::{group, pin};

#[test]
fn component_weights_use_the_pinned_model_cdn_but_cli_and_wheels_do_not() -> Result<()> {
    let mut codes = group("voice-kit")?;
    codes.extend(["whisper-tiny", "recall-e5"]);
    let mut weights = 0;
    for code in codes {
        let item = pin(code)?;
        let uses_cdn = string(item, "source").starts_with("https://huggingface.co/");
        assert_eq!(weight_package(code), uses_cdn, "{code}");
        assert_eq!(component_model(item), uses_cdn, "{code}");
        assert_eq!(
            runtime_package(code),
            uses_cdn || code == "whisper",
            "{code}"
        );
        assert!(!ordinary_model(item));
        if uses_cdn {
            weights += 1;
        }
    }
    assert_eq!(weights, 12);
    for code in ["", "kokoro-other", "whisper-cli", "VOICE-KIT", "voice-kit/"] {
        assert!(!runtime_package(code));
    }
    Ok(())
}

#[test]
fn live_assets_are_not_cleanup_candidates_or_installers() -> Result<()> {
    let (_dir, s, scope) = setup()?;
    // Use a same-size synthetic tokenizer so an unprotected cache scan
    // would include it. Its invalid hash may never authorize deletion.
    let item = pin("kokoro-lexicon")?;
    let mid = string(item, "id");
    let size = item["bytes"].as_u64().unwrap();
    assert!(size <= 64 * 1024);
    let data = vec![0u8; size as usize];
    let file = s.download_path(item)?;
    fs::write(&file, &data)?;
    s.transfer_update(item, size, "done", "", 0.)?;
    let info = s.dispatch("storage.scan", &json!({}))?;
    assert_eq!(info["meter"]["groups"]["models"], size);
    assert_eq!(info["meter"]["groups"]["packages"], 0);
    assert_eq!(info["packages"], json!([]));
    let err = s
        .dispatch("storage.preview", &json!({"ids":[mid]}))
        .unwrap_err();
    assert_eq!(err.to_string(), "Pacchetto cambiato. Aggiorna il riepilogo");
    assert!(
        !s.conn()?
            .has_row("SELECT 1 FROM models WHERE id=?", [mid])?
    );
    assert_eq!(
        s.dispatch("model.inventory", &scope)?["recoverable"],
        json!([])
    );
    let updated: i64 =
        s.conn()?
            .query_row("SELECT updated FROM transfers WHERE id=?", [mid], |row| {
                row.get(0)
            })?;
    let req = json!({"project":scope["project"],"chat":scope["chat"],"id":mid,
                     "updated":updated,"consent":true});
    assert_eq!(
        s.dispatch("download.remove", &req).unwrap_err().to_string(),
        INVALID
    );
    assert_eq!(fs::read(&file)?, data);
    Ok(())
}

#[test]
fn live_asset_removal_rejects_stale_incomplete_busy_and_changed_copies() -> Result<()> {
    let (_dir, s, scope) = setup()?;
    for code in [
        "whisper",
        "whisper-tiny",
        "recall-e5",
        "whisper-turbo",
        "voice-kit",
        "kokoro-lexicon",
        "kokoro-if-sara",
    ] {
        let item = pin(code)?;
        let mid = string(item, "id");
        let size = item["bytes"].as_u64().unwrap();
        let path = s.model_package_path(item)?;
        assert_eq!(path, s.download_path(item)?);
        let partial = s.partial_path(item)?;
        assert_eq!(partial, path.with_extension("part"));
        let data = b"synthetic component";
        fs::write(&path, data)?;
        s.transfer_update(item, size, "done", "", 0.)?;
        let stamp: i64 =
            s.conn()?
                .query_row("SELECT updated FROM transfers WHERE id=?", [mid], |row| {
                    row.get(0)
                })?;
        let req = json!({"project":scope["project"],"chat":scope["chat"],"id":mid,
                         "updated":stamp,"consent":true});
        let remove = |a: &Value| s.dispatch("download.remove", a);
        for field in ["project", "chat", "updated"] {
            let mut missing = req.clone();
            missing.as_object_mut().unwrap().remove(field);
            assert_eq!(remove(&missing).unwrap_err().to_string(), STALE, "{field}");
        }
        for (field, invalid) in [
            ("project", json!(new_id())),
            ("chat", json!(new_id())),
            ("updated", json!(stamp - 1)),
            ("path", json!("ignored")),
            ("consent", json!(false)),
        ] {
            let mut bad = req.clone();
            bad[field] = invalid;
            assert!(remove(&bad).is_err(), "{field}");
        }
        {
            let _step = s.begin_installer("test")?;
            assert_eq!(
                remove(&req).unwrap_err().to_string(),
                "Installazione già in corso"
            );
        }
        s.with_repair_slot(mid, |_| {
            assert_eq!(remove(&req).unwrap_err().to_string(), STALE);
            Ok(Value::Null)
        })?;
        {
            let _held = fs::File::options().read(true).share_mode(0).open(&path)?;
            assert!(remove(&req).is_err());
            // A partial copy must block the action before opening the final one.
            fs::write(&partial, b"preserve")?;
            assert_eq!(remove(&req).unwrap_err().to_string(), INVALID);
            assert_eq!(fs::read(&partial)?, b"preserve");
            fs::remove_file(&partial)?;
        }
        assert_eq!(remove(&req).unwrap_err().to_string(), INVALID);
        assert_eq!(fs::read(&path)?, data);
        assert!(s.conn()?.has_row(
            "SELECT 1 FROM transfers WHERE id=? AND state='done' AND done=size",
            [mid]
        )?);
        assert!(s.transfers.lock().unwrap().is_empty());
        s.conn()?
            .execute("UPDATE transfers SET meta='{}' WHERE id=?", [mid])?;
        assert!(remove(&req).is_err());
        assert_eq!(fs::read(&path)?, data);
    }
    Ok(())
}
