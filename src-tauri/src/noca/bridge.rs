//! Explicit, temporary Windows Basalt → dedicated WSL NOCA connection.
//! Model checks and text plans each require their own one-use authorization.
mod planning;
mod response;
mod target;
#[cfg(test)]
mod tests;
mod wire;

use super::{Check, Instance, Service, capabilities::Outcome, dir_only, safe_id};
use crate::{
    runtime::memory::{HEADROOM, has_room},
    util::{ensure_chat, ensure_project, new_id, now, setting, string},
};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use std::{
    fs::File,
    os::windows::fs::{MetadataExt, OpenOptionsExt},
    path::Path,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicI64, Ordering::SeqCst},
    },
    time::{Duration, Instant},
};
use target::Target;
use wire::Wire;

const AUTH: &str = "Per collegare NOCA serve un servizio Basalt locale con autenticazione.";
const BAD_MODEL: &str = "Avvia il modello Basalt da EDEN e verifica la connessione locale.";
const STALE: &str = "Riapri l’anteprima del collegamento a Basalt.";
const RESUME: &str = "Aggiorna lo stato di NOCA prima di riprovare.";
const NO_INSTANCE: &str = "Installa prima l’ambiente NOCA dedicato.";
const BRIDGE: &str = "Collegamento privato a NOCA non disponibile. Ferma NOCA e riprova.";
const LEASED: &str = "Un altro profilo sta usando l’ambiente NOCA.";
const FIXED: &str = "La prova integrata del router NOCA non è riuscita.";
const BUSY: &str = "Attendi la fine dell’operazione in corso";
pub(super) const STOP_FIRST: &str = "Ferma la sessione NOCA prima di riavviare.";
const TTL: Duration = Duration::from_secs(120);

// A live, non-inheritable Windows sharing reservation. The empty marker
// contains no identity or secret and is never truncated, deleted or read.
pub(super) struct Lease {
    _handle: File,
    pub borrowed: bool,
    pub managed: bool,
}

impl Lease {
    pub fn acquire(inst: &Instance, managed: Option<bool>) -> Result<Self> {
        dir_only(&inst.root)?;
        let handle = File::options()
            .create(true)
            .read(true)
            .write(true)
            .truncate(false)
            .share_mode(0)
            .custom_flags(0x0020_0000) // FILE_FLAG_OPEN_REPARSE_POINT
            .open(inst.root.join(".active-session"))
            .context(LEASED)?;
        let metadata = handle.metadata().context(LEASED)?;
        ensure!(
            metadata.is_file() && metadata.file_attributes() & 0x400 == 0 && metadata.len() == 0,
            LEASED
        );
        Ok(Self {
            _handle: handle,
            borrowed: managed == Some(true),
            managed: managed.is_some(),
        })
    }
}

// Only the canonical layout created by --profile-id. Restored copies,
// arbitrary directories, alternate flags and user paths are not eligible.
fn standard_base(root: &Path) -> Option<&Path> {
    let profile = root.parent()?;
    let profiles = profile.parent()?;
    if root.is_absolute()
        && root.file_name()?.to_str()? == "Dati"
        && safe_id(profile.file_name()?.to_str()?)
        && profiles.file_name()?.to_str()? == "Profili"
    {
        profiles.parent()
    } else {
        None
    }
}

impl Instance {
    pub(super) fn borrowed(s: &Service) -> Result<Option<Self>> {
        let base = standard_base(&s.root).context(NO_INSTANCE)?;
        for path in s.root.ancestors() {
            dir_only(path)?;
            if path == base {
                break;
            }
        }
        // Never open the default profile's Dati, copy its DB or create
        // a missing standard distribution. Reuse normal instance checks.
        Self::at_base(base, false)
    }
}

pub(super) struct Review {
    ticket: String,
    issued: Instant,
    expires: i64,
    project: String,
    target: Target,
    borrow: bool,
}

impl Review {
    fn new(project: &str, target: Target, borrow: bool) -> Self {
        Self {
            ticket: new_id(),
            project: project.to_owned(),
            target,
            borrow,
            issued: Instant::now(),
            expires: now() + TTL.as_millis() as i64,
        }
    }

    fn view(&self) -> Value {
        json!({"ticket":self.ticket,"expires":self.expires,
            "port":self.target.port,"model":self.target.model,"borrow":self.borrow})
    }

