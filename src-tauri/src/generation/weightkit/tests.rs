use super::*;
use std::{fs, path::Path};

#[test]
fn exact_sources_are_external_hub_data_only() -> Result<()> {
    for (recipe, bytes) in [
        (Recipe::Image, 4_265_146_304u64),
        (Recipe::Video, 9_828_025_775),
    ] {
        let origin = Source::for_recipe(recipe);
        assert_eq!(recipe.weights().iter().map(|w| w.bytes).sum::<u64>(), bytes);
        let manifest = origin.manifest(recipe)?;
        assert_eq!(
            manifest["files"].as_array().unwrap().len(),
            recipe.weights().len()
        );
        assert!(
            origin
                .link(recipe, "model")?
                .starts_with("https://huggingface.co/Comfy-Org/")
        );
        assert!(origin.link(recipe, "license")?.starts_with("https://"));
        for w in recipe.weights() {
            let item = origin.item(recipe, w)?;
            hub::validate_item(&item)?;
            assert_eq!(item["external"], true);
            assert_eq!(item["id"], w.sha256);
            assert_eq!(item["bytes"], w.bytes);
            assert_eq!(item["container"], "Safetensors");
            let expected = if recipe == Recipe::Image {
                w.name.to_owned()
            } else {
                format!("split_files/{}/{}", w.folder, w.name)
            };
            assert_eq!(
                hub::file_url(&item)?,
                format!(
                    "https://huggingface.co/{}/resolve/{}/{}",
                    origin.repo, origin.revision, expected
                )
            );
            assert!(origin.link(recipe, w.sha256)?.contains("/blob/"));
        }
        for bad in ["https://example.test", "../", "resolve", "license?x", ""] {
            assert!(origin.link(recipe, bad).is_err());
        }
    }
    Ok(())
}

fn request() -> Value {
    let recipe = Recipe::Video;
    let file = &recipe.weights()[1];
    json!({"recipe":recipe,"revision":Source::for_recipe(recipe).revision,
        "request":new_id(),"project":new_id(),"chat":new_id(),
        "files":[file.sha256],"bytes":file.bytes,"consent":true,"accepted":true})
}

#[test]
fn only_the_reviewed_revision_subset_and_total_are_accepted() {
    let req = request();
    assert_eq!(
        selection(Recipe::Video, &req).unwrap()[0].folder,
        "text_encoders"
    );
    let sha = &req["files"][0];
    for files in [
        json!([]),
        json!([sha, sha]),
        json!([Recipe::Image.weights()[0].sha256]),
        json!(["../file"]),
        json!([null]),
        json!(sha),
    ] {
        let mut bad = req.clone();
        bad["files"] = files;
        assert!(selection(Recipe::Video, &bad).is_err());
    }
    for size in [json!(0), json!(-1), json!("6735906897"), json!(null)] {
        let mut bad = req.clone();
        bad["bytes"] = size;
        assert!(selection(Recipe::Video, &bad).is_err());
    }
    for method in ["weightkit.queue", "weightkit.copy"] {
        assert_eq!(parse_request(method, &req).unwrap(), Recipe::Video);
        for (key, value) in [
            ("consent", json!(false)),
            ("accepted", json!("true")),
            ("revision", json!("main")),
            ("recipe", json!("unknown")),
            ("path", json!("any")),
            ("url", json!("https://example.test")),
            ("folder", json!("other")),
            ("sha256", json!("other")),
            ("page", json!("model")),
        ] {
            let mut bad = req.clone();
            bad[key] = value;
            assert!(parse_request(method, &bad).is_err());
        }
    }
    assert!(parse_request("weightkit.info", &req).is_err());
    assert!(parse_request("weightkit.check", &req).is_err());
    assert!(parse_request("weightkit.run", &req).is_err());
}

#[test]
fn managed_cache_commit_never_replaces_a_competing_file() -> Result<()> {
    let folder = tempfile::tempdir()?;
    let partial = folder.path().join("test.part");
    let final_path = folder.path().join("test.safetensors");
    fs::write(&partial, b"new")?;
    fs::write(&final_path, b"prior")?;
    assert!(files::commit_cache(&partial, &final_path).is_err());
    assert_eq!(fs::read(&final_path)?, b"prior");
    assert_eq!(files::partial_bytes(&partial, 4)?, 3);
    assert!(files::partial_bytes(&partial, 2).is_err());
    let clean = folder.path().join("unused.safetensors");
    assert!(files::commit_cache(&partial, Path::new("other.safetensors")).is_err());
    files::commit_cache(&partial, &clean)?;
    assert!(files::absent(&partial)?);
    assert_eq!(fs::read(clean)?, b"new");
    Ok(())
}
