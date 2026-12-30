//! Profile-owned local Basalt server. The only persisted values are the
//! launch preferences. A running process is not consent to route a project.
mod autostart;
mod engine;
mod hybrid;
mod integrity;
mod launch_preferences;
mod progress;
#[cfg(test)]
mod tests;
mod transport;
mod unload;

pub(crate) const BASALT_RUNTIME: &str = integrity::BASALT;

// Setup and launch must agree on exactly the same runtime and file list.
pub(crate) fn basalt_manifest_pin() -> Result<&'static str> {
    integrity::family_hash(integrity::BASALT)
}

pub(crate) fn vision_manifest_pin() -> Result<&'static str> {
    integrity::family_hash(integrity::VISION)
}

pub(crate) fn verify_vision_bundle(
    root: &std::path::Path,
    keep: &dyn Fn() -> bool,
) -> Result<Vec<std::fs::File>> {
    integrity::verified(
        root,
        integrity::VISION,
        &[
            "python.exe",
            "detect.py",
            "python313.dll",
            "python313.zip",
            "python313._pth",
        ],
        keep,
    )
}

pub(crate) fn basalt_present(root: &std::path::Path) -> bool {
    integrity::present(root)
}

pub(crate) fn basalt_bin(root: &std::path::Path) -> std::path::PathBuf {
    root.join("Componenti").join(integrity::BASALT).join("bin")
}

pub(crate) fn verify_basalt_bundle(
    root: &std::path::Path,
    keep: &dyn Fn() -> bool,
) -> Result<Vec<std::fs::File>> {
    integrity::verified(
        root,
        integrity::BASALT,
        &[integrity::PYTHON, integrity::EXE],
        keep,
    )
}

use crate::{Service, util::*};
use anyhow::{Context, Result, bail, ensure};
use engine::Resident;
#[cfg(test)]
use integrity::verified_tool;
pub(crate) use integrity::{VISION, installed_pin};
pub(crate) use launch_preferences::record as remember_launch;
use progress::Pending;
use serde_json::{Value, json};
use std::{
    sync::{Arc, Mutex, atomic::Ordering::SeqCst},
    time::Duration,
};
pub(crate) use transport::{models, post, post_checked};

const RESERVE: u64 = 4096;
const BUSY: &str = "Un motore è già in uso o in avvio";
const EXPIRED: &str = "Il progetto o la sessione è cambiato";
const STOPPED: &str = "Servizio locale sospeso o arrestato";

#[derive(Clone)]
pub(crate) struct LocalModel {
    pub id: String,
    pub port: u16,
    pub token: String,
    pub generation: String,
    pub pid: u32,
}

const CONTEXTS: [u64; 9] = [
    8192, 16384, 32768, 65536, 100000, 131072, 262144, 524288, 1048576,
];

#[derive(Clone)]
struct Plan {
    id: String,
    parallel: u64,
    context: u64,
    reasoning: String,
}
impl Plan {
    fn read(value: &Value) -> Result<Self> {
        let id = crate::models::digest_id(string(value, "id"))?.to_owned();
        let context = value["context"]
            .as_u64()
            .filter(|n| CONTEXTS.contains(n))
            .context("Contesto non disponibile")?;
        let parallel = value["parallel"]
            .as_u64()
            .filter(|n| (1..=64).contains(n))
            .context("Sessioni non valide")?;
        let reasoning = string(value, "reasoning");
        ensure!(
            matches!(reasoning, "none" | "medium" | "high"),
            "Livello di ragionamento non valido"
        );
        Ok(Self {
            id,
            parallel,
            context,
            reasoning: reasoning.into(),
        })
    }
    fn save(&self) -> Value {
        json!({"id":self.id,"parallel":self.parallel,"context":self.context,"reasoning":self.reasoning})
    }
    fn estimate(&self, bytes: u64) -> u64 {
        // Admission estimate only. A 2 GiB workspace and 12 KiB / token across
        // all slots supplement weight size. Recheck actual device headroom
        // throughout the run. The server independently applies the reserve.
        bytes.div_ceil(1024 * 1024)
            + 2048
            + (self.context * self.parallel * 12).div_ceil(1024)
            + RESERVE
    }
}

// A check is session-local. Only its category crosses the UI bridge. The
// cache fingerprint binds a repair to the files found on explicit verification.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum RuntimeIssue {
    Cache([u8; 32]),
    Damaged,
}

// A manual retry belongs to the originating conversation. It is never a
// persisted preference, a grant to auto-start, or evidence of residency.
struct Attempt {
    project: String,
    chat: String,
    plan: Plan,
}

