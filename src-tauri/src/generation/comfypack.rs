//! Optional, inert ComfyUI Windows archives. This module never extracts,
//! imports, installs or runs a package. Only native constants choose a source.
use super::{BUSY, CONSENT, Job, SCOPE, STOPPED, weightkit};
use crate::{
    Service,
    util::{DbQuery, directory, ensure_project, id, new_id, setting, space_ok, string},
};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use std::{
    fs::File,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicU8, Ordering::SeqCst},
    },
    time::{Duration, Instant},
};

mod cache;
mod files;
#[cfg(test)]
mod tests;
mod transfer;
pub(crate) use cache::{Intent, LocalCopy, managed, observed_bytes};
pub(crate) use files::{discard, partial_len, protect, writer};
pub(crate) use transfer::client;

const BAD: &str = "Rivedi versione, variante e dimensioni dell’archivio ComfyUI.";
const REVIEW: &str = "Conferma scaduta o già usata. Riapri la revisione dell’archivio ComfyUI.";
const NETWORK: &str = "Disattiva Solo locale per aprire i link o scaricare l’archivio ComfyUI.";
const CACHE: &str = "Archivio ComfyUI assente o diverso. Controlla la copia in Download.";
const CONFLICT: &str =
    "Esiste già un file con questo nome. EDEN ha lasciato intatta la copia esistente.";
const STORAGE: &str =
    "Scegli una cartella locale senza collegamenti e verifica lo spazio per l’archivio.";
const PART: &str =
    "Copia parziale di ComfyUI non riconosciuta. Controlla la cartella dei pacchetti.";
pub(crate) const RESTART: &str = "Per un nuovo download riapri la revisione dell’archivio ComfyUI.";

// Keep this independent of inspect::VERSION. A future adapter bump must
// explicitly re-review every filename, size, licence page and digest.
const VERSION: &str = "0.50.0";
const RELEASE: &str = "https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.50.0";
const LICENSE: &str = "https://github.com/Comfy-Org/ComfyUI/blob/v0.50.0/LICENSE";
const TAESD: &str = "https://github.com/comfyanonymous/taesd";
const DEPENDENCIES: &str =
    "https://github.com/Comfy-Org/ComfyUI/blob/v0.50.0/.github/workflows/stable-release.yml";
const TTL: Duration = Duration::from_secs(600);

struct Pin {
    variant: &'static str,
    name: &'static str,
    id: &'static str,
    bytes: u64,
    python: &'static str,
    cuda: &'static str,
}

// GitHub release 495354945, checked against the official published asset
// digests. No mutable "latest" lookup at runtime. Windows x64 only.
static PINS: [Pin; 4] = [
    Pin {
        variant: "nvidia",
        name: "ComfyUI_windows_portable_nvidia.7z",
        id: "ee186ed7678eba4ce4afde6c1d4c0ff8eff708043fa7bf926c2bdb28e7b59f1d",
        bytes: 1_970_315_900,
        python: "3.13",
        cuda: "13.0",
    },
    Pin {
        variant: "cu126",
        name: "ComfyUI_windows_portable_nvidia_cu126.7z",
        id: "13708eed38230bd4da56f689d46dea0e9308dcf487381baff997553f46b5d309",
        bytes: 1_861_634_192,
        python: "3.12",
        cuda: "12.6",
    },
    Pin {
        variant: "amd",
        name: "ComfyUI_windows_portable_amd.7z",
        id: "e225d57f159956f0625d7118ce92f6a370e01d71751b7440c55cb3ed8baf7563",
        bytes: 1_587_621_825,
        python: "",
        cuda: "",
    },
    Pin {
        variant: "intel",
        name: "ComfyUI_windows_portable_intel.7z",
        id: "85404bb9242ed73f56c0eef7eb67f766433632744ecd93bfbb4789f6a146bbc7",
        bytes: 1_403_003_776,
        python: "",
        cuda: "",
    },
];

