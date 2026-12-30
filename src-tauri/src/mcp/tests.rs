// Synthetic loopback fixtures, no installed server, browser, credentials or DNS.
use super::*;
mod guided;
use std::io::{BufRead, BufReader, ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::thread;

const P: &str = "00000000000000000000000000000000";
const Q: &str = "22222222222222222222222222222222";
const ACCEPT_TIMEOUT: Duration = Duration::from_secs(8);
const IO_TIMEOUT: Duration = Duration::from_secs(3);

fn accept(listener: &TcpListener, stop: &AtomicBool) -> Result<TcpStream> {
    let start = Instant::now();
    loop {
        ensure!(!stop.load(SeqCst), "Client exited before expected request");
        ensure!(start.elapsed() < ACCEPT_TIMEOUT, "No local request");
        match listener.accept() {
            Ok((socket, _)) => {
                // On Windows accept may preserve the listener's nonblocking
                // mode. A read timeout alone does not reset FIONBIO.
                socket.set_nonblocking(false)?;
                socket.set_read_timeout(Some(IO_TIMEOUT))?;
                socket.set_write_timeout(Some(IO_TIMEOUT))?;
                return Ok(socket);
            }
            Err(e) if e.kind() == ErrorKind::WouldBlock => thread::sleep(Duration::from_millis(5)),
            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(e) => return Err(e).context("Accepting synthetic MCP request"),
        }
    }
}

fn request(socket: &TcpStream) -> Result<(HashMap<String, String>, Value)> {
    // Limit both the allocation and header reads for this synthetic protocol.
    let mut reader = BufReader::new(socket.take(131_072));
    let mut line = String::new();
    ensure!(reader.read_line(&mut line)? > 0, "Missing request line");
    assert_eq!(line.trim(), "POST /mcp HTTP/1.1");
    let mut headers = HashMap::new();
    loop {
        line.clear();
        ensure!(reader.read_line(&mut line)? > 0, "Truncated HTTP headers");
        if line.trim().is_empty() {
            break;
        }
        let (key, value) = line.trim().split_once(':').context("Invalid HTTP header")?;
        headers.insert(key.to_ascii_lowercase(), value.trim().to_owned());
    }
    assert_eq!(headers["accept"], "application/json, text/event-stream");
    assert_eq!(headers["content-type"], "application/json");
    assert!(!headers.contains_key("authorization"));
    let length: usize = headers
        .get("content-length")
        .context("Missing Content-Length")?
        .parse()?;
    ensure!(length <= 65_536, "Oversized synthetic request");
    let mut bytes = vec![0; length];
    reader.read_exact(&mut bytes).context("Reading JSON body")?;
    Ok((headers, serde_json::from_slice(&bytes)?))
}

fn reply(mut socket: TcpStream, response: &str, may_close: bool) -> Result<()> {
    // A client may reject a 400 as soon as the headers arrive. Splitting
    // a short error body into further writes races that normal disconnect
    // on Windows. Send these complete responses without ignoring I/O errors.
    // Success responses still exercise the fragmented stream.
    let chunk = if !may_close && response.starts_with("HTTP/1.1 400 ") && response.len() <= 1024 {
        response.len()
    } else {
        17
    };
    for part in response.as_bytes().chunks(chunk) {
        if let Err(e) = socket.write_all(part) {
            // A cancellation or a header-level rejection can drop the peer
            // mid-response. Never suppress timeouts or unexpected I/O errors.
            if may_close
                && matches!(
                    e.kind(),
                    ErrorKind::BrokenPipe
                        | ErrorKind::ConnectionReset
                        | ErrorKind::ConnectionAborted
                        | ErrorKind::NotConnected
                )
            {
                return Ok(());
            }
            return Err(e).context("Writing synthetic MCP response");
        }
    }
    Ok(())
}

fn serve(
    count: usize,
    may_close: bool,
    handler: impl Fn(usize, HashMap<String, String>, Value) -> Result<String> + Send,
    client: impl FnOnce(&str) -> Result<()>,
) -> Result<()> {
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    let url = format!("http://{}/mcp", listener.local_addr()?);
    listener.set_nonblocking(true)?;
    let stop = AtomicBool::new(false);
    thread::scope(|scope| {
        let stopped = &stop;
        let server = thread::Builder::new()
            .name("mcp-fixture".into())
            .spawn_scoped(scope, move || -> Result<()> {
                for index in 0..count {
                    let step = || format!("MCP fixture request {} of {count}", index + 1);
                    let socket = accept(&listener, stopped).with_context(step)?;
                    let (headers, body) = request(&socket).with_context(step)?;
                    let response = handler(index, headers, body).with_context(step)?;
                    reply(socket, &response, may_close).with_context(step)?;
                }
                Ok(())
            })?;
        let outcome = client(&url);
        // Even a failed client must join its server. Missing requests are
        // still errors, including in the negative protocol tests.
        stop.store(true, SeqCst);
        let served = server
            .join()
            .unwrap_or_else(|e| std::panic::resume_unwind(e));
        match (served, outcome) {
            (Err(server), Err(client)) => Err(client.context(format!("{server:#}"))),
            (server, client) => server.and(client),
        }
    })
}

fn response(status: &str, mime: &str, headers: &str, body: &str) -> String {
    format!(
        "HTTP/1.1 {status}\r\nContent-Type: {mime}\r\n{headers}Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
}
fn rpc(req: &Value, result: Value) -> String {
    json!({"jsonrpc":"2.0","id":req["id"],"result":result}).to_string()
}
fn ok(req: &Value, result: Value) -> String {
    response("200 OK", "application/json", "", &rpc(req, result))
}
fn prepare(url: &str, modern: bool) -> Value {
    json!({"action":"connect","url":url,"name":"Fixture","modern":modern,"auth":false})
}
fn consent(preview: &Value) -> Value {
    json!({"ticket":preview["ticket"],"approved":true})
}
fn run(ws: &Workspace, plan: Value) -> Result<Value> {
    let preview = ws.execute(P, "mcp.prepare", &plan, || true)?;
    ws.execute(P, "mcp.run", &consent(&preview), || true)
}

#[test]
fn destination_and_policy_checks() -> Result<()> {
    for url in [
        "http://127.1:8080/mcp",
        "http://127.0.0.1/mcp",
        "http://127.0.0.1:22/mcp",
        "http://0.0.0.0:8000/",
        "http://user:pw@127.0.0.1:8100/",
        "http://127.0.0.1:8080/x?token=private",
        "http://127.0.0.1:8080/a/../b",
        "http://2130706433:8090/",
        "http://[::ffff:127.0.0.1]:8080/",
        "http://host.local:9000/",
        "file:///test",
        "https://127.0.0.1/mcp",
        "https://host.local/mcp",
        "https://fake.invalid/mcp",
        "https://server.example.net/redirect#secret",
        "https://server.example.net/%2e%2e",
    ] {
        assert!(Endpoint::parse(url).is_err(), "{url}")
    }
    for url in [
        "http://localhost:8500/mcp",
        "http://[::1]:8000/mcp",
        "https://server.example.net/mcp",
    ] {
        assert!(Endpoint::parse(url).is_ok(), "{url}")
    }
    for addr in [
        "127.0.0.1",
        "10.0.0.4",
        "192.168.10.1",
        "100.100.100.200",
        "169.254.169.254",
        "172.16.0.1",
        "168.63.129.16",
        "0.1.1.1",
        "192.0.2.1",
        "224.0.0.1",
        "::1",
        "fc00::1",
        "2001:db8::1",
        "::ffff:10.1.2.3",
        "2002:ac10::1",
        "64:ff9b::a00:1",
    ] {
        assert!(!transport::public_ip(addr.parse()?), "{addr}")
    }
    let ws = Workspace::default();
    let mut plan = prepare("http://127.0.0.1:8110/mcp", true);
    plan["auth"] = json!(true);
    assert!(ws.execute(P, "mcp.prepare", &plan, || true).is_err());
    plan["url"] = json!("https://server.example.net/mcp");
    let approved = ws.execute(P, "mcp.prepare", &plan, || true)?;
    assert_eq!(approved["auth"], true);
    assert!(
        ws.execute(P, "mcp.run", &consent(&approved), || true)
            .is_err()
    );
    assert!(ws.execute(P, "mcp.prepare", &plan, || false).is_err());
    let token = Credentials::token("synthetic.123")?;
    assert!(token.header("Bearer ")?.is_sensitive());
    assert!(token.in_result(&json!({"data":[{"text":"echo synthetic.123"}]})));
    assert!(Credentials::token("fake\ntoken").is_err());
    Ok(())
}

#[test]
fn modern_headers_sse_and_grants() -> Result<()> {
    serve(
        3,
        false,
        |n, h, r| {
            assert_eq!(
                r["params"]["_meta"]["io.modelcontextprotocol/protocolVersion"],
                CURRENT
            );
            assert_eq!(
                r["params"]["_meta"]["io.modelcontextprotocol/clientCapabilities"],
                json!({})
            );
            assert_eq!(h["mcp-protocol-version"], CURRENT);
            assert_eq!(h["mcp-method"], r["method"]);
            Ok(match n {
                0 => ok(
                    &r,
                    json!({"tools":[
                        {"name":"demo.echo","description":"Test","inputSchema":{"type":"object","required":["where","text"],"additionalProperties":false,
                            "properties":{"text":{"type":"string","minLength":1},"where":{"type":"object","properties":{"label":{"type":"string","x-mcp-header":"Region"}}}}}},
                        {"name":"ignored","inputSchema":{"type":"object","properties":{"a":{"type":"number","x-mcp-header":"bad"}}}}
                    ],"nextCursor":"page2"}),
                ),
                1 => {
                    assert_eq!(r["params"]["cursor"], "page2");
                    let payload = rpc(&r, json!({"tools":[]}));
                    response(
                        "200 OK",
                        "text/event-stream; charset=utf-8",
                        "",
                        &format!(": keepalive\r\ndata: {payload}\r\n\r\n"),
                    )
                }
                _ => {
                    assert_eq!(h["mcp-name"], "demo.echo");
                    assert_eq!(h["mcp-param-region"], catalog::header_value(" Città\n"));
                    assert_eq!(r["params"]["arguments"]["text"], "ok");
                    let payload = rpc(
                        &r,
                        json!({"content":[{"type":"text","text":"Fatto"},{"type":"image","data":"skip"}],"structuredContent":{"count":3}}),
                    );
                    response(
                        "200 OK",
                        "text/event-stream",
                        "",
                        &format!(
                            "event: message\ndata: {{\"jsonrpc\":\"2.0\",\"method\":\"notifications/progress\"}}\n\ndata: {payload}\n\n"
                        ),
                    )
                }
            })
        },
        |url| {
            let ws = Workspace::default();
            let plan = prepare(url, true);
            let preview = ws.execute(P, "mcp.prepare", &plan, || true)?;
            assert!(ws.execute(P, "mcp.run", &preview, || true).is_err());
            let consent = consent(&preview);
            assert!(ws.execute(Q, "mcp.run", &consent, || true).is_err());
            let result = ws.execute(P, "mcp.run", &consent, || true)?;
            assert!(ws.execute(P, "mcp.run", &consent, || true).is_err());
            let id = &result["server"];
            let list = ws.execute(P, "mcp.list", &json!({}), || true)?;
            assert_eq!(list["servers"][0]["skipped"], 1);
            assert_eq!(list["servers"][0]["tools"][0]["allowed"], false);
            assert_eq!(
                ws.execute(Q, "mcp.list", &json!({}), || true)?["servers"],
                json!([])
            );
            let mut call = json!({"action":"call","server":id,"tool":"demo.echo","arguments":"{}"});
            assert!(ws.execute(P, "mcp.prepare", &call, || true).is_err());
            let allow = json!({"server":id,"tool":"demo.echo","enabled":true});
            ws.execute(P, "mcp.permission", &allow, || true)?;
            assert!(ws.execute(P, "mcp.prepare", &call, || true).is_err());
            call["arguments"] =
                json!(json!({"where":{"label":" Città\n"},"text":"ok"}).to_string());
            let preview = ws.execute(P, "mcp.prepare", &call, || true)?;
            assert!(
                preview["headers"][0][1]
                    .as_str()
                    .unwrap()
                    .starts_with("=?base64?")
            );
            let mut yes = super::tests::consent(&preview);
            yes["arguments"] = json!("changed after preview");
            let out = ws.execute(P, "mcp.run", &yes, || true)?;
            assert_eq!(out["output"]["text"], "Fatto\n\n{\"count\":3}");
            assert_eq!(out["output"]["skipped"], 1);
            let pending = ws.execute(P, "mcp.prepare", &call, || true)?;
            ws.execute(
                P,
                "mcp.permission",
                &json!({"server":id,"tool":"demo.echo","enabled":false}),
                || true,
            )?;
            assert!(
                ws.execute(P, "mcp.run", &super::tests::consent(&pending), || true)
                    .is_err()
            );
            ws.execute(P, "mcp.disable", &json!({"server":id}), || true)?;
            let disabled = ws.execute(P, "mcp.list", &json!({}), || true)?;
            assert_eq!(disabled["servers"][0]["active"], false);
            assert_eq!(disabled["servers"][0]["tools"], json!([]));
            ws.execute(P, "mcp.forget", &json!({"server":id}), || true)?;
            assert_eq!(
                ws.execute(P, "mcp.list", &json!({}), || true)?["servers"],
                json!([])
            );
            Ok(())
        },
    )
}

#[test]
fn legacy_session_and_editor_revocation() -> Result<()> {
    serve(
        4,
        false,
        |n, h, r| {
            if n > 0 {
                assert_eq!(h["mcp-session-id"], "session_fixture");
                assert_eq!(h["mcp-protocol-version"], "2025-06-18")
            }
            Ok(match n {
                0 => {
                    assert_eq!(r["method"], "initialize");
                    response(
                        "200 OK",
                        "application/json",
                        "MCP-Session-Id: session_fixture\r\n",
                        &rpc(
                            &r,
                            json!({"protocolVersion":"2025-06-18","capabilities":{"tools":{}},"serverInfo":{"name":"Fixture","version":"1"}}),
                        ),
                    )
                }
                1 => {
                    assert_eq!(r["method"], "notifications/initialized");
                    assert!(r.get("id").is_none());
                    response("202 Accepted", "application/json", "", "")
                }
                2 => ok(
                    &r,
                    json!({"tools":[{"name":"echo","inputSchema":{"type":"object"}}]}),
                ),
                _ => ok(
                    &r,
                    json!({"content":[{"type":"text","text":"session_fixture"}]}),
                ),
            })
        },
        |url| {
            let ws = Workspace::default();
            let link = run(&ws, prepare(url, false))?;
            let id = &link["server"];
            let list = ws.execute(P, "mcp.list", &json!({}), || true)?;
            assert!(!list.to_string().contains("session_fixture"));
            ws.execute(
                P,
                "mcp.permission",
                &json!({"server":id,"tool":"echo","enabled":true}),
                || true,
            )?;
            let err = run(
                &ws,
                json!({"action":"call","server":id,"tool":"echo","arguments":"{}"}),
            )
            .unwrap_err();
            assert!(!err.to_string().contains("session_fixture"));
            assert_eq!(
                err.to_string(),
                "Risposta MCP bloccata perché contiene una credenziale"
            );
            ws.revoke_project(P);
            assert_eq!(
                ws.execute(P, "mcp.list", &json!({}), || true)?["servers"],
                json!([])
            );
            Ok(())
        },
    )
}

#[test]
fn reject_redirects_and_malformed_replies() -> Result<()> {
    for i in 0..6 {
        serve(
            1,
            matches!(i, 3 | 4),
            |_, _, r| {
                Ok(match i {
                    0 => response(
                        "307 Temporary Redirect",
                        "application/json",
                        "Location: /other\r\n",
                        "",
                    ),
                    1 => response(
                        "200 OK",
                        "application/json",
                        "",
                        "{\"jsonrpc\":\"2.0\",\"id\":\"wrong\",\"result\":{\"tools\":[]}}",
                    ),
                    2 => response(
                        "200 OK",
                        "text/event-stream",
                        "",
                        "data: {\"jsonrpc\":\"2.0\",\"id\":\"foreign\",\"method\":\"tools/call\"}\n\n",
                    ),
                    3 => response("200 OK", "text/html", "", "<script>ignored</script>"),
                    4 => response("200 OK", "application/json", "", &"a".repeat(524_289)),
                    _ => ok(
                        &r,
                        json!({"tools":[{"name":"x","inputSchema":{"type":"object"}},{"name":"x","inputSchema":{"type":"object"}}]}),
                    ),
                })
            },
            |url| {
                let ws = Workspace::default();
                let err = run(&ws, prepare(url, true)).unwrap_err();
                let reason = err.to_string();
                match i {
                    0 => assert!(reason.contains("Reindirizzamento")),
                    1..=3 => assert_eq!(reason, invalid().to_string()),
                    4 => assert_eq!(reason, "Risposta MCP troppo grande"),
                    _ => assert_eq!(reason, "Strumenti MCP con nomi duplicati"),
                }
                assert_eq!(
                    ws.execute(P, "mcp.list", &json!({}), || true)?["servers"],
                    json!([])
                );
                Ok(())
            },
        )?;
    }
    Ok(())
}

#[test]
fn cancellation_and_stop_prevent_late_install() -> Result<()> {
    for emergency in [false, true] {
        let ws = Workspace::default();
        let server = &ws;
        let (tx, rx) = std::sync::mpsc::sync_channel::<Value>(1);
        serve(
            1,
            true,
            move |_, _, r| {
                // Receiving the complete request proves mcp.run is in flight.
                // Revoke it before writing any reply, even on a single core.
                let preview = rx.try_recv().context("Missing approval ticket")?;
                let list = server.execute(P, "mcp.list", &json!({}), || true)?;
                assert_eq!(list["running"], preview["ticket"]);
                if emergency {
                    server.revoke_all()
                } else {
                    server.execute(P, "mcp.cancel", &preview, || true)?;
                }
                Ok(ok(&r, json!({"tools":[]})))
            },
            |url| {
                let preview = ws.execute(P, "mcp.prepare", &prepare(url, true), || true)?;
                tx.try_send(preview.clone())
                    .context("Fixture unavailable")?;
                let result = ws.execute(P, "mcp.run", &consent(&preview), || true);
                assert!(result.is_err());
                assert_eq!(result.unwrap_err().to_string(), CANCELLED);
                Ok(())
            },
        )?;
        let list = ws.execute(P, "mcp.list", &json!({}), || true)?;
        assert_eq!(list["servers"], json!([]));
        assert!(list["running"].is_null());
    }
    Ok(())
}
