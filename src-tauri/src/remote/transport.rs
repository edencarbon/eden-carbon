//! Two fixed HTTPS workers and one revocation monitor. No per-request
//! thread, redirect, alternate address, plaintext listener or discovery.
use super::*;
mod identity;
pub(super) use identity::TlsAcceptor;
use std::{
    io::{self, Read, Write},
    net::{Shutdown, SocketAddr, TcpListener, TcpStream},
    thread,
};

#[cfg(test)]
mod loopback;

#[derive(Default)]
pub(super) struct Gate {
    listener: Mutex<Option<TcpListener>>,
    sockets: Mutex<Vec<Weak<TcpStream>>>,
    closed: AtomicBool,
}

impl Gate {
    pub fn bind(addr: SocketAddrV4) -> Result<Self> {
        ensure!(
            addr.port() >= 1024 && peer_allowed(*addr.ip(), *addr.ip()),
            ADDRESS
        );
        let socket = TcpListener::bind(SocketAddr::V4(addr)).context(START)?;
        ensure!(
            socket.local_addr().context(START)? == SocketAddr::V4(addr),
            START
        );
        socket.set_nonblocking(true).context(START)?;
        Ok(Self {
            listener: Mutex::new(Some(socket)),
            ..Self::default()
        })
    }

    pub fn close(&self) {
        self.closed.store(true, SeqCst);
        self.listener.lock().unwrap().take();
        for socket in self
            .sockets
            .lock()
            .unwrap()
            .drain(..)
            .filter_map(|s| s.upgrade())
        {
            let _ = socket.shutdown(Shutdown::Both);
        }
    }

    fn active(&self) -> bool {
        !self.closed.load(SeqCst)
    }

    fn track(&self, tcp: &Arc<TcpStream>) -> bool {
        let mut sockets = self.sockets.lock().unwrap();
        if !self.active() {
            return false;
        }
        sockets.retain(|v| v.strong_count() > 0);
        sockets.push(Arc::downgrade(tcp));
        true
    }

    fn next(&self) -> Option<io::Result<(TcpStream, SocketAddr)>> {
        self.listener
            .lock()
            .unwrap()
            .as_ref()
            .map(TcpListener::accept)
    }
}

pub(super) fn peer_allowed(local: Ipv4Addr, peer: Ipv4Addr) -> bool {
    if local == Ipv4Addr::LOCALHOST {
        peer == Ipv4Addr::LOCALHOST
    } else {
        local.is_private() && peer.is_private()
    }
}

// Bound total wall time as well as each system call. A slow peer cannot keep
// a worker alive indefinitely by sending one byte before each read timeout.
struct Wire {
    socket: Arc<TcpStream>,
    deadline: Instant,
    gate: Arc<Gate>,
}

impl Wire {
    fn remaining(&self) -> io::Result<Duration> {
        let left = self.deadline.saturating_duration_since(Instant::now());
        if !self.gate.active() || left.is_zero() {
            return Err(io::ErrorKind::TimedOut.into());
        }
        Ok(left.min(Duration::from_secs(3)))
    }
}

impl Read for Wire {
    fn read(&mut self, data: &mut [u8]) -> io::Result<usize> {
        self.socket.set_read_timeout(Some(self.remaining()?))?;
        self.socket.as_ref().read(data)
    }
}

impl Write for Wire {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        self.socket.set_write_timeout(Some(self.remaining()?))?;
        self.socket.as_ref().write(data)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.remaining()?;
        self.socket.as_ref().flush()
    }
}

struct Worker {
    state: Arc<Mutex<State>>,
    gate: Arc<Gate>,
    run: String,
    addr: SocketAddrV4,
    tls: TlsAcceptor,
}

impl Worker {
    fn admitted(&self, ip: Ipv4Addr) -> bool {
        if !peer_allowed(*self.addr.ip(), ip) {
            return false;
        }
        let mut state = self.state.lock().unwrap();
        state.expire();
        let State { host, log, .. } = &mut *state;
        let Some(h) = host.as_mut().filter(|h| h.run == self.run) else {
            return false;
        };
        if !h.accept_peer(ip) {
            log.add(&h.project, ip, "rate");
            return false;
        }
        true
    }

    fn serve(&self, tcp: TcpStream, ip: Ipv4Addr) {
        if !self.admitted(ip) || tcp.set_nonblocking(false).is_err() {
            return;
        }
        let socket = Arc::new(tcp);
        if !self.gate.track(&socket) {
            return;
        }
        let wire = Wire {
            socket: socket.clone(),
            gate: self.gate.clone(),
            deadline: Instant::now() + Duration::from_secs(6),
        };
        if self
            .tls
            .exchange(wire, |tls| {
                http::exchange(tls, &self.state, &self.run, self.addr, ip, &socket);
            })
            .is_err()
        {
            let mut state = self.state.lock().unwrap();
            let State { host, log, .. } = &mut *state;
            if let Some(h) = host.as_ref().filter(|h| h.run == self.run) {
                log.add(&h.project, ip, "failure");
            }
        }
    }

    fn run(&self) {
        while self.gate.active() {
            match self.gate.next() {
                None => break,
                Some(Ok((tcp, SocketAddr::V4(peer)))) => self.serve(tcp, *peer.ip()),
                Some(Ok(_)) => (),
                Some(Err(e)) if e.kind() == io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(50));
                }
                Some(Err(e))
                    if matches!(
                        e.kind(),
                        io::ErrorKind::Interrupted
                            | io::ErrorKind::ConnectionAborted
                            | io::ErrorKind::ConnectionReset
                    ) =>
                {
                    ()
                }
                Some(Err(_)) => {
                    self.state.lock().unwrap().stop_run(&self.run, "failure");
                    break;
                }
            }
        }
    }
}

pub(super) fn start(
    app: Weak<Service>,
    state: Arc<Mutex<State>>,
    gate: Arc<Gate>,
    run: &str,
    addr: SocketAddrV4,
    tls: TlsAcceptor,
) -> io::Result<()> {
    let worker = Arc::new(Worker {
        state: state.clone(),
        gate: gate.clone(),
        run: run.into(),
        addr,
        tls,
    });
    let run = run.to_owned();
    thread::Builder::new()
        .name("EDEN Remote watch".into())
        .spawn(move || {
            let mut next = Instant::now();
            while gate.active() {
                let Some(service) = app.upgrade() else { break };
                if !service.remote_enabled() || !host::unlocked() {
                    break;
                }
                if next <= Instant::now() {
                    if service.remote_refresh(&run).is_err() {
                        break;
                    }
                    next = Instant::now() + Duration::from_secs(2);
                }
                drop(service);
                state.lock().unwrap().expire();
                thread::sleep(Duration::from_millis(250));
            }
            state.lock().unwrap().stop_run(&run, "stop");
            gate.close();
        })?;
    for _ in 0..2 {
        let worker = worker.clone();
        thread::Builder::new()
            .name("EDEN Remote HTTPS".into())
            .spawn(move || worker.run())?;
    }
    Ok(())
}
