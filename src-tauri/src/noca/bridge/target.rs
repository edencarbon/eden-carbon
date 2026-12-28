//! The Windows half has dedicated typed operations. There is deliberately no
//! "forward JSON" method. Linux never chooses a target, body or credential.
use super::{AUTH, BAD_MODEL, Service, planning};
use crate::{
    noca::{capabilities::Outcome, routes, safe_id},
    util::new_id,
};
use anyhow::{Context, Result, ensure};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use reqwest::header::{CONTENT_ENCODING, CONTENT_TYPE};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::time::{Duration, Instant};
use zeroize::Zeroize;

#[derive(Clone, PartialEq, Eq)]
pub(super) struct Target {
    pub model: String,
    pub port: u16,
    pid: u32,
    generation: String,
    credential: [u8; 32],
}

pub(super) fn identity(
    model: &str,
    port: u16,
    pid: u32,
    generation: &str,
    secret: &str,
) -> Result<Target> {
    ensure!(safe_id(generation) && pid != 0, BAD_MODEL);
    let route =
        routes(&json!({"port":port,"planning":model,"general":model})).context(BAD_MODEL)?;
    ensure!(route[1] == model, BAD_MODEL);
    ensure!(
        (16..=512).contains(&secret.len()) && secret.bytes().all(|c| c.is_ascii_graphic()),
        AUTH
    );
    Ok(Target {
        model: model.to_owned(),
        port,
        pid,
        generation: generation.to_owned(),
        credential: Sha256::digest(secret.as_bytes()).into(),
    })
}

// Keep only a fingerprint in the review and the link. Wipe the temporary
// copy obtained from the current-process getter, including on early exits.
struct Current(crate::managed::LocalModel);

impl Drop for Current {
    fn drop(&mut self) {
        self.0.token.zeroize();
    }
}

fn current(s: &Service) -> Result<(Target, Current)> {
    let owned = Current(s.managed_basalt().map_err(|_| anyhow::anyhow!(BAD_MODEL))?);
    let m = &owned.0;
    let target = identity(&m.id, m.port, m.pid, &m.generation, &m.token)?;
    Ok((target, owned))
}

pub(super) struct Sample {
    pub nonce: String,
    pub slot: usize,
    pub answer: String,
    pub body: Value,
}

fn picture() -> Result<(String, String)> {
    use png::{BitDepth, ColorType, Encoder};
    let mut random = [0u8; 4];
    getrandom::fill(&mut random).map_err(|_| anyhow::anyhow!(BAD_MODEL))?;
    let colors = [[255u8, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]];
    let mut rgb = vec![16u8; 192 * 64 * 3];
    let mut answer = String::new();
    for (column, n) in random.iter().enumerate() {
        let i = usize::from(*n & 3);
        answer.push(b"RGBY"[i] as char);
        for y in 12..52 {
            for dx in 4..44 {
                let at = (y * 192 + column * 48 + dx) * 3;
                rgb[at..at + 3].copy_from_slice(&colors[i]);
            }
        }
    }
    let mut image = Vec::new();
    let mut encoder = Encoder::new(&mut image, 192, 64);
    encoder.set_color(ColorType::Rgb);
    encoder.set_depth(BitDepth::Eight);
    let mut writer = encoder.write_header()?;
    writer.write_image_data(&rgb)?;
    writer.finish()?;
    ensure!(image.len() <= 2048, BAD_MODEL);
    Ok((
        answer,
        format!("data:image/png;base64,{}", STANDARD.encode(&image)),
    ))
}

