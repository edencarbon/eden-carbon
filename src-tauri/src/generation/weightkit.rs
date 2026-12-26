//! Project-initiated acquisition of the four exact ComfyUI safetensors files.
//! Consent covers one selection, one operation and one immutable revision.
//! The existing download manager owns transfers. Only a separate local action
//! can publish copies into a models folder chosen in the Windows picker.
use super::{BUSY, CONSENT, Job, Recipe, SCOPE, STOPPED, recipes::Weight};
#[cfg(test)]
use crate::util::new_id;
use crate::{
    Service, hub,
    util::{DbQuery, ensure_project, id, setting, space_ok, string},
};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use std::{sync::Arc, sync::atomic::Ordering::SeqCst};

pub(super) mod files;
#[cfg(test)]
mod recovery_tests;
#[cfg(test)]
mod tests;

const BAD: &str = "Riapri il pannello dei pesi e controlla la selezione";
const NETWORK: &str = "Disattiva Solo locale per aprire i link o scaricare i pesi";
const STORAGE: &str = "Controlla lo spazio disponibile e i permessi della cartella";
const CACHE: &str = "Copia EDEN assente o diversa dal file previsto. Controlla Download";
const CONFLICT: &str = "Un file diverso occupa la destinazione. EDEN lo ha lasciato intatto";
const QUEUE: &str = "Alcuni file non sono entrati in coda. Controlla Download prima di riprovare";
const FOLDER: &str = "Scegli una cartella models su un disco locale senza collegamenti";

#[derive(Clone, Copy)]
struct Source {
    repo: &'static str,
    revision: &'static str,
    license_url: &'static str,
}

impl Source {
    fn for_recipe(recipe: Recipe) -> Self {
        match recipe {
            Recipe::Image => Self {
                repo: "Comfy-Org/stable-diffusion-1.5",
                revision: "9cfd069101959ca3828bf9c04a4419870832b74f",
                license_url: "https://huggingface.co/spaces/CompVis/stable-diffusion-license",
            },
            Recipe::Video => Self {
                repo: "Comfy-Org/Wan-2.1",
                revision: "ddc3310a3aea914622253a6ef0f14b114ef62f3d",
                license_url: "https://www.apache.org/licenses/LICENSE-2.0",
            },
        }
    }

    fn item(self, recipe: Recipe, weight: &Weight) -> Result<Value> {
        let file = match recipe {
            Recipe::Image => weight.name.to_owned(),
            Recipe::Video => format!("split_files/{}/{}", weight.folder, weight.name),
        };
        let item = json!({
            "id":weight.sha256, "name":weight.name, "file":file, "bytes":weight.bytes,
            "repo":self.repo, "revision":self.revision, "license":recipe.public()["license"],
            "origin":"hf", "format":"Safetensors", "container":"Safetensors",
            "external":true, "verified":false, "scanned":false, "blocked":"",
            "ram":"Dipende dal motore esterno", "weightkit":true
        });
        hub::validate_item(&item).context(BAD)?;
        Ok(item)
    }

    fn link(self, recipe: Recipe, page: &str) -> Result<String> {
        match page {
            "license" => Ok(self.license_url.into()),
            "model" => Ok(format!(
                "https://huggingface.co/{}/tree/{}",
                self.repo, self.revision
            )),
            _ => {
                let weight = recipe
                    .weights()
                    .iter()
                    .find(|w| w.sha256 == page)
                    .context(BAD)?;
                let item = self.item(recipe, weight)?;
                Ok(format!(
                    "https://huggingface.co/{}/blob/{}/{}",
                    self.repo,
                    self.revision,
                    string(&item, "file")
                ))
            }
        }
    }

