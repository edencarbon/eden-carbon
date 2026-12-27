//! Manual, ephemeral Linux desktops attached to an already open EDEN
//! distribution. These are isolated containers, not NVIDIA targets. Nothing in
//! this module enumerates a Windows desktop or controls a host input device.
mod protocol;
mod wire;

use super::{Instance, Service, safe_id};
use crate::util::{ensure_chat, ensure_project, new_id, setting, string};
use anyhow::{Context, Result, bail, ensure};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    sync::{
        Mutex,
        atomic::{AtomicUsize, Ordering::SeqCst},
    },
    time::{Duration, Instant},
};
use wire::Wire;

const INVALID: &str = "Richiesta desktop Linux non valida.";
const LOST: &str = "Sessione dei desktop Linux non disponibile.";
const BUSY: &str = "Operazione in corso";
const MEMORY: &str = "Memoria disponibile insufficiente per avviare un altro desktop Linux.";
const BUILD: &str = "Impossibile preparare i desktop Linux. Controlla la rete e lo spazio libero.";

#[derive(Default)]
pub(super) struct Desk {
    epoch: AtomicUsize,
    access: AtomicUsize,
    channel: Mutex<Option<Session>>,
    grants: Mutex<Vec<Grant>>,
    status: Mutex<Roster>,
}
struct Session {
    epoch: usize,
    project: String,
    identity: String,
    pipe: Wire,
}
struct Grant {
    ticket: String,
    project: String,
    chat: String,
    slot: u8,
    seen: Instant,
    last_large: Option<Instant>,
    control: Option<String>,
}
#[derive(Clone, Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct Roster {
    installed: bool,
    running: Vec<u8>,
}
impl Roster {
    fn parse(value: Value) -> Result<Self> {
        let roster: Self = serde_json::from_value(value).context(LOST)?;
        ensure!(
            roster.running.len() <= 8
                && roster.running.iter().all(|n| (1..=8).contains(n))
                && roster.running.windows(2).all(|p| p[0] < p[1])
                && (roster.installed || roster.running.is_empty()),
            LOST
        );
        Ok(roster)
    }
    fn view(&self, available: bool, busy: bool) -> Value {
        json!({"available":available,"busy":busy,"running":self.running,"installed":self.installed})
    }
}
impl Desk {
    fn revoke_views(&self) {
        let mut grants = self.grants.lock().unwrap();
        self.access.fetch_add(1, SeqCst);
        grants.clear();
    }
    fn invalidate(&self) {
        self.grants.lock().unwrap().clear();
        *self.status.lock().unwrap() = Roster::default();
    }
    pub(super) fn shutdown(&self) {
        self.epoch.fetch_add(1, SeqCst);
        self.invalidate();
        if let Ok(mut child) = self.channel.try_lock() {
            child.take();
        }
    }
    fn roster(&self, value: Value) -> Result<Value> {
        let roster = Roster::parse(value)?;
        self.grants
            .lock()
            .unwrap()
            .retain(|grant| roster.running.contains(&grant.slot));
        let result = roster.view(true, false);
        *self.status.lock().unwrap() = roster;
        Ok(result)
    }
    fn allow(&self, slot: u8, project: &str, chat: &str, access: usize) -> Result<Value> {
        let mut grants = self.grants.lock().unwrap();
        ensure!(self.access.load(SeqCst) == access, LOST);
        ensure!(self.status.lock().unwrap().running.contains(&slot), LOST);
        grants.retain(|g| {
            g.slot != slot
                && g.project == project
                && g.chat == chat
                && g.seen.elapsed() < Duration::from_secs(30)
        });
        for g in &mut *grants {
            g.control = None;
            g.last_large = None;
        }
        let ticket = new_id();
        grants.push(Grant {
            ticket: ticket.clone(),
            project: project.into(),
            chat: chat.into(),
            slot,
            seen: Instant::now(),
            last_large: None,
            control: None,
        });
        Ok(json!({"ticket":ticket,"width":1024,"height":640}))
    }
    fn arm(&self, a: &Value) -> Result<Value> {
        let mut grants = self.grants.lock().unwrap();
        ensure!(grants.len() == 1, LOST);
        let g = &mut grants[0];
        ensure!(
            a["ticket"] == g.ticket
                && a["project"] == g.project
                && a["chat"] == g.chat
                && g.control.is_none()
                && g.last_large
                    .is_some_and(|t| t.elapsed() < Duration::from_secs(4)),
            LOST
        );
        let control = new_id();
        g.control = Some(control.clone());
        Ok(json!({"control":control}))
    }
    fn disarm(&self, a: &Value) {
        for g in self.grants.lock().unwrap().iter_mut() {
            if a["ticket"] == g.ticket
                && a["project"] == g.project
                && a["chat"] == g.chat
                && g.control.as_deref() == a["control"].as_str()
            {
                g.control = None;
            }
        }
    }
    fn grant(&self, a: &Value, control: bool, delivered: Option<bool>) -> Result<u8> {
        let mut grants = self.grants.lock().unwrap();
        let alone = grants.len() == 1;
        let grant = grants
            .iter_mut()
            .find(|g| a["ticket"] == g.ticket && a["project"] == g.project && a["chat"] == g.chat)
            .context(LOST)?;
        ensure!(grant.seen.elapsed() < Duration::from_secs(30), LOST);
        if control {
            ensure!(
                alone
                    && grant
                        .control
                        .as_ref()
                        .is_some_and(|token| a["control"] == *token)
                    && grant
                        .last_large
                        .is_some_and(|t| t.elapsed() < Duration::from_secs(4)),
                LOST
            );
        }
        if let Some(small) = delivered {
            grant.seen = Instant::now();
            grant.last_large = (!small && alone).then(Instant::now);
            if grant.last_large.is_none() {
                grant.control = None;
            }
        }
        Ok(grant.slot)
    }
}

