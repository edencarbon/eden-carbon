// HTTP only. Keep the chosen origin and path stable for the whole session.
// Discovery, redirects, proxy settings, external links and automatic retries
// must never send credentials or arguments to a second destination.
use super::catalog::header_value;
use super::{Connection, Credentials, fresh, invalid};
use anyhow::{Result, bail, ensure};
use reqwest::{
    Client, StatusCode, Url,
    header::{ACCEPT, AUTHORIZATION, CONTENT_TYPE, HeaderValue},
};
use serde_json::{Value, json};
use std::{
    net::{IpAddr, Ipv4Addr, SocketAddr},
    time::Duration,
};

const URL_ERROR: &str = "Usa una porta locale esplicita o un dominio HTTPS pubblico, senza credenziali, query o frammenti";
const PRIVATE: &str = "Il server remoto deve avere solo indirizzi IP pubblici";
const NETWORK: &str = "Connessione MCP non riuscita. Controlla porta, rete e certificato";
const LIMIT: &str = "Risposta MCP troppo grande";
const MAX: usize = 524_288;
#[derive(Debug)]
pub(super) struct SessionError(&'static str);
impl std::fmt::Display for SessionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.0)
    }
}
impl std::error::Error for SessionError {}

#[derive(Clone)]
pub(super) struct Endpoint {
    pub url: Url,
    pub local: bool,
    peer: Option<SocketAddr>,
}
impl Endpoint {
    pub fn parse(raw: &str) -> Result<Self> {
        ensure!(
            (12..=1024).contains(&raw.len())
                && raw.is_ascii()
                && !raw.bytes().any(|b| b.is_ascii_control()
                    || b.is_ascii_whitespace()
                    || b"?#@\\%".contains(&b)),
            URL_ERROR
        );
        let url = Url::parse(raw).map_err(|_| anyhow::anyhow!(URL_ERROR))?;
        ensure!(
            url.username().is_empty()
                && url.password().is_none()
                && url.query().is_none()
                && url.fragment().is_none(),
            URL_ERROR
        );
        // Reject normalization tricks, shorthand IPv4, dot segments, mixed spelling,
        // encoded characters and implicit ports on loopback.
        ensure!(
            url.as_str() == raw || (url.path() == "/" && url.as_str() == format!("{raw}/")),
            URL_ERROR
        );
        let host = url.host_str().ok_or_else(|| anyhow::anyhow!(URL_ERROR))?;
        ensure!(
            url.path()
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"/-_.~".contains(&b))
                && !url.path().contains("//"),
            URL_ERROR
        );
        let peer = match host {
            "127.0.0.1" | "localhost" | "[::1]" => {
                let port = url
                    .port()
                    .filter(|p| *p >= 1024)
                    .ok_or_else(|| anyhow::anyhow!(URL_ERROR))?;
                ensure!(url.scheme() == "http", URL_ERROR);
                let ip = if host == "[::1]" {
                    IpAddr::from([0, 0, 0, 0, 0, 0, 0, 1])
                } else {
                    IpAddr::from(Ipv4Addr::LOCALHOST)
                };
                Some(SocketAddr::new(ip, port))
            }
            _ => {
                ensure!(
                    url.scheme() == "https"
                        && url.domain().is_some()
                        && host.contains('.')
                        && host.len() <= 253,
                    URL_ERROR
                );
                ensure!(url.port().is_none_or(|n| n >= 1024), URL_ERROR);
                ensure!(
                    host.split('.').all(|label| !label.is_empty()
                        && label.len() <= 63
                        && !label.starts_with('-')
                        && !label.ends_with('-')
                        && !label.starts_with("xn--")
                        && label
                            .bytes()
                            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')),
                    URL_ERROR
                );
                let suffix = host.rsplit('.').next().unwrap_or_default();
                ensure!(
                    suffix.len() >= 2
                        && suffix.bytes().all(|b| b.is_ascii_lowercase())
                        && !matches!(
                            suffix,
                            "localhost"
                                | "local"
                                | "home"
                                | "corp"
                                | "internal"
                                | "lan"
                                | "test"
                                | "invalid"
                                | "example"
                                | "onion"
                                | "arpa"
                        ),
                    URL_ERROR
                );
                None
            }
        };
        Ok(Self {
            url,
            local: peer.is_some(),
            peer,
        })
    }
    pub async fn pin(&mut self) -> Result<()> {
        if self.peer.is_some() {
            return Ok(());
        }
        let host = self.url.host_str().ok_or_else(invalid)?;
        let port = self.url.port_or_known_default().ok_or_else(invalid)?;
        // A terminating dot prevents DNS search suffix expansion.
        let found = tokio::net::lookup_host((format!("{host}.").as_str(), port))
            .await
            .map_err(|_| anyhow::anyhow!(NETWORK))?
            .take(33)
            .collect::<Vec<_>>();
        ensure!(
            !found.is_empty() && found.len() <= 32 && found.iter().all(|a| public_ip(a.ip())),
            PRIVATE
        );
        self.peer = found
            .iter()
            .find(|a| a.is_ipv4())
            .or_else(|| found.first())
            .copied();
        Ok(())
    }
}
pub(super) fn public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(a) => {
            let [x, y, z, _] = a.octets();
            !matches!(x, 0 | 10 | 127 | 224..=255)
                && !(x == 100 && (64..=127).contains(&y))
                && !(x == 169 && y == 254)
                && !(x == 172 && (16..=31).contains(&y))
                && !(x == 192 && (y == 168 || y == 0 && matches!(z, 0 | 2) || y == 88 && z == 99))
                && !(x == 198 && (matches!(y, 18 | 19) || y == 51 && z == 100))
                && !(x == 203 && y == 0 && z == 113)
                && a.octets() != [168, 63, 129, 16]
        }
        IpAddr::V6(a) => {
            let [x, y, ..] = a.segments();
            (0x2000..=0x3fff).contains(&x)
                && !(x == 0x2001 && (y <= 0x01ff || y == 0x0db8))
                && x != 0x2002
                && !(x == 0x3fff && y <= 0x0fff)
                && !(x == 0x2620 && y == 0x004f && a.segments()[2] == 0x8000)
        }
    }
}
fn network_error(error: reqwest::Error) -> anyhow::Error {
    if error.is_timeout() {
        anyhow::anyhow!("Tempo di attesa MCP esaurito")
    } else {
        anyhow::anyhow!(NETWORK)
    }
}
impl Connection {
    pub fn client(&self) -> Result<Client> {
        let host = self.endpoint.url.host_str().ok_or_else(invalid)?;
        let peer = self.endpoint.peer.ok_or_else(invalid)?;
        Client::builder()
            .connect_timeout(Duration::from_secs(5))
            .read_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(20))
            .http1_only()
            .retry(reqwest::retry::never())
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .resolve(host, peer)
            .https_only(!self.endpoint.local)
            .build()
            .map_err(network_error)
    }
    pub async fn request(
        &mut self,
        client: &Client,
        method: &str,
        mut params: Value,
        headers: &[(String, String)],
    ) -> Result<Value> {
        let notification = method == "notifications/initialized";
        let first_catalogue = self.modern
            && method == "tools/list"
            && self.session.is_none()
            && params.as_object().is_some_and(|v| v.is_empty());
        let rid = fresh();
        let mut post = client
            .post(self.endpoint.url.clone())
            .header(ACCEPT, "application/json, text/event-stream")
            .header(CONTENT_TYPE, "application/json");
        if self.modern {
            params["_meta"] = json!({
              "io.modelcontextprotocol/protocolVersion":self.version,
              "io.modelcontextprotocol/clientInfo":super::client_info(),
              "io.modelcontextprotocol/clientCapabilities":{}
            });
            post = post.header("Mcp-Method", method);
            if let Some(name) = params["name"].as_str() {
                post = post.header("Mcp-Name", header_value(name))
            }
            for (k, v) in headers {
                let mut val = HeaderValue::from_str(v).map_err(|_| invalid())?;
                val.set_sensitive(true);
                post = post.header(k, val)
            }
        }
        if method != "initialize" {
            post = post.header("MCP-Protocol-Version", self.version.as_str())
        }
        if let Some(session) = &self.session {
            post = post.header("MCP-Session-Id", session.header("")?)
        }
        if let Some(token) = &self.token {
            ensure!(!self.endpoint.local, URL_ERROR);
            post = post.header(AUTHORIZATION, token.header("Bearer ")?)
        }
        let mut body = json!({"jsonrpc":"2.0","method":method,"params":params});
        if !notification {
            body["id"] = json!(rid)
        }
        let mut response = post.json(&body).send().await.map_err(network_error)?;
        ensure!(response.remote_addr() == self.endpoint.peer, PRIVATE);
        match response.status() {
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => bail!(SessionError(
                "Accesso MCP negato. Verifica le autorizzazioni"
            )),
            StatusCode::NOT_FOUND if self.session.is_some() => {
                bail!(SessionError("Sessione MCP scaduta. Riconnetti il server"))
            }
            StatusCode::BAD_REQUEST if first_catalogue => {
                return super::compatibility::first_catalogue_error(response, &rid).await;
            }
            StatusCode::BAD_REQUEST | StatusCode::NOT_FOUND | StatusCode::METHOD_NOT_ALLOWED => {
                bail!("Richiesta MCP rifiutata. Verifica percorso e versione del protocollo")
            }
            StatusCode::TOO_MANY_REQUESTS => bail!("Troppe richieste al server MCP"),
            status if status.is_redirection() => bail!("Reindirizzamento MCP bloccato"),
            StatusCode::ACCEPTED if notification => return Ok(Value::Null),
            StatusCode::OK if !notification => {}
            _ => bail!("Risposta HTTP MCP inattesa"),
        }
        if method == "initialize" {
            let sessions = response.headers().get_all("MCP-Session-Id");
            ensure!(sessions.iter().count() <= 1, invalid());
            if let Some(v) = sessions.iter().next() {
                let value = v.to_str().map_err(|_| invalid())?;
                ensure!(
                    (1..=512).contains(&value.len())
                        && value.bytes().all(|n| (33..=126).contains(&n)),
                    invalid()
                );
                self.session = Some(Credentials::new(value))
            }
        }
        let mime = response
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default()
            .split(';')
            .next()
            .unwrap_or_default()
            .trim()
            .to_ascii_lowercase();
        ensure!(
            matches!(mime.as_str(), "application/json" | "text/event-stream"),
            invalid()
        );
        ensure!(
            response.content_length().is_none_or(|n| n <= MAX as u64),
            LIMIT
        );
        let mut parser = Receiver::default();
        let streaming = mime == "text/event-stream";
        let mut total = 0;
        let mut raw = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(network_error)? {
            total += chunk.len();
            ensure!(total <= MAX, LIMIT);
            if streaming {
                if let Some(result) = parser.consume(&chunk, &rid)? {
                    return self.checked(result);
                }
            } else {
                raw.extend_from_slice(&chunk)
            }
        }
        ensure!(!streaming, invalid());
        self.checked(message(&raw, &rid)?.ok_or_else(invalid)?)
    }
    fn checked(&self, result: Value) -> Result<Value> {
        for secret in [self.token.as_ref(), self.session.as_ref()]
            .into_iter()
            .flatten()
        {
            ensure!(
                !secret.in_result(&result),
                "Risposta MCP bloccata perché contiene una credenziale"
            );
        }
        Ok(result)
    }
}
fn message(bytes: &[u8], id: &str) -> Result<Option<Value>> {
    let mut value: Value = serde_json::from_slice(bytes).map_err(|_| invalid())?;
    ensure!(value["jsonrpc"] == "2.0", invalid());
    if value.get("method").is_some() {
        // No server-initiated requests, URL resolutions or automatic replies.
        ensure!(
            value.get("id").is_none()
                && value["method"]
                    .as_str()
                    .is_some_and(|s| s.starts_with("notifications/")),
            invalid()
        );
        return Ok(None);
    }
    ensure!(value["id"] == id, invalid());
    if value.get("error").is_some() {
        bail!("Il server MCP ha rifiutato la richiesta")
    }
    ensure!(value["result"].is_object(), invalid());
    Ok(Some(value["result"].take()))
}

#[derive(Default)]
struct Receiver {
    line: Vec<u8>,
    event: Vec<u8>,
    cr: bool,
}
impl Receiver {
    fn consume(&mut self, bytes: &[u8], rid: &str) -> Result<Option<Value>> {
        for &byte in bytes {
            if byte == b'\n' && self.cr {
                self.cr = false;
                continue;
            }
            self.cr = byte == b'\r';
            if self.cr || byte == b'\n' {
                if self.line.is_empty() {
                    if !self.event.is_empty() {
                        let result = message(&self.event, rid)?;
                        self.event.clear();
                        if result.is_some() {
                            return Ok(result);
                        }
                    }
                } else if let Some(data) = self.line.strip_prefix(b"data:") {
                    let row = data.strip_prefix(b" ").unwrap_or(data);
                    if !self.event.is_empty() {
                        self.event.push(b'\n')
                    }
                    self.event.extend_from_slice(row);
                }
                self.line.clear();
            } else {
                self.line.push(byte)
            }
        }
        Ok(None)
    }
}
