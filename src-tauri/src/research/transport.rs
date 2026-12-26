use super::{BAD_RESPONSE, CANCELLED, RATE_LIMIT, Request, Source, Workspace, extract};
use anyhow::{Context, Result, bail, ensure};
use reqwest::header::{ACCEPT, CONTENT_TYPE, RETRY_AFTER};
use std::net::{IpAddr, SocketAddr};
use std::time::Duration;

const LIMIT: usize = 2 * 1024 * 1024;
const REJECTED: &str = "Indirizzo del servizio non disponibile.";
const UNAVAILABLE: &str = "Servizio di ricerca non raggiungibile.";
const TOO_BIG: &str = "Risposta oltre il limite di 2 MiB.";
const USER_AGENT: &str = concat!(
    "EDEN-Carbon/",
    env!("CARGO_PKG_VERSION"),
    " (https://github.com/edencarbon/eden-carbon) research-ui"
);

// Resolve only allowlisted HTTPS hosts. Pin the validated addresses into
// this client's resolver, while keeping normal TLS hostname verification.
pub(super) fn public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let [a, b, c, _] = v.octets();
            !(a == 0
                || a == 10
                || a == 127
                || a >= 224
                || a == 100 && (64..=127).contains(&b)
                || a == 169 && b == 254
                || a == 172 && (16..=31).contains(&b)
                || a == 192 && (b == 168 || b == 0 && matches!(c, 0 | 2) || b == 88 && c == 99)
                || a == 198 && (matches!(b, 18 | 19) || b == 51 && c == 100)
                || a == 203 && b == 0 && c == 113)
        }
        IpAddr::V6(v) => {
            let s = v.segments();
            (s[0] & 0xe000) == 0x2000
                && !(s[0] == 0x2001 && (s[1] <= 0x01ff || s[1] == 0x0db8))
                && s[0] != 0x2002
                && !(s[0] == 0x3fff && s[1] <= 0x0fff)
        }
    }
}
pub(super) fn wait_for(value: Option<&str>) -> Duration {
    let seconds = value
        .and_then(|v| {
            v.parse::<u64>().ok().or_else(|| {
                chrono::DateTime::parse_from_rfc2822(v)
                    .ok()
                    .map(|until| (until.timestamp() - chrono::Utc::now().timestamp()).max(1) as u64)
            })
        })
        .unwrap_or(30);
    Duration::from_secs(seconds.clamp(1, 604800))
}
pub(super) fn accept(status: u16, content_type: &str, len: Option<u64>) -> Result<()> {
    match status {
        200 => {}
        300..=399 => bail!("Reindirizzamento del servizio rifiutato."),
        429 => bail!(RATE_LIMIT),
        401 | 403 => bail!("Il servizio ha rifiutato la ricerca."),
        _ => bail!(UNAVAILABLE),
    }
    ensure!(
        content_type
            .split(';')
            .next()
            .is_some_and(|t| t.trim().eq_ignore_ascii_case("application/json")),
        BAD_RESPONSE
    );
    ensure!(len.is_none_or(|n| n <= LIMIT as u64), TOO_BIG);
    Ok(())
}
pub(super) async fn fetch(
    request: &Request,
    provider: Source,
    workspace: &Workspace,
    permitted: impl Fn() -> bool,
) -> Result<extract::Batch> {
    let domain = request.host(provider);
    let query = async {
        ensure!(permitted(), CANCELLED);
        let addrs = tokio::net::lookup_host((domain, 443))
            .await
            .context(UNAVAILABLE)?
            .filter(|a| public_ip(a.ip()))
            .take(12)
            .collect::<Vec<SocketAddr>>();
        ensure!(!addrs.is_empty(), REJECTED);
        let client = reqwest::Client::builder()
            .https_only(true)
            .no_proxy()
            .retry(reqwest::retry::never())
            .redirect(reqwest::redirect::Policy::none())
            .user_agent(USER_AGENT)
            .resolve_to_addrs(domain, &addrs)
            .connect_timeout(Duration::from_secs(7))
            .timeout(Duration::from_secs(17))
            .build()
            .context(UNAVAILABLE)?;
        ensure!(permitted(), CANCELLED);
        let mut reply = client
            .get(request.endpoint(provider))
            .header(ACCEPT, "application/json")
            .send()
            .await
            .context(UNAVAILABLE)?;
        let status = reply.status().as_u16();
        if status == 429 || status == 503 {
            workspace.backoff(
                domain,
                wait_for(
                    reply
                        .headers()
                        .get(RETRY_AFTER)
                        .and_then(|v| v.to_str().ok()),
                ),
            );
        }
        accept(
            status,
            reply
                .headers()
                .get(CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or(""),
            reply.content_length(),
        )?;
        let mut bytes = Vec::new();
        while let Some(chunk) = reply.chunk().await.context(UNAVAILABLE)? {
            ensure!(permitted(), CANCELLED);
            ensure!(chunk.len() <= LIMIT - bytes.len(), TOO_BIG);
            bytes.extend_from_slice(&chunk);
        }
        let data = serde_json::from_slice(&bytes).context(BAD_RESPONSE)?;
        let batch = extract::read(request, provider, &data);
        if batch.as_ref().is_err_and(|e| e.to_string() == RATE_LIMIT) {
            workspace.backoff(domain, Duration::from_secs(30))
        }
        batch
    };
    tokio::select! {
      biased;
      _=async{while permitted(){tokio::time::sleep(Duration::from_millis(80)).await}}=>bail!(CANCELLED),
      result=tokio::time::timeout(Duration::from_secs(20),query)=>result.context(UNAVAILABLE)?
    }
}