// The guest emits one baseline RGB JPEG. Reject unbounded dimensions,
// duplicate frame headers, metadata and unsupported codecs before WebView.
fn baseline(data: &[u8], small: bool) -> bool {
    if !data.starts_with(&[0xff, 0xd8]) || !data.ends_with(&[0xff, 0xd9]) {
        return false;
    }
    let mut rest = &data[2..];
    let mut found = false;
    for _ in 0..24 {
        if rest.len() < 4 || rest[0] != 0xff {
            return false;
        }
        let size = u16::from_be_bytes([rest[2], rest[3]]) as usize;
        if size < 2 || size + 2 > rest.len() {
            return false;
        }
        match rest[1] {
            0xe0 | 0xdb | 0xc4 => {}
            0xc0 if !found && size == 17 && rest[4] == 8 && rest[9] == 3 => {
                let h = u16::from_be_bytes([rest[5], rest[6]]);
                let w = u16::from_be_bytes([rest[7], rest[8]]);
                if (w, h) != if small { (320, 200) } else { (1024, 640) } {
                    return false;
                }
                found = true
            }
            0xda => return found && size == 12 && rest.len() > size + 4,
            _ => return false,
        }
        rest = &rest[size + 2..];
    }
    false
}
fn jpeg(reply: &Value, small: bool) -> Result<()> {
    let data = reply["jpeg"].as_str().context(LOST)?;
    ensure!(
        reply.as_object().is_some_and(|obj| obj.len() == 1)
            && (32..=750 * 1024).contains(&data.len()),
        LOST
    );
    let bytes = zeroize::Zeroizing::new(STANDARD.decode(data).context(LOST)?);
    ensure!(baseline(&bytes, small), LOST);
    Ok(())
}

