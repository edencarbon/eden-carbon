//! Fixed, non-streaming llama-server HTTP/1.1 subset. Check each socket's
//! server-side Windows PID before transmitting even the first header byte.
//! There is no DNS, proxy, redirect, automatic retry or connection pool.
use super::*;
use std::io::{ErrorKind, Write};
use std::net::{SocketAddr, TcpStream};
use std::thread;

const MAX_HEADERS: usize = 16 * 1024;
const MAX_BODY: usize = 128 * 1024;
const POLL: Duration = Duration::from_millis(20);

#[derive(Clone, Copy, PartialEq, Eq)]
enum Route {
    Health,
    Unauthorized,
    Models,
    Props,
    Complete,
}
impl Route {
    fn path(self) -> &'static str {
        match self {
            Self::Health => "/health",
            Self::Unauthorized | Self::Models => "/v1/models",
            Self::Props => "/props",
            Self::Complete => "/v1/chat/completions",
        }
    }

    fn header(self, port: u16, key: &str, len: usize) -> Result<Zeroizing<String>> {
        ensure!(
            port != 0 && len <= MAX_REQUEST && (self == Self::Complete) == (len != 0),
            INVALID
        );
        ensure!(
            key.len() == 64 && key.bytes().all(|c| c.is_ascii_hexdigit()),
            INVALID
        );
        let verb = if self == Self::Complete {
            "POST"
        } else {
            "GET"
        };
        let mut header = Zeroizing::new(String::with_capacity(512));
        header.push_str(&format!(
            "{verb} {} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n",
            self.path()
        ));
        header.push_str(
            "Connection: close\r\nAccept: application/json\r\nAccept-Encoding: identity\r\n",
        );
        if self != Self::Unauthorized {
            header.push_str("Authorization: Bearer ");
            header.push_str(key);
            header.push_str("\r\n");
        }
        if self == Self::Complete {
            header.push_str(&format!(
                "Content-Type: application/json\r\nContent-Length: {len}\r\n"
            ));
        }
        header.push_str("\r\n");
        Ok(header)
    }
}

struct Header {
    code: u16,
    offset: usize,
    len: usize,
}

fn parse_header(bytes: &[u8]) -> Result<Option<Header>> {
    let mut headers = [httparse::EMPTY_HEADER; 48];
    let mut parsed = httparse::Response::new(&mut headers);
    let status = parsed.parse(bytes).map_err(|_| anyhow::anyhow!(INVALID))?;
    let httparse::Status::Complete(offset) = status else {
        ensure!(bytes.len() < MAX_HEADERS, INVALID);
        return Ok(None);
    };
    ensure!(offset <= MAX_HEADERS && parsed.version == Some(1), INVALID);
    let code = parsed.code.context(INVALID)?;
    let mut length = None;
    let mut json = false;
    for header in parsed.headers.iter() {
        let name = header.name;
        ensure!(
            !name.eq_ignore_ascii_case("transfer-encoding")
                && !name.eq_ignore_ascii_case("content-encoding")
                && !name.eq_ignore_ascii_case("location"),
            INVALID
        );
        if name.eq_ignore_ascii_case("content-length") {
            let value = std::str::from_utf8(header.value).context(INVALID)?.trim();
            ensure!(
                length.is_none() && value.bytes().all(|b| b.is_ascii_digit()),
                INVALID
            );
            length = Some(value.parse::<usize>().context(INVALID)?);
        }
        if name.eq_ignore_ascii_case("content-type") {
            let content_type = std::str::from_utf8(header.value).context(INVALID)?;
            ensure!(
                !json
                    && content_type
                        .split(';')
                        .next()
                        .is_some_and(|s| { s.trim().eq_ignore_ascii_case("application/json") }),
                INVALID
            );
            json = true;
        }
    }
    let len = length.context(INVALID)?;
    ensure!(json && (1..=MAX_BODY).contains(&len), INVALID);
    Ok(Some(Header { code, offset, len }))
}

struct Reply {
    code: u16,
    body: Zeroizing<Vec<u8>>,
}
impl Reply {
    fn success(&self) -> Result<Value> {
        ensure!(self.code == 200, FAILED);
        serde_json::from_slice(self.body.as_slice()).context(INVALID)
    }
}