    fn manifest(self, recipe: Recipe) -> Result<Value> {
        let mut files = Vec::new();
        for weight in recipe.weights() {
            let item = self.item(recipe, weight)?;
            files.push(json!({
                "id":weight.sha256, "file":item["file"], "bytes":weight.bytes,
                "page":self.link(recipe,weight.sha256)?
            }));
        }
        Ok(json!({
            "recipe":recipe,"repo":self.repo,"revision":self.revision,"files":files,
            "license":self.license_url,"page":self.link(recipe,"model")?
        }))
    }
}

fn selection(recipe: Recipe, a: &Value) -> Result<Vec<&'static Weight>> {
    let ids = a["files"].as_array().context(BAD)?;
    ensure!((1..=recipe.weights().len()).contains(&ids.len()), BAD);
    let selected: Vec<_> = recipe
        .weights()
        .iter()
        .filter(|w| ids.iter().any(|id| id == w.sha256))
        .collect();
    ensure!(
        selected.len() == ids.len()
            && a["bytes"].as_u64() == Some(selected.iter().map(|w| w.bytes).sum::<u64>()),
        BAD
    );
    Ok(selected)
}

fn parse_request(method: &str, a: &Value) -> Result<Recipe> {
    let recipe = match string(a, "recipe") {
        "sd15.1" => Recipe::Image,
        "wan21.1" => Recipe::Video,
        _ => bail!(BAD),
    };
    let extra: &[&str] = match method {
        "weightkit.info" => &[],
        "weightkit.page" => &["page", "revision", "consent"],
        "weightkit.check" => &["request", "revision", "consent"],
        "weightkit.queue" | "weightkit.copy" => &[
            "request", "files", "bytes", "revision", "consent", "accepted",
        ],
        _ => bail!(BAD),
    };
    ensure!(
        a.as_object().context(BAD)?.keys().all(|key| {
            matches!(key.as_str(), "project" | "chat" | "recipe") || extra.contains(&key.as_str())
        }),
        BAD
    );
    if method != "weightkit.info" {
        ensure!(a["consent"] == true, CONSENT);
        ensure!(a["revision"] == Source::for_recipe(recipe).revision, BAD);
    }
    if matches!(method, "weightkit.queue" | "weightkit.copy") {
        ensure!(a["accepted"] == true, CONSENT);
    }
    Ok(recipe)
}

pub(super) fn open_page(url: &str) -> Result<()> {
    let path: Vec<u16> = url.encode_utf16().chain([0]).collect();
    // SAFETY: only native allowlists in Source::link and comfypack::page
    // can supply the fixed HTTPS licence, source or release links.
    let code = unsafe {
        windows_sys::Win32::UI::Shell::ShellExecuteW(
            std::ptr::null_mut(),
            std::ptr::null(),
            path.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            1,
        )
    };
    ensure!((code as isize) > 32, "Apertura browser non riuscita");
    Ok(())
}

// A generic Hub item with the same digest remains a generic Hub item. Only a
// snapshot matching the full native recipe can use the dedicated recovery.
pub(super) fn pinned(item: &Value) -> Result<&'static Weight> {
    for recipe in [Recipe::Image, Recipe::Video] {
        for weight in recipe.weights() {
            if item["id"] == weight.sha256 {
                ensure!(
                    item == &Source::for_recipe(recipe).item(recipe, weight)?,
                    BAD
                );
                return Ok(weight);
            }
        }
    }
    bail!(BAD)
}

pub(super) fn verify_cached(
    item: &Value,
    file: &mut std::fs::File,
    progress: impl FnMut(u64) -> Result<()>,
) -> Result<bool> {
    files::stream(file, None, pinned(item)?, progress)
}

impl Service {
    // Called only by the download manager after its size and SHA-256 checks.
    // Both paths are internal. No destination string crosses the IPC boundary.
    pub(crate) fn publish_weight_cache(
        &self,
        partial: &std::path::Path,
        target: &std::path::Path,
    ) -> Result<()> {
        files::commit_cache(partial, target)
    }

