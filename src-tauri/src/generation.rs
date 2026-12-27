//! Optional ComfyUI adapter. Launching a trusted portable copy and inspecting
//! a running service require separate, project-bound grants.
//! Only a second, explicit request can send a prompt to the inspected port.
use crate::{
    Service,
    util::{ensure_project, id, new_id, setting, string},
};
use anyhow::{Context, Result, bail, ensure};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::{
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering::SeqCst},
    },
    time::{Duration, Instant},
};

pub(crate) mod comfypack;
mod http;
mod inspect;
mod memory;
pub(crate) mod portable;
mod recipes;
mod session;
#[cfg(test)]
mod tests;
mod weightkit;

use self::{
    http::Http,
    inspect::Installation,
    recipes::{Options, Recipe},
};
pub(crate) use session::{Job, Workspace};

const INVALID: &str = "Controlla ricetta, porta e parametri di generazione";
const CONSENT: &str = "Conferma i dati da usare per questa operazione";
const OFFLINE: &str = "La modalità offline blocca anche i servizi su questo PC";
const STOPPED: &str = "Generazione locale interrotta";
const SCOPE: &str = "Riapri la generazione nel progetto selezionato";
const MISSING: &str = "Anteprima non più disponibile";
const BUSY: &str = "Attendi la fine dell’operazione in corso";
const EXPIRED: &str = "Verifica scaduta o già usata. Controlla di nuovo i modelli";

pub(crate) struct Frames {
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) pngs: Vec<Vec<u8>>,
}

// The common IPC bridge also injects the active chat ID. It is never read,
// sent to ComfyUI, or included in the exported file.
fn validate_keys(method: &str, a: &Value) -> Result<()> {
    let allowed: &[&str] = match method {
        "generation.catalog" => &[],
        "generation.inspect" => &["request", "recipe", "port", "consent", "session"],
        "generation.run" => &["request", "ticket", "options", "consent", "reviewed"],
        "generation.progress" | "generation.cancel" => &["request"],
        "generation.frame" => &["result", "index"],
        "generation.save" => &["request", "result", "format", "edit", "consent"],
        "generation.close" => &["ticket", "result"],
        _ => bail!(INVALID),
    };
    let fields = a.as_object().context(INVALID)?;
    ensure!(
        fields.keys().all(|key| {
            matches!(key.as_str(), "project" | "chat") || allowed.contains(&key.as_str())
        }),
        INVALID
    );
    if matches!(
        method,
        "generation.inspect" | "generation.run" | "generation.save"
    ) {
        ensure!(a["consent"] == true, CONSENT);
    }
    if method == "generation.run" {
        ensure!(a["reviewed"] == true, CONSENT);
    }
    if method == "generation.inspect" && a.get("session").is_some() {
        id(a, "session")?;
    }
    Ok(())
}

fn port(a: &Value) -> Result<u16> {
    a["port"]
        .as_u64()
        .and_then(|n| u16::try_from(n).ok())
        .filter(|&n| n >= 1024)
        .context(INVALID)
}

fn catalog() -> Value {
    json!({
        "version": inspect::VERSION,
        "flags": inspect::REQUIRED_FLAGS,
        "recipes": [Recipe::Image.public(), Recipe::Video.public()],
    })
}

impl Service {
    fn generation_current(&self, project: &str) -> Result<()> {
        ensure!(
            !self.emergency.load(SeqCst) && !self.closing.load(SeqCst) && !self.paused.load(SeqCst),
            STOPPED
        );
        ensure!(!self.offline.load(SeqCst), OFFLINE);
        let db = self.conn()?;
        ensure_project(&db, project).context(SCOPE)?;
        ensure!(setting(&db, "project") == project, SCOPE);
        // Check the persisted value as well, covering the short handover
        // between a preferences transaction and its in-memory stop signal.
        ensure!(setting(&db, "profile")["offline"] != true, OFFLINE);
        Ok(())
    }

