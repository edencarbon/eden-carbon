//! OpenRouter Chat Completions. Restrict results to named text models,
//! excluding automatic routers, web search suffixes and non-text outputs.
use super::*;

fn identifier(value: &str) -> bool {
    let name = value.strip_suffix(":free").unwrap_or(value);
    let Some((vendor, id)) = name.split_once('/') else {
        return false;
    };
    value.len() <= 180
        && !vendor.eq_ignore_ascii_case("openrouter")
        && [vendor, id].into_iter().all(|s| {
            s.as_bytes().first().is_some_and(u8::is_ascii_alphanumeric)
                && s.bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
                && !s.contains("..")
        })
}

pub(super) fn collect(body: &Value, out: &mut BTreeSet<String>) -> Result<()> {
    for entry in body["data"].as_array().context("Catalogo API inatteso")? {
        let id = string(entry, "id");
        let arch = &entry["architecture"];
        let text_in = arch["input_modalities"]
            .as_array()
            .is_some_and(|a| a.iter().any(|m| m == "text"));
        let text_out = arch["output_modalities"]
            .as_array()
            .is_some_and(|a| a.len() == 1 && a[0] == "text");
        let limit = entry["supported_parameters"]
            .as_array()
            .is_some_and(|a| a.iter().any(|m| m == "max_tokens"));
        if identifier(id) && text_in && text_out && limit {
            out.insert(id.to_owned());
        }
    }
    ensure!(out.len() <= 4096, "Troppi modelli disponibili");
    Ok(())
}

pub(super) fn request(model: &str, text: &str, limit: u64) -> Value {
    json!({"model":model, "messages":[{"role":"user","content":text}], "max_tokens":limit,
        "stream":true, "provider":{"allow_fallbacks":false,"require_parameters":true,"data_collection":"deny"}})
}

pub(super) fn event(value: &Value, out: &mut Stream) -> Result<Option<String>> {
    let invalid = "Formato inatteso nella risposta API";
    let usage = &value["usage"];
    if usage.is_object() {
        out.usage = json!({
            "prompt_tokens":usage["prompt_tokens"],
            "completion_tokens":usage["completion_tokens"],
            "total_tokens":usage["total_tokens"],
            "cached_tokens":usage["prompt_tokens_details"]["cached_tokens"],
            "reasoning_tokens":usage["completion_tokens_details"]["reasoning_tokens"]
        });
    }
    let choices = value["choices"].as_array().context(invalid)?;
    if choices.is_empty() && usage.is_object() {
        return Ok(None);
    }
    ensure!(choices.len() == 1, "{invalid}");
    let c = &choices[0];
    ensure!(
        c["error"].is_null(),
        "Il servizio ha interrotto la risposta"
    );
    ensure!(c["index"].is_null() || c["index"] == 0, "{invalid}");
    let full = value["object"] == "chat.completion";
    let part = if full { &c["message"] } else { &c["delta"] };
    ensure!(
        matches!(string(part, "role"), "" | "assistant"),
        "{invalid}"
    );
    // Omit reasoning, tool-call arguments and any extra provider data.
    let content = part["content"].as_str().filter(|s| !s.is_empty());
    ensure!(out.finish.is_empty() || content.is_none(), "{invalid}");
    if !c["finish_reason"].is_null() {
        let why = match string(c, "finish_reason") {
            "length" => "length",
            "stop" => "stop",
            "content_filter" => bail!("Il servizio ha bloccato la richiesta o la risposta."),
            _ => bail!("Il servizio ha interrotto la risposta"),
        };
        // A final usage event may repeat the terminal reason, but it must
        // never change it or add more output after the first terminal event.
        ensure!(out.finish.is_empty() || out.finish == why, "{invalid}");
        out.finish = why.into();
        out.finished = full;
    }
    Ok(content.map(str::to_owned))
}
