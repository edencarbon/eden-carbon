//! Public Azure OpenAI v1 only. A model listing verifies catalog access.
//! Its model IDs do not identify the user's deployed endpoints.
use crate::connectors::{CAP, credits};
use anyhow::{Result, anyhow, bail, ensure};
use reqwest::{Client, RequestBuilder, Response, header::HeaderValue};
use serde::Deserialize;
use std::time::Duration;

const RESOURCE: &str =
    "Nome risorsa Azure non valido. Usa solo il nome prima di .openai.azure.com.";
const DEPLOYMENT: &str = "Nome del deployment Azure non valido.";
const CATALOG: &str = "Catalogo Azure non valido. Verifica risorsa e permessi.";
const UNAVAILABLE: &str = "API non raggiungibile";
const REVOKED: &str = "Connessione interrotta";

/// One ASCII DNS label under the public suffix. Never accept a URL, userinfo,
/// port, tenant path, IDN, sovereign endpoint, or an alternate service domain.
pub(super) fn origin(resource: &str) -> Result<String> {
    let name = resource.as_bytes();
    ensure!(
        (2..=63).contains(&name.len())
            && name[0].is_ascii_alphanumeric()
            && name[name.len() - 1].is_ascii_alphanumeric()
            && name.iter().all(|b| b.is_ascii_alphanumeric() || *b == b'-'),
        "{RESOURCE}"
    );
    let label = resource.to_ascii_lowercase();
    ensure!(!label.starts_with("xn--"), "{RESOURCE}");
    Ok(format!("https://{label}.openai.azure.com"))
}

pub(super) struct Target {
    resource: String,
    deployment: String,
    origin: String,
}

impl Target {
    pub(super) fn new(resource: &str, deployment: &str) -> Result<Self> {
        let origin = origin(resource)?;
        // EDEN's supported subset of deployment identifiers. Keep case.
        // The identifier is a JSON model value only, never part of a URL.
        let name = deployment.as_bytes();
        ensure!(
            (1..=64).contains(&name.len())
                && name[0].is_ascii_alphanumeric()
                && name
                    .iter()
                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(b)),
            "{DEPLOYMENT}"
        );
        Ok(Self {
            resource: resource.to_ascii_lowercase(),
            deployment: deployment.to_owned(),
            origin,
        })
    }

    pub(super) fn resource(&self) -> &str {
        &self.resource
    }

    pub(super) fn deployment(&self) -> &str {
        &self.deployment
    }

    pub(super) fn responses_url(&self) -> String {
        format!("{}/openai/v1/responses", self.origin)
    }

    fn catalog_request(&self, client: &Client, auth: &HeaderValue) -> Result<RequestBuilder> {
        let raw = auth.as_bytes();
        ensure!(
            (8..=4096).contains(&raw.len()) && raw.iter().all(u8::is_ascii_graphic),
            "Formato chiave non valido"
        );
        let get = client.get(format!("{}/openai/v1/models", self.origin));
        Ok(headers(get, auth))
    }

    /// Call only after explicit approval and credential selection for this
    /// exact resource. No inference, deployment name, message or user data.
    pub(super) async fn probe(
        &self,
        auth: &HeaderValue,
        permitted: &impl Fn() -> bool,
    ) -> Result<Vec<String>> {
        ensure!(permitted(), "{REVOKED}");
        let client = probe_client()?;
        let req = self.catalog_request(&client, auth)?;
        let transfer = async {
            ensure!(permitted(), "{REVOKED}");
            let response = req.send().await.map_err(|_| anyhow!("{UNAVAILABLE}"))?;
            self.read_catalog(response, permitted).await
        };
        tokio::select! {
            result = transfer => result,
            _ = async {
                while permitted() {
                    tokio::time::sleep(Duration::from_millis(80)).await;
                }
            } => bail!("{REVOKED}"),
        }
    }

    async fn read_catalog(
        &self,
        mut response: Response,
        permitted: &impl Fn() -> bool,
    ) -> Result<Vec<String>> {
        ensure!(permitted(), "{REVOKED}");
        if response.status().as_u16() == 404 {
            // No deployment was requested, so a "model not found" diagnosis
            // here would point users at the wrong setting.
            bail!("{CATALOG}");
        }
        credits::check(&mut response).await?;
        let json = response
            .headers()
            .get("content-type")
            .and_then(|h| h.to_str().ok())
            .and_then(|v| v.split(';').next())
            .is_some_and(|v| v.trim().eq_ignore_ascii_case("application/json"));
        ensure!(
            response.status().as_u16() == 200
                && json
                && response.content_length().unwrap_or_default() <= CAP as u64,
            "{CATALOG}"
        );
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| anyhow!("{CATALOG}"))? {
            ensure!(permitted(), "{REVOKED}");
            ensure!(chunk.len() <= CAP - bytes.len(), "{CATALOG}");
            bytes.extend_from_slice(&chunk);
        }
        validate_catalog(&bytes)?;
        ensure!(permitted(), "{REVOKED}");
        // No catalog IDs, names or metadata enter the deployment picker.
        Ok(vec![self.deployment.clone()])
    }
}

