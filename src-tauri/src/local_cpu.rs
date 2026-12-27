//! Short-lived CPU-only llama.cpp operations. The caller pins a specific
//! model and owns the compute and installation lanes for the whole operation.
//! No request can choose a URL, a custom server argument, or another model.
use crate::{
    media::locked_local_input,
    runtime::{
        memory::{HEADROOM, has_room},
        verify_engine,
    },
    util::new_id,
};
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::{
    fs::File,
    io::Read,
    net::{Ipv4Addr, TcpListener},
    path::Path,
    time::{Duration, Instant},
};
use zeroize::Zeroizing;
mod embedding_text;
mod process;
mod transport;

pub(crate) const ALIAS: &str = "eden-vision";
pub(crate) const CONTEXT: usize = 4096;
pub(crate) const VISUAL: usize = 768;
pub(crate) const MAX_REQUEST: usize = 6 * 1024 * 1024;
pub(crate) const VISION_BYTES: u64 = 6600 * 1024 * 1024;
const EMBED_ALIAS: &str = "eden-recall";
const EMBED_BYTES: u64 = 768 * 1024 * 1024;
const FAILED: &str = "CPU worker unavailable";
const MISSING: &str = "CPU runtime verification failed";
const INVALID: &str = "Unexpected worker response";

pub(crate) fn pin_engine(dir: &Path) -> Result<Vec<File>> {
    let manifest: Value = serde_json::from_str(include_str!("../engine.lock.json"))?;
    let files = manifest["files"].as_object().context(MISSING)?;
    ensure!(
        manifest["version"] == "b13665"
            && files.contains_key("mtmd.dll")
            && files.contains_key("llama-server.exe"),
        MISSING
    );
    let engine = files
        .keys()
        .map(|name| locked_local_input(&dir.join(name)))
        .collect::<Result<Vec<_>>>()?;
    verify_engine(dir)?;
    Ok(engine)
}

#[derive(Clone, Copy)]
enum Task<'a> {
    Vision(&'a Path),
    Embed,
}
impl Task<'_> {
    fn bytes(self) -> u64 {
        match self {
            Self::Vision(_) => VISION_BYTES,
            Self::Embed => EMBED_BYTES,
        }
    }
}
struct Input<'a> {
    deadline: Instant,
    cancelled: &'a dyn Fn() -> bool,
    task: Task<'a>,
}
fn alive(input: &Input<'_>) -> Result<()> {
    ensure!(
        Instant::now() < input.deadline && !(input.cancelled)(),
        FAILED
    );
    Ok(())
}

fn session<T>(
    dir: &Path,
    model: &Path,
    input: Input<'_>,
    f: impl FnOnce(&mut transport::Local<'_, '_>) -> Result<T>,
) -> Result<T> {
    alive(&input)?;
    ensure!(has_room(HEADROOM + input.task.bytes())?, FAILED);
    let reserve = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    let port = reserve.local_addr()?.port();
    let key = Zeroizing::new(format!("{}{}", new_id(), new_id()));
    let child = process::Server::launch(dir, model, reserve, &key, &input).context("CPU start")?;
    let mut local = transport::Local::new(&child, &input, port, &key);
    local.ready().context("CPU handshake")?;
    let out = f(&mut local).context("CPU inference")?;
    alive(&input)?;
    Ok(out)
}

pub(crate) fn vision(
    dir: &Path,
    model: &Path,
    projector: &Path,
    deadline: Instant,
    cancelled: &dyn Fn() -> bool,
    body: &[u8],
) -> Result<Value> {
    session(
        dir,
        model,
        Input {
            deadline,
            cancelled,
            task: Task::Vision(projector),
        },
        |local| local.complete(body),
    )
}

pub(crate) fn embeddings<T>(
    dir: &Path,
    model: &Path,
    weights: &File,
    deadline: Instant,
    cancelled: &dyn Fn() -> bool,
    work: impl FnOnce(&mut dyn FnMut(&[&str]) -> Result<Value>) -> Result<T>,
) -> Result<T> {
    let _engine = pin_engine(dir)?;
    let alphabet = embedding_text::Alphabet::read(weights)?;
    session(
        dir,
        model,
        Input {
            deadline,
            cancelled,
            task: Task::Embed,
        },
        |local| {
            work(&mut |texts| {
                ensure!(
                    (1..=4).contains(&texts.len())
                        && texts
                            .iter()
                            .all(|s| !s.trim().is_empty() && s.len() <= 1024),
                    INVALID
                );
                #[derive(serde::Serialize)]
                struct Batch<'a> {
                    model: &'static str,
                    input: &'a [String],
                    encoding_format: &'static str,
                }
                let clean =
                    Zeroizing::new(texts.iter().map(|t| alphabet.clean(t)).collect::<Vec<_>>());
                ensure!(
                    clean.iter().all(|t| !t.is_empty() && t != "query:"),
                    INVALID
                );
                let body = Zeroizing::new(serde_json::to_vec(&Batch {
                    model: EMBED_ALIAS,
                    input: &clean,
                    encoding_format: "float",
                })?);
                local.embed(&body)
            })
        },
    )
}
