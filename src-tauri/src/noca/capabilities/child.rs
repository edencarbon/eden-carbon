//! Each Linux process can make at most one fixed POST. Only a short
//! status line containing our fresh correlation ID crosses back to EDEN.
use super::{Instance, Outcome, new_id, now};
use std::{
    io::{Read, Write},
    process::{Child, Stdio},
    sync::mpsc::sync_channel,
    thread,
    time::{Duration, Instant},
};

const SCRIPT: &str = include_str!("../../../scripts/noca_capabilities.py");

fn spawn(inst: &Instance, route: &[String], slot: usize) -> Option<Child> {
    let [port, planning, general] = route else {
        return None;
    };
    let (purpose, model) = match slot {
        0 => ("tool", planning),
        1 => ("tool", general),
        2 => ("vision", general),
        _ => return None,
    };
    if !inst.registered().ok()? {
        return None;
    }
    let mut cmd = inst.command().ok()?;
    // No shell, root user, API secret, home, proxy, project or chat. -I -S
    // excludes user packages and site initialization. -B disables bytecode.
    cmd.args([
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
        "-c",
        &SCRIPT.replace('\r', ""),
        &inst.id,
        purpose,
        port,
        model,
    ])
    .stdin(Stdio::piped())
    .stderr(Stdio::null())
    .spawn()
    .ok()
}

pub(super) fn decode(bytes: &[u8], nonce: &str) -> Outcome {
    let Some(value) = bytes.strip_prefix(nonce.as_bytes()) else {
        return Outcome::Unavailable;
    };
    match value {
        b" pass\n" => Outcome::Pass,
        b" mismatch\n" => Outcome::Mismatch,
        b" rejected\n" => Outcome::Rejected,
        b" invalid\n" => Outcome::Invalid,
        b" timeout\n" => Outcome::Timeout,
        _ => Outcome::Unavailable,
    }
}

fn probe(proc: &mut Child, until: Instant, running: &impl Fn() -> bool) -> Option<Outcome> {
    let nonce = new_id();
    // Bound the sole pipe reader even if a WSL error leaves a descriptor
    // open. Never collect arbitrary command output or standard error.
    let stdout = proc.stdout.take()?;
    let (tx, rx) = sync_channel(1);
    let _reader = thread::Builder::new()
        .spawn(move || {
            let mut bytes = Vec::new();
            if stdout.take(64).read_to_end(&mut bytes).is_ok() {
                let _ = tx.send(bytes);
            }
        })
        .ok()?;
    if !running() {
        return Some(Outcome::Cancelled);
    }
    let remaining = until.checked_duration_since(Instant::now())?.as_millis() as i64;
    let cutoff = now() + remaining;
    // Keep stdin open so the Linux side can see cancellation before POST.
    writeln!(proc.stdin.as_mut()?, "{nonce} {cutoff}").ok()?;
    loop {
        if !running() {
            return Some(Outcome::Cancelled);
        }
        let Some(left) = until.checked_duration_since(Instant::now()) else {
            return Some(Outcome::Timeout);
        };
        if let Some(status) = proc.try_wait().ok()? {
            if !status.success() {
                return None;
            }
            let bytes = rx.recv_timeout(left.min(Duration::from_millis(500))).ok()?;
            return Some(decode(&bytes, &nonce));
        }
        thread::sleep(left.min(Duration::from_millis(80)));
    }
}

pub(super) fn attempt(
    inst: &Instance,
    route: &[String],
    slot: usize,
    until: Instant,
    running: &impl Fn() -> bool,
) -> Outcome {
    let Some(mut proc) = spawn(inst, route, slot) else {
        return Outcome::Unavailable;
    };
    let result = probe(&mut proc, until, running).unwrap_or(Outcome::Unavailable);
    drop(proc.stdin.take());
    if !matches!(proc.try_wait(), Ok(Some(_))) {
        let _ = proc.kill();
        let _ = proc.wait();
    }
    result
}
