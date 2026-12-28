//! Single-use local media questions. Only a native picker may choose bytes.
//! This feature has no project writes, tool calls, remote fallback or history.
mod ask;
mod picture;
#[cfg(test)]
mod tests;
mod video;

use super::{Task, Work, local};
use crate::{
    Service,
    managed::LocalModel,
    util::{ensure_chat, id, new_id, now, setting, string},
};
use anyhow::{Result, bail, ensure};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::{
    fmt,
    io::Read,
    path::Path,
    sync::{
        Arc, Mutex, MutexGuard, Weak,
        atomic::{AtomicBool, Ordering::SeqCst},
    },
    time::{Duration, Instant},
};
use tokio::sync::{Notify, oneshot};
use zeroize::{Zeroize, Zeroizing};

const TTL: Duration = Duration::from_secs(120);
const IMAGE_BYTES: u64 = 8 * 1024 * 1024;
const VIDEO_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Fault {
    Offline,
    Scope,
    Busy,
    Ticket,
    Size,
    Image,
    Video,
    Tools,
    Prompt,
    Budget,
    Reply,
    Local,
}
impl fmt::Display for Fault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Offline => "MD-OFFLINE",
            Self::Scope => "MD-SCOPE",
            Self::Busy => "MD-BUSY",
            Self::Ticket => "MD-TICKET",
            Self::Size => "MD-SIZE",
            Self::Image => "MD-IMAGE",
            Self::Video => "MD-VIDEO",
            Self::Tools => "MD-TOOLS",
            Self::Prompt => "MD-PROMPT",
            Self::Budget => "MD-BUDGET",
            Self::Reply => "MD-REPLY",
            Self::Local => "MD-LOCAL",
        })
    }
}
impl std::error::Error for Fault {}
fn safe(error: anyhow::Error) -> anyhow::Error {
    error
        .downcast_ref::<Fault>()
        .copied()
        .unwrap_or(Fault::Local)
        .into()
}

#[derive(Clone, PartialEq, Eq)]
struct Client {
    project: String,
    chat: String,
}
impl Client {
    fn parse(a: &Value) -> Result<Self> {
        let project = id(a, "project").map_err(|_| Fault::Scope)?;
        let chat = id(a, "chat").map_err(|_| Fault::Scope)?;
        ensure!(a["project"] == project && a["chat"] == chat, Fault::Scope);
        Ok(Self {
            project: project.into(),
            chat: chat.into(),
        })
    }
    fn check(&self, db: &Connection) -> Result<()> {
        ensure_chat(db, &self.project, &self.chat).map_err(|_| Fault::Scope)?;
        ensure!(
            setting(db, "project") == self.project
                && setting(db, &format!("chat:{}", self.project)) == self.chat,
            Fault::Scope
        );
        Ok(())
    }
}

fn exact(a: &Value, keys: &[&str]) -> Result<()> {
    ensure!(
        a.as_object()
            .is_some_and(|o| o.len() == keys.len() && keys.iter().all(|k| o.contains_key(*k))),
        Fault::Ticket
    );
    Ok(())
}

#[derive(PartialEq, Eq)]
struct Binding {
    model: String,
    generation: String,
    link: String,
    context: u64,
}
struct Current(LocalModel);
impl Drop for Current {
    fn drop(&mut self) {
        self.0.token.zeroize();
    }
}

fn binding(s: &Service, p: &str) -> Result<(Current, Binding)> {
    let (model, context, _, _) = s.managed_team_info(p).map_err(|_| Fault::Offline)?;
    let model = Current(model);
    let link = s.connection_info(p);
    ensure!(
        link["active"] == true && link["managed"] == true && link["model"] == model.0.id,
        Fault::Offline
    );
    let target = Binding {
        model: model.0.id.clone(),
        generation: model.0.generation.clone(),
        link: id(&link, "id").map_err(|_| Fault::Offline)?.to_owned(),
        context,
    };
    Ok((model, target))
}

struct Asset {
    width: u32,
    height: u32,
    duration: Option<u64>,
    data: Zeroizing<Vec<u8>>,
    visual: u64,
}
impl Asset {
    fn url(&self) -> String {
        let mut url = if self.duration.is_some() {
            "data:video/mp4;base64,".to_owned()
        } else {
            "data:image/jpeg;base64,".to_owned()
        };
        STANDARD.encode_string(self.data.as_slice(), &mut url);
        url
    }
}

// Admission estimate only. The actual multimodal tokenizer lives in Basalt.
fn estimate(w: u32, h: u32, frames: u64) -> u64 {
    256 + (u64::from(w).div_ceil(28) * u64::from(h).div_ceil(28) + 32) * frames
}

#[derive(Default)]
struct Abort {
    cancelled: AtomicBool,
    wake: Notify,
    codec: Mutex<Weak<Work>>,
}
impl Abort {
    fn stopped(&self) -> bool {
        self.cancelled.load(SeqCst)
    }
    fn signal(&self) {
        self.cancelled.store(true, SeqCst);
        self.wake.notify_one();
        if let Some(work) = self
            .codec
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .upgrade()
        {
            work.cancel.store(true, SeqCst);
        }
    }
}

