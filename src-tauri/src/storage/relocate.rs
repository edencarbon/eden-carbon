//! One reversible secondary GGUF location per profile. No file removal.
//! Only the last SQLite transaction publishes a copied group to readers.
use crate::{Service, gguf, util::*};
use anyhow::{Context, Result, bail, ensure};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::fs::File;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock, RwLockReadGuard, TryLockError, atomic::Ordering::SeqCst};
use std::time::{Duration, Instant};

mod disk;
mod journal;
#[cfg(test)]
pub(crate) mod tests;

use disk::{Locations, Stamp};
pub(crate) use disk::{chain as pin_directories, directory_handle as pin_directory};
use journal::{Group, Phase};

const BAD: &str = "Rivedi la destinazione e conferma di nuovo lo spostamento.";
const BUSY: &str =
    "Attendi la fine dei lavori e dei trasferimenti. Scarica il modello dalla memoria in Sistema.";
const STOP: &str = "Spostamento interrotto. La posizione attiva non è cambiata.";
const LOCATION: &str = "Verifica la posizione del modello in Archiviazione.";
const CHOOSE: &str = "Scegli una cartella su disco locale, fuori dai dati e dai programmi di EDEN e senza collegamenti.";
const VERIFY: &str =
    "Un GGUF è assente, modificato o non verificabile. Controlla le copie in Archiviazione.";
const WRITE: &str =
    "Copia non completata. Verifica spazio, disco e permessi. I file precedenti sono conservati.";
const RETURN_FIRST: &str =
    "Prima di rimuovere questo modello torna alla posizione originale in Archiviazione.";
const NONE: &str = "Nessun GGUF installato da spostare.";
const PENDING: &str = "Gestisci prima lo spostamento esistente in Archiviazione.";
const REVIEW_TIME: Duration = Duration::from_secs(600);

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Action {
    Move,
    Return,
}

struct Ticket {
    id: String,
    issued: Instant,
    action: Action,
    project: String,
    record: Group,
    epoch: u64,
    fits: bool,
}

#[derive(Serialize)]
struct Progress {
    id: String,
    action: Action,
    phase: &'static str,
    done: u64,
    total: u64,
    #[serde(skip)]
    cancelled: bool,
}

#[derive(Default)]
struct Control {
    epoch: u64,
    ticket: Option<Ticket>,
    running: Option<Progress>,
}

#[derive(Default)]
pub(crate) struct Workspace {
    gate: RwLock<()>,
    state: Mutex<Control>,
}

