use super::*;
use std::io::Cursor;

const ADDR: SocketAddrV4 = SocketAddrV4::new(Ipv4Addr::LOCALHOST, 8443);

fn post(route: &str, body: &str, auth: bool) -> String {
    let bearer = if auth {
        format!("Authorization: Bearer {}\r\n", "a".repeat(64))
    } else {
        String::new()
    };
    format!(
        "POST {route} HTTP/1.1\r\nHost: {ADDR}\r\nOrigin: https://{ADDR}\r\n\
         X-EDEN-Remote: 1\r\nContent-Type: application/json\r\n{bearer}Content-Length: {}\r\n\r\n{body}",
        body.len()
    )
}

fn decode(bytes: &str) -> Api<Request> {
    parse(&mut Cursor::new(bytes.as_bytes()), ADDR)
}

#[test]
fn allowed_static_routes_have_no_dynamic_path_resolution() {
    let get = |route: &str| decode(&format!("GET {route} HTTP/1.1\r\nHost: {ADDR}\r\n\r\n"));
    for path in ["/", "/app.css", "/app.js"] {
        assert!(matches!(get(path), Ok(Request::File(_,data)) if !data.is_empty()));
    }
    for path in [
        "/?token=x",
        "/api/state",
        "/index.html",
        "/file",
        "/../file",
        "https://example.invalid/",
    ] {
        assert!(get(path).is_err());
    }
}

#[test]
fn pairing_and_state_use_different_authentication_rules() {
    let pair = r#"{"code":"abc","label":"Tablet","scopes":["status"]}"#;
    assert!(matches!(
        decode(&post("/api/pair", pair, false)),
        Ok(Request::Api(_, Action::Pair(_)))
    ));
    assert!(decode(&post("/api/pair", pair, true)).is_err());
    assert!(matches!(
        decode(&post("/api/state", "{}", true)),
        Ok(Request::Api(_, Action::State))
    ));
    assert!(matches!(
        decode(&post("/api/state", "{}", false)),
        Err(Fault::Auth)
    ));
    assert!(decode(&post("/api/disconnect", "{}", true)).is_ok());
    assert!(decode(&post("/api/call", "{}", true)).is_err());
}

#[test]
fn reject_cross_origin_ambiguous_or_excessive_messages() {
    let ok = post("/api/state", "{}", true);
    for bad in [
        ok.replace("https://127.0.0.1:8443", "https://example.invalid"),
        ok.replace("Host: 127.0.0.1:8443", "Host: localhost:8443"),
        ok.replace("Origin:", "Origin: null\r\nOrigin:"),
        ok.replace("Host:", "Host: 127.0.0.1:8443\r\nHost:"),
        ok.replace("X-EDEN-Remote: 1", "X-EDEN-Remote: 0"),
        ok.replace("Content-Length:", "Content-Length: 2\r\nContent-Length:"),
        ok.replace(
            "Content-Length:",
            "Transfer-Encoding: chunked\r\nContent-Length:",
        ),
        ok.replace("Content-Length: 2", "Content-Length: 16385"),
        ok.replace(
            "Authorization:",
            "Authorization: Bearer x\r\nAuthorization:",
        ),
        ok.replace("X-EDEN-Remote:", "Cookie: session=x\r\nX-EDEN-Remote:"),
        ok.replace(
            "X-EDEN-Remote:",
            "Sec-Fetch-Site: cross-site\r\nX-EDEN-Remote:",
        ),
        ok.replace("application/json", "text/plain"),
        ok.replace("\r\n", "\n"),
        ok.replace("HTTP/1.1", "HTTP/1.0"),
        ok.clone() + " extra",
        "X".repeat(HEAD_LIMIT + 1),
    ] {
        assert!(decode(&bad).is_err());
    }
}

#[test]
fn json_fields_are_strictly_typed_and_the_pc_chooses_every_target() {
    assert!(
        decode(&post(
            "/api/propose",
            r#"{"kind":"chat","text":"Hello"}"#,
            true
        ))
        .is_ok()
    );
    for bad in [
        r#"{"kind":"global","text":""}"#,
        r#"{"kind":"pause","text":"","target":"job"}"#,
        r#"{"kind":"pause","kind":"resume","text":""}"#,
        r#"{"kind":"chat","text":"Hi","model":"test"}"#,
        r#"{"kind":"chat","text":"Hi","file":"x"}"#,
        r#"{"kind":"chat","text":"Hi","approved":true}"#,
    ] {
        assert!(decode(&post("/api/propose", bad, true)).is_err());
    }
    assert!(decode(&post("/api/state", r#"{"project":"other"}"#, true)).is_err());
    assert!(decode(&post("/api/state", "[]", true)).is_err());
    assert!(decode(&post("/api/propose", r#"["chat","hello"]"#, true)).is_err());
}

#[test]
fn responses_prevent_embedding_caching_and_credential_transport_in_cookies() {
    let mut buffer = vec![];
    send(&mut buffer, "200 OK", JSON, b"{}").unwrap();
    let wire = String::from_utf8(buffer).unwrap();
    assert!(wire.contains("Cache-Control: no-store\r\n"));
    assert!(wire.contains("frame-ancestors 'none'"));
    assert!(wire.contains("connect-src 'self'"));
    assert!(wire.contains("Content-Length: 2\r\n"));
    assert!(!wire.contains("Access-Control-Allow-Origin"));
    assert!(!wire.contains("Set-Cookie"));
}