#[derive(Default)]
struct Slot {
    pending: Option<Pending>,
    attempt: Option<Attempt>,
    live: Option<Resident>,
    stopping: bool,
    reason: Option<String>,
    runtime_issue: Option<RuntimeIssue>,
}
#[derive(Default)]
pub(crate) struct Workspace {
    inner: Mutex<Slot>,
}
impl Workspace {
    pub(crate) fn runtime_issue(&self) -> Option<RuntimeIssue> {
        self.inner.lock().unwrap().runtime_issue
    }

    pub(crate) fn record_verification(&self, issue: Option<RuntimeIssue>) {
        let mut slot = self.inner.lock().unwrap();
        slot.runtime_issue = issue;
        if issue.is_none()
            && slot.live.is_none()
            && slot.pending.is_none()
            && !slot.stopping
            && slot.reason.as_deref() == Some(engine::RUNTIME_FAILED)
        {
            slot.reason = None;
        }
    }

    // The removal caller also holds installation.lane, just like startup.
    // During shutdown the resident has moved out of the slot but its file
    // handles may still be open. Wait until the process has been reaped.
    pub(crate) fn uses_package(&self, mid: &str) -> bool {
        let slot = self.inner.lock().unwrap();
        slot.stopping
            || slot.live.as_ref().is_some_and(|live| live.plan.id == mid)
            || slot
                .pending
                .as_ref()
                .is_some_and(|pending| pending.plan.id == mid)
    }

    pub(crate) fn busy(&self) -> bool {
        let slot = self.inner.lock().unwrap();
        slot.live.is_some() || slot.pending.is_some() || slot.stopping
    }

    #[cfg(test)]
    pub(crate) fn test_pending_voice_start(&self) {
        let plan = Plan {
            id: "a".repeat(64),
            parallel: 1,
            context: 8192,
            reasoning: "none".into(),
        };
        self.inner.lock().unwrap().pending = Some(Pending::new(new_id(), plan));
    }
}

fn current(c: &rusqlite::Connection, p: &str, ch: &str) -> Result<()> {
    ensure_chat(c, p, ch)?;
    ensure!(
        setting(c, "project") == p && setting(c, &format!("chat:{p}")) == ch,
        EXPIRED
    );
    Ok(())
}