impl Pin {
    fn for_variant(variant: &str) -> Result<&'static Self> {
        PINS.iter().find(|pin| pin.variant == variant).context(BAD)
    }

    fn public(&self) -> Value {
        json!({"variant":self.variant,"name":self.name,"id":self.id,"bytes":self.bytes,
               "python":self.python,"cuda":self.cuda})
    }

    fn item(&self) -> Value {
        // No URL, bearer material, ticket, path or project in transfer history.
        json!({
            "component":"comfypack","origin":"vendor","external":false,
            "id":self.id,"name":self.name,"file":self.name,"bytes":self.bytes,
            "repo":"Comfy-Org/ComfyUI","revision":"v0.50.0","variant":self.variant,
            "container":"7z","format":"7z","license":"ComfyUI GPL-3.0 · TAESD MIT",
            "ram":"","verified":false
        })
    }

    fn from_item(item: &Value) -> Result<&'static Self> {
        let pin = Self::for_variant(string(item, "variant"))?;
        ensure!(item == &pin.item(), BAD);
        Ok(pin)
    }

    fn url(&self) -> String {
        format!(
            "https://github.com/Comfy-Org/ComfyUI/releases/download/v{VERSION}/{}",
            self.name
        )
    }
}

pub(crate) fn reserved(mid: &str) -> bool {
    PINS.iter().any(|pin| pin.id.eq_ignore_ascii_case(mid))
}

pub(crate) fn saved(item: &Value) -> Result<Value> {
    Ok(Pin::from_item(item)?.item())
}

pub(crate) fn validate_weight(item: &Value) -> Result<()> {
    weightkit::pinned(item).map(|_| ())
}

fn info() -> Value {
    json!({"version":VERSION,"release":RELEASE,"license":LICENSE,"taesd":TAESD,
           "dependencies":DEPENDENCIES,"files":PINS.iter().map(Pin::public).collect::<Vec<_>>()})
}

fn page(key: &str) -> Result<&'static str> {
    Ok(match key {
        "release" => RELEASE,
        "license" => LICENSE,
        "taesd" => TAESD,
        "dependencies" => DEPENDENCIES,
        _ => bail!(BAD),
    })
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Action {
    Queue,
    Export,
}

fn action(value: &str) -> Result<Action> {
    Ok(match value {
        "queue" => Action::Queue,
        "export" => Action::Export,
        _ => bail!(BAD),
    })
}

fn validate_keys(method: &str, a: &Value) -> Result<()> {
    let keys: &[&str] = match method {
        "comfypack.info" => &[],
        "comfypack.page" => &["page", "consent"],
        "comfypack.review" => &["variant", "action"],
        "comfypack.queue" | "comfypack.export" => &[
            "request", "ticket", "variant", "id", "bytes", "version", "consent", "reviewed",
            "included",
        ],
        _ => bail!(BAD),
    };
    ensure!(
        a.as_object()
            .context(BAD)?
            .keys()
            .all(|key| matches!(key.as_str(), "project" | "chat") || keys.contains(&key.as_str())),
        BAD
    );
    if method == "comfypack.page" {
        ensure!(a["consent"] == true, CONSENT);
        page(string(a, "page"))?;
    }
    if matches!(method, "comfypack.queue" | "comfypack.export") {
        ensure!(
            a["consent"] == true && a["included"] == true && a["reviewed"] == true,
            CONSENT
        );
        let pin = Pin::for_variant(string(a, "variant"))?;
        ensure!(
            a["id"] == pin.id && a["version"] == VERSION && a["bytes"].as_u64() == Some(pin.bytes),
            BAD
        );
        id(a, "request")?;
        id(a, "ticket")?;
    }
    Ok(())
}

struct Approval {
    token: String,
    project: String,
    action: Action,
    digest: &'static str,
    expires: Instant,
}

