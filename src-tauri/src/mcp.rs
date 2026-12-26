//! Project-local, user-driven MCP. A preview is an immutable, single-use plan,
//! not permission to execute a later request supplied by a document or model.
mod catalog;
mod compatibility;
#[cfg(test)]
mod tests;
mod transport;

use crate::{
    Service,
    util::{ensure_project, id, setting},
};
use anyhow::{Context, Result, bail, ensure};
use catalog::Tool;
use reqwest::header::HeaderValue;
use serde_json::{Value, json};
use std::collections::{BTreeSet, HashMap};
use std::sync::{
    Arc, Mutex, MutexGuard,
    atomic::{AtomicBool, Ordering::SeqCst},
};
use std::time::{Duration, Instant};
use transport::Endpoint;

const CURRENT: &str = "2026-07-28";
const LEGACY: &str = "2025-11-25";
const SUSPENDED: &str =
    "Modalità offline o pausa attiva. Le connessioni ad altri programmi sono sospese";
const EXPIRED: &str = "Conferma MCP scaduta. Rivedi la richiesta";
const UNAVAILABLE: &str = "Connessione MCP non disponibile";
const CANCELLED: &str = "Richiesta MCP interrotta";
const BLOCKED: &str = "Questo strumento MCP non è abilitato";
const TOO_LARGE: &str = "Catalogo MCP troppo grande";
const BAD_TOKEN: &str = "Inserisci solo un token Bearer destinato a questo server HTTPS";

fn invalid() -> anyhow::Error {
    anyhow::anyhow!("Risposta MCP non valida o non supportata")
}
fn fresh() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}
fn client_info() -> Value {
    json!({"name":"eden-carbon","version":env!("CARGO_PKG_VERSION")})
}
fn safe_text(s: &str, n: usize) -> bool {
    !s.is_empty()&&s.trim()==s&&s.len()<=n&&!s.chars().any(|c|c.is_control()||matches!(c,'\u{061c}'|'\u{200b}'..='\u{200f}'|'\u{2028}'..='\u{202e}'|'\u{2060}'..='\u{206f}'|'\u{feff}'))
}
fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or_default()
}

