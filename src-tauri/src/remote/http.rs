//! Deliberately small HTTP/1.1 surface. One request per TLS connection,
//! exact routes, origin, authority and framing. No cookie, URL token, CORS,
//! dynamic file lookup, cache, proxy headers or arbitrary execution.
use super::*;
use sessions::{Action, Api, Fault};
use std::{
    io::{Read, Write},
    net::TcpStream,
};
use zeroize::{Zeroize, Zeroizing};

#[cfg(test)]
mod tests;

const HTML: &[u8] = include_bytes!("../../../src/remote/mobile/index.html");
const CSS: &[u8] = include_bytes!("../../../src/remote/mobile/app.css");
const JS: &[u8] = include_bytes!("../../../src/remote/mobile/app.js");
const HEAD_LIMIT: usize = 12 * 1024;
const BODY_LIMIT: usize = 16 * 1024;
const JSON: &str = "application/json; charset=utf-8";

enum Request {
    File(&'static str, &'static [u8]),
    Api(Zeroizing<String>, Action),
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Empty {}

fn header<'a>(headers: &[httparse::Header<'a>], name: &str) -> Api<Option<&'a str>> {
    let mut matching = headers.iter().filter(|h| h.name.eq_ignore_ascii_case(name));
    let Some(h) = matching.next() else {
        return Ok(None);
    };
    if matching.next().is_some() {
        return Err(Fault::Bad);
    }
    let val = std::str::from_utf8(h.value).map_err(|_| Fault::Bad)?;
    if !val.is_ascii() || val.chars().any(|c| c.is_control()) {
        return Err(Fault::Bad);
    }
    Ok(Some(val))
}

fn parse<R: Read>(source: &mut R, addr: SocketAddrV4) -> Api<Request> {
    let mut raw = Zeroizing::new(Vec::with_capacity(HEAD_LIMIT + 2048));
    let mut chunk = Zeroizing::new([0u8; 2048]);
    let mut search = 0;
    let end = loop {
        let n = source.read(&mut chunk[..]).map_err(|_| Fault::Bad)?;
        if n == 0 {
            return Err(Fault::Bad);
        }
        raw.extend_from_slice(&chunk[..n]);
        if let Some(i) = raw[search..].windows(4).position(|v| v == b"\r\n\r\n") {
            break search + i + 4;
        }
        if raw.len() >= HEAD_LIMIT {
            return Err(Fault::Bad);
        }
        search = raw.len().saturating_sub(3);
    };
    let bytes = &raw[..end];
    if end > HEAD_LIMIT
        || !bytes[0].is_ascii_uppercase()
        || bytes.windows(2).any(|p| (p[0] == b'\r') != (p[1] == b'\n'))
    {
        return Err(Fault::Bad);
    }
    let mut slots = [httparse::EMPTY_HEADER; 48];
    let mut request = httparse::Request::new(&mut slots);
    if request.parse(bytes).map_err(|_| Fault::Bad)? != httparse::Status::Complete(end)
        || request.version != Some(1)
    {
        return Err(Fault::Bad);
    }
    let headers = &*request.headers;
    for h in headers {
        let key = h.name.to_ascii_lowercase();
        if matches!(
            key.as_str(),
            "transfer-encoding"
                | "content-encoding"
                | "trailer"
                | "te"
                | "upgrade"
                | "expect"
                | "cookie"
                | "proxy-authorization"
                | "forwarded"
                | "proxy-connection"
                | "x-http-method-override"
        ) || key.starts_with("x-forwarded-")
        {
            return Err(Fault::Bad);
        }
    }
    let authority = addr.to_string();
    let origin = format!("https://{authority}");
    if header(headers, "host")? != Some(authority.as_str()) {
        return Err(Fault::Forbidden);
    }
    let seen_origin = header(headers, "origin")?;
    let authorization = header(headers, "authorization")?;
    let site = header(headers, "sec-fetch-site")?;
    let length = header(headers, "content-length")?.unwrap_or("0");
    if length.len() > 5
        || !length.bytes().all(|n| n.is_ascii_digit())
        || (length.len() > 1 && length.starts_with('0'))
    {
        return Err(Fault::Bad);
    }
    let size = length.parse::<usize>().map_err(|_| Fault::Bad)?;
    let route = request.path.ok_or(Fault::Bad)?;
    if request.method == Some("GET") {
        if seen_origin.is_some_and(|s| s != origin)
            || site.is_some_and(|s| !matches!(s, "none" | "same-origin"))
            || authorization.is_some()
            || size != 0
            || raw.len() != end
        {
            return Err(Fault::Forbidden);
        }
        return match route {
            "/" => Ok(Request::File("text/html; charset=utf-8", HTML)),
            "/app.css" => Ok(Request::File("text/css; charset=utf-8", CSS)),
            "/app.js" => Ok(Request::File("text/javascript; charset=utf-8", JS)),
            _ => Err(Fault::Missing),
        };
    }
    if request.method != Some("POST") {
        return Err(Fault::Missing);
    }
    if seen_origin != Some(origin.as_str())
        || site.is_some_and(|s| s != "same-origin")
        || header(headers, "x-eden-remote")? != Some("1")
    {
        return Err(Fault::Forbidden);
    }
    if header(headers, "content-type")? != Some("application/json")
        || !(2..=BODY_LIMIT).contains(&size)
        || raw.len() > end + size
    {
        return Err(Fault::Bad);
    }
    let token = if route == "/api/pair" {
        if authorization.is_some() {
            return Err(Fault::Bad);
        }
        ""
    } else {
        authorization
            .and_then(|v| v.strip_prefix("Bearer "))
            .ok_or(Fault::Auth)?
    };
    let mut body = Zeroizing::new(vec![0u8; size]);
    let got = raw.len() - end;
    body[..got].copy_from_slice(&raw[end..]);
    source
        .read_exact(&mut body[got..])
        .map_err(|_| Fault::Bad)?;
    // Serde structs may also deserialize from a positional sequence. The
    // browser protocol accepts named JSON objects exclusively.
    if body.iter().copied().find(|c| !c.is_ascii_whitespace()) != Some(b'{') {
        return Err(Fault::Bad);
    }
    let action = match route {
        "/api/pair" => Action::Pair(serde_json::from_slice(&body).map_err(|_| Fault::Bad)?),
        "/api/propose" => Action::Propose(serde_json::from_slice(&body).map_err(|_| Fault::Bad)?),
        "/api/state" | "/api/disconnect" => {
            serde_json::from_slice::<Empty>(&body).map_err(|_| Fault::Bad)?;
            if route == "/api/state" {
                Action::State
            } else {
                Action::Disconnect
            }
        }
        _ => return Err(Fault::Missing),
    };
    Ok(Request::Api(Zeroizing::new(token.to_owned()), action))
}

