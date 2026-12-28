//! Direct access to the named APIs. No URL or protocol from the UI.
use super::*;
use std::collections::BTreeSet;

mod azure;
#[cfg(test)]
mod fixture_tests;
mod gemini;
mod router;

const ANTHROPIC: &str = "https://api.anthropic.com";
const OPENAI: &str = "https://api.openai.com";
const GEMINI: &str = "https://generativelanguage.googleapis.com";
const ROUTER: &str = "https://openrouter.ai";
pub(super) fn host(engine: &str) -> Option<&'static str> {
    match engine {
        "Anthropic" => Some(ANTHROPIC),
        "OpenAI" => Some(OPENAI),
        "Gemini" => Some(GEMINI),
        "OpenRouter" => Some(ROUTER),
        _ => None,
    }
}
pub(super) fn origin(engine: &str, resource: &str) -> Result<String> {
    if engine == "Azure OpenAI" {
        return azure::origin(resource);
    }
    ensure!(resource.is_empty(), "Servizio non supportato");
    Ok(host(engine).context("Servizio non supportato")?.to_owned())
}
pub(super) fn chat_url(info: &ConnectionInfo) -> Result<String> {
    if info.engine == "Azure OpenAI" {
        return Ok(azure::Target::new(&info.resource, &info.model)?.responses_url());
    }
    let h = origin(&info.engine, &info.resource)?;
    Ok(match info.engine.as_str() {
        "Anthropic" => format!("{h}/v1/messages"),
        "OpenAI" => format!("{h}/v1/responses"),
        "OpenRouter" => format!("{h}/api/v1/chat/completions"),
        "Gemini" if gemini::model_id(&info.model) => format!(
            "{h}/v1beta/models/{}:streamGenerateContent?alt=sse",
            info.model
        ),
        _ => bail!("Modello non disponibile per questa API"),
    })
}
pub(super) fn headers(
    builder: reqwest::RequestBuilder,
    engine: &str,
    auth: &HeaderValue,
) -> reqwest::RequestBuilder {
    if engine == "Azure OpenAI" {
        azure::headers(builder, auth)
    } else if engine == "Gemini" {
        builder.header("x-goog-api-key", auth.clone())
    } else if engine == "Anthropic" {
        builder
            .header("x-api-key", auth.clone())
            .header("anthropic-version", "2023-06-01")
    } else {
        builder.header(AUTHORIZATION, auth.clone())
    }
}
#[cfg(test)]
fn session(a: &Value) -> Result<ConnectionInfo> {
    session_with_key(a, required(a, "key", 4096)?)
}
fn session_with_key(a: &Value, raw: &str) -> Result<ConnectionInfo> {
    ensure!(
        a["consent"] == true && a["authorized"] == true,
        "Conferma di essere autorizzato a usare questa API"
    );
    let provider = required(a, "engine", 30)?;
    let resource = string(a, "resource");
    origin(provider, resource)?;
    let target = if provider == "Azure OpenAI" {
        Some(azure::Target::new(resource, string(a, "deployment"))?)
    } else {
        ensure!(a.get("deployment").is_none(), "Servizio non supportato");
        None
    };
    ensure!(
        (8..=4096).contains(&raw.len()) && raw.bytes().all(|v| v.is_ascii_graphic()),
        "Formato chiave non valido"
    );
    let mut secret = if matches!(provider, "Anthropic" | "Gemini" | "Azure OpenAI") {
        HeaderValue::from_str(raw)
    } else {
        HeaderValue::from_str(&format!("Bearer {raw}"))
    }
    .context("Formato chiave non valido")?;
    secret.set_sensitive(true);
    Ok(ConnectionInfo {
        request_limits: None,
        managed: None,
        id: new_id(),
        engine: provider.to_owned(),
        resource: target
            .as_ref()
            .map_or("", azure::Target::resource)
            .to_owned(),
        model: target
            .as_ref()
            .map_or("", azure::Target::deployment)
            .to_owned(),
        port: 0,
        auth: Some(secret),
        active: false,
        latency: 0,
        tested: 0,
        pending: true,
        models: vec![],
    })
}
pub(super) fn request(engine: &str, model: &str, text: &str, limit: u64) -> Value {
    if engine == "Gemini" {
        gemini::request(text, limit)
    } else if engine == "OpenRouter" {
        router::request(model, text, limit)
    } else if engine == "Anthropic" {
        json!({"model":model,"messages":[{"role":"user","content":text}],"max_tokens":limit,"stream":true})
    } else {
        json!({"model":model,"input":text,"max_output_tokens":limit,"stream":true,"store":false})
    }
}
fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 180
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-:".contains(&b))
}
fn collect(engine: &str, body: &Value, models: &mut BTreeSet<String>) -> Result<()> {
    match engine {
        "Gemini" => return gemini::collect(body, models),
        "OpenRouter" => return router::collect(body, models),
        _ => {}
    }
    for entry in body["data"].as_array().context("Catalogo API inatteso")? {
        let id = string(entry, "id");
        if !valid_id(id) {
            continue;
        }
        let supported = if engine == "Anthropic" {
            id.starts_with("claude-")
        } else {
            (id.starts_with("gpt-")
                || id.starts_with("chatgpt-")
                || id.starts_with("o1")
                || id.starts_with("o3")
                || id.starts_with("o4")
                || id.starts_with("ft:gpt-"))
                && ![
                    "audio",
                    "realtime",
                    "whisper",
                    "image",
                    "embedding",
                    "transcribe",
                    "tts",
                    "moderation",
                    "search-preview",
                    "computer-use",
                ]
                .iter()
                .any(|k| id.contains(k))
        };
        if supported {
            models.insert(id.to_owned());
        }
    }
    ensure!(models.len() <= 4096, "Troppi modelli disponibili");
    Ok(())
}
pub(super) fn status(status: u16) -> Result<()> {
    match status {
        200..=299 => Ok(()),
        300..=399 => bail!("Reindirizzamento rifiutato"),
        400 | 422 => bail!("Richiesta rifiutata. Verifica modello e limite di risposta"),
        401 | 403 => bail!("Accesso rifiutato. Verifica chiave e permessi"),
        402 => bail!("{}", credits::BILLING),
        404 => bail!("Modello non disponibile per questa API"),
        413 => bail!("La richiesta supera i limiti del servizio"),
        429 => bail!("Limite di utilizzo del servizio raggiunto"),
        500..=599 => bail!("Servizio temporaneamente non disponibile"),
        _ => bail!("Richiesta API non riuscita (HTTP {status})"),
    }
}
fn list_request(
    client: &Client,
    base: &str,
    engine: &str,
    cursor: &str,
) -> reqwest::RequestBuilder {
    let (path, key) = match engine {
        "Gemini" => ("/v1beta/models", "pageToken"),
        "OpenRouter" => ("/api/v1/models/user", ""),
        "Anthropic" => ("/v1/models", "after_id"),
        _ => ("/v1/models", "after"),
    };
    let mut req = client.get(format!("{base}{path}"));
    if engine == "Anthropic" {
        req = req.query(&[("limit", "100")]);
    }
    if engine == "Gemini" {
        req = req.query(&[("pageSize", "100")]);
    }
    if !cursor.is_empty() && !key.is_empty() {
        req = req.query(&[(key, cursor)])
    }
    req
}

