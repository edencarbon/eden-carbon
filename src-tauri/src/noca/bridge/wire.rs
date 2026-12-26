//! Synchronous one-shot exchanges over the managed WSL process pipes.
//! Each child can acknowledge the route, but cannot supply a Windows body.
use super::{BRIDGE, Instance, Outcome, Service, Target, new_id, planning};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader, Read, Write},
    process::{Child, Stdio},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering::SeqCst},
        mpsc::{Receiver, RecvTimeoutError, SyncSender, sync_channel},
    },
    thread,
    time::{Duration, Instant},
};

const SCRIPT: &str = include_str!("../../../scripts/noca_bridge.py");
const TICK: Duration = Duration::from_millis(80);

pub(super) struct Wire {
    child: Child,
    tx: SyncSender<Vec<u8>>,
    rx: Receiver<Vec<u8>>,
    pub alive: Arc<AtomicBool>,
    closed: bool,
}

impl Wire {
    pub fn start(inst: &Instance, target: &Target, allowed: &impl Fn() -> bool) -> Result<Self> {
        ensure!(allowed() && inst.registered()?, BRIDGE);
        let mut command = inst.command()?;
        let child = command
            .args([
                "--distribution",
                &inst.name(),
                "--user",
                "eden",
                "--cd",
                "/",
                "--exec",
                "/usr/bin/env",
                "-i",
                "PATH=/usr/bin:/bin",
                "/usr/bin/python3",
                "-I",
                "-S",
                "-B",
                "-u",
                "-c",
                &SCRIPT.replace('\r', ""),
                &inst.id,
                &target.model,
            ])
            .stdin(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .context(BRIDGE)?;
        let (tx, input) = sync_channel::<Vec<u8>>(1);
        let (output, rx) = sync_channel(2);
        let mut wire = Self {
            child,
            tx,
            rx,
            alive: Arc::new(AtomicBool::new(true)),
            closed: false,
        };
        let mut stdin = wire.child.stdin.take().context(BRIDGE)?;
        let stdout = wire.child.stdout.take().context(BRIDGE)?;
        let living = wire.alive.clone();
        let _reader = thread::Builder::new()
            .spawn(move || {
                let mut reader = BufReader::with_capacity(128, stdout);
                loop {
                    let mut line = Vec::new();
                    if reader
                        .by_ref()
                        .take(80)
                        .read_until(b'\n', &mut line)
                        .is_err()
                        || !line.ends_with(b"\n")
                        || output.try_send(line).is_err()
                    {
                        break;
                    }
                }
                living.store(false, SeqCst);
            })
            .context(BRIDGE)?;
        let living = wire.alive.clone();
        let _writer = thread::Builder::new()
            .spawn(move || {
                while let Ok(packet) = input.recv() {
                    if stdin
                        .write_all(&packet)
                        .and_then(|_| stdin.flush())
                        .is_err()
                    {
                        break;
                    }
                }
                living.store(false, SeqCst);
            })
            .context(BRIDGE)?;
        let nonce = new_id();
        let deadline = Instant::now() + Duration::from_secs(40);
        ensure!(
            allowed() && wire.send(json!({"op":"start","nonce":nonce})),
            BRIDGE
        );
        ensure!(wire.wait(&nonce, deadline, allowed) == Ok("ready"), BRIDGE);
        Ok(wire)
    }

    fn send(&self, packet: Value) -> bool {
        let Ok(mut data) = serde_json::to_vec(&packet) else {
            return false;
        };
        data.push(b'\n');
        data.len() <= 8192 && self.tx.try_send(data).is_ok()
    }

    fn wait(
        &self,
        nonce: &str,
        until: Instant,
        allowed: &impl Fn() -> bool,
    ) -> std::result::Result<&'static str, Outcome> {
        loop {
            if !allowed() {
                return Err(Outcome::Cancelled);
            }
            let Some(left) = until.checked_duration_since(Instant::now()) else {
                return Err(Outcome::Timeout);
            };
            match self.rx.recv_timeout(left.min(TICK)) {
                Err(RecvTimeoutError::Timeout) => continue,
                Err(RecvTimeoutError::Disconnected) => return Err(Outcome::Unavailable),
                Ok(line) => {
                    for word in [
                        "ready",
                        "routed",
                        "delivered",
                        "rejected",
                        "verified",
                        "unverified",
                    ] {
                        if line == format!("{word} {nonce}\n").as_bytes() {
                            return Ok(word);
                        }
                    }
                    return Err(Outcome::Invalid);
                }
            }
        }
    }