    fn generation_inspect(&self, job: &Job, a: &Value) -> Result<Value> {
        let port = port(a)?;
        let recipe = match string(a, "recipe") {
            "sd15.1" => Recipe::Image,
            "wan21.1" => Recipe::Video,
            _ => bail!(INVALID),
        };
        job.progress("choose", 0, 0);
        let session = a.get("session").and_then(Value::as_str);
        let owner = self
            .generation
            .portable
            .owner(&job.project, port, session)?;
        let root = if let Some(owner) = &owner {
            // This verification explicitly covers only the models directory
            // under the previously selected portable installation.
            owner.models()?
        } else if let Some(selected) = self
            .file_dialog()
            .set_title("ComfyUI · models")
            .pick_folder()
        {
            selected
        } else {
            return Ok(Value::Null);
        };
        self.generation_current(&job.project)?;
        job.alive()?;
        // Never hold either lane while the user is in the native chooser.
        let _install = self
            .installation
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        let _compute = self
            .runtime
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        let owner = self
            .generation
            .portable
            .owner(&job.project, port, session)?;
        let api = Http::new(port, owner.clone())?;
        let install = Installation::inspect(&api, job, recipe, root)?;
        self.generation_current(&job.project)?;
        if let Some(owner) = &owner {
            owner.check()?;
        }
        self.generation.grant(job, recipe, port, install, owner)
    }

    fn generation_run(&self, job: &Job, a: &Value) -> Result<Value> {
        // No subsequent request, including a retry after an ambiguous HTTP
        // error, can dispatch this same grant a second time.
        let grant = self.generation.consume(job, id(a, "ticket")?)?;
        let options = Options::parse(grant.recipe, &a["options"])?;
        let _install = self
            .installation
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        let _compute = self
            .runtime
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        if let Some(owner) = &grant.owner {
            owner.check()?;
        } else {
            // A grant for a manual service cannot switch to an EDEN process.
            self.generation
                .portable
                .owner(&job.project, grant.port, None)?;
        }
        let api = Http::new(grant.port, grant.owner)?;
        grant.install.ready(&api, job, grant.recipe, &options)?;
        self.generation_current(&job.project)?;
        job.alive()?;
        let pressure = memory::guard(grant.recipe, &options)?;
        let frames = api.generate(job, grant.recipe, &options, pressure)?;
        self.generation_current(&job.project)?;
        self.generation.publish(job, grant.recipe, frames)
    }

    pub(crate) fn generation_action(&self, method: &str, a: &Value) -> Result<Value> {
        if method.starts_with("generation.portable.") {
            return self.portable_action(method, a);
        }
        validate_keys(method, a)?;
        if method == "generation.catalog" {
            return Ok(catalog());
        }
        let project = id(a, "project")?;
        let state = &self.generation;
        // Cleanup is intentionally allowed even if a picker outlived its
        // project, or offline mode was turned on during an operation.
        match method {
            "generation.close" => {
                state.close(project, string(a, "ticket"), string(a, "result"));
                return Ok(Value::Null);
            }
            "generation.cancel" => {
                state.cancel(project, id(a, "request")?);
                return Ok(Value::Null);
            }
            "generation.progress" => return Ok(state.progress(project, id(a, "request")?)),
            _ => (),
        }
        self.generation_current(project)?;
        if method == "generation.frame" {
            let index = a["index"]
                .as_u64()
                .and_then(|n| usize::try_from(n).ok())
                .context(INVALID)?;
            let result = id(a, "result")?;
            let frames = state.frames(project, result)?;
            let png = frames.pngs.get(index).context(MISSING)?;
            let encoded = STANDARD.encode(png);
            self.generation_current(project)?;
            state.frames(project, result)?;
            return Ok(Value::String(encoded));
        }
        let request = id(a, "request")?;
        let active = state.begin(project, request)?;
        let job = &active.job;
        self.generation_current(project)?;
        job.alive()?;
        match method {
            "generation.inspect" => self.generation_inspect(job, a),
            "generation.run" => self.generation_run(job, a),
            "generation.save" => {
                let frames = state.frames(project, id(a, "result")?)?;
                let edit = a["edit"].as_bool().context(INVALID)?;
                let format = a["format"].as_str().context(INVALID)?;
                job.progress("choose", 0, 0);
                crate::media::generated::export(self, job, &frames, format, edit)
            }
            _ => bail!(INVALID),
        }
    }
}