fn receive(mut socket: impl Read, tick: impl Fn() -> Result<()>) -> Result<Reply> {
    let mut result = Zeroizing::new(Vec::with_capacity(MAX_HEADERS + MAX_BODY));
    let mut chunk = Zeroizing::new([0u8; 8192]);
    let mut header: Option<Header> = None;
    loop {
        tick()?;
        match socket.read(chunk.as_mut_slice()) {
            Ok(0) => anyhow::bail!(INVALID),
            Ok(n) => {
                ensure!(result.len() + n <= MAX_HEADERS + MAX_BODY, INVALID);
                result.extend_from_slice(&chunk[..n]);
                if header.is_none() {
                    header = parse_header(&result)?;
                }
                if let Some(h) = &header {
                    ensure!(result.len() <= h.offset + h.len, INVALID);
                    if result.len() == h.offset + h.len {
                        let body = Zeroizing::new(result[h.offset..].to_vec());
                        return Ok(Reply { code: h.code, body });
                    }
                }
            }
            Err(e) if e.kind() == ErrorKind::WouldBlock => thread::sleep(POLL),
            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(_) => anyhow::bail!(FAILED),
        }
    }
}

fn write(mut socket: impl Write, mut data: &[u8], tick: impl Fn() -> Result<()>) -> Result<()> {
    while !data.is_empty() {
        tick()?;
        match socket.write(&data[..data.len().min(64 * 1024)]) {
            Ok(0) => anyhow::bail!(FAILED),
            Ok(n) => data = &data[n..],
            Err(e) if e.kind() == ErrorKind::WouldBlock => thread::sleep(POLL),
            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(_) => anyhow::bail!(FAILED),
        }
    }
    Ok(())
}

fn capability(models: &Value, props: &Value) -> Result<()> {
    ensure!(
        models["data"]
            .as_array()
            .is_some_and(|list| list.len() == 1 && list[0]["id"] == ALIAS)
            && props["modalities"]["vision"] == true
            && props["total_slots"] == 1
            && props["default_generation_settings"]["n_ctx"] == CONTEXT,
        MISSING
    );
    Ok(())
}

pub(super) struct Local<'a, 'frame> {
    child: &'a process::Server,
    input: &'a Input<'frame>,
    port: u16,
    key: &'a str,
    ready: bool,
    sent: bool,
}

impl<'a, 'frame> Local<'a, 'frame> {
    pub(super) fn new(
        child: &'a process::Server,
        input: &'a Input<'frame>,
        port: u16,
        key: &'a str,
    ) -> Self {
        Self {
            child,
            input,
            port,
            key,
            ready: false,
            sent: false,
        }
    }

    fn check(&self, deadline: Instant) -> Result<()> {
        alive(self.input)?;
        ensure!(
            Instant::now() < deadline && self.child.running() && has_room(HEADROOM)?,
            FAILED
        );
        Ok(())
    }