impl Service {
    pub(crate) fn managed_installed(&self) -> bool {
        integrity::present(&self.root)
    }
    pub(crate) fn cancel_managed_start(&self) {
        let mut slot = self.managed.inner.lock().unwrap();
        if slot.pending.is_some() {
            slot.stopping = true;
        }
    }
    pub(crate) fn managed_team_info(&self, p: &str) -> Result<(LocalModel, u64, u64, String)> {
        let mut slot = self.managed.inner.lock().unwrap();
        ensure!(self.can_run_managed() && !slot.stopping, STOPPED);
        let live = slot.live.as_mut().context(STOPPED)?;
        ensure!(
            live.child.try_wait()?.is_none() && self.is_managed_link(p, &live.model.generation),
            STOPPED
        );
        Ok((
            live.model.clone(),
            live.plan.context,
            live.plan.parallel,
            live.plan.reasoning.clone(),
        ))
    }
    fn can_run_managed(&self) -> bool {
        !self.closing.load(SeqCst) && !self.emergency.load(SeqCst) && !self.paused.load(SeqCst)
    }
    fn starting_managed(&self, generation: &str) -> bool {
        let slot = self.managed.inner.lock().unwrap();
        !slot.stopping
            && self.can_run_managed()
            && slot
                .pending
                .as_ref()
                .is_some_and(|pending| pending.generation == generation)
    }
    pub(crate) fn managed_basalt(&self) -> Result<LocalModel> {
        let mut slot = self.managed.inner.lock().unwrap();
        ensure!(!slot.stopping && self.can_run_managed(), STOPPED);
        let live = slot.live.as_mut().context(STOPPED)?;
        ensure!(live.child.try_wait()?.is_none(), STOPPED);
        Ok(live.model.clone())
    }
    fn managed_view(&self, p: &str) -> Result<Value> {
        if !self.managed_installed() && !self.managed.busy() {
            return Ok(
                json!({"installed":false,"ready":false,"state":"absent","choices":[],"live":null}),
            );
        }
        let items = integrity::catalog(self)?;
        let (saved, auto_start, active_chat, prefs, last) = {
            let db = self.conn()?;
            let saved = setting(&db, "managedBasalt");
            let enabled = autostart::allowed(&db, p, &saved);
            let chat = if setting(&db, "project") == p {
                setting(&db, &format!("chat:{p}"))
            } else {
                Value::Null
            };
            let (prefs, last) = launch_preferences::read(&db, &items, &saved, enabled);
            (saved, enabled, chat, prefs, last)
        };
        let (state, plan, port, model, reason, attached, identity, retrying) = {
            let mut slot = self.managed.inner.lock().unwrap();
            // A release may finish after the initiating command timed out.
            slot.reap_release()?;
            let live = slot.live.as_ref();
            let attempt = slot
                .attempt
                .as_ref()
                .filter(|a| a.project == p && active_chat.as_str() == Some(a.chat.as_str()));
            let reason = if slot.attempt.is_some() && attempt.is_none() {
                None
            } else {
                slot.reason.clone()
            };
            let plan = live
                .map(|l| &l.plan)
                .or_else(|| slot.pending.as_ref().map(|pending| &pending.plan))
                .or_else(|| attempt.map(|a| &a.plan))
                .cloned()
                .unwrap_or(prefs);
            let state = if slot.stopping {
                "stopping"
            } else if slot.pending.is_some() {
                "starting"
            } else if live.is_some() {
                "ready"
            } else if reason.is_some() {
                "error"
            } else {
                "idle"
            };
            let attached =
                live.is_some_and(|active| self.is_managed_link(p, &active.model.generation));
            (
                state,
                plan,
                live.map(|l| l.model.port),
                live.map(|l| l.model.id.clone()),
                reason,
                attached,
                live.map(|resident| {
                    json!({
                        "id":resident.plan.id,"generation":resident.model.generation
                    })
                }),
                attempt.is_some(),
            )
        };
        let choices = items
            .iter()
            .zip(last)
            .map(|(item, last)| {
                let mut choice = item.view(&plan);
                if let Some(loaded) = last {
                    choice["last"] = loaded.save();
                }
                choice
            })
            .collect::<Vec<_>>();
        let current = items.iter().find(|x| x.id == plan.id);
        // Keep a vanished choice only for a retry. A sole remaining file
        // would otherwise become its default. An unlisted resident has a
        // separate live identity and must not appear as a catalog choice.
        let selected = (retrying || current.is_some()).then_some(&plan.id);
        let free = if self.suspend_gpu_monitor
            || !self.gpu_monitor.load(SeqCst) && state != "ready" && state != "starting"
        {
            None
        } else {
            self.machine().sample().and_then(|gpu| {
                Some(gpu["total"].as_u64()?.saturating_sub(gpu["used"].as_u64()?) / (1024 * 1024))
            })
        };
        Ok(json!({
            "installed":true,"ready":state=="ready","state":state,"autoStart":auto_start,
            "autoStartDifferent":auto_start && plan.save() != saved,
            "model":model,"port":port,"reason":reason,"attached":attached,"live":identity,
            "selected":selected,"name":current.map(|c|c.name.clone()),
            "context":plan.context,"parallel":plan.parallel,"reasoning":plan.reasoning,"kv":"int8","spec":current.map_or(16,|c|c.spec()),"checkpointPoolMiB":current.map_or(512,|c|c.checkpoint_mib()),
            "hostFreeMiB":crate::runtime::memory::usable_mib(),
            "freeMiB":free,"requiredMiB":current.map(|c|c.required(&plan)),"reserveMiB":RESERVE,
            "choices":choices
        }))
    }
    fn attach_locked(&self, db: &rusqlite::Connection, p: &str, live: &Resident) -> Result<()> {
        ensure!(self.can_run_managed(), STOPPED);
        crate::loopback::listener(live.model.port, live.model.pid)?;
        self.bind_managed(
            db,
            p,
            &live.model,
            &live.plan.reasoning,
            live.plan.context,
            live.plan.save(),
            live.hybrid,
        )
    }