impl Workspace {
    pub(crate) fn try_worker(&self) -> Result<Option<RwLockReadGuard<'_, ()>>> {
        match self.gate.try_read() {
            Ok(guard) => Ok(Some(guard)),
            Err(TryLockError::WouldBlock) => Ok(None),
            Err(TryLockError::Poisoned(_)) => bail!(BUSY),
        }
    }

    pub(crate) fn admit(&self) -> Result<RwLockReadGuard<'_, ()>> {
        self.try_worker()?.context(BUSY)
    }

    pub(crate) fn revoke(&self) {
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        state.epoch = state.epoch.wrapping_add(1);
        state.ticket = None;
        if let Some(run) = &mut state.running
            && run.phase != "commit"
        {
            run.cancelled = true;
        }
    }

    fn cancel(&self, id: &str) -> Result<bool> {
        let mut state = self.state.lock().map_err(|_| anyhow::anyhow!(BUSY))?;
        if let Some(run) = &mut state.running
            && run.id == id
            && run.phase != "commit"
        {
            run.cancelled = true;
            return Ok(true);
        }
        Ok(false)
    }

    fn discard(&self, project: &str, ticket: &str) -> Result<bool> {
        let mut state = self.state.lock().map_err(|_| anyhow::anyhow!(BUSY))?;
        if state
            .ticket
            .as_ref()
            .is_some_and(|t| t.project == project && t.id == ticket)
        {
            state.ticket = None;
            return Ok(true);
        }
        Ok(false)
    }

    fn begin_review(&self) -> Result<u64> {
        let mut state = self.state.lock().map_err(|_| anyhow::anyhow!(BUSY))?;
        ensure!(state.running.is_none(), BUSY);
        state.epoch = state.epoch.wrapping_add(1);
        state.ticket = None;
        Ok(state.epoch)
    }

    fn remember(&self, ticket: Ticket) -> Result<()> {
        let mut state = self.state.lock().map_err(|_| anyhow::anyhow!(BUSY))?;
        ensure!(state.epoch == ticket.epoch && state.running.is_none(), BAD);
        state.ticket = Some(ticket);
        Ok(())
    }

    // Consume a matching ticket and register cancellation under one lock.
    // Never hold state while asking the service for its database connection.
    fn start(&self, action: Action, project: &str, ticket: &str) -> Result<Ticket> {
        let mut state = self.state.lock().map_err(|_| anyhow::anyhow!(BUSY))?;
        ensure!(state.running.is_none(), BUSY);
        ensure!(state.ticket.as_ref().is_some_and(|t| t.id == ticket), BAD);
        let grant = state.ticket.take().context(BAD)?;
        ensure!(
            grant.action == action
                && grant.project == project
                && grant.epoch == state.epoch
                && grant.issued.elapsed() < REVIEW_TIME,
            BAD
        );
        ensure!(grant.fits, WRITE);
        let moving = action == Action::Move;
        state.running = Some(Progress {
            id: grant.record.id.clone(),
            action,
            phase: if moving { "copy" } else { "verify" },
            done: 0,
            total: grant.record.bytes() * if moving { 2 } else { 1 },
            cancelled: false,
        });
        Ok(grant)
    }

    fn step(&self, phase: &'static str, done: u64) -> Result<()> {
        let mut state = self.state.lock().map_err(|_| anyhow::anyhow!(BUSY))?;
        let progress = state.running.as_mut().context(STOP)?;
        ensure!(!progress.cancelled && progress.phase != "commit", STOP);
        ensure!(done >= progress.done && done <= progress.total, VERIFY);
        if phase == "commit" {
            ensure!(done == progress.total, VERIFY);
        }
        progress.done = done;
        progress.phase = phase;
        Ok(())
    }
}

struct Finish<'a>(&'a Service);
impl Drop for Finish<'_> {
    fn drop(&mut self) {
        // Declared outside the maintenance scope so a waking worker can
        // take a shared admission guard immediately.
        self.0
            .relocate
            .state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .running = None;
        self.0.wake();
    }
}

pub(crate) struct Target {
    path: PathBuf,
    // Keep both locations pinned while the caller reads the GGUF. Only a
    // new import may have no existing file, and only in the home folder.
    _pins: Vec<File>,
    file: Option<File>,
}
impl Target {
    pub(crate) fn path(&self) -> &Path {
        &self.path
    }

    pub(crate) fn existing(&self) -> bool {
        self.file.is_some()
    }

    pub(crate) fn reader(&self, len: u64) -> Result<&File> {
        let file = self.file.as_ref().context(VERIFY)?;
        ensure!(file.metadata().context(VERIFY)?.len() == len, VERIFY);
        Ok(file)
    }
}

// Check the local journal before schema setup. A pre-existing v2 store must
// already have a valid active mapping. Never create an empty stand-in for it.
pub(crate) fn check_store(db: &Connection) -> Result<i64> {
    let version: i64 = db.pragma_query_value(None, "user_version", |r| r.get(0))?;
    ensure!(
        (0..=2).contains(&version),
        "Archivio più recente. Usa una versione aggiornata di EDEN Carbon"
    );
    if db.has_row(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='model_relocation'",
        [],
    )? {
        if let Some(record) = journal::load(db)?
            && record.state == Phase::Active
        {
            journal::registered(db, &record)?;
        }
    } else {
        ensure!(version < 2, LOCATION);
    }
    Ok(version)
}