fn next_page<'a>(engine: &str, body: &'a Value, cursor: &str) -> Result<Option<&'a str>> {
    let bad = "Paginazione API non valida";
    let next = match engine {
        "OpenRouter" => return Ok(None),
        "Gemini" => {
            if body["nextPageToken"].is_null() || body["nextPageToken"] == "" {
                return Ok(None);
            }
            let raw = body["nextPageToken"].as_str().context(bad)?;
            ensure!(
                raw.len() <= 2048 && raw.bytes().all(|c| c.is_ascii_graphic()),
                "{bad}"
            );
            raw
        }
        _ if body["has_more"] == true => {
            let raw = string(body, "last_id");
            ensure!(valid_id(raw), "{bad}");
            raw
        }
        _ => return Ok(None),
    };
    ensure!(next != cursor, "{bad}");
    Ok(Some(next))
}

fn catalog(info: &ConnectionInfo, base: &str, permitted: impl Fn() -> bool) -> Result<Vec<String>> {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    let request = async {
        if info.engine == "Azure OpenAI" {
            let target = azure::Target::new(&info.resource, &info.model)?;
            return target
                .probe(info.auth.as_ref().context("Chiave assente")?, &permitted)
                .await;
        }
        let c = Client::builder()
            .no_proxy()
            .retry(reqwest::retry::never())
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(8))
            .timeout(Duration::from_secs(25))
            .build()?;
        let mut models = BTreeSet::new();
        let mut cursor = String::new();
        for page in 0..8 {
            ensure!(permitted(), "Connessione interrotta");
            let req = list_request(&c, base, &info.engine, &cursor);
            let mut res = headers(
                req,
                &info.engine,
                info.auth.as_ref().context("Chiave assente")?,
            )
            .send()
            .await
            .context("API non raggiungibile")?;
            credits::check(&mut res).await?;
            let mut payload = Vec::new();
            while let Some(part) = res
                .chunk()
                .await
                .context("Lettura del catalogo interrotta")?
            {
                ensure!(payload.len() + part.len() <= CAP, "Catalogo troppo grande");
                payload.extend_from_slice(&part);
            }
            let value: Value = serde_json::from_slice(&payload).context("Catalogo API inatteso")?;
            collect(&info.engine, &value, &mut models)?;
            let Some(next) = next_page(&info.engine, &value, &cursor)? else {
                break;
            };
            ensure!(page < 7, "Troppi modelli disponibili");
            cursor = next.into();
        }
        ensure!(
            !models.is_empty(),
            "Nessun modello di testo disponibile per questa chiave"
        );
        Ok(models.into_iter().rev().collect())
    };
    rt.block_on(async{tokio::select!{
        result=request=>result,
        _=async{while permitted(){tokio::time::sleep(Duration::from_millis(80)).await}}=>bail!("Connessione interrotta")
    }})
}
pub(super) fn connect(s: &Service, p: &str, a: &Value) -> Result<Value> {
    let (mut info, base) = {
        let db = s.conn()?;
        ensure_project(&db, p)?;
        let mut slots = s.connections.lock().unwrap();
        ensure!(
            !slots.contains_key(p) && s.allowed(),
            "Scollega il servizio corrente prima di continuare"
        );
        let info = vault::session(&db, a, |raw| session_with_key(a, raw))?;
        let base = info.origin().context("API non disponibile")?;
        slots.insert(p.to_string(), info.clone());
        (info, base)
    };
    let started = Instant::now();
    let result = catalog(&info, &base, || {
        s.allowed()
            && s.connections
                .lock()
                .unwrap()
                .get(p)
                .is_some_and(|v| v.id == info.id)
    });
    let mut slots = s.connections.lock().unwrap();
    ensure!(
        slots.get(p).is_some_and(|v| v.id == info.id),
        "Connessione interrotta"
    );
    slots.remove(p);
    ensure!(s.allowed(), "Connessione interrotta");
    info.models = result?;
    info.latency = started.elapsed().as_millis() as u64;
    info.tested = now();
    info.pending = false;
    let summary = info.describe();
    slots.insert(p.to_string(), info);
    Ok(summary)
}
pub(super) fn activate(info: &mut ConnectionInfo, a: &Value) -> Result<()> {
    let model = required(a, "model", 180)?;
    ensure!(
        info.models.iter().any(|m| m == model),
        "Scegli un modello restituito dal servizio"
    );
    if !info.active || info.model != model {
        info.model = model.to_owned();
        info.id = new_id();
        info.request_limits = None;
    }
    Ok(())
}
fn message_finish(reason: &str) -> &'static str {
    match reason {
        "max_tokens" => "length",
        "end_turn" | "stop_sequence" => "stop",
        _ => "other",
    }
}