    fn exchange(&self, route: Route, body: &[u8], deadline: Instant) -> Result<Reply> {
        self.check(deadline)?;
        let pid = self.child.pid;
        crate::loopback::listener(self.port, pid)?;
        let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, self.port));
        let timeout = deadline
            .saturating_duration_since(Instant::now())
            .min(Duration::from_millis(250));
        ensure!(!timeout.is_zero(), FAILED);
        let mut stream = TcpStream::connect_timeout(&addr, timeout)?;
        stream.set_nonblocking(true)?;
        // Allow a short delay for the kernel's established row to appear,
        // always on this original connected socket and before any data.
        let until = Instant::now() + Duration::from_millis(250);
        loop {
            self.check(deadline)?;
            if crate::loopback::verify(&stream, pid).is_ok() {
                break;
            }
            ensure!(Instant::now() < until, FAILED);
            thread::sleep(POLL);
        }
        let tick = || self.check(deadline);
        let header = route.header(self.port, self.key, body.len())?;
        write(&mut stream, header.as_bytes(), tick)?;
        drop(header);
        write(&mut stream, body, tick)?;
        let reply = receive(stream, tick)?;
        tick()?;
        Ok(reply)
    }

    pub(super) fn ready(&mut self) -> Result<()> {
        ensure!(!self.sent && !self.ready, FAILED);
        let until = self
            .input
            .deadline
            .min(Instant::now() + Duration::from_secs(60));
        loop {
            self.check(until)?;
            if crate::loopback::listener(self.port, self.child.pid).is_ok() {
                let info = self.exchange(Route::Health, &[], until)?;
                if info.code != 503 {
                    ensure!(info.success()?["status"] == "ok", FAILED);
                    break;
                }
            }
            thread::sleep(Duration::from_millis(100));
        }
        let denied = self.exchange(Route::Unauthorized, &[], until)?;
        ensure!(matches!(denied.code, 401 | 403), FAILED);
        let models = self.exchange(Route::Models, &[], until)?.success()?;
        let props = self.exchange(Route::Props, &[], until)?.success()?;
        capability(&models, &props)?;
        self.ready = true;
        Ok(())
    }

    pub(super) fn complete(&mut self, body: &[u8]) -> Result<Value> {
        ensure!(self.ready && !self.sent, FAILED);
        self.sent = true;
        self.exchange(Route::Complete, body, self.input.deadline)?
            .success()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::io::Cursor;

    #[test]
    fn only_a_single_authorized_non_streaming_route_accepts_content() -> Result<()> {
        let key = "a".repeat(64);
        for route in [
            Route::Health,
            Route::Unauthorized,
            Route::Models,
            Route::Props,
        ] {
            let header = route.header(50000, &key, 0)?;
            assert!(header.starts_with("GET "));
            assert_eq!(
                header.contains("Authorization:"),
                route != Route::Unauthorized
            );
            assert!(route.header(50000, &key, 23).is_err());
        }
        assert!(Route::Complete.header(50000, &key, 0).is_err());
        assert!(
            Route::Complete
                .header(50000, &key, MAX_REQUEST + 1)
                .is_err()
        );
        assert!(Route::Complete.header(50000, "invalid", 1).is_err());
        let header = Route::Complete.header(50000, &key, 16)?;
        assert!(
            header.starts_with("POST /v1/chat/completions HTTP/1.1\r\nHost: 127.0.0.1:50000\r\n")
        );
        assert!(header.contains("Content-Length: 16\r\n"));
        assert!(header.contains("Authorization: Bearer "));
        Ok(())
    }

    #[test]
    fn response_limits_reject_ambiguous_malformed_or_redirected_replies() -> Result<()> {
        let prefix = "HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\n";
        let valid = format!("{prefix}Content-Length: 2\r\n\r\n{{}}");
        assert_eq!(
            receive(Cursor::new(&valid), || Ok(()))?.success()?,
            json!({})
        );
        assert!(receive(Cursor::new(&valid), || anyhow::bail!(FAILED)).is_err());
        for malformed in [
            "Content-Length: 2\r\nContent-Length: 2\r\n\r\n{}",
            "Content-Length: 2\r\nLocation: /other\r\n\r\n{}",
            "Content-Length: 2\r\nContent-Encoding: gzip\r\n\r\n{}",
            "Transfer-Encoding: chunked\r\n\r\n",
            "Content-Length: 2\r\n\r\n{}{}",
            "Content-Length: 3\r\n\r\n{}",
            "Content-Length: 131073\r\n\r\n",
        ] {
            let wire = format!("{prefix}{malformed}");
            assert!(receive(Cursor::new(wire), || Ok(())).is_err());
        }
        assert!(parse_header(&vec![b'A'; MAX_HEADERS]).is_err());
        let mut out = Vec::new();
        assert!(write(&mut out, b"private", || anyhow::bail!(FAILED)).is_err());
        assert!(out.is_empty());
        Ok(())
    }

    #[test]
    fn server_must_offer_the_expected_model_slot_and_vision() -> Result<()> {
        let models = json!({"data":[{"id":ALIAS}]});
        let props = json!({"modalities":{"vision":true}, "total_slots":1,
            "default_generation_settings":{"n_ctx":4096}});
        capability(&models, &props)?;
        assert!(capability(&json!({"data":[{"id":"other"}]}), &props).is_err());
        for field in ["modalities", "default_generation_settings", "total_slots"] {
            let mut changed = props.clone();
            changed[field] = Value::Null;
            assert!(capability(&models, &changed).is_err());
        }
        Ok(())
    }
}
