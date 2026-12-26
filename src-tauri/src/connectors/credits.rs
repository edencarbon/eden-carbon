//! Translate only recognized machine-readable errors. Never put provider
//! messages, request IDs, response bodies, or headers in a local error.
use super::*;

pub(super) const BILLING: &str =
    "Problema di fatturazione API. Verifica il tuo account presso il fornitore.";
const CREDIT: &str = "Crediti API esauriti. Verifica il saldo presso il fornitore.";
const SPEND: &str = "Limite di spesa API dell’organizzazione raggiunto.";
const QUOTA: &str = "Quota API esaurita. Verifica crediti e limiti di spesa presso il fornitore.";
const RATE: &str = "Troppe richieste API. Attendi prima di confermare un nuovo invio.";
const MAX_ERROR: usize = 8192;

fn known(error: &Value) -> Option<&'static str> {
    if error["details"].as_array().is_some_and(|parts| {
        parts.iter().any(|d| {
            matches!(
                string(d, "reason"),
                "API_KEY_INVALID" | "API_KEY_EXPIRED" | "API_KEY_SERVICE_BLOCKED"
            )
        })
    }) {
        return Some("Accesso rifiutato. Verifica chiave e permessi");
    }
    // A precise code takes precedence over a generic insufficient_quota type.
    for field in ["code", "type"] {
        match string(error, field) {
            "credit_balance_exhausted" => return Some(CREDIT),
            "organization_spend_limit_exceeded" => return Some(SPEND),
            "insufficient_quota" => return Some(QUOTA),
            "billing_error" => return Some(BILLING),
            "rate_limit_error" | "rate_limit_exceeded" => return Some(RATE),
            _ => {}
        }
    }
    None
}

async fn hint(response: &mut reqwest::Response) -> Option<&'static str> {
    if response.content_length().unwrap_or(0) > MAX_ERROR as u64 {
        return None;
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if chunk.len() > MAX_ERROR - body.len() {
            return None;
        }
        body.extend_from_slice(&chunk);
    }
    let value: Value = serde_json::from_slice(&body).ok()?;
    known(&value["error"])
}

pub(super) async fn check(response: &mut reqwest::Response) -> Result<()> {
    let code = response.status().as_u16();
    // Bound the optional diagnostic independently from the request timeout.
    // Malformed, large, or stalled bodies always fall back to the HTTP status.
    if matches!(code, 400 | 422 | 429)
        && let Ok(Some(message)) =
            tokio::time::timeout(Duration::from_secs(1), hint(response)).await
    {
        bail!("{message}");
    }
    cloud::status(code)
}

pub(super) fn check_event(value: &Value) -> Result<()> {
    let error = if !value["error"].is_null() {
        &value["error"]
    } else if !value["response"]["error"].is_null() {
        &value["response"]["error"]
    } else if matches!(
        string(value, "type"),
        "error" | "response.error" | "response.failed"
    ) {
        value
    } else {
        return Ok(());
    };
    if let Some(message) = known(error) {
        bail!("{message}");
    }
    bail!("Il servizio ha interrotto la risposta")
}