pub(crate) fn check_removal(path: &Path) -> Result<()> {
    disk::removable(path)
}

pub(crate) fn allow_removal(db: &Connection, mid: &str) -> Result<()> {
    ensure!(
        journal::load(db)?.is_none_or(|record| record.active_file(mid).is_none()),
        RETURN_FIRST
    );
    Ok(())
}

fn arguments(method: &str, a: &Value) -> Result<()> {
    let extra: &[&str] = match method {
        "storage.moveStatus" | "storage.movePreview" => &[],
        "storage.moveCancel" | "storage.moveReturnPreview" => &["id"],
        "storage.moveDiscard" => &["ticket"],
        "storage.moveStart" | "storage.moveReturn" => &["ticket", "consent"],
        "storage.moveDismiss" => &["id", "consent"],
        _ => bail!(BAD),
    };
    ensure!(
        a.as_object()
            .context(BAD)?
            .keys()
            .all(|k| { matches!(k.as_str(), "project" | "chat") || extra.contains(&k.as_str()) })
            && (!extra.contains(&"consent") || a["consent"] == true),
        BAD
    );
    Ok(())
}

impl Service {
    pub(crate) fn registered_model(&self, mid: &str) -> Result<Target> {
        let record = journal::load(&*self.conn()?)?;
        self.resolve_location(record, mid, false)
    }

    pub(crate) fn import_location(&self, mid: &str) -> Result<Target> {
        let record = journal::load(&*self.conn()?)?;
        self.resolve_location(record, mid, true)
    }

    pub(crate) fn registered_model_in(&self, db: &Connection, mid: &str) -> Result<Target> {
        self.resolve_location(journal::load(db)?, mid, false)
    }

    fn resolve_location(&self, record: Option<Group>, mid: &str, import: bool) -> Result<Target> {
        crate::models::digest_id(mid)?;
        if let Some(group) = record
            && let Some(file) = group.active_file(mid)
        {
            return disk::resolve(&self.root.join("Modelli"), &group, file).context(LOCATION);
        }
        disk::primary(self.model_file(mid)?, import)
    }

    fn move_allowed(&self) -> Result<()> {
        ensure!(
            !self.closing.load(SeqCst) && !self.emergency.load(SeqCst) && !self.paused.load(SeqCst),
            STOP
        );
        Ok(())
    }

    fn move_idle(&self) -> Result<()> {
        self.move_allowed()?;
        ensure!(self.active.lock().unwrap().is_none(), BUSY);
        ensure!(self.transfers.lock().unwrap().is_empty(), BUSY);
        ensure!(self.runtime.status().is_null(), BUSY);
        Ok(())
    }

    fn move_status(&self) -> Result<Value> {
        let db = self.conn()?;
        let record = journal::load(&db)?;
        let state = self
            .relocate
            .state
            .lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        Ok(json!({
            "record": record.as_ref().map(Group::summary),
            "running": state.running
        }))
    }