struct Request {
    client: Client,
    ticket: String,
    bound: Binding,
    abort: Arc<Abort>,
}
impl Request {
    fn check(&self, s: &Service, db: &Connection) -> Result<Current> {
        ensure!(!self.abort.stopped(), Fault::Ticket);
        self.client.check(db)?;
        self.resident(s)
    }
    fn resident(&self, s: &Service) -> Result<Current> {
        let (current, bound) = binding(s, &self.client.project)?;
        ensure!(bound == self.bound && !self.abort.stopped(), Fault::Scope);
        Ok(current)
    }
}

struct Review {
    asset: Asset,
    issued: Instant,
    at: i64,
    _timer: oneshot::Sender<()>,
}
impl Review {
    fn fresh(&self) -> bool {
        self.issued.elapsed() < TTL
            && (0..TTL.as_millis() as i64).contains(&now().saturating_sub(self.at))
    }
}
struct Entry {
    request: Arc<Request>,
    review: Option<Review>,
}

#[derive(Default)]
pub(crate) struct Workspace {
    slot: Arc<Mutex<Option<Entry>>>,
}
impl Workspace {
    fn lock(&self) -> MutexGuard<'_, Option<Entry>> {
        self.slot.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn cancel(&self, applies: impl FnOnce(&Request) -> bool) {
        let mut slot = self.lock();
        if let Some(e) = slot.as_ref().filter(|e| applies(&e.request)) {
            e.request.abort.signal();
            if e.review.is_some() {
                slot.take();
            }
        }
    }
    pub(crate) fn revoke_all(&self) {
        self.cancel(|_| true);
    }
    pub(crate) fn uses_generation(&self, generation: &str) -> bool {
        self.lock().as_ref().is_some_and(|entry| {
            entry.request.bound.generation == generation
                && entry.review.as_ref().is_none_or(Review::fresh)
        })
    }
    pub(crate) fn revoke_project(&self, p: &str) {
        self.cancel(|r| r.client.project == p);
    }
    pub(crate) fn select_chat(&self, p: &str, ch: &str) {
        self.cancel(|r| r.client.project == p && r.client.chat != ch);
    }

    fn begin(&self, client: Client, bound: Binding) -> Result<Guard<'_>> {
        let mut slot = self.lock();
        if slot
            .as_ref()
            .and_then(|e| e.review.as_ref())
            .is_some_and(|r| !r.fresh())
        {
            slot.take();
        }
        ensure!(slot.is_none(), Fault::Busy);
        let request = Arc::new(Request {
            client,
            ticket: new_id(),
            bound,
            abort: Arc::default(),
        });
        *slot = Some(Entry {
            request: request.clone(),
            review: None,
        });
        Ok(Guard {
            workspace: self,
            request,
            keep: false,
        })
    }

    fn consume(&self, client: &Client, ticket: &str) -> Result<(Guard<'_>, Review)> {
        let mut slot = self.lock();
        let entry = slot
            .as_mut()
            .filter(|e| e.request.client == *client && e.request.ticket == ticket)
            .ok_or(Fault::Ticket)?;
        let review = entry.review.take().ok_or(Fault::Ticket)?;
        let request = entry.request.clone();
        drop(slot);
        let guard = Guard {
            workspace: self,
            request,
            keep: false,
        };
        ensure!(
            review.fresh() && !guard.request.abort.stopped(),
            Fault::Ticket
        );
        Ok((guard, review))
    }
}

struct Guard<'a> {
    workspace: &'a Workspace,
    request: Arc<Request>,
    keep: bool,
}
impl Drop for Guard<'_> {
    fn drop(&mut self) {
        if self.keep {
            return;
        }
        let mut slot = self.workspace.lock();
        if slot
            .as_ref()
            .is_some_and(|e| Arc::ptr_eq(&e.request, &self.request))
        {
            slot.take();
        }
    }
}

impl Guard<'_> {
    fn prepare(&mut self, asset: Asset) -> Result<()> {
        let weak = Arc::downgrade(&self.workspace.slot);
        let id = self.request.ticket.clone();
        let (sender, receiver) = oneshot::channel::<()>();
        let end = Instant::now() + TTL;
        let mut slot = self.workspace.lock();
        let entry = slot
            .as_mut()
            .filter(|e| Arc::ptr_eq(&e.request, &self.request) && !e.request.abort.stopped())
            .ok_or(Fault::Ticket)?;
        entry.review = Some(Review {
            asset,
            issued: Instant::now(),
            at: now(),
            _timer: sender,
        });
        // Losing the UI need not retain the selected media. A transfer already
        // consumed by ask has no review, and its own independent timeout.
        tauri::async_runtime::spawn(async move {
            if tokio::time::timeout_at(end.into(), receiver).await.is_err()
                && let Some(slot) = weak.upgrade()
            {
                let mut slot = slot.lock().unwrap_or_else(|e| e.into_inner());
                if slot
                    .as_ref()
                    .is_some_and(|e| e.request.ticket == id && e.review.is_some())
                {
                    slot.take();
                }
            }
        });
        self.keep = true;
        Ok(())
    }
}

