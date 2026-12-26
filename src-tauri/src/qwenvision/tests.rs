//! Synthetic, offline checks. No executable, model, folder, socket or hardware.
use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::json;
use std::io::Cursor;

fn metadata(artifact: &Artifact) -> Value {
    json!({
        "origin":"hf", "repo":REPO, "revision":"1cd86afb9a95c410a6038ab3b40d8b578c892266",
        "file":artifact.name, "id":artifact.sha, "bytes":artifact.bytes,
        "external":artifact.external, "container":"GGUF", "license":"apache-2.0", "blocked":""
    })
}

#[test]
fn exact_model_and_projector_are_not_interchangeable() -> Result<()> {
    for pin in [&TEXT, &PROJECTOR] {
        let v = metadata(pin);
        pin.check(&v)?;
        for (field, wrong) in [
            ("id", json!("a".repeat(64))),
            ("revision", json!("main")),
            ("bytes", json!(pin.bytes + 1)),
            ("repo", json!("Example/Another")),
            ("container", json!("ONNX")),
            ("external", json!(!pin.external)),
            ("file", json!("unknown.gguf")),
            ("license", json!("other")),
            ("blocked", json!("restricted")),
        ] {
            let mut item = v.clone();
            item[field] = wrong;
            assert!(pin.check(&item).is_err(), "{field}");
        }
    }
    assert!(PROJECTOR.check(&metadata(&TEXT)).is_err());
    assert!(TEXT.check(&metadata(&PROJECTOR)).is_err());
    Ok(())
}

#[test]
fn a_single_rgb_png_matches_approved_pixels_and_has_no_chat_history() -> Result<()> {
    let rgb = [230, 0, 0, 0, 215, 0, 0, 0, 195, 17, 17, 17];
    let digest = hash(&rgb);
    let input = Input {
        width: 2,
        height: 2,
        rgb: &rgb,
        sha256: &digest,
        language: "en",
        prompt: "Describe the colors.",
        deadline: Instant::now() + Duration::from_secs(60),
        cancelled: &|| false,
    };
    let body = payload(&input)?;
    let value: Value = serde_json::from_slice(&body)?;
    assert_eq!(value["stream"], false);
    assert_eq!(value["cache_prompt"], false);
    assert_eq!(value["model"], ALIAS);
    assert_eq!(value["max_tokens"], OUTPUT);
    assert!(value["tools"].is_null() && value["api_key"].is_null());
    let messages = value["messages"].as_array().unwrap();
    assert_eq!(messages.len(), 1);
    assert_eq!(messages[0]["role"], "user");
    let parts = messages[0]["content"].as_array().unwrap();
    assert_eq!(parts.len(), 2);
    assert_eq!(parts[0]["type"], "image_url");
    assert_eq!(parts[1]["type"], "text");
    assert!(string(&parts[1], "text").ends_with(input.prompt));
    let image = string(&parts[0]["image_url"], "url")
        .strip_prefix("data:image/png;base64,")
        .unwrap();
    let mut decoder = png::Decoder::new(Cursor::new(STANDARD.decode(image)?)).read_info()?;
    assert_eq!(decoder.info().color_type, png::ColorType::Rgb);
    assert_eq!(decoder.info().bit_depth, png::BitDepth::Eight);
    let mut decoded = [0u8; 12];
    decoder.next_frame(&mut decoded)?;
    assert_eq!(decoded, rgb);
    let mut bad = input;
    bad.sha256 = "wrong";
    assert!(payload(&bad).is_err());
    bad.sha256 = &digest;
    bad.width = 3;
    assert!(payload(&bad).is_err());
    bad.width = 2;
    bad.cancelled = &|| true;
    assert!(payload(&bad).is_err());
    Ok(())
}

#[test]
fn prompt_and_visual_budgets_leave_room_for_the_fixed_template() {
    for language in ["fr", "it", "en", "es", "de"] {
        assert!(instruction(language).len() + 2002 + 256 + VISUAL + OUTPUT <= CONTEXT);
    }
}

#[test]
fn responses_reject_other_models_tool_calls_and_inconsistent_usage() -> Result<()> {
    let base = json!({
        "model":ALIAS, "usage":{"prompt_tokens":88, "completion_tokens":2},
        "choices":[{"message":{"role":"assistant", "content":"red"}, "finish_reason":"stop"}]
    });
    assert_eq!(answer(base.clone(), "en")?, "red");
    let mut partial = base.clone();
    partial["choices"][0]["finish_reason"] = "length".into();
    assert!(answer(partial, "it")?.ends_with(clipped("it")));
    for (field, value) in [
        ("/model", json!("other")),
        ("/usage/completion_tokens", json!(193)),
        ("/usage/prompt_tokens", json!(4095)),
        ("/usage", Value::Null),
        ("/choices/0/message/content", json!("   ")),
        ("/choices/0/message/role", json!("tool")),
        ("/choices/0/finish_reason", json!("tool_calls")),
    ] {
        let mut bad = base.clone();
        *bad.pointer_mut(field).unwrap() = value;
        assert!(answer(bad, "it").is_err(), "{field}");
    }
    let mut actions = base;
    actions["choices"][0]["message"]["tool_calls"] = json!([{"id":"test"}]);
    assert!(answer(actions, "en").is_err());
    Ok(())
}
