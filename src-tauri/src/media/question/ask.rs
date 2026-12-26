use super::{Asset, Client, Current, Fault, Request, exact};
use crate::{Service, connectors, managed, store, util::string};
use anyhow::{Result, bail, ensure};
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use zeroize::{Zeroize, Zeroizing};

const MAX_JSON: usize = 128 * 1024;
const MAX_TEXT: usize = 32 * 1024;

pub(super) fn prompt(a: &Value) -> Result<&str> {
    let v = string(a, "prompt").trim();
    ensure!(
        (1..=4000).contains(&v.len())
            && !v
                .chars()
                .any(|c| c.is_control() && !matches!(c, '\r' | '\n' | '\t')),
        Fault::Prompt
    );
    Ok(v)
}

pub(super) fn capacity(
    settings: &Value,
    context: u64,
    visual: u64,
    text: &str,
) -> Result<(u64, u64)> {
    let limit = settings["limit"].as_u64().unwrap_or(0).min(512);
    let budget = settings["budget"].as_u64().unwrap_or(0).min(context);
    ensure!(limit > 0 && visual < budget, Fault::Budget);
    let opts = json!({"budget":budget,"context":context,"limit":limit});
    connectors::reserve("Basalt", text, &opts, visual).map_err(|_| Fault::Budget)?;
    Ok((limit, budget))
}

pub(super) struct Payload(pub Value);
impl Drop for Payload {
    fn drop(&mut self) {
        if let Some(items) = self.0["messages"][0]["content"].as_array_mut() {
            for field in items {
                if let Some(Value::String(text)) = field.get_mut("text") {
                    text.zeroize();
                }
                for key in ["image_url", "video_url"] {
                    if let Some(Value::String(url)) =
                        field.get_mut(key).and_then(|v| v.get_mut("url"))
                    {
                        url.zeroize();
                    }
                }
            }
        }
    }
}

pub(super) fn payload(model: &str, asset: &Asset, text: &str, limit: u64) -> Payload {
    let key = if asset.duration.is_some() {
        "video_url"
    } else {
        "image_url"
    };
    let mut media = json!({"type":key});
    media[key] = json!({});
    media[key]["url"] = Value::String(asset.url());
    let mut body = json!({
        "model":model,"temperature":0,"max_tokens":limit,"stream":false,"reasoning_effort":"none",
        "messages":[{"role":"user","content":[null,{"type":"text","text":text}]}]
    });
    body["messages"][0]["content"][0] = media;
    Payload(body)
}

pub(super) fn decode(value: &Value, limit: u64, budget: u64) -> Result<(String, bool)> {
    let choice = &value["choices"][0];
    let message = &choice["message"];
    ensure!(
        value["error"].is_null()
            && value["choices"].as_array().is_some_and(|v| v.len() == 1)
            && (message["role"].is_null() || message["role"] == "assistant")
            && (message["tool_calls"].is_null()
                || message["tool_calls"].as_array().is_some_and(Vec::is_empty))
            && message["function_call"].is_null(),
        Fault::Reply
    );
    let reason = string(choice, "finish_reason");
    ensure!(matches!(reason, "stop" | "length"), Fault::Reply);
    let usage = &value["usage"];
    let reported = |key: &str| -> Result<u64> {
        if usage[key].is_null() {
            return Ok(0);
        }
        Ok(usage[key].as_u64().ok_or(Fault::Reply)?)
    };
    let output = reported("completion_tokens")?;
    ensure!(
        output <= limit
            && reported("total_tokens")? <= budget
            && reported("prompt_tokens")?.saturating_add(output) <= budget,
        Fault::Budget
    );
    let text = string(message, "content").trim();
    ensure!(
        (1..=MAX_TEXT).contains(&text.len()) && !text.contains('\0'),
        Fault::Reply
    );
    Ok((text.into(), reason == "length"))
}

async fn send(current: Current, body: Payload, limit: u64, budget: u64) -> Result<(String, bool)> {
    let mut res = managed::post(&current.0, &body.0).await?;
    drop(body);
    drop(current);
    ensure!(
        res.status().as_u16() == 200 && res.content_length().is_none_or(|n| n <= MAX_JSON as u64),
        Fault::Reply
    );
    let mut bytes = Zeroizing::new(Vec::new());
    while let Some(chunk) = res.chunk().await? {
        ensure!(chunk.len() <= MAX_JSON - bytes.len(), Fault::Reply);
        bytes.extend_from_slice(&chunk);
    }
    decode(&serde_json::from_slice(&bytes)?, limit, budget)
}

async fn receive(
    s: &Service,
    r: &Request,
    model: Current,
    body: Payload,
    limit: u64,
    budget: u64,
) -> Result<(String, bool)> {
    let exchange = tokio::time::timeout(Duration::from_secs(180), send(model, body, limit, budget));
    tokio::pin!(exchange);
    let mut poll = tokio::time::interval(Duration::from_millis(150));
    poll.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    loop {
        ensure!(!r.abort.stopped(), Fault::Ticket);
        tokio::select! {
            biased;
            _=r.abort.wake.notified()=>bail!(Fault::Ticket),
            _=poll.tick()=>{r.resident(s)?;},
            answer=&mut exchange=>{
                return answer.map_err(|_|Fault::Reply)?
                    .map_err(|e|e.downcast_ref::<Fault>().copied().unwrap_or(Fault::Reply).into());
            }
        }
    }
}

pub(super) fn run(s: &Service, a: &Value) -> Result<Value> {
    let client = Client::parse(a)?;
    // Consume a matching ticket before validating consent and the prompt.
    let (guard, review) = s.managed_media.consume(&client, string(a, "ticket"))?;
    exact(a, &["project", "chat", "ticket", "prompt", "consent"])?;
    ensure!(a["consent"] == true, Fault::Ticket);
    let question = prompt(a)?;
    let request = &guard.request;
    let bound = &request.bound;
    let visual = review.asset.visual;
    let check = || -> Result<(Current, u64, u64)> {
        let db = s.conn()?;
        let current = request.check(s, &db)?;
        let (limit, budget) = capacity(
            &store::options(&db, &client.project),
            bound.context,
            visual,
            question,
        )?;
        Ok((current, limit, budget))
    };
    let (_, limit, budget) = check()?;
    let body = payload(&bound.model, &review.asset, question, limit);
    ensure!(review.fresh(), Fault::Ticket);
    drop(review);
    let (model, limit_now, budget_now) = check()?;
    ensure!((limit_now, budget_now) == (limit, budget), Fault::Budget);
    let began = Instant::now();
    let result = {
        // Dedicated to this one question. Dropping the local executor also
        // drops its HTTP driver. Never send a server-wide interrupt.
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()?;
        rt.block_on(receive(s, request, model, body, limit, budget))
    };
    let (text, partial) = result?;
    let (_, limit_after, budget_after) = check()?;
    ensure!(
        (limit_after, budget_after) == (limit, budget) && !request.abort.stopped(),
        Fault::Ticket
    );
    Ok(
        json!({"text":text,"model":bound.model,"elapsed":began.elapsed().as_millis() as u64,"partial":partial}),
    )
}
