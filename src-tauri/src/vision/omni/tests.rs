use super::*;

fn output() -> Value {
    json!({
        "ok":true, "schema":1, "provider":"CPUExecutionProvider", "model":MODEL,
        "sha256":DIGEST, "inputSha256":"a".repeat(64), "width":960, "height":600,
        "truncated":false, "boxes":[
            {"id":1, "x":240, "y":91, "width":24, "height":24, "score":0.97},
            {"id":2, "x":727, "y":244, "width":115, "height":44, "score":0.83}
        ]
    })
}

fn wire(value: &Value) -> Vec<u8> {
    let mut bytes = serde_json::to_vec(value).unwrap();
    bytes.push(b'\n');
    bytes
}

fn read(raw: &[u8]) -> Result<(String, Vec<Value>)> {
    // Reply validation uses metadata only. No picture or model is loaded.
    parse(
        raw,
        &Input {
            width: 960,
            height: 600,
            rgb: &[],
            sha256: &"a".repeat(64),
            language: "it",
            prompt: "",
            deadline: Instant::now() + TIMEOUT,
            cancelled: &|| false,
        },
    )
}

#[test]
fn response_delivers_only_scored_rectangles_on_the_reviewed_canvas() -> Result<()> {
    let (text, items) = read(&wire(&output()))?;
    assert!(text.is_empty());
    assert_eq!(items.len(), 2);
    assert_eq!(
        items[0],
        json!({
            "x":240,"y":91,"width":24,"height":24,
            "label":"x 240 · y 91 · 24 × 24 px","confidence":0.97
        })
    );
    let mut response = output();
    response["boxes"] = json!([]);
    assert!(read(&wire(&response))?.1.is_empty());
    response["truncated"] = true.into();
    assert!(read(&wire(&response)).is_err());
    let mut regions = Vec::new();
    for i in 0..256 {
        regions.push(json!({"id":i+1, "x":i, "y":1, "width":1, "height":1, "score":0.05}));
    }
    response["boxes"] = json!(regions);
    let (note, items) = read(&wire(&response))?;
    assert!(note.contains("256"));
    assert_eq!(items.len(), 256);
    regions.push(json!({"id":257, "x":256, "y":1, "width":1, "height":1, "score":0.05}));
    response["boxes"] = json!(regions);
    assert!(read(&wire(&response)).is_err());
    Ok(())
}

#[test]
fn inconsistent_result_wrong_identity_and_overflow_are_rejected() {
    for (field, value) in [
        ("ok", json!(false)),
        ("schema", json!(2)),
        ("provider", json!("CUDAExecutionProvider")),
        ("model", json!("another")),
        ("sha256", json!("a".repeat(64))),
        ("inputSha256", json!("b".repeat(64))),
        ("width", json!(959)),
        ("height", json!(601)),
        ("text", json!("untrusted output")),
    ] {
        let mut v = output();
        v[field] = value;
        assert!(read(&wire(&v)).is_err(), "{field}");
    }
    for (field, value) in [
        ("id", json!(1)),
        ("x", json!(-1)),
        ("y", json!(570)),
        ("x", json!(u32::MAX)),
        ("width", json!(u32::MAX)),
        ("height", json!(0)),
        ("x", json!(3.5)),
        ("score", json!(0.01)),
        ("score", json!(0.99)),
        ("score", json!(1.1)),
        ("score", json!("0.95")),
        ("action", json!("untrusted")),
    ] {
        let mut v = output();
        v["boxes"][1][field] = value;
        assert!(read(&wire(&v)).is_err(), "{field}");
    }
    let mut valid = wire(&output());
    assert!(read(&[]).is_err());
    assert!(read(&valid[..valid.len() - 1]).is_err());
    valid.extend_from_slice(b"{}\n");
    assert!(read(&valid).is_err());
    let mut too_big = vec![b' '; MAX_OUTPUT];
    too_big.extend_from_slice(&wire(&output()));
    assert!(read(&too_big).is_err());
}

#[test]
fn only_the_reviewed_detector_and_embedded_python_layout_are_eligible() -> Result<()> {
    let item = json!({
        "origin":"hf","file":ARTIFACT,"repo":REPO,"revision":"f".repeat(40),
        "bytes":BYTES,"license":"mit","id":DIGEST,"blocked":"","external":true,"container":"ONNX"
    });
    pinned(&item)?;
    for (key, value) in [
        ("repo", json!("Example/Test")),
        ("file", json!("model.onnx")),
        ("revision", json!("main")),
        ("id", json!("0".repeat(64))),
        ("container", json!("GGUF")),
        ("bytes", json!(BYTES - 1)),
        ("external", json!(false)),
        ("blocked", json!("review required")),
        ("license", json!("")),
    ] {
        let mut bad = item.clone();
        bad[key] = value;
        assert!(pinned(&bad).is_err(), "{key}");
    }
    let good = "python313.zip\r\n.\r\nsite-packages\r\n";
    assert!(isolated_path(good.as_bytes()));
    for bad in [
        format!("{good}import site\r\n"),
        format!("{good}.."),
        good.replace("site-packages", "Lib"),
        good.replace("\r\n", "\n"),
        good.replace("python313.zip", "python312.zip"),
    ] {
        assert!(!isolated_path(bad.as_bytes()));
    }
    Ok(())
}
