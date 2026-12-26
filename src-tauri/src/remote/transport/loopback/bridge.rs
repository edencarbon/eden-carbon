//! Test-only stream adapter. No PFX import or named Schannel key container.
use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use std::{
    io::{BufRead, BufReader},
    path::Path,
    process::{Child, ChildStdin, Command, Stdio},
    sync::mpsc::{self, Receiver},
};
use zeroize::Zeroizing;

const MAX_LINE: u64 = 512 * 1024;
const MAX_RECORD: usize = 192 * 1024;

pub(super) struct Node {
    child: Child,
    input: ChildStdin,
    output: Receiver<Zeroizing<Vec<u8>>>,
    deadline: Instant,
}

impl Node {
    pub fn start(node: &Path, work: &Path, role: &str, deadline: Instant) -> Result<Self> {
        use std::os::windows::process::CommandExt;
        // Only embedded fixture source is executable. Neither requests nor
        // ephemeral key material appear on a process command line.
        let script = include_str!("../loopback.mjs")
            .replace("/*EPHEMERAL_IDENTITY*/", include_str!("../identity.ps1"));
        let mut child = Command::new(node)
            .args([
                "--v8-pool-size=1",
                "--max-old-space-size=64",
                "--input-type=module",
                "--eval",
                &script,
            ])
            .current_dir(work)
            .env_clear()
            .env(
                "SystemRoot",
                std::env::var_os("SystemRoot").context("Missing Windows root")?,
            )
            .env("TEMP", work)
            .env("TMP", work)
            .env("UV_THREADPOOL_SIZE", "1")
            .env("EDEN_REMOTE_QA_ROLE", role)
            .creation_flags(0x08000000) // CREATE_NO_WINDOW
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .context("Could not start the reviewed Node test runtime")?;
        let input = child.stdin.take().context("Test input pipe")?;
        let mut reader = BufReader::new(child.stdout.take().context("Test output pipe")?);
        let (send, output) = mpsc::sync_channel(1);
        let node = Self {
            child,
            input,
            output,
            deadline,
        };
        thread::Builder::new().name("EDEN loopback test pipe".into()).spawn(move || {
            loop {
                let mut line = Zeroizing::new(Vec::new());
                if !matches!(reader.by_ref().take(MAX_LINE).read_until(b'\n', &mut line), Ok(n) if n > 0 && n < MAX_LINE as usize)
                    || line.last() != Some(&b'\n') || send.try_send(line).is_err() {
                    break;
                }
            }
        })?;
        Ok(node)
    }

    pub fn call(&mut self, packet: Value) -> Result<Value> {
        let wait = match string(&packet, "op") {
            "init" => 12,
            "request" => 7,
            _ => 3,
        };
        let duration = self
            .deadline
            .saturating_duration_since(Instant::now())
            .min(Duration::from_secs(wait));
        ensure!(!duration.is_zero(), "Loopback test timed out");
        let bytes = Zeroizing::new(serde_json::to_vec(&packet)?);
        ensure!(bytes.len() < MAX_LINE as usize, "Test frame too large");
        self.input.write_all(&bytes)?;
        self.input.write_all(b"\n")?;
        self.input.flush()?;
        let line = self
            .output
            .recv_timeout(duration)
            .context("Loopback fixture failed or timed out")?;
        serde_json::from_slice(&line).context("Malformed fixture result")
    }
}

impl Drop for Node {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

struct Encrypted<'a> {
    tls: &'a mut Node,
    wire: Wire,
    pending: VecDeque<u8>,
}

impl Encrypted<'_> {
    fn step(&mut self, op: &str, data: &[u8]) -> io::Result<()> {
        self.wire.remaining()?;
        let frame = self
            .tls
            .call(json!({"op":op,"data":STANDARD.encode(data)}))
            .map_err(|_| io::Error::other("TLS fixture unavailable"))?;
        let decode = |key: &str| -> io::Result<Vec<u8>> {
            let bytes = STANDARD
                .decode(frame[key].as_str().ok_or(io::ErrorKind::InvalidData)?)
                .map_err(|_| io::ErrorKind::InvalidData)?;
            if bytes.len() > MAX_RECORD {
                return Err(io::ErrorKind::InvalidData.into());
            }
            Ok(bytes)
        };
        let encrypted = decode("out")?;
        if !encrypted.is_empty() {
            self.wire.write_all(&encrypted)?;
        }
        let plain = decode("plain")?;
        if self.pending.len() + plain.len() > MAX_RECORD {
            return Err(io::ErrorKind::InvalidData.into());
        }
        self.pending.extend(plain);
        Ok(())
    }
}

impl Read for Encrypted<'_> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if buf.is_empty() {
            return Ok(0);
        }
        while self.pending.is_empty() {
            let mut input = [0; 16 * 1024];
            let n = self.wire.read(&mut input)?;
            if n == 0 {
                return Ok(0);
            }
            self.step("feed", &input[..n])?;
        }
        self.pending.read(buf)
    }
}

impl Write for Encrypted<'_> {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let n = buf.len().min(64 * 1024);
        self.step("write", &buf[..n])?;
        Ok(n)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.wire.flush()
    }
}

// Serial, one HTTPS message per socket, on the production listener and wire.
// Only the TLS acceptor and the thread topology differ from the host.
pub(super) fn serve(
    mut tls: Node,
    state: Arc<Mutex<State>>,
    gate: Arc<Gate>,
    run: String,
    addr: SocketAddrV4,
    deadline: Instant,
) -> Result<()> {
    while gate.active() {
        ensure!(Instant::now() < deadline, "Server deadline");
        let (tcp, peer) = match gate.next() {
            None => break,
            Some(Ok((tcp, SocketAddr::V4(peer)))) => (tcp, peer),
            Some(Err(e)) if e.kind() == io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(5));
                continue;
            }
            _ => bail!("Unexpected connection on loopback fixture"),
        };
        ensure!(
            host::unlocked() && peer_allowed(*addr.ip(), *peer.ip()),
            "Inactive test desktop"
        );
        {
            let mut state = state.lock().unwrap();
            state.expire();
            let host = state.host.as_mut().filter(|h| h.run == run).context(OFF)?;
            ensure!(host.accept_peer(*peer.ip()), "Unexpected loopback traffic");
        }
        tcp.set_nonblocking(false)?;
        let socket = Arc::new(tcp);
        ensure!(gate.track(&socket), "Test listener closed");
        let wire = Wire {
            socket: socket.clone(),
            gate: gate.clone(),
            deadline: deadline.min(Instant::now() + Duration::from_secs(6)),
        };
        let mut stream = Encrypted {
            tls: &mut tls,
            wire,
            pending: VecDeque::new(),
        };
        stream.step("begin", &[])?;
        http::exchange(&mut stream, &state, &run, addr, *peer.ip(), &socket);
        // The client may close as soon as Content-Length bytes have arrived.
        let _ = stream.step("finish", &[]);
    }
    Ok(())
}