    fn launch_managed(self: &Arc<Self>, p: &str, ch: &str, a: &Value, at_open: bool) -> Result<()> {
        let plan = Plan::read(a)?;
        let generation = new_id();
        {
            let db = self.conn()?;
            current(&db, p, ch)?;
            let mut slot = self.managed.inner.lock().unwrap();
            ensure!(
                slot.live.is_none() && slot.pending.is_none() && !slot.stopping,
                BUSY
            );
            ensure!(self.can_run_managed(), STOPPED);
            ensure!(
                self.connection_info(p).is_null(),
                "Scollega il servizio corrente"
            );
            if at_open {
                autostart::consume(&db, p, ch, &plan)?
            }
            slot.attempt = None;
            slot.reason = None;
            slot.pending = Some(Pending::new(generation.clone(), plan.clone()));
        }
        if at_open {
            self.emit(json!({"kind":"refresh"}))
        }
        let run = || -> Result<()> {
            let _installation = self
                .installation
                .lane
                .try_lock()
                .map_err(|_| anyhow::anyhow!("Installazione in corso"))?;
            let _runtime = self
                .runtime
                .lane
                .try_lock()
                .map_err(|_| anyhow::anyhow!(BUSY))?;
            ensure!(
                self.runtime.status().is_null(),
                "Scarica dalla memoria il modello GGUF prima di avviare Basalt"
            );
            let item = integrity::catalog(self)?
                .into_iter()
                .find(|x| x.id == plan.id)
                .context("Modello Basalt non disponibile")?;
            let live = engine::start(self, &generation, &plan, &item)?;
            let db = self.conn()?;
            current(&db, p, ch)?;
            let mut slot = self.managed.inner.lock().unwrap();
            ensure!(
                !slot.stopping
                    && slot
                        .pending
                        .as_ref()
                        .is_some_and(|pending| pending.generation == generation),
                STOPPED
            );
            self.attach_locked(&db, p, &live)?;
            if at_open {
                // A failed preference write must not orphan the authenticated link.
                let _ = autostart::rearm(&db, p, &plan);
            }
            slot.pending = None;
            slot.runtime_issue = None;
            slot.live = Some(live);
            Ok(())
        };
        if let Err(e) = run() {
            let mut slot = self.managed.inner.lock().unwrap();
            if slot
                .pending
                .as_ref()
                .is_some_and(|pending| pending.generation == generation)
            {
                slot.pending = None;
                if !slot.stopping {
                    let reason = safe_reason(&e);
                    if reason == engine::RUNTIME_FAILED && slot.runtime_issue.is_none() {
                        slot.runtime_issue = Some(RuntimeIssue::Damaged);
                    }
                    slot.attempt = Some(Attempt {
                        project: p.to_owned(),
                        chat: ch.to_owned(),
                        plan,
                    });
                    slot.reason = Some(reason);
                }
                slot.stopping = false;
                // Stop can return before the verifier or child has exited.
                // Notify the current view after releasing the pending slot,
                // even if the original controller has already been unmounted.
                drop(slot);
                if !at_open && !self.closing.load(SeqCst) {
                    self.emit(json!({"kind":"refresh"}));
                }
            }
            bail!("{}", safe_reason(&e))
        }
        self.observe_managed(generation);
        self.emit(json!({"kind":"refresh"}));
        Ok(())
    }

    fn observe_managed(self: &Arc<Self>, generation: String) {
        let weak = Arc::downgrade(self);
        std::thread::spawn(move || {
            loop {
                std::thread::sleep(Duration::from_secs(1));
                let Some(service) = weak.upgrade() else { break };
                let (exit, hybrid) = {
                    let mut slot = service.managed.inner.lock().unwrap();
                    if slot.stopping
                        && slot
                            .live
                            .as_ref()
                            .is_some_and(|l| l.model.generation == generation)
                    {
                        if slot.reap_release().unwrap_or(false) {
                            drop(slot);
                            if !service.closing.load(SeqCst) {
                                service.emit(json!({"kind":"refresh"}));
                            }
                            break;
                        }
                        continue;
                    }
                    let Some(live) = slot
                        .live
                        .as_mut()
                        .filter(|l| l.model.generation == generation)
                    else {
                        break;
                    };
                    (!matches!(live.child.try_wait(), Ok(None)), live.hybrid)
                };
                let reason = if exit {
                    Some("Il processo Basalt si è chiuso".into())
                } else {
                    engine::guard(&service, None, hybrid)
                        .err()
                        .map(|e| safe_reason(&e))
                };
                if reason.is_some() {
                    let _ = service.shutdown_managed(Some(&generation), reason);
                    break;
                }
            }
        });
    }