    // Return never opens the secondary volume. It can therefore repair a
    // missing drive as long as all prior originals are still intact.
    fn move_review(&self, project: &str, returning: Option<&str>) -> Result<Value> {
        let epoch = self.relocate.begin_review()?;
        self.move_idle()?;
        let locations = Locations::new(self)?;
        let (action, record) = if let Some(op) = returning {
            let group = {
                let db = self.conn()?;
                journal::current(&db, project)?;
                journal::load(&db)?
                    .filter(|g| g.state == Phase::Active && g.id == op)
                    .context(BAD)?
            };
            disk::review_originals(&locations.home, &group)?;
            (Action::Return, group)
        } else {
            let (owner, members) = {
                let db = self.conn()?;
                journal::current(&db, project)?;
                ensure!(journal::load(&db)?.is_none(), PENDING);
                (journal::owner(&db)?, journal::catalog(&db)?)
            };
            let Some(parent) = self.file_dialog().pick_folder() else {
                return Ok(Value::Null);
            };
            (
                Action::Move,
                disk::prepare(&locations, &parent, owner, members)?,
            )
        };
        let destination = record.destination(action, &locations.home);
        let (required, free, fits) = disk::space(&record, action, &locations.home)?;
        self.move_idle()?;
        let db = self.conn()?;
        journal::check(&db, &record, action, project, false)?;
        let token = new_id();
        let reply = json!({
            "id":record.id, "action":action, "folder":destination,
            "ids":record.ids(), "count":record.members.len(), "bytes":record.bytes(),
            "ticket":token, "expiresIn":REVIEW_TIME.as_secs(), "required":required, "free":free, "fits":fits,
        });
        self.relocate.remember(Ticket {
            id: token,
            issued: Instant::now(),
            action,
            project: project.to_owned(),
            record,
            epoch,
            fits,
        })?;
        Ok(reply)
    }

    fn move_confirmed(&self, grant: Ticket) -> Result<Value> {
        let _finish = Finish(self);
        let _maintenance = self
            .relocate
            .gate
            .try_write()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        let _backup = self
            .backup
            .busy
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        let _runtime = self
            .runtime
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        self.move_idle()?;
        let paths = Locations::new(self)?;
        let Ticket {
            action,
            project,
            record,
            ..
        } = grant;
        let moving = action == Action::Move;
        let tick = |phase: &'static str, done: u64| -> Result<()> {
            self.move_allowed()?;
            self.relocate.step(phase, done)
        };
        let phase = if moving { "copy" } else { "verify" };
        tick(phase, 0)?;
        let held = disk::prepare_io(&paths, &record, action, || tick(phase, 0))?;
        ensure!(disk::space(&record, action, &paths.home)?.2, WRITE);
        {
            let mut db = self.conn()?;
            tick(phase, 0)?;
            journal::begin(&mut db, &record, action, &project)?;
        }
        // No DB mutex is held during copy or SHA-256 verification.
        let (next, _held_files) = disk::transfer(&record, action, held, tick)?;
        let result = json!({
            "id":record.id, "action":action, "folder":record.destination(action, &paths.home),
            "count":record.members.len(), "bytes":record.bytes()
        });
        // The GGUF gate and the backup/runtime leases still cover the
        // group. Unrelated packages started meanwhile are not a conflict.
        self.move_allowed()?;
        let mut db = self.conn()?;
        journal::publish(&mut db, &record, &next, action, &project, || {
            tick("commit", record.bytes() * if moving { 2 } else { 1 })
        })?;
        Ok(result)
    }

    pub(crate) fn move_models(&self, method: &str, a: &Value) -> Result<Value> {
        arguments(method, a)?;
        match method {
            "storage.moveStatus" => return self.move_status(),
            "storage.moveCancel" => return Ok(json!(self.relocate.cancel(id(a, "id")?)?)),
            "storage.moveDiscard" => {
                return Ok(json!(
                    self.relocate.discard(id(a, "project")?, id(a, "ticket")?)?
                ));
            }
            _ => {}
        }
        let project = id(a, "project")?;
        let _scan = self
            .storage
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!(BUSY))?;
        match method {
            "storage.movePreview" => self.move_review(project, None),
            "storage.moveReturnPreview" => self.move_review(project, Some(id(a, "id")?)),
            "storage.moveStart" | "storage.moveReturn" => {
                let action = if method == "storage.moveStart" {
                    Action::Move
                } else {
                    Action::Return
                };
                let grant = self.relocate.start(action, project, id(a, "ticket")?)?;
                self.move_confirmed(grant)
            }
            "storage.moveDismiss" => {
                self.relocate.begin_review()?;
                journal::dismiss(&mut *self.conn()?, project, id(a, "id")?)?;
                Ok(json!(true))
            }
            _ => bail!(BAD),
        }
    }
}
