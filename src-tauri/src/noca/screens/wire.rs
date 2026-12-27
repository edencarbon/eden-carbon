//! One hidden, bounded pipe for the active NOCA session. The embedded supervisor
//! runs as the dedicated non-root user with the EDEN socket. Nothing listens on TCP.
use super::{INVALID, Instance, LOST};
use crate::util::new_id;
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader, Read, Write},
    process::{Child, Stdio},
    sync::mpsc::{self, Receiver, RecvTimeoutError, SyncSender},
    thread,
    time::{Duration, Instant},
};
use zeroize::Zeroizing;

const RUNNER: &str = include_str!("supervisor.py");
const DOCKERFILE: &str = include_str!("Dockerfile");
const GUEST: &str = include_str!("guest.py");
const LIMIT: u64 = 768 * 1024;
type Bytes = Zeroizing<Vec<u8>>;

pub(super) struct Wire {
    child: Option<Child>,
    input: Option<SyncSender<Bytes>>,
    output: Receiver<Bytes>,
}
impl Drop for Wire {
    fn drop(&mut self) {
        // Closing the write channel signals EOF even while a build or a guest
        // is busy. The supervisor stops only the children of this session.
        self.input.take();
        if let Some(mut child) = self.child.take() {
            thread::spawn(move || {
                for _ in 0..380 {
                    if !matches!(child.try_wait(), Ok(None)) {
                        return;
                    }
                    thread::sleep(Duration::from_millis(100));
                }
                let _ = child.kill();
                let _ = child.wait();
            });
        }
    }
}

fn read_message(reader: &mut impl BufRead) -> Option<Bytes> {
    let mut buf = Zeroizing::new(Vec::new());
    let n = reader.take(LIMIT + 1).read_until(b'\n', &mut buf).ok()?;
    if n == 0 || n as u64 > LIMIT || buf.last() != Some(&b'\n') {
        return None;
    }
    Some(buf)
}

impl Wire {
    pub(super) fn spawn(inst: &Instance) -> Result<Self> {
        ensure!(inst.registered()?, LOST);
        let mut cmd = inst.command()?;
        let source = RUNNER.replace('\r', "");
        ensure!(source.encode_utf16().count() < 24000, INVALID);
        let mut child = cmd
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
                "HOME=/home/eden",
                "LC_ALL=C.UTF-8",
                "/usr/bin/python3",
                "-I",
                "-B",
                "-u",
                "-c",
                &source,
                &inst.id,
                &new_id(),
            ])
            .stdin(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .context(LOST)?;
        let mut stdin = child.stdin.take().context(LOST)?;
        let mut stdout = BufReader::new(child.stdout.take().context(LOST)?);
        let (input, rx) = mpsc::sync_channel::<Bytes>(1);
        let (tx, output) = mpsc::sync_channel(1);
        thread::spawn(move || {
            while let Ok(line) = rx.recv() {
                if stdin.write_all(&line).is_err() || stdin.flush().is_err() {
                    break;
                }
            }
        });
        thread::spawn(move || {
            while let Some(line) = read_message(&mut stdout) {
                if tx.send(line).is_err() {
                    break;
                }
            }
        });
        Ok(Self {
            child: Some(child),
            input: Some(input),
            output,
        })
    }
    pub(super) fn alive(&mut self) -> bool {
        self.child
            .as_mut()
            .is_some_and(|child| matches!(child.try_wait(), Ok(None)))
    }
    pub(super) fn init(&self, keep: impl Fn() -> bool) -> Result<Value> {
        let spec =
            json!({"Dockerfile":DOCKERFILE.replace('\r',""),"guest.py":GUEST.replace('\r',"")});
        self.exchange(&spec, 25, keep)
    }
    pub(super) fn exchange(
        &self,
        msg: &Value,
        seconds: u64,
        keep: impl Fn() -> bool,
    ) -> Result<Value> {
        ensure!(keep(), LOST);
        let mut body = Zeroizing::new(serde_json::to_vec(msg)?);
        body.push(b'\n');
        ensure!(body.len() < 256 * 1024, INVALID);
        self.input
            .as_ref()
            .context(LOST)?
            .try_send(body)
            .map_err(|_| anyhow::anyhow!(LOST))?;
        let deadline = Instant::now() + Duration::from_secs(seconds);
        while Instant::now() < deadline && keep() {
            match self.output.recv_timeout(Duration::from_millis(100)) {
                Ok(reply) => {
                    ensure!(keep(), LOST);
                    return serde_json::from_slice(&reply).context(LOST);
                }
                Err(RecvTimeoutError::Timeout) => continue,
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
        bail!(LOST)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounded_lines_drop_partial_and_oversize_responses() {
        let mut lines = &b"{}\n[]\npartial"[..];
        assert_eq!(&**read_message(&mut lines).unwrap(), b"{}\n");
        assert_eq!(&**read_message(&mut lines).unwrap(), b"[]\n");
        assert!(read_message(&mut lines).is_none());
        let mut data = vec![b'a'; LIMIT as usize];
        data.push(b'\n');
        assert!(read_message(&mut data.as_slice()).is_none());
        assert!(RUNNER.encode_utf16().count() < 24000);
        assert!(DOCKERFILE.starts_with("FROM ubuntu:24.04@sha256:"));
    }
}
