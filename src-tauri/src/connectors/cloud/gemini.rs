//! Google GenerateContent. Model identifiers are the only variable path part.
use super::*;

pub(super) fn model_id(id: &str) -> bool {
    id.len() <= 180
        && (id.starts_with("gemini-") || id.starts_with("gemma-"))
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
        && id.as_bytes().last().is_some_and(u8::is_ascii_alphanumeric)
        && !id.to_ascii_lowercase().split(['-', '_', '.']).any(|s| {
            matches!(
                s,
                "embedding"
                    | "embeddings"
                    | "audio"
                    | "tts"
                    | "image"
                    | "live"
                    | "speech"
                    | "robotics"
                    | "computer"
                    | "visiononly"
                    | "video"
                    | "transcription"
            )
        })
}

pub(super) fn collect(body: &Value, out: &mut BTreeSet<String>) -> Result<()> {
    for entry in body["models"].as_array().context("Catalogo API inatteso")? {
        let Some(id) = string(entry, "name").strip_prefix("models/") else {
            continue;
        };
        if model_id(id)
            && entry["supportedGenerationMethods"]
                .as_array()
                .is_some_and(|methods| methods.iter().any(|m| m == "generateContent"))
        {
            out.insert(id.to_owned());
        }
    }
    ensure!(out.len() <= 4096, "Troppi modelli disponibili");
    Ok(())
}

pub(super) fn request(text: &str, limit: u64) -> Value {
    json!({
        "contents":[{"role":"user","parts":[{"text":text}]}],
        "generationConfig":{"maxOutputTokens":limit}
    })
}

// Google counts cached prompt tokens in promptTokenCount. Reasoning tokens
// are included in totalTokenCount but are not part of candidatesTokenCount.
pub(super) fn event(value: &Value, out: &mut Stream) -> Result<Option<String>> {
    let blocked = "Il servizio ha bloccato la richiesta o la risposta.";
    let invalid = "Formato inatteso nella risposta API";
    let block = string(&value["promptFeedback"], "blockReason");
    ensure!(
        matches!(block, "" | "BLOCK_REASON_UNSPECIFIED"),
        "{blocked}"
    );
    let candidates = value["candidates"].as_array();
    if candidates.is_none_or(|a| a.is_empty()) {
        ensure!(value["usageMetadata"].is_object(), "{invalid}");
        return Ok(None);
    }
    let candidates = candidates.unwrap();
    ensure!(candidates.len() == 1, "{invalid}");
    let c = &candidates[0];
    ensure!(c["index"].is_null() || c["index"] == 0, "{invalid}");
    ensure!(
        matches!(string(&c["content"], "role"), "" | "model"),
        "{invalid}"
    );
    let reason = string(c, "finishReason");
    match reason {
        "" | "FINISH_REASON_UNSPECIFIED" => {}
        "STOP" | "MAX_TOKENS" => {
            out.finished = true;
            out.finish = if reason == "MAX_TOKENS" {
                "length"
            } else {
                "stop"
            }
            .into();
            let u = &value["usageMetadata"];
            let thinking = u["thoughtsTokenCount"].as_u64().unwrap_or(0);
            let tokens = u["candidatesTokenCount"]
                .as_u64()
                .and_then(|n| n.checked_add(thinking));
            out.usage = json!({"prompt_tokens":u["promptTokenCount"], "completion_tokens":tokens,
                "total_tokens":u["totalTokenCount"],"reasoning_tokens":u["thoughtsTokenCount"],
                "cached_tokens":u["cachedContentTokenCount"]});
        }
        "SAFETY"
        | "RECITATION"
        | "LANGUAGE"
        | "BLOCKLIST"
        | "PROHIBITED_CONTENT"
        | "SPII"
        | "IMAGE_SAFETY"
        | "IMAGE_PROHIBITED_CONTENT"
        | "IMAGE_RECITATION" => bail!("{blocked}"),
        _ => bail!("Il servizio ha interrotto la risposta"),
    }
    let mut body = String::new();
    if let Some(parts) = c["content"]["parts"].as_array() {
        for part in parts {
            if !part["thought"].is_null() && part["thought"] != false {
                continue;
            }
            // Do not display or execute tool arguments, signatures or media.
            if let Some(text) = part["text"].as_str() {
                body.push_str(text)
            }
        }
    }
    Ok((!body.is_empty()).then_some(body))
}