    pub fn fixed(&mut self, allowed: &impl Fn() -> bool) -> Result<bool> {
        let nonce = new_id();
        ensure!(
            allowed() && self.send(json!({"op":"fixed","nonce":nonce})),
            BRIDGE
        );
        match self.wait(&nonce, Instant::now() + Duration::from_secs(50), allowed) {
            Ok("verified") => Ok(true),
            Ok("unverified") => Ok(false),
            _ => {
                self.close();
                anyhow::bail!(BRIDGE)
            }
        }
    }

    pub fn attempt(
        &mut self,
        s: &Service,
        target: &Target,
        slot: usize,
        until: Instant,
        allowed: &impl Fn() -> bool,
    ) -> Outcome {
        let Ok(sample) = target.sample(slot) else {
            return Outcome::Invalid;
        };
        if !allowed() {
            return Outcome::Cancelled;
        }
        if !self.send(json!({
            "op":"sample", "slot":sample.slot, "nonce":sample.nonce, "body":sample.body
        })) {
            self.close();
            return Outcome::Unavailable;
        }
        // Only a valid provider request rewritten by the router admits
        // exactly one Windows POST, from the original native Sample.
        match self.wait(&sample.nonce, until, allowed) {
            Ok("routed") => {}
            other => {
                self.close();
                return other.err().unwrap_or(Outcome::Invalid);
            }
        }
        let result = target.call(s, &sample, until, allowed);
        let (packet, expected, outcome) = match result {
            Ok(data) => match serde_json::from_slice::<Value>(&data) {
                Ok(reply) => (
                    json!({"nonce":sample.nonce,"reply":reply}),
                    "delivered",
                    Outcome::Pass,
                ),
                Err(_) => {
                    self.close();
                    return Outcome::Invalid;
                }
            },
            Err(outcome) => (
                json!({"nonce":sample.nonce,"reject":true}),
                "rejected",
                outcome,
            ),
        };
        if !self.send(packet) {
            self.close();
            return Outcome::Unavailable;
        }
        match self.wait(&sample.nonce, until, allowed) {
            Ok(word) if word == expected => outcome,
            other => {
                self.close();
                other.err().unwrap_or(Outcome::Invalid)
            }
        }
    }

    // This is a separate packet type. Linux can approve delivery of the
    // exact reviewed request but cannot supply a Windows prompt or target.
    pub(super) fn plan(
        &mut self,
        s: &Service,
        target: &Target,
        request: &planning::Request,
        until: Instant,
        allowed: &impl Fn() -> bool,
    ) -> std::result::Result<planning::Reply, Outcome> {
        if !allowed() {
            return Err(Outcome::Cancelled);
        }
        let nonce = request.nonce();
        if !self.send(json!({"op":"plan", "nonce":nonce, "body":request.body()})) {
            self.close();
            return Err(Outcome::Unavailable);
        }
        match self.wait(nonce, until, allowed) {
            Ok("routed") => {}
            other => {
                self.close();
                return Err(other.err().unwrap_or(Outcome::Invalid));
            }
        }
        let result = target.plan(s, request, until, allowed);
        // No raw response, credentials, tool metadata or reasoning blocks.
        let (packet, expected) = match &result {
            Ok(answer) => (
                json!({"nonce":nonce, "reply":answer.projection(&target.model)}),
                "delivered",
            ),
            Err(_) => (json!({"nonce":nonce,"reject":true}), "rejected"),
        };
        let admitted = allowed();
        if !admitted || !self.send(packet) {
            self.close();
            return Err(if admitted {
                Outcome::Unavailable
            } else {
                Outcome::Cancelled
            });
        }
        match self.wait(nonce, until, allowed) {
            Ok(word) if word == expected => result,
            other => {
                self.close();
                Err(other.err().unwrap_or(Outcome::Invalid))
            }
        }
    }

    pub fn close(&mut self) {
        if self.closed {
            return;
        }
        self.closed = true;
        self.alive.store(false, SeqCst);
        let _ = self.send(json!({"op":"stop"}));
        let end = Instant::now() + Duration::from_secs(4);
        while Instant::now() < end {
            if matches!(self.child.try_wait(), Ok(Some(_))) {
                return;
            }
            thread::sleep(TICK);
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Drop for Wire {
    fn drop(&mut self) {
        self.close();
    }
}