impl Sample {
    fn new(model: &str, slot: usize) -> Result<Self> {
        ensure!(slot < 3, BAD_MODEL);
        let nonce = new_id();
        // This random identifier is synthetic and independent of the profile,
        // project, probe ticket, model process generation and both secrets.
        let mut body = json!({
            "model":model, "user":nonce, "temperature":0, "stream":false, "n":1,
            "reasoning_effort":"none", "reasoning_budget":0, "max_tokens":192
        });
        let (answer, content) = if slot == 2 {
            let (answer, image) = picture()?;
            (
                answer,
                json!([
                    {"type":"text","text":"Identify the four squares from left to right. R = red, G = green, B = blue, Y = yellow. Colors can repeat. Reply with exactly four uppercase letters, without spaces or punctuation."},
                    {"type":"image_url","image_url":{"url":image}}
                ]),
            )
        } else {
            let answer = new_id()[..6].to_ascii_uppercase();
            body["tool_choice"] = json!("auto");
            body["tools"] = json!([{
                "type":"function",
                "function":{
                    "name":"eden_sample",
                    "description":"Return one test code. This function is not executed.",
                    "parameters":{"type":"object","properties":{"code":{"type":"string"}},
                        "required":["code"],"additionalProperties":false}
                }
            }]);
            let text = format!("Call eden_sample once with code \"{answer}\". No other output.");
            (answer, json!(text))
        };
        body["messages"] = json!([{"role":"user","content":content}]);
        ensure!(body.to_string().len() <= 4096, BAD_MODEL);
        Ok(Self {
            nonce,
            slot,
            answer,
            body,
        })
    }
}

type Bytes = std::result::Result<Vec<u8>, Outcome>;

impl Target {
    pub(super) fn uses_generation(&self, generation: &str) -> bool {
        self.generation == generation
    }

    pub fn from_service(s: &Service) -> Result<Self> {
        current(s).map(|p| p.0)
    }

    pub fn valid(&self, s: &Service) -> bool {
        Self::from_service(s).is_ok_and(|t| t == *self)
    }

    pub fn sample(&self, slot: usize) -> Result<Sample> {
        Sample::new(&self.model, slot)
    }

    pub fn catalog(&self, s: &Service, allowed: &impl Fn() -> bool) -> Result<()> {
        #[derive(Deserialize)]
        struct Catalog {
            data: Vec<Model>,
        }
        #[derive(Deserialize)]
        struct Model {
            id: String,
        }
        let bytes = self
            .exchange(s, None, Instant::now() + Duration::from_secs(8), allowed)
            .map_err(|_| anyhow::anyhow!(BAD_MODEL))?;
        let ids: Catalog = serde_json::from_slice(&bytes).context(BAD_MODEL)?;
        ensure!(
            ids.data.iter().filter(|v| v.id == self.model).count() == 1,
            BAD_MODEL
        );
        Ok(())
    }

    pub fn call(
        &self,
        s: &Service,
        sample: &Sample,
        until: Instant,
        allowed: &impl Fn() -> bool,
    ) -> Bytes {
        let data = self.exchange(s, Some(&sample.body), until, allowed)?;
        super::response::project(&data, &self.model, sample)
    }

    pub(super) fn plan(
        &self,
        s: &Service,
        request: &planning::Request,
        until: Instant,
        allowed: &impl Fn() -> bool,
    ) -> std::result::Result<planning::Reply, Outcome> {
        let data = self.exchange(s, Some(request.body()), until, allowed)?;
        planning::reply(&data, &self.model)
    }