// No Debug or Serialize. Copies share the same in-memory buffer.
struct Secret(Vec<u8>);
impl Drop for Secret {
    fn drop(&mut self) {
        self.0.fill(0)
    }
}
#[derive(Clone)]
struct Credentials(Arc<Secret>);
impl Credentials {
    fn new(s: &str) -> Self {
        Self(Arc::new(Secret(s.as_bytes().to_vec())))
    }
    fn token(s: &str) -> Result<Self> {
        ensure!(
            (8..=4096).contains(&s.len())
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"-._~+/=".contains(&b))
                && !s.trim_end_matches('=').contains('=')
                && !s.trim_end_matches('=').is_empty(),
            BAD_TOKEN
        );
        Ok(Self::new(s))
    }
    fn header(&self, prefix: &str) -> Result<HeaderValue> {
        let mut buffer = Secret(prefix.as_bytes().to_vec());
        buffer.0.extend_from_slice(&self.0.0);
        let mut value = HeaderValue::from_bytes(&buffer.0).map_err(|_| invalid())?;
        value.set_sensitive(true);
        Ok(value)
    }
    fn in_result(&self, v: &Value) -> bool {
        let needle = std::str::from_utf8(&self.0.0).unwrap_or_default();
        let hit = |s: &str| s == needle || (needle.len() >= 6 && s.contains(needle));
        match v {
            Value::String(s) => hit(s),
            Value::Array(a) => a.iter().any(|value| self.in_result(value)),
            Value::Object(o) => o.iter().any(|(s, value)| hit(s) || self.in_result(value)),
            _ => false,
        }
    }
}
#[derive(Clone)]
struct Connection {
    endpoint: Endpoint,
    modern: bool,
    version: String,
    session: Option<Credentials>,
    token: Option<Credentials>,
}
impl Connection {
    async fn inventory(&mut self, running: &impl Fn() -> bool) -> Result<(Vec<Tool>, usize)> {
        ensure!(running(), CANCELLED);
        self.endpoint.pin().await?;
        ensure!(running(), CANCELLED);
        let client = self.client()?;
        if !self.modern {
            let hello = self
                .request(
                    &client,
                    "initialize",
                    json!({
                      "protocolVersion":LEGACY,"capabilities":{},"clientInfo":client_info()
                    }),
                    &[],
                )
                .await?;
            let version = text(&hello, "protocolVersion");
            ensure!(
                matches!(version, LEGACY | "2025-06-18" | "2025-03-26"),
                "Versione MCP non supportata"
            );
            ensure!(
                hello["capabilities"]["tools"].is_object(),
                "Il server MCP non offre strumenti"
            );
            self.version = version.to_string();
            ensure!(running(), CANCELLED);
            self.request(&client, "notifications/initialized", json!({}), &[])
                .await?;
        }
        let mut tools = Vec::new();
        let mut skipped = 0;
        let mut args = json!({});
        let mut cursors = BTreeSet::new();
        let mut bytes = 0;
        for _ in 0..8 {
            ensure!(running(), CANCELLED);
            let page = self.request(&client, "tools/list", args, &[]).await?;
            bytes += page.to_string().len();
            ensure!(bytes <= 262_144, TOO_LARGE);
            let rows = page["tools"].as_array().ok_or_else(invalid)?;
            catalog::take_tools(rows, self.modern, &mut tools, &mut skipped)?;
            if page["nextCursor"].is_null() {
                return Ok((tools, skipped));
            }
            let cursor = text(&page, "nextCursor");
            ensure!(
                safe_text(cursor, 2048) && cursors.insert(cursor.to_string()),
                invalid()
            );
            args = json!({"cursor":cursor});
        }
        bail!(TOO_LARGE)
    }
    async fn call(
        &mut self,
        tool: String,
        args: Value,
        headers: &[(String, String)],
    ) -> Result<Value> {
        let client = self.client()?;
        let answer = self
            .request(
                &client,
                "tools/call",
                json!({"name":tool,"arguments":args}),
                headers,
            )
            .await?;
        ensure!(
            answer.get("inputRequests").is_none() && answer.get("requestState").is_none(),
            "Lo strumento richiede un altro passaggio non supportato"
        );
        let mut parts = Vec::new();
        let mut skipped = 0usize;
        if let Some(content) = answer.get("content") {
            let blocks = content.as_array().ok_or_else(invalid)?;
            ensure!(blocks.len() <= 128, invalid());
            for block in blocks {
                if block["type"] == "text" {
                    let s = block["text"].as_str().ok_or_else(invalid)?;
                    if !s.is_empty() {
                        parts.push(s.to_string())
                    }
                } else {
                    skipped += 1
                }
            }
        }
        if let Some(structured) = answer.get("structuredContent") {
            ensure!(structured.is_object(), invalid());
            parts.push(serde_json::to_string(structured).map_err(|_| invalid())?);
        }
        ensure!(
            answer.get("content").is_some() || answer.get("structuredContent").is_some(),
            invalid()
        );
        let output = parts.join("\n\n");
        ensure!(output.len() <= 131_072, "Risultato MCP oltre 128 KB");
        Ok(json!({"text":output,"error":answer["isError"]==true,"skipped":skipped,"tool":tool}))
    }
}
struct Server {
    id: String,
    name: String,
    url: String,
    modern: bool,
    guided: bool,
    auth: bool,
    connection: Option<Connection>,
    tools: Vec<Tool>,
    skipped: usize,
}
impl Server {
    fn disable(&mut self) {
        self.connection = None;
        self.tools.clear();
        self.skipped = 0
    }
    fn public(&self) -> Value {
        json!({"id":self.id,"name":self.name,"url":self.url,
      "modern":self.modern,"auth":self.auth,"active":self.connection.is_some(),
      "version":self.connection.as_ref().map(|c|c.version.as_str()),"skipped":self.skipped,
      "tools":self.tools.iter().map(Tool::public).collect::<Vec<_>>()})
    }
}
enum Plan {
    Connect {
        server: Server,
        endpoint: Endpoint,
    },
    Call {
        server: String,
        tool: String,
        args: Value,
        headers: Vec<(String, String)>,
    },
}
fn connection_plan(
    ticket: &str,
    server: Server,
    endpoint: Endpoint,
    compatibility: bool,
) -> (Plan, Value) {
    let methods = if server.modern {
        vec!["tools/list"]
    } else {
        vec!["initialize", "notifications/initialized", "tools/list"]
    };
    let preview = json!({"ticket":ticket,"action":"connect","server":server.id,
        "url":server.url,"name":server.name,"auth":server.auth,"local":endpoint.local,"methods":methods,
        "version":if server.modern{CURRENT}else{LEGACY},"client":client_info(),
        "guided":server.guided,"compatibility":compatibility});
    (Plan::Connect { server, endpoint }, preview)
}

