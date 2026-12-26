use super::*;

fn request(pin: &Pin) -> Value {
    json!({
        "project":new_id(),"chat":new_id(),"request":new_id(),"variant":pin.variant,
        "version":VERSION,"id":pin.id,"bytes":pin.bytes,"ticket":new_id(),
        "consent":true,"included":true,"reviewed":true
    })
}

#[test]
fn four_known_x64_files_are_separate_from_models_and_executable_packages() -> Result<()> {
    assert_eq!(super::super::inspect::VERSION, VERSION);
    let list = info();
    assert_eq!(list["files"].as_array().unwrap().len(), 4);
    let mut ids = std::collections::BTreeSet::new();
    for (variant, expected) in [
        ("nvidia", 1_970_315_900u64),
        ("cu126", 1_861_634_192),
        ("amd", 1_587_621_825),
        ("intel", 1_403_003_776),
    ] {
        let pin = Pin::for_variant(variant)?;
        assert!(pin.name.ends_with(".7z") && !pin.name.contains(['/', '\\', ':']));
        assert!(!pin.name.contains("arm64") && pin.bytes == expected);
        assert_eq!(crate::models::digest_id(pin.id)?, pin.id);
        assert!(ids.insert(pin.id) && reserved(pin.id));
        assert!(crate::models::catalog_item(pin.id).is_err());
        assert!(
            pin.url()
                .starts_with("https://github.com/Comfy-Org/ComfyUI/releases/download/v0.50.0/")
        );
        let item = pin.item();
        assert_eq!(saved(&item)?, item);
        assert!(item["external"] == false && item["component"] == "comfypack");
        for (key, value) in [
            ("id", json!("unknown")),
            ("file", json!("../other")),
            ("bytes", json!(0)),
            ("revision", json!("latest")),
            ("url", json!("https://example.test/")),
            ("source", json!("file:///other")),
            ("external", json!(true)),
            ("component", json!("package")),
        ] {
            let mut altered = item.clone();
            altered[key] = value;
            assert!(saved(&altered).is_err());
        }
    }
    for variant in ["arm64", "nvidia_arm64", "cpu", "other", "../amd"] {
        assert!(Pin::for_variant(variant).is_err());
    }
    Ok(())
}

#[test]
fn only_the_reviewed_variant_and_exact_size_can_be_transferred() -> Result<()> {
    let valid = request(&PINS[0]);
    for method in ["comfypack.queue", "comfypack.export"] {
        validate_keys(method, &valid)?;
        for (key, value) in [
            ("variant", json!("amd")),
            ("id", json!(PINS[1].id)),
            ("bytes", json!("1970315900")),
            ("version", json!("0.50.1")),
            ("request", json!("")),
            ("ticket", json!(false)),
            ("consent", json!(false)),
            ("included", json!("true")),
            ("reviewed", json!(null)),
            ("path", json!("C:\\dir")),
            ("page", json!("license")),
            ("url", json!("https://example.test/")),
        ] {
            let mut changed = valid.clone();
            changed[key] = value;
            assert!(validate_keys(method, &changed).is_err());
        }
    }
    for method in [
        "comfypack.info",
        "comfypack.review",
        "comfypack.run",
        "comfypack.install",
    ] {
        assert!(validate_keys(method, &valid).is_err());
    }
    for key in ["release", "license", "taesd", "dependencies"] {
        validate_keys("comfypack.page", &json!({"page":key,"consent":true}))?;
        assert!(page(key)?.starts_with("https://github.com/"));
    }
    assert!(
        validate_keys(
            "comfypack.page",
            &json!({"page":"https://example.test/","consent":true})
        )
        .is_err()
    );
    assert!(validate_keys("comfypack.page", &json!({"page":"license"})).is_err());
    Ok(())
}

#[test]
fn ticket_is_fresh_project_bound_revocable_and_single_use() -> Result<()> {
    let slot = Reviews::default();
    let now = Instant::now();
    let issue = || {
        let v = slot.issue("p", Action::Queue, &PINS[0], now);
        assert_eq!(v["expiresIn"], 600);
        id(&v, "ticket").unwrap().to_owned()
    };
    let t = issue();
    assert!(slot.consume("q", Action::Queue, &PINS[0], &t, now).is_err());
    assert!(
        slot.consume("p", Action::Queue, &PINS[0], "unknown", now)
            .is_err()
    );
    slot.consume("p", Action::Queue, &PINS[0], &t, now)?;
    assert!(slot.consume("p", Action::Queue, &PINS[0], &t, now).is_err());
    assert!(
        slot.consume("p", Action::Export, &PINS[0], &issue(), now)
            .is_err()
    );
    assert!(
        slot.consume("p", Action::Queue, &PINS[1], &issue(), now)
            .is_err()
    );
    assert!(
        slot.consume("p", Action::Queue, &PINS[0], &issue(), now + TTL)
            .is_err()
    );
    let old = issue();
    let next = issue();
    assert!(
        slot.consume("p", Action::Queue, &PINS[0], &old, now)
            .is_err()
    );
    slot.revoke(Some("p"));
    assert!(
        slot.consume("p", Action::Queue, &PINS[0], &next, now)
            .is_err()
    );
    let latest = issue();
    slot.revoke(None);
    assert!(
        slot.consume("p", Action::Queue, &PINS[0], &latest, now)
            .is_err()
    );
    Ok(())
}
