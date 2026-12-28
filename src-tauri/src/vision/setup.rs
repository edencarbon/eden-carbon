//! Explicit, profile-bound acquisition of the three data files used for
//! local vision. A preview is offline. The separate OmniVision installer and
//! the one-image analysis protocol do not accept these review tickets.
use super::*;
use crate::{generation::comfypack::Intent, util::space_ok};
use std::sync::{Arc, Mutex};

mod files;
#[cfg(test)]
mod tests;

use files::{Snapshot, State};

const STALE: &str = "Elenco cambiato. Aggiorna i file locali e riprova.";
const OFFLINE: &str = "Solo locale attivo";
const PARTIAL: &str = "Alcuni file non sono entrati in coda. Controlla Download prima di riprovare";

#[derive(PartialEq, Eq, Clone)]
struct Owner {
    project: String,
    chat: String,
    profile: String,
    offline: bool,
}

impl Owner {
    fn read(s: &Service, p: &str, ch: &str) -> Result<Self> {
        ensure!(!s.vision_blocked(), STALE);
        let db = s.conn()?;
        scope(&db, p, ch, None).context(STALE)?;
        let profile = setting(&db, "profile");
        let id = string(&profile, "id");
        ensure!(hex(id, 32), STALE);
        Ok(Self {
            project: p.into(),
            chat: ch.into(),
            profile: id.into(),
            offline: s.offline.load(SeqCst) || profile["offline"] == true,
        })
    }
}

// One outstanding review per profile. No lock is held during any DB or
// filesystem access. Starting a new check invalidates even a slow prior one.
#[derive(Default)]
pub(super) struct Reviews(Mutex<Pending>);

#[derive(Default)]
struct Pending {
    epoch: u64,
    tickets: Vec<Plan>,
}

impl Reviews {
    pub(super) fn revoke(&self) -> u64 {
        let mut slot = self.0.lock().unwrap_or_else(|e| e.into_inner());
        slot.epoch = slot.epoch.wrapping_add(1);
        slot.tickets.clear();
        slot.epoch
    }

    fn publish(&self, epoch: u64, tickets: Vec<Plan>) -> Result<()> {
        let mut slot = self.0.lock().map_err(|_| anyhow::anyhow!(STALE))?;
        ensure!(slot.epoch == epoch, STALE);
        slot.tickets = tickets;
        Ok(())
    }

    fn claim(&self, token: &str) -> Result<Plan> {
        ensure!(hex(token, 32), STALE);
        let mut slot = self.0.lock().map_err(|_| anyhow::anyhow!(STALE))?;
        let i = slot
            .tickets
            .iter()
            .position(|g| g.ticket == token)
            .context(STALE)?;
        let plan = slot.tickets.swap_remove(i);
        slot.tickets.clear();
        Ok(plan)
    }

    fn current(&self, epoch: u64) -> bool {
        self.0.lock().is_ok_and(|s| s.epoch == epoch)
    }
}

struct Part {
    pin: Value,
    snapshot: Snapshot,
}

struct Plan {
    engine: Engine,
    owner: Owner,
    epoch: u64,
    deadline: Instant,
    ends_ms: i64,
    ticket: String,
    parts: Vec<Part>,
}

impl Plan {
    fn inspect(
        s: &Service,
        owner: Owner,
        epoch: u64,
        engine: Engine,
        expiry: (Instant, i64),
    ) -> Result<Self> {
        let items = match engine {
            Engine::Qwen => crate::qwenvision::setup_files()?.to_vec(),
            Engine::Omni => vec![omni::setup_file()?],
        };
        let mut parts = Vec::new();
        for pin in items {
            ensure!(
                !crate::generation::comfypack::reserved(string(&pin, "id")),
                STALE
            );
            let snapshot = files::inspect(s, &pin, false)?;
            parts.push(Part { pin, snapshot });
        }
        Ok(Self {
            engine,
            owner,
            epoch,
            parts,
            deadline: expiry.0,
            ends_ms: expiry.1,
            ticket: new_id(),
        })
    }

    fn missing(&self) -> impl Iterator<Item = &Part> {
        self.parts
            .iter()
            .filter(|part| part.snapshot.state == State::Missing)
    }

    fn bytes(&self) -> u64 {
        self.missing()
            .map(|p| p.pin["bytes"].as_u64().unwrap_or_default())
            .sum()
    }

    fn allowed(&self) -> bool {
        let states = self
            .parts
            .iter()
            .map(|p| p.snapshot.state)
            .collect::<Vec<_>>();
        use State::{Missing, Present, Restore};
        match self.engine {
            // A previous projector receipt can only be restored after the
            // GGUF is registered again. This grant covers the GGUF alone.
            Engine::Qwen => matches!(
                states.as_slice(),
                [Missing, Missing | Present | Restore] | [Present, Missing]
            ),
            Engine::Omni => states == [Missing],
        }
    }

