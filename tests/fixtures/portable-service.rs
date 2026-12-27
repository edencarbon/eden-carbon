//! Windows integration fixture. It accepts one read-only loopback request.
//! No Python interpreter, model files, hardware discovery or external crates.
use std::{
    env,
    io::{Read, Write},
    net::{Ipv4Addr, TcpListener},
    thread,
    time::{Duration, Instant},
};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = env::args().skip(1).collect();
    let port: u16 = args.get(5).ok_or("missing port")?.parse()?;
    let number = port.to_string();
    let expected = [
        "-s",
        r".\ComfyUI\main.py",
        "--listen",
        "127.0.0.1",
        "--port",
        &number,
        "--disable-all-custom-nodes",
        "--offline",
        "--disable-metadata",
        "--disable-assets",
        "--disable-auto-launch",
        "--cpu",
    ];
    if port < 1024
        || !args.iter().map(String::as_str).eq(expected)
        || env::var("HF_HUB_OFFLINE")? != "1"
        || env::var("PYTHONNOUSERSITE")? != "1"
        || env::var_os("EDEN_TEST_PORTABLE_FIXTURE").is_some()
    {
        return Err("unexpected fixture configuration".into());
    }
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port))?;
    listener.set_nonblocking(true)?;
    let deadline = Instant::now() + Duration::from_secs(45);
    let (mut client, peer) = loop {
        if Instant::now() >= deadline {
            return Err("fixture timed out".into());
        }
        match listener.accept() {
            Ok(pair) => break pair,
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(20));
            }
            Err(e) => return Err(e.into()),
        }
    };
    if !peer.ip().is_loopback() {
        return Err("invalid peer".into());
    }
    client.set_nonblocking(false)?;
    client.set_read_timeout(Some(Duration::from_secs(3)))?;
    client.set_write_timeout(Some(Duration::from_secs(3)))?;
    let mut bytes = [0; 4096];
    let mut used = 0;
    while !bytes[..used].ends_with(b"\r\n\r\n") {
        let n = client.read(&mut bytes[used..])?;
        if n == 0 || Instant::now() >= deadline {
            return Err("invalid request".into());
        }
        used += n;
    }
    let request = std::str::from_utf8(&bytes[..used])?;
    let host = format!("host: 127.0.0.1:{port}");
    if !request.starts_with("GET /system_stats HTTP/1.1\r\n")
        || !request.lines().any(|line| line.eq_ignore_ascii_case(&host))
    {
        return Err("unexpected request".into());
    }
    let body = format!(r#"{{"fixture":true,"pid":{}}}"#, std::process::id());
    write!(
        client,
        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )?;
    client.flush()?;
    // Simulate a process that outlives its server. The first three shutdown
    // paths do not wait for this, the listener-loss case deliberately does.
    thread::sleep(Duration::from_secs(2));
    drop(listener);
    // Bound the fixture even in the event of a broken supervisor.
    thread::sleep(deadline.saturating_duration_since(Instant::now()));
    Ok(())
}