struct Pending {
    ticket: String,
    at: Instant,
    plan: Plan,
}
struct Run {
    ticket: String,
    server: String,
    cancel: Arc<AtomicBool>,
}
#[derive(Default)]
struct Project {
    servers: Vec<Server>,
    pending: Option<Pending>,
    running: Option<Run>,
}
impl Drop for Project {
    fn drop(&mut self) {
        if let Some(run) = &self.running {
            run.cancel.store(true, SeqCst)
        }
    }
}
impl Project {
    fn active(&self, id: &str) -> Result<&Server> {
        self.servers
            .iter()
            .find(|s| s.id == id && s.connection.is_some())
            .context(UNAVAILABLE)
    }
    fn stop_server(&mut self, id: &str) {
        self.pending = None;
        if let Some(run) = &self.running
            && run.server == id
        {
            run.cancel.store(true, SeqCst)
        }
    }
    fn prepare(&mut self, a: &Value) -> Result<Value> {
        ensure!(self.running.is_none(), "Una richiesta MCP è già in corso");
        self.pending = None;
        let ticket = fresh();
        let (plan, preview) = match text(a, "action") {
            "connect" => {
                let existing = text(a, "server");
                let (name, endpoint, modern, guided, auth, server_id) =
                    if existing.is_empty() {
                        ensure!(
                            self.servers.len() < 8,
                            "Limite di otto server MCP per progetto"
                        );
                        let name = text(a, "name");
                        ensure!(
                            safe_text(name, 96),
                            "Scegli un nome breve per il server MCP"
                        );
                        let endpoint = Endpoint::parse(text(a, "url"))?;
                        ensure!(
                            !self.servers.iter().any(|s| s.url == endpoint.url.as_str()
                                || s.name.eq_ignore_ascii_case(name)),
                            "Nome o indirizzo MCP già presente"
                        );
                        (
                            name.to_owned(),
                            endpoint,
                            a["modern"].as_bool().ok_or_else(invalid)?,
                            a["guided"] == true,
                            a["auth"] == true,
                            fresh(),
                        )
                    } else {
                        let s = self
                            .servers
                            .iter()
                            .find(|s| s.id == existing && s.connection.is_none())
                            .context(UNAVAILABLE)?;
                        (
                            s.name.clone(),
                            Endpoint::parse(&s.url)?,
                            s.modern,
                            s.guided,
                            s.auth,
                            s.id.clone(),
                        )
                    };
                ensure!(!auth || !endpoint.local, BAD_TOKEN);
                let server = Server {
                    id: server_id,
                    name,
                    url: endpoint.url.to_string(),
                    modern,
                    guided: guided && modern,
                    auth,
                    connection: None,
                    tools: vec![],
                    skipped: 0,
                };
                connection_plan(&ticket, server, endpoint, false)
            }
            "call" => {
                let s = self.active(text(a, "server"))?;
                let c = s.connection.as_ref().context(UNAVAILABLE)?;
                let tool = s
                    .tools
                    .iter()
                    .find(|t| t.name == text(a, "tool") && t.allowed)
                    .context(BLOCKED)?;
                let (args, headers) = tool.params(text(a, "arguments"))?;
                let payload = serde_json::to_string(&args).map_err(|_| invalid())?;
                let preview = json!({"ticket":ticket,"action":"call","server":s.id,"url":s.url,
       "name":s.name,"auth":s.auth,"local":c.endpoint.local,"methods":["tools/call"],
       "version":c.version,"tool":tool.name,"payload":payload,"headers":headers,"client":client_info()});
                (
                    Plan::Call {
                        server: s.id.clone(),
                        tool: tool.name.clone(),
                        args,
                        headers,
                    },
                    preview,
                )
            }
            _ => bail!(EXPIRED),
        };
        self.pending = Some(Pending {
            ticket,
            at: Instant::now(),
            plan,
        });
        Ok(preview)
    }
    fn review_legacy(&mut self, mut server: Server, endpoint: Endpoint) -> Result<Value> {
        // No I/O. Only a separate, one-use approval may start initialize.
        // The caller must supply a new token when authentication is required.
        ensure!(
            self.running.is_none()
                && self.pending.is_none()
                && server.connection.is_none()
                && server.modern
                && server.guided
                && server.url == endpoint.url.as_str(),
            EXPIRED
        );
        server.modern = false;
        server.guided = false;
        let id = server.id.clone();
        let next = fresh();
        let (plan, retry) = connection_plan(&next, server, endpoint, true);
        self.pending = Some(Pending {
            ticket: next,
            at: Instant::now(),
            plan,
        });
        Ok(json!({"server":id,"retry":retry}))
    }
    fn begin(&mut self, a: &Value) -> Result<(Plan, Connection, Arc<AtomicBool>)> {
        ensure!(a["approved"] == true, "Rivedi e conferma la richiesta MCP");
        let ticket = text(a, "ticket");
        ensure!(
            self.running.is_none() && self.pending.as_ref().is_some_and(|p| p.ticket == ticket),
            EXPIRED
        );
        let pending = self.pending.take().context(EXPIRED)?;
        ensure!(pending.at.elapsed() < Duration::from_secs(120), EXPIRED);
        let token = text(a, "token");
        let (id, connection) = match &pending.plan {
            Plan::Connect {
                server: s,
                endpoint,
            } => {
                ensure!(s.auth == !token.is_empty(), BAD_TOKEN);
                let token = if s.auth {
                    Some(Credentials::token(token)?)
                } else {
                    None
                };
                (
                    s.id.clone(),
                    Connection {
                        endpoint: endpoint.clone(),
                        modern: s.modern,
                        version: if s.modern { CURRENT } else { LEGACY }.into(),
                        token,
                        session: None,
                    },
                )
            }
            Plan::Call { server, tool, .. } => {
                ensure!(token.is_empty(), BAD_TOKEN);
                let s = self.active(server)?;
                ensure!(
                    s.tools.iter().any(|t| t.name == *tool && t.allowed),
                    BLOCKED
                );
                (server.clone(), s.connection.clone().context(UNAVAILABLE)?)
            }
        };
        let cancel = Arc::new(AtomicBool::new(false));
        self.running = Some(Run {
            server: id,
            ticket: ticket.into(),
            cancel: cancel.clone(),
        });
        Ok((pending.plan, connection, cancel))
    }
    fn local(&mut self, method: &str, a: &Value) -> Result<Value> {
        match method {
            "mcp.list" => {
                return Ok(json!({
                   "servers":self.servers.iter().map(Server::public).collect::<Vec<_>>(),
                   "running":self.running.as_ref().map(|r|&r.ticket),
                }));
            }
            "mcp.prepare" => return self.prepare(a),
            "mcp.cancel" => {
                let ticket = text(a, "ticket");
                if self.pending.as_ref().is_some_and(|p| p.ticket == ticket) {
                    self.pending = None
                }
                if let Some(run) = &self.running
                    && run.ticket == ticket
                {
                    run.cancel.store(true, SeqCst)
                }
            }
            "mcp.permission" => {
                let id = text(a, "server");
                let allow = a["enabled"] == true;
                self.stop_server(id);
                let server = self
                    .servers
                    .iter_mut()
                    .find(|s| s.id == id)
                    .context(UNAVAILABLE)?;
                let tool = server
                    .tools
                    .iter_mut()
                    .find(|t| t.name == text(a, "tool"))
                    .context(BLOCKED)?;
                tool.allowed = allow;
            }
            "mcp.disable" | "mcp.forget" => {
                let id = text(a, "server");
                self.stop_server(id);
                if let Some(server) = self.servers.iter_mut().find(|s| s.id == id) {
                    server.disable()
                }
                if method == "mcp.forget" {
                    self.servers.retain(|s| s.id != id)
                }
            }
            _ => bail!("Operazione MCP non disponibile"),
        }
        Ok(Value::Null)
    }
}
#[derive(Default)]
pub(crate) struct Workspace {
    projects: Mutex<HashMap<String, Project>>,
}
impl Workspace {
    fn lock(&self) -> Result<MutexGuard<'_, HashMap<String, Project>>> {
        self.projects
            .lock()
            .map_err(|_| anyhow::anyhow!(UNAVAILABLE))
    }
    pub(crate) fn revoke_all(&self) {
        if let Ok(mut map) = self.projects.lock() {
            map.clear()
        }
    }
    pub(crate) fn revoke_project(&self, id: &str) {
        if let Ok(mut map) = self.projects.lock() {
            map.remove(id);
        }
    }
    fn execute(
        &self,
        project: &str,
        method: &str,
        args: &Value,
        allowed: impl Fn() -> bool,
    ) -> Result<Value> {
        let (plan, mut connection, cancel) = {
            let mut map = self.lock()?;
            map.retain(|_, p| {
                if p.pending
                    .as_ref()
                    .is_some_and(|v| v.at.elapsed() >= Duration::from_secs(120))
                {
                    p.pending = None
                }
                p.running.is_some() || p.pending.is_some() || !p.servers.is_empty()
            });
            if !allowed() {
                map.clear();
                if method == "mcp.list" {
                    return Ok(json!({"servers":[],"running":null}));
                }
                if matches!(method, "mcp.cancel" | "mcp.disable" | "mcp.forget") {
                    return Ok(Value::Null);
                }
                bail!(SUSPENDED)
            }
            ensure!(
                map.len() < 24 || map.contains_key(project),
                "Troppe sessioni MCP aperte"
            );
            let p = map.entry(project.to_owned()).or_default();
            if method != "mcp.run" {
                return p.local(method, args);
            }
            p.begin(args)?
        };
        let ticket = text(args, "ticket");
        let running = || allowed() && !cancel.load(SeqCst);
        enum Outcome {
            Linked(Server),
            Compatibility(Server, Endpoint),
            Called(String, Value),
        }
        let task = async {
            match plan {
                Plan::Connect { mut server, .. } => {
                    let (tools, skipped) = match connection.inventory(&running).await {
                        Err(e)
                            if server.guided
                                && server.modern
                                && e.is::<compatibility::MayRequireInitialize>() =>
                        {
                            // The hint contains no session, token, tool grants or remote
                            // text. Retain the exact endpoint and pinned peer only.
                            return Ok(Outcome::Compatibility(server, connection.endpoint.clone()));
                        }
                        result => result?,
                    };
                    server.tools = tools;
                    server.skipped = skipped;
                    server.connection = Some(connection);
                    Ok(Outcome::Linked(server))
                }
                Plan::Call {
                    server,
                    tool,
                    args,
                    headers,
                } => {
                    ensure!(running(), CANCELLED);
                    let output = connection.call(tool, args, &headers).await?;
                    Ok(Outcome::Called(server, output))
                }
            }
        };
        let response = (|| -> Result<Outcome> {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .context(UNAVAILABLE)?;
            let result=rt.block_on(async{
     tokio::select!{
       biased;
       _=async{while running(){tokio::time::sleep(Duration::from_millis(40)).await}}=>bail!(CANCELLED),
       _=tokio::time::sleep(Duration::from_secs(25))=>bail!("Tempo di attesa MCP esaurito"),
       result=task=>result,
     }
    });
            rt.shutdown_background();
            result
        })();
        let mut map = self.lock()?;
        let p = map.get_mut(project).context(CANCELLED)?;
        ensure!(
            p.running.as_ref().is_some_and(|r| r.ticket == ticket),
            CANCELLED
        );
        let current = p.running.take().context(CANCELLED)?;
        ensure!(running(), CANCELLED);
        if response
            .as_ref()
            .is_err_and(|e| e.is::<transport::SessionError>())
        {
            if let Some(server) = p.servers.iter_mut().find(|s| s.id == current.server) {
                server.disable()
            }
        }
        match response? {
            Outcome::Linked(s) => {
                let id = s.id.clone();
                p.servers.retain(|prev| prev.id != id);
                p.servers.push(s);
                Ok(json!({"server":id}))
            }
            Outcome::Compatibility(server, endpoint) => p.review_legacy(server, endpoint),
            Outcome::Called(id, output) => Ok(json!({"server":id,"output":output})),
        }
    }
}
impl Service {
    pub(crate) fn mcp_call(&self, method: &str, a: &Value) -> Result<Value> {
        let project = id(a, "project")?;
        {
            let db = self.conn()?;
            ensure_project(&db, project)?;
            let revocation = matches!(method, "mcp.cancel" | "mcp.disable" | "mcp.forget")
                || (method == "mcp.permission" && a["enabled"] == false);
            if !revocation {
                ensure!(setting(&db, "project") == project, UNAVAILABLE);
            }
        }
        self.mcp.execute(project, method, a, || {
            !self.closing.load(SeqCst)
                && !self.emergency.load(SeqCst)
                && !self.offline.load(SeqCst)
                && !self.paused.load(SeqCst)
        })
    }
}