    fn view(&self) -> Value {
        let head = &self.parts[0].pin;
        let repo = string(head, "repo");
        let revision = string(head, "revision");
        let base = format!("https://huggingface.co/{repo}");
        let license_page = match self.engine {
            Engine::Qwen => "https://www.apache.org/licenses/LICENSE-2.0".to_owned(),
            Engine::Omni => format!("{base}/blob/{revision}/icon_detect/LICENSE"),
        };
        let files = self
            .parts
            .iter()
            .map(|part| {
                let item = &part.pin;
                json!({
                    "id":item["id"], "file":item["file"], "bytes":item["bytes"],
                    "container":item["container"], "external":item["external"],
                    "state":part.snapshot.state.label(),
                    "page":format!("{base}/blob/{revision}/{}", string(item, "file"))
                })
            })
            .collect::<Vec<_>>();
        let mut data = json!({
            "engine":self.engine.name(), "repo":repo, "revision":revision,
            "license":head["license"], "licensePage":license_page,
            "page":format!("{base}/tree/{revision}"), "files":files
        });
        if self.allowed() {
            data["ticket"] = json!(self.ticket);
        }
        data
    }

    // Equality with the canonical request rejects omitted or additional
    // fields, duplicate/reordered IDs, another origin and a changed total.
    fn request(&self) -> Value {
        let files = self
            .missing()
            .map(|p| string(&p.pin, "id"))
            .collect::<Vec<_>>();
        json!({
            "project":self.owner.project, "chat":self.owner.chat, "profile":self.owner.profile,
            "engine":self.engine.name(), "revision":self.parts[0].pin["revision"],
            "files":files, "bytes":self.bytes(), "ticket":self.ticket,
            "accepted":true, "consent":true
        })
    }

    fn current(&self, s: &Service) -> Result<()> {
        let owner = Owner::read(s, &self.owner.project, &self.owner.chat)?;
        ensure!(!self.owner.offline && !owner.offline, OFFLINE);
        ensure!(
            self.owner == owner
                && s.vision.setup.current(self.epoch)
                && Instant::now() < self.deadline
                && now() < self.ends_ms,
            STALE
        );
        Ok(())
    }

    fn recheck(&self, s: &Service, submitted: &[&str], reserved: Option<&str>) -> Result<()> {
        self.current(s)?;
        for part in &self.parts {
            let mid = string(&part.pin, "id");
            if submitted.contains(&mid) {
                ensure!(files::submitted(s, &part.pin)?, STALE);
                continue;
            }
            ensure!(
                files::inspect(s, &part.pin, Some(mid) == reserved)? == part.snapshot,
                STALE
            );
        }
        self.current(s)
    }
}

impl Service {
    pub(super) fn vision_setup_info(&self, project: &str, chat: &str) -> Result<Value> {
        let expiry = (
            Instant::now() + LIFETIME,
            now() + LIFETIME.as_millis() as i64,
        );
        let owner = Owner::read(self, project, chat)?;
        let epoch = self.vision.setup.revoke();
        let _admission = self.relocate.admit()?;
        let mut groups = Vec::new();
        let mut tickets = Vec::new();
        for engine in [Engine::Qwen, Engine::Omni] {
            let plan = Plan::inspect(self, owner.clone(), epoch, engine, expiry)?;
            groups.push(plan.view());
            if plan.allowed() {
                tickets.push(plan);
            }
        }
        ensure!(Owner::read(self, project, chat)? == owner, STALE);
        ensure!(Instant::now() < expiry.0 && now() < expiry.1, STALE);
        self.vision.setup.publish(epoch, tickets)?;
        Ok(json!({"profile":owner.profile, "groups":groups}))
    }

    pub(super) fn queue_vision_setup(self: &Arc<Self>, a: &Value) -> Result<Value> {
        // Consume before validating any other field. A changed selection or
        // a rejected click always needs a new, explicit local review.
        let plan = self.vision.setup.claim(string(a, "ticket"))?;
        ensure!(plan.allowed() && a == &plan.request(), STALE);
        let _admission = self.relocate.admit()?;
        plan.recheck(self, &[], None)?;
        space_ok(&self.root, plan.bytes())?;
        // Check the whole selection before admission. Downloads still
        // performs its own capacity check for each request under its lock.
        ensure!(
            self.transfers
                .lock()
                .map_err(|_| anyhow::anyhow!(STALE))?
                .len()
                + plan.missing().count()
                <= 64,
            "Coda piena. Attendi il termine di un download"
        );
        // Keep a registered base GGUF pinned for a projector-only request.
        let _base = if plan.engine == Engine::Qwen && plan.parts[0].snapshot.state == State::Present
        {
            Some(crate::qwenvision::registered_text(self).context(STALE)?)
        } else {
            None
        };
        let mut submitted = Vec::new();
        for part in plan.missing() {
            let mid = string(&part.pin, "id");
            let queued = plan.recheck(self, &submitted, None).and_then(|_| {
                self.enqueue_file(part.pin.clone(), Intent::Fresh, || {
                    plan.recheck(self, &submitted, Some(mid))
                })
            });
            if submitted.is_empty() {
                queued?;
            } else {
                queued.context(PARTIAL)?;
            }
            submitted.push(mid);
        }
        Ok(json!({"queued":submitted.len()}))
    }
}
