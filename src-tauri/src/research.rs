//! Public search metadata only. The preview creates an expiring local plan,
//! never an HTTP request. The start call can consume it exactly once.
use crate::{Service, util::*};
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, Ordering::SeqCst},
};
use std::time::{Duration, Instant};

mod extract;
#[cfg(test)]
mod tests;
mod transport;

const DENIED: &str = "Ricerca disattivata in modalità locale, in pausa o dopo lo stop.";
const EXPIRED: &str = "Anteprima scaduta. Controlla di nuovo i termini.";
const INVALID: &str = "Controlla la fonte, la lingua e il numero di risultati.";
const TERMS: &str =
    "Usa da 2 a 180 caratteri di ricerca pubblica, senza URL, percorsi o credenziali.";
const CANCELLED: &str = "Ricerca annullata";
const BUSY: &str = "È già in corso una ricerca.";
const BAD_RESPONSE: &str = "Il servizio ha restituito dati inattesi.";
const RATE_LIMIT: &str = "Limite temporaneo del servizio. Riprova più tardi.";
const TTL: Duration = Duration::from_secs(120);

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Source {
    Wikipedia,
    Crossref,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Request {
    query: String,
    providers: Vec<Source>,
    language: String,
    limit: u16,
    #[serde(default)]
    from: Option<u16>,
    #[serde(default)]
    to: Option<u16>,
}
impl Request {
    fn parse(v: &Value) -> Result<Self> {
        let mut q: Self = serde_json::from_value(v.clone()).context(INVALID)?;
        ensure!(
            !q.providers.is_empty()
                && q.providers.len() <= 2
                && q.providers.windows(2).all(|p| p[0] != p[1])
                && matches!(q.language.as_str(), "en" | "it" | "es" | "de" | "fr")
                && matches!(q.limit, 5 | 10 | 25 | 60),
            INVALID
        );
        ensure!(
            q.query.len() <= 720
                && q.query.chars().count() <= 180
                && q.query
                    .chars()
                    .all(|c| c.is_alphanumeric() || " ,.’'\"#()+‐-–".contains(c)),
            TERMS
        );
        q.query = q.query.split_whitespace().collect::<Vec<_>>().join(" ");
        let low = q.query.to_lowercase();
        ensure!(
            q.query.chars().count() >= 2
                && q.query.chars().any(char::is_alphanumeric)
                && !["bearer ", "www.", "password ", "api key "]
                    .iter()
                    .any(|marker| low.contains(marker))
                && !low.split_whitespace().any(|word| {
                    let w = word.trim_matches(['.', '(', ')', '"', ',']);
                    w.chars().count() > 64
                        || ["sk-", "ghp-", "github-pat-"]
                            .iter()
                            .any(|prefix| w.starts_with(prefix))
                        || w.parse::<std::net::IpAddr>().is_ok()
                        || w.split_once('.').is_some_and(|(pre, post)| {
                            !matches!(
                                w,
                                "llama.cpp"
                                    | "whisper.cpp"
                                    | "node.js"
                                    | "vue.js"
                                    | "next.js"
                                    | "react.js"
                                    | "three.js"
                            ) && !pre.is_empty()
                                && post.len() > 1
                                && post.chars().all(|c| c.is_ascii_alphabetic())
                        })
                }),
            TERMS
        );
        if q.from.is_some() || q.to.is_some() {
            ensure!(
                q.providers.contains(&Source::Crossref)
                    && q.from.unwrap_or(1000) >= 1000
                    && q.to.unwrap_or(9999) <= 9999
                    && q.from.unwrap_or(1000) <= q.to.unwrap_or(9999),
                "Controlla gli anni di pubblicazione."
            );
        }
        Ok(q)
    }
    fn host(&self, provider: Source) -> &'static str {
        if provider == Source::Crossref {
            return "api.crossref.org";
        }
        match self.language.as_str() {
            "it" => "it.wikipedia.org",
            "fr" => "fr.wikipedia.org",
            "de" => "de.wikipedia.org",
            "es" => "es.wikipedia.org",
            _ => "en.wikipedia.org",
        }
    }
    fn endpoint(&self, provider: Source) -> reqwest::Url {
        let path = if provider == Source::Wikipedia {
            "/w/api.php"
        } else {
            "/works"
        };
        let mut url = reqwest::Url::parse(&format!("https://{}{path}", self.host(provider)))
            .expect("static provider address");
        {
            let count = self.limit.to_string();
            let mut params = url.query_pairs_mut();
            match provider {
                Source::Wikipedia => {
                    params.extend_pairs([
                        ("action", "query"),
                        ("list", "search"),
                        ("format", "json"),
                        ("formatversion", "2"),
                        ("srnamespace", "0"),
                        ("srlimit", &count),
                        ("srprop", "snippet|timestamp"),
                        ("srsearch", &self.query),
                        ("maxlag", "5"),
                        ("utf8", "1"),
                    ]);
                }
                Source::Crossref => {
                    params.extend_pairs([
                        ("query.bibliographic", self.query.as_str()),
                        ("rows", count.as_str()),
                        (
                            "select",
                            "DOI,title,author,published,container-title,publisher,subtitle,type",
                        ),
                        ("sort", "relevance"),
                    ]);
                    let mut filters = Vec::new();
                    if let Some(y) = self.from {
                        filters.push(format!("from-pub-date:{y}-01-01"))
                    }
                    if let Some(y) = self.to {
                        filters.push(format!("until-pub-date:{y}-12-31"))
                    }
                    if !filters.is_empty() {
                        params.append_pair("filter", &filters.join(","));
                    }
                }
            }
        }
        url
    }
}
struct Plan {
    project: String,
    ticket: String,
    request: Request,
    created: Instant,
}
struct Active {
    project: String,
    ticket: String,
    cancel: Arc<AtomicBool>,
}
#[derive(Default)]
struct Slots {
    pending: Option<Plan>,
    active: Option<Active>,
    cooldowns: HashMap<&'static str, Instant>,
}
#[derive(Default)]
pub(crate) struct Workspace(Mutex<Slots>);
impl Workspace {
    pub(crate) fn stop(&self) {
        let mut slots = self.0.lock().unwrap();
        slots.pending = None;
        if let Some(run) = &slots.active {
            run.cancel.store(true, SeqCst)
        }
    }
    fn cancel(&self, project: &str, ticket: &str) {
        let mut slots = self.0.lock().unwrap();
        if slots
            .pending
            .as_ref()
            .is_some_and(|p| p.ticket == ticket && p.project == project)
        {
            slots.pending = None
        }
        if let Some(run) = &slots.active
            && run.ticket == ticket
            && run.project == project
        {
            run.cancel.store(true, SeqCst)
        }
    }
    fn preview(&self, project: &str, request: Request) -> Result<Value> {
        let mut slots = self.0.lock().unwrap();
        ensure!(slots.active.is_none(), BUSY);
        let ticket = new_id();
        let destinations=request.providers.iter().map(|provider|{
    json!({"provider":provider,"host":request.host(*provider),"path":request.endpoint(*provider).path()})
  }).collect::<Vec<_>>();
        let response = json!({"ticket":ticket,"request":request,"destinations":destinations,"expiresIn":TTL.as_secs()});
        slots.pending = Some(Plan {
            project: project.into(),
            ticket,
            request,
            created: Instant::now(),
        });
        Ok(response)
    }
    fn start(&self, project: &str, ticket: &str) -> Result<Flight<'_>> {
        let mut slots = self.0.lock().unwrap();
        ensure!(slots.active.is_none(), BUSY);
        ensure!(
            slots
                .pending
                .as_ref()
                .is_some_and(|p| p.ticket == ticket && p.project == project),
            EXPIRED
        );
        let plan = slots.pending.take().context(EXPIRED)?;
        ensure!(plan.created.elapsed() < TTL, EXPIRED);
        let cancel = Arc::new(AtomicBool::new(false));
        slots.active = Some(Active {
            project: plan.project,
            ticket: plan.ticket,
            cancel: cancel.clone(),
        });
        Ok(Flight {
            workspace: self,
            request: plan.request,
            cancel,
        })
    }
    fn reserve(&self, host: &'static str) -> Result<()> {
        let mut slots = self.0.lock().unwrap();
        let now = Instant::now();
        ensure!(
            !slots.cooldowns.get(host).is_some_and(|t| *t > now),
            RATE_LIMIT
        );
        slots
            .cooldowns
            .insert(host, now + Duration::from_millis(1100));
        Ok(())
    }
    fn backoff(&self, host: &'static str, wait: Duration) {
        let mut slots = self.0.lock().unwrap();
        let until = Instant::now() + wait;
        let t = slots.cooldowns.entry(host).or_insert(until);
        *t = (*t).max(until);
    }
    fn remaining(&self, host: &'static str) -> u64 {
        self.0.lock().unwrap().cooldowns.get(host).map_or(0, |t| {
            t.saturating_duration_since(Instant::now())
                .as_secs_f64()
                .ceil() as u64
        })
    }
}
struct Flight<'a> {
    workspace: &'a Workspace,
    request: Request,
    cancel: Arc<AtomicBool>,
}
impl Drop for Flight<'_> {
    fn drop(&mut self) {
        self.workspace.0.lock().unwrap().active = None
    }
}
fn execute(flight: &Flight<'_>, allowed: impl Fn() -> bool) -> Result<Value> {
    let request = &flight.request;
    let workspace = flight.workspace;
    let permitted = || !flight.cancel.load(SeqCst) && allowed();
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    let outcome = (|| -> Result<Value> {
        let mut providers = Vec::new();
        for &provider in &request.providers {
            ensure!(permitted(), CANCELLED);
            let host = request.host(provider);
            let result = workspace.reserve(host).and_then(|_| {
                rt.block_on(transport::fetch(request, provider, workspace, permitted))
            });
            ensure!(permitted(), CANCELLED);
            let report = match result {
                Ok(out) => {
                    json!({"provider":provider,"host":host,"at":now(),"results":out.entries,"discarded":out.discarded})
                }
                Err(e) => {
                    if e.to_string() == RATE_LIMIT && workspace.remaining(host) == 0 {
                        workspace.backoff(host, Duration::from_secs(30));
                    }
                    json!({"provider":provider,"host":host,"at":now(),"results":[],"discarded":0,"issue":e.to_string(),"retryAfter":workspace.remaining(host)})
                }
            };
            providers.push(report);
        }
        Ok(json!({"request":request,"providers":providers}))
    })();
    // Cancelling a lookup should not have to wait for the OS DNS worker.
    rt.shutdown_timeout(Duration::from_millis(80));
    ensure!(permitted(), CANCELLED);
    outcome
}
impl Service {
    fn can_research(&self) -> bool {
        !self.closing.load(SeqCst)
            && !self.emergency.load(SeqCst)
            && !self.paused.load(SeqCst)
            && !self.offline.load(SeqCst)
    }
    fn research_scope(&self, p: &str) -> Result<()> {
        ensure!(self.can_research(), DENIED);
        let c = self.conn()?;
        ensure_project(&c, p)?;
        ensure!(
            setting(&c, "project") == p,
            "Il progetto attivo è cambiato."
        );
        Ok(())
    }
    pub(crate) fn research_action(&self, method: &str, a: &Value) -> Result<Value> {
        let p = id(a, "project")?;
        if method == "research.cancel" {
            self.research.cancel(p, id(a, "ticket")?);
            return Ok(Value::Null);
        }
        self.research_scope(p)?;
        match method {
            "research.preview" => self.research.preview(p, Request::parse(&a["request"])?),
            "research.run" => {
                ensure!(
                    a["consent"] == true
                        && a.as_object().is_some_and(|m| m.keys().all(|k| matches!(
                            k.as_str(),
                            "project" | "chat" | "consent" | "ticket"
                        ))),
                    "Conferma i termini mostrati nell’anteprima."
                );
                let run = self.research.start(p, id(a, "ticket")?)?;
                let result = execute(&run, || {
                    self.can_research() && self.research_scope(p).is_ok()
                })?;
                self.research_scope(p)?;
                Ok(result)
            }
            _ => bail!("Ricerca non disponibile"),
        }
    }
}
