use super::*;

fn preferences() -> Value {
    json!({"id":"a".repeat(64),"parallel":6,"context":32768,"reasoning":"high"})
}

#[test]
fn plans_are_bounded_and_include_all_sessions_and_the_device_reserve() -> Result<()> {
    let valid = preferences();
    let plan = Plan::read(&valid)?;
    assert_eq!(plan.save(), valid);
    let bytes = 18 * 1024 * 1024 * 1024;
    assert_eq!(plan.estimate(bytes), 18432 + 2048 + 2304 + RESERVE);
    for (field, val) in [
        ("context", json!(0)),
        ("context", json!(100001)),
        ("parallel", json!(0)),
        ("parallel", json!(65)),
        ("parallel", json!(1.5)),
        ("reasoning", json!("--debug")),
        ("id", json!("../bad")),
    ] {
        let mut bad = valid.clone();
        bad[field] = val;
        assert!(Plan::read(&bad).is_err());
    }
    Ok(())
}

#[test]
fn installed_runtimes_have_independent_pins_and_cannot_be_chosen_by_path() {
    let root = tempfile::tempdir().unwrap();
    let p = root.path();
    assert!(!integrity::present(p));
    assert_ne!(
        integrity::family_hash(integrity::BASALT).unwrap(),
        integrity::family_hash("OmniVision-2").unwrap()
    );
    assert!(verified_tool(p, "../untrusted", "python.exe").is_err());
    assert!(verified_tool(p, "OmniVision-2", "../../windows.exe").is_err());
    assert!(std::fs::read_dir(p).unwrap().next().is_none());
    let base = p.join("Componenti");
    std::fs::create_dir_all(base.join("OmniVision-2")).unwrap();
    std::fs::write(base.join("OmniVision-2.manifest.json"), b"{}").unwrap();
    assert!(verified_tool(p, "OmniVision-2", "detect.py").is_err());
}

#[test]
fn errors_do_not_echo_internal_paths_or_bearer_values() {
    for raw in [
        r"failed on C:\data\model",
        "Bearer sensitive",
        "/profile/model",
    ] {
        assert_ne!(safe_reason(&anyhow::anyhow!("{raw}")), raw);
    }
}
