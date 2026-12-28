//! Synthetic receipt tests. No real model, profile or transfer.
use super::*;

fn complete(item: &Value) -> Value {
    json!({"meta":item, "size":item["bytes"], "done":item["bytes"], "state":"done","updated":1})
}

#[test]
fn no_receipt_never_clobbers_a_registered_or_untracked_copy() -> Result<()> {
    let [base, projection] = crate::qwenvision::setup_files()?;
    let registered = json!({"bytes":base["bytes"], "context":4096});
    let none = Value::Null;
    let empty = || Ok(false);
    let exists = || Ok(true);
    assert!(classify(&base, &none, &none, empty)? == Missing);
    assert!(classify(&base, &none, &registered, empty)? == Review);
    assert!(classify(&base, &none, &none, exists)? == Review);
    assert!(classify(&base, &complete(&base), &registered, exists)? == Present);
    assert!(classify(&base, &complete(&base), &registered, empty)? == Review);
    assert!(classify(&base, &complete(&base), &none, exists)? == Review);
    assert!(classify(&projection, &complete(&projection), &none, exists)? == Present);
    assert!(classify(&projection, &complete(&projection), &none, empty)? == Restore);
    assert!(classify(&projection, &complete(&projection), &registered, exists).is_err());
    let short = json!({"bytes":base["bytes"], "context":2048});
    assert!(classify(&base, &complete(&base), &short, exists).is_err());
    Ok(())
}

#[test]
fn moved_incomplete_or_conflicting_downloads_cannot_be_reassigned() -> Result<()> {
    let detector = omni::setup_file()?;
    let none = Value::Null;
    for (field, bad) in [
        ("id", json!("1".repeat(64))),
        ("revision", json!("e".repeat(40))),
        ("repo", json!("user/repo")),
        ("container", json!("GGUF")),
        ("license", json!("mit")),
        ("file", json!("model.onnx")),
        ("component", json!("package")),
        ("ticket", json!(new_id())),
        ("external", json!(false)),
        ("bytes", json!(1)),
        ("weightkit", json!(true)),
    ] {
        let mut row = complete(&detector);
        row["meta"][field] = bad;
        assert!(
            classify(&detector, &row, &none, || panic!(
                "untrusted path consulted"
            ))
            .is_err()
        );
    }
    for phase in ["queued", "running", "checking", "paused", "error"] {
        let mut row = complete(&detector);
        row["state"] = json!(phase);
        assert!(classify(&detector, &row, &none, || panic!("busy path consulted"))? == Busy);
    }
    let mut row = complete(&detector);
    row["done"] = json!(0);
    assert!(classify(&detector, &row, &none, || Ok(false))? == Review);
    row["state"] = json!("removed");
    assert!(classify(&detector, &row, &none, || Ok(false))? == Restore);
    assert!(classify(&detector, &row, &none, || Ok(true))? == Review);
    assert!(classify(&detector, &row, &none, || anyhow::bail!("unavailable")).is_err());
    row["state"] = json!("cancelled");
    assert!(classify(&detector, &row, &none, || Ok(false))? == Missing);
    Ok(())
}