    fn exchange(
        &self,
        s: &Service,
        body: Option<&Value>,
        until: Instant,
        allowed: &impl Fn() -> bool,
    ) -> Bytes {
        let (target, managed) = current(s).map_err(|_| Outcome::Cancelled)?;
        if target != *self || !allowed() {
            return Err(Outcome::Cancelled);
        }
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .map_err(|_| Outcome::Unavailable)?;
        let until = until.min(Instant::now() + Duration::from_secs(22));
        let send = async {
            // The common Basalt transport verifies the Windows process
            // owning this endpoint before it can receive an auth header.
            if !allowed() || !self.valid(s) {
                return Err(Outcome::Cancelled);
            }
            if Instant::now() >= until {
                return Err(Outcome::Timeout);
            }
            let failure = |e: reqwest::Error| {
                if e.is_timeout() {
                    Outcome::Timeout
                } else {
                    Outcome::Unavailable
                }
            };
            let mut res = match body {
                Some(body) => crate::managed::post(&managed.0, body).await,
                None => crate::managed::models(&managed.0).await,
            }
            .map_err(|err| {
                if err
                    .downcast_ref::<reqwest::Error>()
                    .is_some_and(|e| e.is_timeout())
                {
                    Outcome::Timeout
                } else {
                    Outcome::Unavailable
                }
            })?;
            match res.status().as_u16() {
                200 => {}
                400 | 415 | 422 => return Err(Outcome::Rejected),
                300..=399 => return Err(Outcome::Invalid),
                _ => return Err(Outcome::Unavailable),
            }
            let headers = res.headers();
            let kind = headers
                .get(CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.split(';').next())
                .unwrap_or_default();
            if headers.get_all(CONTENT_TYPE).iter().count() != 1
                || !kind.trim().eq_ignore_ascii_case("application/json")
                || headers
                    .get_all(CONTENT_ENCODING)
                    .iter()
                    .any(|v| v.as_bytes() != b"identity")
            {
                return Err(Outcome::Invalid);
            }
            let limit = if body.is_some() { 32768 } else { 131072 };
            if res.content_length().is_some_and(|len| len > limit as u64) {
                return Err(Outcome::Invalid);
            }
            let mut bytes = Vec::new();
            while let Some(chunk) = res.chunk().await.map_err(failure)? {
                if chunk.len() > limit - bytes.len() {
                    return Err(Outcome::Invalid);
                }
                bytes.extend_from_slice(&chunk);
            }
            let key = managed.0.token.as_bytes();
            if bytes.is_empty() || bytes.windows(key.len()).any(|w| w == key) {
                return Err(Outcome::Invalid);
            }
            if !allowed() || !self.valid(s) {
                return Err(Outcome::Cancelled);
            }
            Ok(bytes)
        };
        rt.block_on(async {
            tokio::select! {
                biased;
                _=tokio::time::sleep(until.saturating_duration_since(Instant::now())) => Err(Outcome::Timeout),
                result=send => result,
                stop=async {
                    loop {
                        if !allowed() || !self.valid(s) { break Outcome::Cancelled; }
                        if Instant::now() >= until { break Outcome::Timeout; }
                        tokio::time::sleep(Duration::from_millis(100)).await;
                    }
                } => Err(stop),
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn endpoints_are_bound_to_the_process_credential_and_generation() -> Result<()> {
        let generation = new_id();
        let token = new_id();
        let first = identity("model", 8082, 42, &generation, &token)?;
        assert!(identity("model", 8080, 42, &generation, &token).is_err());
        assert!(identity("model", 8090, 42, &generation, &token).is_err());
        assert!(identity("model", 8082, 42, &generation, "").is_err());
        assert!(identity("model", 8082, 42, &generation, "synthetic bad header").is_err());
        assert!(identity("model", 8082, 42, &generation, &new_id())? != first);
        assert!(identity("model", 8082, 42, &new_id(), &token)? != first);
        assert!(identity("model", 8083, 42, &generation, &token)? != first);
        assert!(identity("alternate", 8082, 42, &generation, &token)? != first);
        assert!(identity("model", 8082, 0, &generation, &token).is_err());
        assert!(identity("model", 8082, 43, &generation, &token)? != first);
        Ok(())
    }

    #[test]
    fn only_three_bounded_synthetic_samples() -> Result<()> {
        for slot in 0..3 {
            let sample = Sample::new("mock", slot)?;
            assert_eq!(sample.body["model"], "mock");
            assert_eq!(sample.body["user"], sample.nonce);
            assert_eq!(sample.body["stream"], false);
            assert_eq!(sample.body["reasoning_effort"], "none");
            assert_eq!(sample.body["reasoning_budget"], 0);
            assert_eq!(sample.body["max_tokens"], 192);
            assert_eq!(sample.body["messages"].as_array().unwrap().len(), 1);
            if slot == 2 {
                assert!(sample.body.get("tools").is_none());
                assert!(sample.answer.bytes().all(|b| b"RGBY".contains(&b)));
                assert_eq!(sample.answer.len(), 4);
                assert!(
                    sample.body["messages"][0]["content"][1]["image_url"]["url"]
                        .as_str()
                        .unwrap()
                        .starts_with("data:image/png;base64,")
                );
            } else {
                assert_eq!(sample.body["tools"][0]["function"]["name"], "eden_sample");
                assert_eq!(sample.answer.len(), 6);
            }
        }
        assert!(Sample::new("mock", 3).is_err());
        Ok(())
    }
}