    fn matches(&self, a: &Value, current: &Target, borrow: bool) -> bool {
        self.ticket == string(a, "ticket")
            && self.project == string(a, "project")
            && a["consent"] == true
            && a["borrow"].as_bool() == Some(self.borrow)
            && borrow == self.borrow
            && self.target == *current
            && self.fresh()
    }

    fn fresh(&self) -> bool {
        self.issued.elapsed() < TTL && now() < self.expires
    }
}

#[derive(Clone)]
pub(super) struct Link {
    borrowed: bool,
    target: Target,
    wire: Arc<Mutex<Wire>>,
    alive: Arc<AtomicBool>,
    started: i64,
    fixed: Arc<AtomicI64>,
    // Tied to this exact bridge lifetime, including when a process reconnects
    // with an identical model ID, Windows port or synthetic route description.
    plans: Arc<Mutex<planning::Gate>>,
}

impl Link {
    pub fn route(&self) -> Vec<String> {
        // This is the NOCA router, not a user-selected upstream. Ordinary
        // routes() and manual configuration still reject this reserved port.
        vec![
            "8090".into(),
            self.target.model.clone(),
            self.target.model.clone(),
        ]
    }

    pub fn connected(&self, s: &Service) -> bool {
        self.alive.load(SeqCst) && self.target.valid(s)
    }

    pub fn describe(&self, s: &Service, verified: bool, live: &mut Value, record: &mut Value) {
        let connected = verified && self.connected(s);
        live["basalt"] = json!({"port":self.target.port, "model":self.target.model,
            "borrow":self.borrowed,"connected":connected});
        record["port"] = json!(8090);
        record["planning"] = json!(self.target.model);
        record["general"] = json!(self.target.model);
        record["routes"] = json!(self.started);
        record["models"] = json!(self.started);
        let last = self.fixed.load(SeqCst);
        record["probe"] = if last != 0 { json!(last) } else { Value::Null };
        if !connected {
            for field in ["routes", "models", "probe", "testing"] {
                live[field] = json!(false);
            }
            live["capabilities"] = Value::Null;
        }
    }

    pub fn attempt(
        &self,
        s: &Service,
        slot: usize,
        until: Instant,
        allowed: &impl Fn() -> bool,
    ) -> Outcome {
        let permitted = || allowed() && self.connected(s);
        if !permitted() {
            return Outcome::Cancelled;
        }
        let Ok(mut wire) = self.wire.try_lock() else {
            return Outcome::Unavailable;
        };
        wire.attempt(s, &self.target, slot, until, &permitted)
    }

    pub fn close(&self) {
        self.alive.store(false, SeqCst);
        self.plans.lock().unwrap_or_else(|e| e.into_inner()).clear();
        self.wire.lock().unwrap_or_else(|e| e.into_inner()).close();
    }
}

fn validate_resume(a: &Value) -> Result<()> {
    ensure!(
        a.as_object().is_some_and(|fields| fields.len() == 5)
            && a["consent"] == true
            && a["resumeOnly"] == true
            && ["project", "chat", "ticket"]
                .iter()
                .all(|key| safe_id(string(a, key))),
        RESUME
    );
    Ok(())
}

fn validate(method: &str, a: &Value) -> Result<()> {
    let extra: &[&str] = match method {
        "noca.basalt.preview" => &[],
        "noca.basalt.connect" => &["ticket", "consent", "borrow"],
        "noca.basalt.cancel" => &["ticket"],
        _ => bail!(STALE),
    };
    ensure!(
        a.as_object().is_some_and(|fields| fields
            .keys()
            .all(|k| { matches!(k.as_str(), "project" | "chat") || extra.contains(&k.as_str()) })),
        STALE
    );
    ensure!(
        safe_id(string(a, "project")) || (method == "noca.basalt.cancel" && a["project"].is_null()),
        STALE
    );
    ensure!(
        a["chat"].is_null() || a["chat"] == "" || safe_id(string(a, "chat")),
        STALE
    );
    ensure!(
        method == "noca.basalt.preview" || safe_id(string(a, "ticket")),
        STALE
    );
    ensure!(
        method != "noca.basalt.connect" || (a["consent"] == true && a["borrow"].is_boolean()),
        STALE
    );
    Ok(())
}

