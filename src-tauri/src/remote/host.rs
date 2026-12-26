use super::*;
use std::{io::Read, path::Path};
use transport::{Gate, TlsAcceptor};
use zeroize::Zeroizing;

const MAX_IDENTITY: u64 = TlsAcceptor::MAX_BYTES as u64;

// Windows 10 and 11. Missing or unknown session information fails closed.
pub(super) fn unlocked() -> bool {
    use windows_sys::Win32::System::RemoteDesktop::{
        WTS_CURRENT_SERVER_HANDLE, WTS_CURRENT_SESSION, WTS_SESSIONSTATE_UNLOCK, WTSActive,
        WTSFreeMemory, WTSINFOEXW, WTSQuerySessionInformationW, WTSSessionInfoEx,
    };
    let mut buffer = std::ptr::null_mut();
    let mut bytes = 0u32;
    // SAFETY: WTS allocates this current-session buffer. Inspect only the
    // documented level-1 state flags after a length check, then free once.
    unsafe {
        if WTSQuerySessionInformationW(
            WTS_CURRENT_SERVER_HANDLE,
            WTS_CURRENT_SESSION,
            WTSSessionInfoEx,
            &mut buffer,
            &mut bytes,
        ) == 0
            || buffer.is_null()
        {
            return false;
        }
        let open = if bytes as usize >= std::mem::size_of::<WTSINFOEXW>() {
            let info = &*buffer.cast::<WTSINFOEXW>();
            info.Level == 1
                && info.Data.WTSInfoExLevel1.SessionState == WTSActive
                && info.Data.WTSInfoExLevel1.SessionFlags == WTS_SESSIONSTATE_UNLOCK as i32
        } else {
            false
        };
        WTSFreeMemory(buffer.cast());
        open
    }
}

pub(super) fn address(a: &Value) -> Result<SocketAddrV4> {
    let raw = string(a, "ip");
    let ip = raw.parse::<Ipv4Addr>().context(ADDRESS)?;
    ensure!(
        raw == ip.to_string() && (ip == Ipv4Addr::LOCALHOST || ip.is_private()),
        ADDRESS
    );
    let port = a["port"]
        .as_u64()
        .and_then(|n| u16::try_from(n).ok())
        .filter(|&n| n >= 1024)
        .context(ADDRESS)?;
    Ok(SocketAddrV4::new(ip, port))
}

fn tls(path: &Path, password: &str) -> Result<TlsAcceptor> {
    let ext = path.extension().and_then(|s| s.to_str()).context(CERT)?;
    ensure!(
        ext.eq_ignore_ascii_case("p12") || ext.eq_ignore_ascii_case("pfx"),
        CERT
    );
    let file = crate::media::locked_local_input(path).context(CERT)?;
    let size = file.metadata().context(CERT)?.len();
    ensure!((1..=MAX_IDENTITY).contains(&size), CERT);
    let mut bytes = Zeroizing::new(vec![0u8; size as usize]);
    file.take(MAX_IDENTITY)
        .read_exact(&mut bytes)
        .context(CERT)?;
    // Never retry with the default Windows import, which may persist a key.
    // Keep platform details, the file, the certificate and the password local.
    TlsAcceptor::from_pkcs12(&mut bytes, password).map_err(|_| anyhow::anyhow!(CERT))
}

struct Opening<'a> {
    workspace: &'a Workspace,
    key: String,
}

impl<'a> Opening<'a> {
    fn begin(workspace: &'a Workspace, project: &str) -> Result<Self> {
        let mut state = workspace.state.lock().unwrap();
        state.expire();
        ensure!(state.host.is_none() && state.opening.is_none(), BUSY);
        let key = new_id();
        state.opening = Some((project.into(), key.clone()));
        Ok(Self { workspace, key })
    }

    fn valid(&self, state: &State) -> bool {
        state
            .opening
            .as_ref()
            .is_some_and(|(_, key)| *key == self.key)
    }
}

impl Drop for Opening<'_> {
    fn drop(&mut self) {
        let mut state = self.workspace.state.lock().unwrap();
        if self.valid(&state) {
            state.opening = None;
        }
    }
}

impl Service {
    pub(super) fn remote_start(self: &Arc<Self>, project: &str, a: &Value) -> Result<Value> {
        let addr = address(a)?;
        let password = string(a, "password");
        ensure!(
            (1..=1024).contains(&password.len()) && !password.contains('\0'),
            CERT
        );
        // Reserve the launch before releasing the DB. No lock is held for
        // the picker or Schannel import. A stale picker never opens a port.
        let opening = {
            let db = self.conn()?;
            current(&db, project)?;
            ensure!(self.remote_enabled(), BLOCKED);
            Opening::begin(&self.remote, project)?
        };
        let Some(path) = self
            .file_dialog()
            .set_title("EDEN Remote · HTTPS")
            .add_filter("PKCS #12", &["pfx", "p12"])
            .pick_file()
        else {
            return Ok(Value::Null);
        };
        ensure!(self.remote_enabled() && unlocked(), BLOCKED);
        ensure!(opening.valid(&self.remote.state.lock().unwrap()), OFF);
        let acceptor = tls(&path, password)?;
        ensure!(unlocked(), BLOCKED);
        let (run, gate) = {
            let db = self.conn()?;
            current(&db, project)?;
            let mut state = self.remote.state.lock().unwrap();
            ensure!(opening.valid(&state) && self.remote_enabled(), OFF);
            let gate = Arc::new(Gate::bind(addr)?);
            let host = Host::new(project, addr, gate.clone());
            let run = host.run.clone();
            state.opening = None;
            state.host = Some(host);
            state.log.add(project, *addr.ip(), "start");
            (run, gate)
        };
        let started = transport::start(
            Arc::downgrade(self),
            self.remote.state.clone(),
            gate,
            &run,
            addr,
            acceptor,
        );
        let mut state = self.remote.state.lock().unwrap();
        if started.is_err() {
            state.stop_run(&run, "failure");
            bail!(START);
        }
        ensure!(state.host.as_ref().is_some_and(|h| h.run == run), OFF);
        Ok(state.snapshot(project, false))
    }
}