    fn shutdown_managed(&self, expected: Option<&str>, reason: Option<String>) -> Result<()> {
        let resident = {
            let mut slot = self.managed.inner.lock().unwrap();
            if expected
                .is_some_and(|id| slot.live.as_ref().is_none_or(|x| x.model.generation != id))
            {
                return Ok(());
            }
            if slot.stopping {
                return Ok(());
            }
            slot.attempt = None;
            slot.reason = reason;
            if slot.pending.is_some() {
                slot.stopping = true;
                return Ok(());
            }
            let Some(live) = slot.live.take() else {
                return Ok(());
            };
            slot.stopping = true;
            live
        };
        let generation = resident.model.generation.clone();
        self.parallel.revoke_all();
        self.managed_media.revoke_all();
        drop(resident);
        let result = self.unlink_managed(&generation);
        self.managed.inner.lock().unwrap().stopping = false;
        if !self.closing.load(SeqCst) {
            self.emit(json!({"kind":"refresh"}));
        }
        result
    }
    pub(crate) fn stop_managed(&self) -> Result<()> {
        self.shutdown_managed(None, None)
    }

    pub(crate) fn managed_action(self: &Arc<Self>, method: &str, a: &Value) -> Result<Value> {
        if method == "managed.unload" {
            return self.unload_managed(a);
        }
        let p = id(a, "project")?;
        if method == "managed.stop" {
            self.stop_managed()?;
        } else if method != "managed.status" {
            ensure!(
                a["consent"] == true,
                "Conferma il collegamento al servizio locale"
            );
            let ch = id(a, "chat")?;
            match method {
                "managed.start" => self.launch_managed(p, ch, a, false)?,
                "managed.autostart" => self.managed_autostart(p, ch, a)?,
                "managed.attach" => {
                    let db = self.conn()?;
                    current(&db, p, ch)?;
                    let mut slot = self.managed.inner.lock().unwrap();
                    ensure!(!slot.stopping, STOPPED);
                    let live = slot.live.as_mut().context(STOPPED)?;
                    ensure!(live.child.try_wait()?.is_none(), STOPPED);
                    self.attach_locked(&db, p, live)?;
                }
                _ => bail!("Operazione non disponibile"),
            }
        }
        self.managed_view(p)
    }
}

// Only fixed diagnostics can be retained in status and sent to the UI.
// Native errors may also carry paths, user content or process details.
fn safe_reason(error: &anyhow::Error) -> String {
    const KNOWN: &[&str] = &[
        BUSY,
        EXPIRED,
        STOPPED,
        "Scollega il servizio corrente",
        "Scollega il servizio corrente prima di collegare Basalt",
        "Memoria di sistema insufficiente per avviare o mantenere il motore",
        "Impossibile verificare la memoria disponibile su Windows",
        "VRAM insufficiente. Riduci contesto o sessioni simultanee",
        "Dati GPU non disponibili. Verifica il driver NVIDIA",
        "Dati sulla memoria GPU non disponibili",
        "Temperatura della GPU troppo alta",
        "Temperatura della GPU non disponibile",
        "Temperatura della GPU elevata o non disponibile",
        "Verifica del modello Basalt non riuscita",
        engine::RUNTIME_FAILED,
        "Componenti del motore mancanti o modificati",
        "Modello Basalt non disponibile",
        "Impossibile applicare i limiti di memoria e CPU",
        "Impossibile creare il gruppo di processi",
        "Protezione del processo di inferenza non disponibile",
        "Cartella di sistema non disponibile",
        "Cartella Windows non valida",
        "Avvio di Basalt non riuscito",
        "Avvio del servizio non disponibile",
        "Avvio annullato",
        "Basalt si è chiuso durante il caricamento",
        "Basalt si è chiuso. Verifica il modello, il driver e la memoria disponibile",
        "Il processo Basalt si è chiuso",
        "Basalt non ha confermato il caricamento entro il tempo previsto",
        "Impossibile confermare la porta locale di Basalt entro il tempo previsto",
        "Basalt non ha confermato il modello sulla porta locale entro il tempo previsto",
        "Impossibile riservare la porta locale per Basalt",
        "Impossibile inizializzare il collegamento locale a Basalt",
        "Impossibile verificare il processo Basalt",
        "Impossibile verificare il processo locale",
        "Scarica dalla memoria il modello GGUF prima di avviare Basalt",
        "Installazione in corso",
        "Contesto non disponibile",
        "Sessioni non valide",
        "Livello di ragionamento non valido",
        "Per Mistral 5 Nano scegli una finestra fino a 1.048.576 token, una richiesta e ragionamento basso o alto",
        "Basalt ha segnalato una finestra di contesto diversa da quella richiesta",
    ];
    let message = error.to_string();
    KNOWN
        .iter()
        .copied()
        .find(|candidate| *candidate == message)
        .unwrap_or("Controlla i componenti, il modello e le risorse disponibili")
        .into()
}