    fn weightkit_current(&self, project: &str, network: bool) -> Result<()> {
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

    fn queue_weights(
        self: &Arc<Self>,
        job: &Job,
        recipe: Recipe,
        selected: &[&Weight],
    ) -> Result<Value> {
        let source = Source::for_recipe(recipe);
        let mut batch = Vec::new();
        let mut required = 0u64;
        // Check the whole selection before handing the first file to Downloads.
        for weight in selected {
            job.alive()?;
            let item = source.item(recipe, weight)?;
            ensure!(
                !self.transfers.lock().unwrap().contains_key(weight.sha256),
                QUEUE
            );
            let path = self.download_path(&item).context(STORAGE)?;
            ensure!(files::absent(&path)?, CONFLICT);
            // Do not reassign the transfer ID if an earlier Hub search placed
            // the same digest under another repository or revision.
            if self.conn()?.has_row(
                "SELECT 1 FROM transfers WHERE id=? AND state NOT IN ('cancelled','removed')",
                [weight.sha256],
            )? {
                let saved = self.saved_download(weight.sha256).context(QUEUE)?;
                ensure!(self.download_path(&saved).context(QUEUE)? == path, QUEUE);
            }
            // Existing partial bytes belong to this exact digest and folder.
            let partial = path.with_file_name(format!("{}.part", weight.sha256));
            let offset = files::partial_bytes(&partial, weight.bytes)?;
            required += weight.bytes - offset;
            batch.push(item);
        }
        space_ok(&self.root, required).context(STORAGE)?;
        for item in batch {
            self.weightkit_current(&job.project, true)?;
            job.alive()?;
            self.enqueue_file(item, super::comfypack::Intent::Fresh, || {
                self.weightkit_current(&job.project, true)?;
                job.alive()
            })
            .context(QUEUE)?;
        }
        Ok(json!({"queued":selected.len()}))
    }

    pub(crate) fn weightkit_action(self: &Arc<Self>, method: &str, a: &Value) -> Result<Value> {
        let recipe = parse_request(method, a)?;
        let source = Source::for_recipe(recipe);
        if method == "weightkit.info" {
            return source.manifest(recipe);
        }
        let project = id(a, "project")?;
        self.weightkit_current(
            project,
            matches!(method, "weightkit.queue" | "weightkit.page"),
        )?;
        if method == "weightkit.page" {
            open_page(&source.link(recipe, string(a, "page"))?)?;
            return Ok(Value::Null);
        }
        let active = self.generation.begin(project, id(a, "request")?)?;
        let job = &active.job;
        let selected = if method == "weightkit.check" {
            recipe.weights().iter().collect()
        } else {
            selection(recipe, a)?
        };
        if method == "weightkit.queue" {
            return self.queue_weights(job, recipe, &selected);
        }
        job.progress("choose", 0, 0);
        let Some(root) = self
            .file_dialog()
            .set_title("ComfyUI · models")
            .pick_folder()
        else {
            return Ok(Value::Null);
        };
        job.alive()?;
        self.weightkit_current(project, false)?;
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
        files::process(self, job, &root, &selected, method == "weightkit.copy")
    }

    fn cached_weight(&self, weight: &Weight) -> Result<std::fs::File> {
        // A previously completed Hub package with the exact same digest is
        // possible. Never reinterpret a user path as a managed download.
        ensure!(
            !self.transfers.lock().unwrap().contains_key(weight.sha256)
                && self.conn()?.has_row(
                    "SELECT 1 FROM transfers WHERE id=? AND state='done'",
                    [weight.sha256]
                )?,
            CACHE
        );
        let item = self.saved_download(weight.sha256).context(CACHE)?;
        ensure!(
            item["external"] == true
                && item["container"] == "Safetensors"
                && item["bytes"] == weight.bytes,
            CACHE
        );
        let path = self.download_path(&item).context(CACHE)?;
        crate::media::generated::locked_model(&path).context(CACHE)
    }
}