// Shared by the generation workspace. Revocations clear pending reviews and
// stop a picker or export via the existing generation::Job. The user's global
// download queue owns an accepted transfer after dispatch.
#[derive(Default)]
pub(super) struct Reviews(Mutex<Option<Approval>>);

impl Reviews {
    pub(super) fn revoke(&self, project: Option<&str>) {
        let mut slot = self.0.lock().unwrap();
        if slot
            .as_ref()
            .is_some_and(|approval| project.is_none_or(|p| p == approval.project))
        {
            *slot = None;
        }
    }

    fn issue(&self, project: &str, action: Action, pin: &Pin, now: Instant) -> Value {
        let token = new_id();
        *self.0.lock().unwrap() = Some(Approval {
            token: token.clone(),
            project: project.to_owned(),
            action,
            digest: pin.id,
            expires: now + TTL,
        });
        json!({"ticket":token,"expiresIn":TTL.as_secs()})
    }

    fn consume(
        &self,
        project: &str,
        action: Action,
        pin: &Pin,
        token: &str,
        now: Instant,
    ) -> Result<()> {
        let mut slot = self.0.lock().unwrap();
        ensure!(
            slot.as_ref()
                .is_some_and(|a| a.token == token && a.project == project),
            REVIEW
        );
        let a = slot.take().context(REVIEW)?;
        ensure!(
            a.action == action && a.digest == pin.id && now < a.expires,
            REVIEW
        );
        Ok(())
    }
}

impl Service {
    fn pack_current(&self, project: &str, network: bool) -> Result<()> {
        ensure!(
            !self.emergency.load(SeqCst) && !self.closing.load(SeqCst) && !self.paused.load(SeqCst),
            STOPPED
        );
        let db = self.conn()?;
        ensure_project(&db, project).context(SCOPE)?;
        ensure!(setting(&db, "project") == project, SCOPE);
        if network {
            ensure!(
                !self.offline.load(SeqCst) && setting(&db, "profile")["offline"] != true,
                NETWORK
            );
        }
        Ok(())
    }

    pub(crate) fn comfypack_action(self: &Arc<Self>, method: &str, a: &Value) -> Result<Value> {
        validate_keys(method, a)?;
        ensure!(super::inspect::VERSION == VERSION, BAD);
        if method == "comfypack.info" {
            return Ok(info());
        }
        let project = id(a, "project")?;
        if method == "comfypack.page" {
            self.pack_current(project, true)?;
            weightkit::open_page(page(string(a, "page"))?)?;
            return Ok(Value::Null);
        }
        let pin = Pin::for_variant(string(a, "variant"))?;
        let reviews = &self.generation.archive_reviews;
        if method == "comfypack.review" {
            let mode = action(string(a, "action"))?;
            self.pack_current(project, mode == Action::Queue)?;
            let approval = reviews.issue(project, mode, pin, Instant::now());
            if let Err(e) = self.pack_current(project, mode == Action::Queue) {
                reviews.revoke(Some(project));
                return Err(e);
            }
            return Ok(approval);
        }
        let mode = action(method.strip_prefix("comfypack.").context(BAD)?)?;
        let active = self.generation.begin(project, id(a, "request")?)?;
        let job = &active.job;
        reviews.consume(project, mode, pin, id(a, "ticket")?, Instant::now())?;
        self.pack_current(project, mode == Action::Queue)?;
        job.alive()?;
        if mode == Action::Queue {
            let item = pin.item();
            self.enqueue_file(item, Intent::Fresh, || {
                self.pack_current(project, true)?;
                job.alive()
            })?;
            return Ok(json!({"queued":1}));
        }
        job.progress("choose", 0, 0);
        let Some(root) = self
            .file_dialog()
            .set_title("ComfyUI · Windows x64 · 7z")
            .pick_folder()
        else {
            return Ok(Value::Null);
        };
        job.alive()?;
        self.pack_current(project, false)?;
        let _install = self
            .installation
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        let _runtime = self
            .runtime
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        self.export_pack(job, pin, &root)
    }
}