fn probe_client() -> Result<Client> {
    Client::builder()
        .https_only(true)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|_| anyhow!("{UNAVAILABLE}"))
}

/// The parent creates the POST builder from Target::responses_url() only.
/// The raw resource key never goes into a query string or a bearer token.
pub(super) fn headers(builder: RequestBuilder, auth: &HeaderValue) -> RequestBuilder {
    let mut secret = auth.clone();
    secret.set_sensitive(true);
    builder.header("api-key", secret)
}

fn validate_catalog(data: &[u8]) -> Result<()> {
    #[derive(Deserialize)]
    struct Model<'a> {
        object: &'a str,
        id: &'a str,
    }

    #[derive(Deserialize)]
    struct Catalog<'a> {
        object: &'a str,
        #[serde(borrow)]
        data: Vec<Model<'a>>,
        error: Option<serde::de::IgnoredAny>,
    }

    let catalog: Catalog<'_> = serde_json::from_slice(data).map_err(|_| anyhow!("{CATALOG}"))?;
    ensure!(
        catalog.object == "list"
            && catalog.error.is_none()
            && catalog
                .data
                .iter()
                .all(|m| m.object == "model" && !m.id.is_empty()),
        "{CATALOG}"
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const PLACEHOLDER: &str = "fixture-only-no-account";
    const DEPLOYED: &str = "Internal_Dep-4.1";

    #[test]
    fn one_fixed_public_resource_origin_and_case_preserving_model() -> Result<()> {
        let target = Target::new("ExAmple-42", DEPLOYED)?;
        assert_eq!(target.resource(), "example-42");
        assert_eq!(target.deployment(), DEPLOYED);
        assert_eq!(
            target.responses_url(),
            "https://example-42.openai.azure.com/openai/v1/responses"
        );
        assert_eq!(origin("A0")?, "https://a0.openai.azure.com");
        assert!(Target::new(&"a".repeat(63), &"x".repeat(64)).is_ok());
        assert!(Target::new(&"a".repeat(64), "X").is_err());
        assert!(Target::new("ab", &"x".repeat(65)).is_err());
        for label in [
            "",
            "x",
            " a0",
            "a0 ",
            "-ab",
            "ab-",
            "xn--test",
            "XN--TEST",
            "x.y",
            "ab.openai.azure.com",
            "ab.services.ai.azure.com",
            "https://ab",
            "ab:443",
            "ab/",
            "x@y",
            "ab#x",
            "ab?x",
            "ab%2e",
            "ab\t",
            "áó",
        ] {
            assert!(origin(label).is_err());
            assert!(Target::new(label, DEPLOYED).is_err());
        }
        for deployment in [
            "",
            "-abc",
            "..",
            "a/b",
            "a b",
            "a\\b",
            "x:y",
            "abc?",
            "X\n",
            "a%20",
            "a\u{200f}",
        ] {
            assert!(Target::new("ab", deployment).is_err());
        }
        Ok(())
    }

    #[test]
    fn built_requests_carry_the_key_only_in_the_sensitive_header() -> Result<()> {
        let target = Target::new("example-42", DEPLOYED)?;
        let client = probe_client()?;
        let key = HeaderValue::from_static(PLACEHOLDER);
        let get = target.catalog_request(&client, &key)?.build()?;
        assert_eq!(get.method(), reqwest::Method::GET);
        assert!(get.body().is_none());
        assert_eq!(
            get.url().as_str(),
            "https://example-42.openai.azure.com/openai/v1/models"
        );
        assert!(!get.url().as_str().contains(DEPLOYED));
        assert!(
            target
                .catalog_request(&client, &HeaderValue::from_static("Bearer fixture"))
                .is_err()
        );
        let body = super::super::request("Azure OpenAI", target.deployment(), "Reviewed", 32);
        assert_eq!(
            body,
            json!({"model":DEPLOYED,"input":"Reviewed","max_output_tokens":32,
            "stream":true,"store":false})
        );
        let post = headers(client.post(target.responses_url()).json(&body), &key).build()?;
        assert_eq!(post.method(), reqwest::Method::POST);
        for req in [get, post] {
            assert_eq!(req.url().scheme(), "https");
            assert_eq!(req.url().host_str(), Some("example-42.openai.azure.com"));
            assert!(req.url().port().is_none() && req.url().query().is_none());
            assert!(!req.url().as_str().contains(PLACEHOLDER));
            assert!(req.headers()["api-key"].is_sensitive());
            assert!(req.headers()["api-key"].as_bytes() == PLACEHOLDER.as_bytes());
            assert!(!req.headers().contains_key("authorization"));
            assert!(!req.headers().contains_key("x-api-key"));
        }
        Ok(())
    }

    fn synthetic(code: u16, mime: &str, body: &str) -> Result<Response> {
        Ok(tauri::http::Response::builder()
            .status(code)
            .header("content-type", mime)
            .body(reqwest::Body::from(body.to_owned()))?
            .into())
    }

    #[test]
    fn access_check_returns_only_the_manual_deployment() -> Result<()> {
        let target = Target::new("example-42", DEPLOYED)?;
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_time()
            .build()?;
        for body in [
            r#"{"object":"list","data":[]}"#,
            r#"{"object":"list","data":[{"object":"model","id":"base-model-only","owned_by":"synthetic"}]}"#,
        ] {
            let response = synthetic(200, "application/json; charset=utf-8", body)?;
            let picked = rt.block_on(target.read_catalog(response, &|| true))?;
            assert_eq!(picked, vec![DEPLOYED]);
        }
        for (code, mime, body) in [
            (200, "application/json", r#"{"data":[]}"#),
            (
                200,
                "application/json",
                r#"{"object":"list","data":[null]}"#,
            ),
            (
                200,
                "application/json",
                r#"{"object":"list","data":[],"error":{"message":"do-not-show"}}"#,
            ),
            (200, "text/html", "do-not-show"),
            (204, "application/json", ""),
            (307, "application/json", "do-not-show"),
            (401, "application/json", "do-not-show"),
            (404, "application/json", "do-not-show"),
            (
                429,
                "application/json",
                r#"{"error":{"code":"insufficient_quota","message":"do-not-show"}}"#,
            ),
        ] {
            let response = synthetic(code, mime, body)?;
            let error = rt
                .block_on(target.read_catalog(response, &|| true))
                .unwrap_err();
            assert!(!format!("{error:#}").contains("do-not-show"));
        }
        let response = synthetic(200, "application/json", r#"{"object":"list","data":[]}"#)?;
        let stopped = rt.block_on(target.read_catalog(response, &|| false));
        assert_eq!(stopped.unwrap_err().to_string(), REVOKED);
        Ok(())
    }
}