// Use only provider text content. Never render tool calls, thinking or other event data.
pub(super) fn parse_event(v: &Value, out: &mut Stream) -> Result<Option<String>> {
    let kind = string(v, "type");
    // Use the protocol of the approved session, never a shape guessed
    // from a provider response. Local compatibility fixtures are separate.
    match out.provider.as_str() {
        "Gemini" => return gemini::event(v, out),
        "OpenRouter" => return router::event(v, out),
        "Anthropic" if kind.starts_with("response.") || v["object"] == "response" => {
            bail!("Formato inatteso nella risposta API")
        }
        "OpenAI" | "Azure OpenAI"
            if !kind.starts_with("response.") && v["object"] != "response" =>
        {
            bail!("Formato inatteso nella risposta API")
        }
        _ => {}
    }
    let mut text = None;
    if matches!(kind, "error" | "response.failed" | "response.error") {
        bail!("Il servizio ha interrotto la risposta")
    }
    if kind == "message_start" {
        out.usage = usage(&v["message"]["usage"]);
        // A start event does not report the final output or total.
        out.usage["completion_tokens"] = Value::Null;
        out.usage["total_tokens"] = Value::Null;
    } else if kind == "content_block_delta" && v["delta"]["type"] == "text_delta" {
        text = v["delta"]["text"].as_str().map(str::to_owned);
    } else if kind == "message_delta" {
        let update = usage(&v["usage"]);
        for key in [
            "prompt_tokens",
            "completion_tokens",
            "total_tokens",
            "cache_read_input_tokens",
            "cache_creation_input_tokens",
        ] {
            if update[key].is_u64() {
                out.usage[key] = update[key].clone();
            }
        }
        out.finish = message_finish(string(&v["delta"], "stop_reason")).into();
    } else if kind == "message_stop" {
        out.finished = true
    } else if matches!(
        kind,
        "response.output_text.delta" | "response.refusal.delta"
    ) {
        text = v["delta"].as_str().map(str::to_owned);
    } else if matches!(kind, "response.completed" | "response.incomplete") {
        out.finished = true;
        out.finish = match (kind, string(&v["response"], "status")) {
            ("response.incomplete", _) | (_, "incomplete") => "length",
            ("response.completed", "" | "completed") => "stop",
            _ => "other",
        }
        .into();
        out.usage = usage(&v["response"]["usage"]);
    } else if v["type"] == "message" && v["content"].is_array() {
        text = Some(blocks(&v["content"], "text"));
        out.usage = usage(&v["usage"]);
        out.finished = true;
        out.finish = message_finish(string(v, "stop_reason")).into();
    } else if v["object"] == "response" && v["output"].is_array() {
        let mut body = String::new();
        for row in v["output"].as_array().unwrap() {
            if row["type"] == "message" {
                body.push_str(&blocks(&row["content"], "output_text"));
            }
        }
        text = Some(body);
        out.usage = usage(&v["usage"]);
        out.finished = true;
        out.finish = match string(v, "status") {
            "incomplete" => "length",
            "completed" => "stop",
            _ => "other",
        }
        .into();
    }
    Ok(text)
}
fn usage(v: &Value) -> Value {
    json!({"prompt_tokens":v["input_tokens"],"completion_tokens":v["output_tokens"],
        "total_tokens":v["total_tokens"],"cache_read_input_tokens":v["cache_read_input_tokens"],
        "cache_creation_input_tokens":v["cache_creation_input_tokens"]})
}
fn blocks(v: &Value, kind: &str) -> String {
    v.as_array()
        .into_iter()
        .flatten()
        .filter(|x| x["type"] == kind)
        .filter_map(|x| x["text"].as_str())
        .collect::<String>()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpListener,
    };
    const FAKE: &str = "test-key-never-live-0000";
    #[test]
    fn cloud_sessions_are_scoped_and_verified() -> Result<()> {
        for engine in ["Anthropic", "OpenAI"] {
            let mut a = json!({"engine":engine,"key":FAKE,"consent":true});
            assert!(session(&a).is_err());
            a["authorized"] = json!(true);
            let mut info = session(&a)?;
            assert!(!info.describe().to_string().contains(FAKE));
            assert!(info.auth.as_ref().unwrap().is_sensitive());
            let socket = TcpListener::bind("127.0.0.1:0")?;
            let base = format!("http://{}", socket.local_addr()?);
            let expected = if engine == "Anthropic" {
                "claude-example"
            } else {
                "gpt-example"
            };
            let server = std::thread::spawn(move || {
                let (mut client, _) = socket.accept().unwrap();
                let mut bytes = [0u8; 4096];
                let mut len = 0;
                loop {
                    let n = client.read(&mut bytes[len..]).unwrap();
                    len += n;
                    if n == 0 || bytes[..len].windows(4).any(|s| s == b"\r\n\r\n") {
                        break;
                    }
                }
                let r = std::str::from_utf8(&bytes[..len]).unwrap().to_lowercase();
                assert!(r.starts_with("get /v1/models"));
                if engine == "Anthropic" {
                    assert!(
                        r.contains("x-api-key: test-key-never-live-0000")
                            && r.contains("anthropic-version: 2023-06-01")
                            && !r.contains("authorization:")
                    );
                } else {
                    assert!(
                        r.contains("authorization: bearer test-key-never-live-0000")
                            && !r.contains("x-api-key:")
                    )
                }
                let body=json!({"data":[{"id":expected},{"id":"gpt-image-1"},{"id":"claude-invalid/alias"},{"id":"gpt-audio"}]}).to_string();
                write!(client,"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",body.len(),body).unwrap()
            });
            info.models = catalog(&info, &base, || true)?;
            server.join().unwrap();
            assert_eq!(info.models, vec![expected]);
            assert!(activate(&mut info, &json!({"model":"other"})).is_err());
            let old = info.id.clone();
            activate(&mut info, &json!({"model":expected}))?;
            assert_ne!(info.id, old);
            let body = info.request("test input", 100, 1.0);
            assert_eq!(body["model"], expected);
            assert!(body["temperature"].is_null());
            assert!(!body.to_string().contains(FAKE));
            if engine == "Anthropic" {
                assert_eq!(body["messages"][0]["content"], "test input");
                assert!(info.url()?.ends_with("/v1/messages"))
            } else {
                assert!(
                    body["store"] == false
                        && body["input"] == "test input"
                        && info.url()?.ends_with("/v1/responses")
                )
            }
        }
        assert!(session(&json!({"engine":"OpenAI","key":"123456789\r\nX: injected","consent":true,"authorized":true})).is_err());
        assert!(
            session(&json!({"engine":"other","key":FAKE,"consent":true,"authorized":true}))
                .is_err()
        );
        for code in [301, 302, 307, 400, 401, 403, 404, 429, 502] {
            assert!(status(code).is_err())
        }
        Ok(())
    }
    #[test]
    fn only_confirmed_provider_turns_normalize_to_stop() -> Result<()> {
        for (reason, expected) in [
            ("end_turn", "stop"),
            ("stop_sequence", "stop"),
            ("max_tokens", "length"),
            ("tool_use", "other"),
            ("refusal", "other"),
            ("pause_turn", "other"),
            ("", "other"),
        ] {
            let mut out = Stream::default();
            let mut body = json!({"type":"message","content":[]});
            if !reason.is_empty() {
                body["stop_reason"] = json!(reason);
            }
            parse_event(&body, &mut out)?;
            assert_eq!(out.finish, expected);
            let mut stream = Stream::default();
            parse_event(
                &json!({"type":"message_delta","delta":{"stop_reason":reason}}),
                &mut stream,
            )?;
            assert_eq!(stream.finish, expected);
        }
        for (status, expected) in [
            ("completed", "stop"),
            ("incomplete", "length"),
            ("failed", "other"),
        ] {
            let mut stream = Stream::default();
            parse_event(
                &json!({"type":"response.completed","response":{"status":status}}),
                &mut stream,
            )?;
            assert_eq!(stream.finish, expected);
        }
        Ok(())
    }
    #[test]
    fn streams_only_assistant_text_and_reports_usage() -> Result<()> {
        let a = vec![
            json!({"type":"message_start","message":{"usage":{"input_tokens":5}}}),
            json!({"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"not for the user"}}),
            json!({"type":"content_block_delta","delta":{"type":"text_delta","text":"Città"}}),
            json!({"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":2}}),
            json!({"type":"message_stop"}),
        ];
        let b = vec![
            json!({"type":"response.output_text.delta","delta":"Città"}),
            json!({"type":"response.completed","response":{"usage":{"input_tokens":5,"output_tokens":2,"total_tokens":7}}}),
        ];
        for sequence in [a, b] {
            let mut out = Stream::default();
            let start = Instant::now();
            let mut received = String::new();
            for entry in sequence {
                out.accept(&entry.to_string(), start, &mut |chunk, _| {
                    received += chunk;
                    Ok(())
                })?;
            }
            assert_eq!(received, "Città");
            assert!(out.finished && out.finish == "stop");
            assert_eq!(out.usage["prompt_tokens"], 5);
            assert_eq!(out.usage["completion_tokens"], 2);
            assert!(
                out.accept(
                    r#"{"type":"error","error":{"message":"secret"}}"#,
                    start,
                    &mut |_, _| Ok(())
                )
                .unwrap_err()
                .to_string()
                .find("secret")
                .is_none()
            );
        }
        Ok(())
    }
}