impl Service {
    pub(crate) fn close_virtual_desktops(&self) {
        self.noca.screens.shutdown();
    }
    pub(crate) fn revoke_virtual_views(&self) {
        self.noca.screens.revoke_views()
    }
    pub(crate) fn has_running_virtual_desktops(&self) -> bool {
        !self.noca.screens.status.lock().unwrap().running.is_empty()
    }
    // Called with the project transaction open, before any change on disk.
    // A start already sent to Linux holds the channel through roster update.
    // A later start must still pass check_desk_scope against this same DB.
    // Never wait for the channel here, since its owner may need the DB.
    pub(crate) fn check_desktop_project_change(&self) -> Result<()> {
        let channel = self.noca.screens.channel.try_lock();
        self.protect_virtual_desktops()?;
        ensure!(channel.is_ok(), BUSY);
        Ok(())
    }
    fn can_hold_desks(&self, epoch: usize) -> bool {
        self.noca.screens.epoch.load(SeqCst) == epoch
            && self.noca.stops.load(SeqCst) == 0
            && !self.emergency.load(SeqCst)
            && !self.offline.load(SeqCst)
            && !self.closing.load(SeqCst)
    }
    fn can_use_desks(&self, epoch: usize, access: usize) -> bool {
        self.can_hold_desks(epoch)
            && self.noca.screens.access.load(SeqCst) == access
            && !self.paused.load(SeqCst)
    }
    fn check_desk_scope(&self, a: &Value, epoch: usize, access: usize) -> Result<()> {
        let project = string(a, "project");
        let chat = string(a, "chat");
        let start = Instant::now();
        loop {
            ensure!(self.can_use_desks(epoch, access), LOST);
            if let Ok(db) = self.db.try_lock() {
                ensure_project(&db, project).context(LOST)?;
                ensure_chat(&db, project, chat).context(LOST)?;
                ensure!(
                    setting(&db, "project") == project
                        && setting(&db, &format!("chat:{project}")) == chat
                        && setting(&db, "profile")["offline"] != true,
                    LOST
                );
                return Ok(());
            }
            ensure!(start.elapsed() < Duration::from_millis(250), BUSY);
            std::thread::sleep(Duration::from_millis(5));
        }
    }
    fn has_desks_session(&self, identity: &str) -> bool {
        let mut t = self.noca.tracked.lock().unwrap();
        t.refresh();
        t.lease.is_some() && t.session.active(identity)
    }
    fn check_desk_capacity(&self, prepare: bool) -> Result<()> {
        let mut sys = self.system.lock().unwrap();
        sys.refresh_memory();
        // Keep the larger of 2 GiB and 10% of host RAM free, plus the
        // per-operation cgroup cap. Check anew before each of eight starts.
        let margin = (sys.total_memory() / 10).max(2 * 1024u64.pow(3));
        let cap = if prepare { 640 } else { 384 };
        ensure!(sys.available_memory() >= margin + cap * 1024 * 1024, MEMORY);
        if prepare {
            ensure!(
                fs2::available_space(&self.root)? >= 3 * 1024u64.pow(3),
                BUILD
            )
        }
        Ok(())
    }
    pub(super) fn desk_action(&self, op: &str, a: &Value) -> Result<Value> {
        protocol::parse(op, a)?;
        let desk = &self.noca.screens;
        if op == "disarm" {
            desk.disarm(a);
            return Ok(Value::Null);
        }
        if op == "close" {
            // A stale viewer may only revoke its own opaque, single-slot ticket.
            desk.grants.lock().unwrap().retain(|g| {
                g.ticket != a["ticket"] || g.project != a["project"] || g.chat != a["chat"]
            });
            return Ok(Value::Null);
        }
        let epoch = desk.epoch.load(SeqCst);
        let access = desk.access.load(SeqCst);
        self.check_desk_scope(a, epoch, access)?;
        let prepare = op == "prepare";
        let _step = if prepare {
            Some(self.begin_installer("NOCA")?)
        } else {
            None
        };
        let started = Instant::now();
        let _operation = loop {
            if let Ok(guard) = self.noca.operation.try_lock() {
                break guard;
            }
            if op == "status" && started.elapsed() >= Duration::from_millis(1200) {
                self.check_desk_scope(a, epoch, access)?;
                return Ok(desk.status.lock().unwrap().view(true, true));
            }
            ensure!(
                op == "status"
                    || matches!(
                        op,
                        "frame" | "input" | "arm" | "open" | "start" | "stop" | "stopAll"
                    ) && started.elapsed() < Duration::from_millis(1200),
                BUSY
            );
            std::thread::sleep(Duration::from_millis(8));
        };
        self.check_desk_scope(a, epoch, access)?;
        let mut channel = desk.channel.lock().unwrap();
        let project = string(a, "project");
        let chat = string(a, "chat");
        let inst = Instance::locate(self, false)?;
        let Some(inst) = inst.filter(|i| self.has_desks_session(&i.id)) else {
            channel.take();
            desk.invalidate();
            ensure!(op == "status", LOST);
            return Ok(Roster::default().view(false, false));
        };
        // Once a message has been sent, drain its response even on Pause.
        // Abandoning a reply would desynchronise the pipe and destroy all
        // temporary desktops. A stop still interrupts it immediately.
        let keep =
            || self.can_hold_desks(epoch) && (!prepare || self.check_installer(true).is_ok());
        if channel.as_mut().is_some_and(|w| {
            w.epoch != epoch || w.project != project || w.identity != inst.id || !w.pipe.alive()
        }) {
            channel.take();
            desk.invalidate();
        }
        if channel.is_none() {
            // Never reopen a distribution in response to a stale frame/input.
            ensure!(matches!(op, "status" | "prepare" | "start"), LOST);
            ensure!(self.can_use_desks(epoch, access) && keep(), LOST);
            let pipe = Wire::spawn(&inst).context(LOST)?;
            let roster = pipe.init(keep)?;
            let initial = desk.roster(roster)?;
            self.check_desk_scope(a, epoch, access)?;
            *channel = Some(Session {
                epoch,
                project: project.into(),
                identity: inst.id.clone(),
                pipe,
            });
            if op == "status" {
                return Ok(initial);
            }
        }
        let slot = a["slot"].as_u64().unwrap_or_default() as u8;
        if op == "arm" {
            ensure!(self.can_use_desks(epoch, access), LOST);
            return desk.arm(a);
        }
        if op == "open" {
            ensure!(self.can_use_desks(epoch, access), LOST);
            return desk.allow(slot, project, chat, access);
        }
        if op == "start" || prepare {
            self.check_desk_capacity(prepare)?;
        }
        let (mut message, timeout) = match op {
            "prepare" => (json!({"op":op}), 1220),
            "status" | "stopAll" => (json!({"op":op}), if op == "stopAll" { 95 } else { 16 }),
            "start" | "stop" => {
                let roster = desk.status.lock().unwrap().clone();
                ensure!(
                    roster.installed && (roster.running.contains(&slot) == (op == "stop")),
                    LOST
                );
                (
                    json!({"op":op,"slot":slot}),
                    if op == "start" { 106 } else { 15 },
                )
            }
            "frame" => (
                json!({"op":op,"slot":desk.grant(a,false,None)?,"small":a["small"]}),
                19,
            ),
            "input" => (
                json!({"op":op,"slot":desk.grant(a,true,None)?,"event":a["event"]}),
                19,
            ),
            _ => bail!(INVALID),
        };
        let pipe = &channel.as_ref().context(LOST)?.pipe;
        self.check_desk_scope(a, epoch, access)?;
        let reply = pipe.exchange(&message, timeout, keep);
        if op == "input" {
            if let Some(Value::String(text)) =
                message.get_mut("event").and_then(|e| e.get_mut("text"))
            {
                zeroize::Zeroize::zeroize(text);
            }
        }
        if reply.is_err() || !keep() || !self.has_desks_session(&inst.id) {
            channel.take();
            desk.invalidate();
            bail!(LOST);
        }
        let reply = reply?;
        if !matches!(op, "input" | "frame") && reply["error"] != true {
            // Reflect an already issued start/stop in our private inventory
            // during a pause, but never return a result to the old caller.
            let result = desk.roster(reply)?;
            self.check_desk_scope(a, epoch, access)?;
            return Ok(result);
        }
        self.check_desk_scope(a, epoch, access)?;
        if reply["error"] == true {
            #[cfg(test)]
            if op == "start" {
                let phase = match reply["startup"].as_str() {
                    Some("display") => "display",
                    Some("manager") => "manager",
                    Some("background") => "background",
                    _ => "container or transport",
                };
                eprintln!("Guest startup failure at {phase}, slot {slot}");
            }
            if prepare {
                bail!(BUILD)
            }
            bail!(LOST)
        }
        match op {
            "input" => {
                ensure!(reply == json!({"ok":true}), LOST);
                Ok(Value::Null)
            }
            "frame" => {
                jpeg(&reply, a["small"] == true)?;
                desk.grant(a, false, Some(a["small"] == true))?;
                Ok(reply)
            }
            _ => bail!(INVALID),
        }
    }
}

#[cfg(test)]
mod tests;