fn send<W: Write>(stream: &mut W, status: &str, content: &str, body: &[u8]) -> std::io::Result<()> {
    let challenge = if status == "401 Unauthorized" {
        "WWW-Authenticate: Bearer realm=\"EDEN Remote\"\r\n"
    } else {
        ""
    };
    let headers = format!(
        "HTTP/1.1 {status}\r\n{challenge}Connection: close\r\nContent-Type: {content}\r\n\
         Content-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: same-origin\r\n\
         X-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\n\
         Cross-Origin-Resource-Policy: same-origin\r\nCross-Origin-Opener-Policy: same-origin\r\n\
         Permissions-Policy: camera=(), microphone=(), geolocation=(), display-capture=(), usb=()\r\n\
         Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; \
         connect-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; \
         form-action 'none'; frame-ancestors 'none'\r\n\r\n",
        body.len()
    );
    stream.write_all(headers.as_bytes())?;
    stream.write_all(body)?;
    stream.flush()
}

fn error<W: Write>(stream: &mut W, problem: Fault) {
    let (status, code) = match problem {
        Fault::Bad => ("400 Bad Request", "invalid"),
        Fault::Auth => ("401 Unauthorized", "unauthorized"),
        Fault::Forbidden => ("403 Forbidden", "forbidden"),
        Fault::Missing => ("404 Not Found", "missing"),
        Fault::Busy => ("409 Conflict", "busy"),
        Fault::Rate => ("429 Too Many Requests", "rate"),
        Fault::Closed => ("503 Service Unavailable", "unavailable"),
    };
    let _ = send(
        stream,
        status,
        JSON,
        json!({"error":code}).to_string().as_bytes(),
    );
}

pub(super) fn exchange<S: Read + Write>(
    stream: &mut S,
    state: &Mutex<State>,
    run: &str,
    addr: SocketAddrV4,
    ip: Ipv4Addr,
    socket: &Arc<TcpStream>,
) {
    let request = parse(stream, addr);
    if !host::unlocked() {
        state.lock().unwrap().stop_run(run, "stop");
        return;
    }
    let response = {
        let mut state = state.lock().unwrap();
        state.expire();
        let State { host, log, .. } = &mut *state;
        let Some(h) = host.as_mut().filter(|h| h.run == run) else {
            return;
        };
        let result = match request {
            Ok(Request::File(ty, body)) => {
                drop(state);
                let _ = send(stream, "200 OK", ty, body);
                return;
            }
            Ok(Request::Api(secret, action)) => h.api(ip, &secret, action, Some(socket), log),
            Err(error) => Err(error),
        };
        if let Err(fault) = &result {
            let event = match fault {
                Fault::Rate => "rate",
                Fault::Auth | Fault::Forbidden => "unauthorized",
                _ => "failure",
            };
            log.add(&h.project, ip, event);
        }
        result
    };
    // No network writes while the session state is locked. Revocation can
    // interrupt an already-authenticated response by shutting down its socket.
    match response {
        Ok(mut data) => {
            let bytes = Zeroizing::new(data.to_string());
            if let Some(Value::String(token)) = data.get_mut("token") {
                token.zeroize();
            }
            let _ = send(stream, "200 OK", JSON, bytes.as_bytes());
        }
        Err(problem) => error(stream, problem),
    }
}