fn selected(s: &Service, request: &Request, path: &Path) -> Result<(Asset, String, u64)> {
    let name = path
        .file_name()
        .and_then(|v| v.to_str())
        .ok_or(Fault::Local)?;
    ensure!(
        !name.is_empty()
            && !name.contains([':', '/', '\\'])
            && !name
                .chars()
                .any(|c| c.is_control()
                    || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')),
        Fault::Local
    );
    let ext = path
        .extension()
        .and_then(|v| v.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    ensure!(
        matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "mp4"),
        Fault::Local
    );
    let mut file = local::locked(path)?;
    let bytes = file.metadata()?.len();
    let max = if ext == "mp4" {
        VIDEO_BYTES
    } else {
        IMAGE_BYTES
    };
    ensure!((1..=max).contains(&bytes), Fault::Size);
    let asset = if ext == "mp4" {
        let mut header = [0u8; 16];
        file.read_exact(&mut header).map_err(|_| Fault::Video)?;
        ensure!(video::header(&header), Fault::Video);
        let task =
            Task::start(s, &request.client.project, &request.ticket).map_err(|_| Fault::Busy)?;
        *request
            .abort
            .codec
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Arc::downgrade(&task.work);
        ensure!(!request.abort.stopped(), Fault::Ticket);
        task.with_tools(|tools| {
            video::convert(&task, tools, &mut file)
                .map_err(|e| {
                    if e.downcast_ref::<Fault>() == Some(&Fault::Tools) {
                        Fault::Tools
                    } else {
                        Fault::Video
                    }
                })
                .map_err(anyhow::Error::from)
        })
        .map_err(|e| e.downcast_ref::<Fault>().copied().unwrap_or(Fault::Tools))?
    } else {
        let mut data = Zeroizing::new(Vec::with_capacity(bytes as usize));
        file.take(bytes + 1).read_to_end(&mut data)?;
        ensure!(data.len() as u64 == bytes, Fault::Size);
        s.desktop.ready().map_err(|_| Fault::Image)?;
        let abort = request.abort.clone();
        std::thread::Builder::new()
            .name("eden-media-picture".into())
            .spawn(move || picture::convert(data, ext == "png", &abort))?
            .join()
            .map_err(|_| Fault::Image)?
            .map_err(|_| Fault::Image)?
    };
    Ok((asset, name.into(), bytes))
}

fn pick(
    s: &Service,
    a: &Value,
    choose: impl FnOnce() -> Option<std::path::PathBuf>,
) -> Result<Value> {
    exact(a, &["project", "chat"])?;
    let client = Client::parse(a)?;
    let mut guard = {
        let db = s.conn()?;
        client.check(&db)?;
        let (_, bound) = binding(s, &client.project)?;
        s.managed_media.begin(client, bound)?
    };
    let Some(path) = choose() else {
        return Ok(Value::Null);
    };
    guard.request.check(s, &*s.conn()?)?;
    let (asset, name, bytes) = selected(s, &guard.request, &path)?;
    let mut response = json!({
        "ticket":guard.request.ticket,"model":guard.request.bound.model,
        "name":name,"bytes":bytes,"width":asset.width,"height":asset.height,
        "expiresIn":TTL.as_secs()
    });
    if let Some(ms) = asset.duration {
        response["kind"] = json!("video");
        response["durationMs"] = json!(ms);
    } else {
        response["kind"] = json!("image");
        response["preview"] = Value::String(asset.url());
    }
    let db = s.conn()?;
    guard.request.check(s, &db)?;
    guard.prepare(asset)?;
    Ok(response)
}

impl Service {
    pub(crate) fn managed_media_action(&self, method: &str, a: &Value) -> Result<Value> {
        (|| -> Result<Value> {
            match method {
                "managed.media.pick" => pick(self, a, || {
                    self.file_dialog()
                        .set_title("EDEN · JPEG / PNG / MP4")
                        .add_filter("JPEG / PNG / MP4", &["jpg", "jpeg", "png", "mp4"])
                        .pick_file()
                }),
                "managed.media.ask" => ask::run(self, a),
                "managed.media.cancel" => {
                    exact(a, &["project", "chat", "ticket"])?;
                    let client = Client::parse(a)?;
                    self.managed_media
                        .cancel(|r| r.client == client && r.ticket == string(a, "ticket"));
                    Ok(Value::Null)
                }
                _ => bail!(Fault::Local),
            }
        })()
        .map_err(safe)
    }

    #[cfg(test)]
    pub(crate) fn managed_media_sample(&self, a: &Value, path: &Path) -> Result<Value> {
        // Test route only. Native dispatch deliberately has no path parameter.
        pick(self, a, || Some(path.to_path_buf())).map_err(safe)
    }
}