impl Service {
    // Serialize with review, connection and shutdown. An ordinary gateway or
    // unrelated virtual desktops can stay open. This never probes Windows,
    // starts WSL or asks the resident for credentials.
    pub(crate) fn guard_noca_unload(
        &self,
        generation: &str,
    ) -> Result<std::sync::MutexGuard<'_, ()>> {
        let operation = self
            .noca
            .operation
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        let linked = self
            .noca
            .tracked
            .lock()
            .unwrap()
            .bridge
            .as_ref()
            .is_some_and(|link| link.target.uses_generation(generation));
        let reviewing = self
            .noca
            .bridge_review
            .lock()
            .unwrap()
            .as_ref()
            .is_some_and(|r| r.target.uses_generation(generation) && r.fresh());
        ensure!(
            !linked && !reviewing,
            "NOCA usa Basalt. Chiudi il collegamento o annulla l’anteprima prima di liberare la memoria."
        );
        Ok(operation)
    }

    pub(super) fn noca_bridge_link(&self) -> Option<Link> {
        self.noca.tracked.lock().unwrap().bridge.clone()
    }

    fn noca_bridge_scope(&self, project: &str) -> Result<()> {
        ensure!(
            self.noca.stops.load(SeqCst) == 0
                && !self.emergency.load(SeqCst)
                && !self.closing.load(SeqCst)
                && !self.paused.load(SeqCst)
                && !self.offline.load(SeqCst),
            "Riprendi EDEN e abilita le connessioni per verificare i modelli NOCA."
        );
        let db = self.db.try_lock().map_err(|_| anyhow::anyhow!(BUSY))?;
        ensure_project(&db, project)?;
        ensure!(
            setting(&db, "project") == project && setting(&db, "profile")["offline"] != true,
            STALE
        );
        Ok(())
    }

    // The operator lock is held. A local resume has no install fallback and
    // cannot change the bridge, model, Linux routes or installation receipt.
    pub(super) fn resume_local_noca(&self, a: &Value) -> Result<Value> {
        validate_resume(a)?;
        let project = string(a, "project");
        let chat = string(a, "chat");
        self.noca_bridge_scope(project)?;
        {
            let db = self.db.try_lock().map_err(|_| anyhow::anyhow!(BUSY))?;
            ensure_chat(&db, project, chat)?;
            ensure!(setting(&db, &format!("chat:{project}")) == chat, RESUME);
        }
        let link = self.noca_bridge_link();
        if let Some(link) = link.as_ref() {
            ensure!(!link.borrowed && link.connected(self), RESUME);
        }
        // Resolve only the current profile, even if a managed bridge has
        // temporarily reserved the standard profile's distribution.
        let base = self.root.parent().context(RESUME)?;
        let inst = Instance::at_base(base, false)?.context(RESUME)?;
        ensure!(inst.registered()?, RESUME);
        let record = inst.receipt()?;
        {
            let mut t = self.noca.tracked.lock().unwrap();
            t.refresh();
            let owner = t
                .lease
                .as_ref()
                .is_some_and(|lease| !lease.borrowed && lease.managed == link.is_some());
            t.session
                .begin_resume(&inst.id, owner, &record, string(a, "ticket"))?;
        }
        inst.linux(
            self,
            "NOCA",
            super::OPERATOR,
            &["resume"],
            None,
            "EDEN_LOCAL_AGENT_READY",
        )?;
        self.check_noca()?;
        let mut t = self.noca.tracked.lock().unwrap();
        t.refresh();
        t.session.success(&inst.id, Check::Agent)?;
        Ok(json!({"resumed":true}))
    }

    pub(super) fn noca_bridge_action(&self, method: &str, a: &Value) -> Result<Value> {
        validate(method, a)?;
        if method == "noca.basalt.cancel" {
            let mut slot = self.noca.bridge_review.lock().unwrap();
            let found = slot
                .as_ref()
                .is_some_and(|v| v.ticket == string(a, "ticket"));
            if found {
                slot.take();
            }
            return Ok(json!({"cancelled":found}));
        }
        let _operation = self
            .noca
            .operation
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        let project = string(a, "project");
        let preview = method == "noca.basalt.preview";
        let review = {
            let mut slot = self.noca.bridge_review.lock().unwrap();
            ensure!(
                preview
                    || slot
                        .as_ref()
                        .is_some_and(|r| r.ticket == string(a, "ticket")),
                STALE
            );
            slot.take()
        };
        self.noca_bridge_scope(project)?;
        ensure!(
            self.noca.tracked.lock().unwrap().session.owner().is_none(),
            STOP_FIRST
        );
        let target = Target::from_service(self)?;
        // Before explicit connect consent we only inspect this profile.
        let own = Instance::locate(self, false)?;
        let borrow = own.is_none() && standard_base(&self.root).is_some();
        if preview {
            if !borrow {
                let local = own.context(NO_INSTANCE)?;
                ensure!(
                    local.registered()? && local.receipt()?["gateway"].is_number(),
                    NO_INSTANCE
                );
            }
            let review = Review::new(project, target, borrow);
            let result = review.view();
            *self.noca.bridge_review.lock().unwrap() = Some(review);
            return Ok(result);
        }
        ensure!(review.context(STALE)?.matches(a, &target, borrow), STALE);
        let inst = if borrow {
            Instance::borrowed(self)?
        } else {
            own
        }
        .context(NO_INSTANCE)?;
        let receipt = inst.receipt()?;
        ensure!(
            inst.registered()? && receipt["gateway"].is_number(),
            NO_INSTANCE
        );
        let _step = self.begin_installer("NOCA")?;
        let _compute = self
            .runtime
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        let ready = || {
            self.check_noca().is_ok()
                && !self.paused.load(SeqCst)
                && target.valid(self)
                && has_room(HEADROOM).unwrap_or(false)
        };
        ensure!(ready(), BAD_MODEL);
        target.catalog(self, &ready)?;
        self.noca_bridge_scope(project)?;
        self.start_noca(&inst, receipt, false, Some(borrow))?;
        let result = (|| -> Result<Value> {
            self.noca_bridge_scope(project)?;
            let wire = Wire::start(&inst, &target, &ready)?;
            self.noca_bridge_scope(project)?;
            ensure!(ready() && wire.alive.load(SeqCst), BRIDGE);
            let link = Link {
                borrowed: borrow,
                target: target.clone(),
                alive: wire.alive.clone(),
                wire: Arc::new(Mutex::new(wire)),
                started: now(),
                fixed: Arc::new(AtomicI64::new(0)),
                plans: Arc::default(),
            };
            let mut tracked = self.noca.tracked.lock().unwrap();
            tracked.refresh();
            tracked.session.set_managed(&inst.id, link.route())?;
            tracked.bridge = Some(link);
            Ok(json!({"port":target.port,"model":target.model,"borrow":borrow}))
        })();
        if result.is_err() {
            let _ = self.stop_locked_noca(true);
        }
        result
    }

    // Ordinary router configuration and setup cannot silently replace a
    // borrowed/managed session. The independent fixed-response test remains.
    pub(super) fn noca_bridge_active(&self, method: &str, a: &Value) -> Result<Option<Value>> {
        let Some(link) = self.noca_bridge_link() else {
            ensure!(
                !self
                    .noca
                    .tracked
                    .lock()
                    .unwrap()
                    .lease
                    .as_ref()
                    .is_some_and(|l| l.managed),
                STOP_FIRST
            );
            return Ok(None);
        };
        ensure!(method == "noca.probe" && link.connected(self), STOP_FIRST);
        if ["port", "planning", "general"]
            .iter()
            .any(|k| a.get(*k).is_some())
        {
            ensure!(
                a["port"] == 8090
                    && a["planning"] == link.target.model
                    && a["general"] == link.target.model,
                STALE
            );
        }
        let inst = Instance::locate(self, false)?.context(NO_INSTANCE)?;
        ensure!(inst.registered()?, NO_INSTANCE);
        {
            let mut tracked = self.noca.tracked.lock().unwrap();
            tracked.refresh();
            tracked.session.managed_probe(&inst.id, &link.route())?;
        }
        let allowed = || self.check_noca().is_ok() && link.connected(self);
        let ok = link
            .wire
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?
            .fixed(&allowed)?;
        ensure!(ok && allowed(), FIXED);
        let mut tracked = self.noca.tracked.lock().unwrap();
        tracked.refresh();
        tracked.session.success(&inst.id, Check::Probe)?;
        let checked = now();
        link.fixed.store(checked, SeqCst);
        Ok(Some(json!({"probe":checked})))
    }
}
