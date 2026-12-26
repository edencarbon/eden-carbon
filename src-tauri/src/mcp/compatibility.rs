//! Classify the first modern tools/list HTTP 400. A possible older server
//! warrants a new user review, never a second HTTP request on its own.
use super::invalid;
use anyhow::{Result, bail, ensure};
use reqwest::{Response, header::CONTENT_TYPE};
use serde::Deserialize;
use serde_json::Value;

const LIMIT: usize = 16_384;
const REJECTED: &str = "Richiesta MCP rifiutata. Verifica percorso e versione del protocollo";
const OVERSIZE: &str = "Risposta MCP troppo grande";

#[derive(Debug)]
pub(super) struct MayRequireInitialize;

impl std::fmt::Display for MayRequireInitialize {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(REJECTED)
    }
}
impl std::error::Error for MayRequireInitialize {}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    jsonrpc: String,
    id: Option<String>,
    error: Problem,
}

#[derive(Deserialize)]
struct Problem {
    code: i64,
    #[serde(rename = "message")]
    _message: String,
}

fn classify(bytes: &[u8], id: &str, json: bool) -> Result<Value> {
    ensure!(bytes.len() <= LIMIT, OVERSIZE);
    if bytes.is_empty() {
        bail!(MayRequireInitialize)
    }
    ensure!(json, REJECTED);
    let response: Envelope = serde_json::from_slice(bytes).map_err(|_| invalid())?;
    ensure!(
        response.jsonrpc == "2.0" && response.id.as_deref().is_none_or(|echo| echo == id),
        invalid()
    );
    // Ignore error text, data and suggested URLs. Some SDKs report no ID
    // because they reject the HTTP request before decoding the RPC.
    match response.error.code {
        -32020 => bail!("Il server MCP ha rifiutato le intestazioni del protocollo."),
        -32021 => bail!("Il server MCP richiede una funzione client non supportata."),
        -32022 => {
            bail!("Il server MCP non accetta la versione 2026-07-28. Verifica le versioni offerte.")
        }
        // v1 SDK before initialization, invalid request, method not found.
        -32000 | -32600 | -32601 => bail!(MayRequireInitialize),
        _ => bail!(REJECTED),
    }
}

pub(super) async fn first_catalogue_error(mut response: Response, id: &str) -> Result<Value> {
    ensure!(
        response.content_length().is_none_or(|n| n <= LIMIT as u64),
        OVERSIZE
    );
    ensure!(
        response.headers().get_all(CONTENT_TYPE).iter().count() <= 1,
        REJECTED
    );
    let json = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(';').next())
        .is_some_and(|s| s.trim().eq_ignore_ascii_case("application/json"));
    let mut raw = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| invalid())? {
        ensure!(chunk.len() <= LIMIT - raw.len(), OVERSIZE);
        raw.extend_from_slice(&chunk);
    }
    classify(&raw, id, json)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_a_small_legacy_error_can_offer_a_second_review() {
        let review = |bytes: &[u8], json| {
            let error = classify(bytes, "testid", json).unwrap_err();
            assert!(!error.to_string().contains("REMOTE_TEXT"));
            error.is::<MayRequireInitialize>()
        };
        assert!(review(&[], false));
        for code in [
            -32000, -32600, -32601, -32020, -32021, -32022, -32042, -32602, -32099, 400,
        ] {
            let mut value =
                json!({"jsonrpc":"2.0","id":null,"error":{"code":code,"message":"REMOTE_TEXT"}});
            let expected = matches!(code, -32000 | -32600 | -32601);
            assert_eq!(review(value.to_string().as_bytes(), true), expected);
            value["id"] = json!("testid");
            assert_eq!(review(value.to_string().as_bytes(), true), expected);
            assert!(!review(value.to_string().as_bytes(), false));
            value["id"] = json!("another");
            assert!(!review(value.to_string().as_bytes(), true));
        }
        assert!(!review(&vec![0; LIMIT + 1], true));
        for raw in [
            r#"{"jsonrpc":"2.0","error":{"code":-32022,"code":-32000,"message":"a"}}"#,
            r#"{"jsonrpc":"2.0","error":{"code":-32000,"message":"a"},"result":{}}"#,
            r#"{"jsonrpc":"2.0","error":{"code":-32000}}"#,
            r#"{"jsonrpc":"2.0","error":{"code":-32000,"message":"a"},"method":"initialize"}"#,
            "null",
            "[]",
            "<html>",
            " ",
            "{",
        ] {
            assert!(!review(raw.as_bytes(), true));
        }
    }
}
