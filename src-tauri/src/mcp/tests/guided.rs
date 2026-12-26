//! The regular cases use the local bounded HTTP fixture. The opt-in case
//! reuses exactly the same client with a separately provisioned SDK server.
use super::*;

fn guided(url: &str) -> Value {
    let mut args = prepare(url, true);
    args["guided"] = json!(true);
    args
}

fn challenge() -> String {
    response(
        "400 Bad Request",
        "application/json",
        "MCP-Session-Id: ignored_by_eden\r\n",
        r#"{"jsonrpc":"2.0","id":null,"error":{"code":-32000,"message":"REMOTE_TEXT"}}"#,
    )
}

fn invitation(ws: &Workspace, url: &str) -> Result<Value> {
    let original = ws.execute(P, "mcp.prepare", &guided(url), || true)?;
    assert_eq!(original["methods"], json!(["tools/list"]));
    assert_eq!(original["guided"], true);
    assert_eq!(original["compatibility"], false);
    let response = ws.execute(P, "mcp.run", &consent(&original), || true)?;
    for marker in ["REMOTE_TEXT", "ignored_by_eden"] {
        assert!(!response.to_string().contains(marker));
    }
    let retry = &response["retry"];
    for field in ["server", "url", "name", "auth", "local", "client"] {
        assert_eq!(original[field], retry[field]);
    }
    assert_eq!(retry["version"], LEGACY);
    assert_eq!(retry["guided"], false);
    assert_eq!(retry["compatibility"], true);
    assert_eq!(
        retry["methods"],
        json!(["initialize", "notifications/initialized", "tools/list"])
    );
    assert_ne!(retry["ticket"], original["ticket"]);
    assert_eq!(
        ws.execute(P, "mcp.list", &json!({}), || true)?,
        json!({"servers":[],"running":null})
    );
    assert!(
        ws.execute(P, "mcp.run", &consent(&original), || true)
            .is_err()
    );
    assert!(ws.execute(Q, "mcp.run", &consent(retry), || true).is_err());
    assert!(ws.execute(P, "mcp.run", retry, || true).is_err());
    Ok(retry.clone())
}

fn exercise(url: &str) -> Result<()> {
    let ws = Workspace::default();
    let preview = invitation(&ws, url)?;
    let link = ws.execute(P, "mcp.run", &consent(&preview), || true)?;
    assert!(
        ws.execute(P, "mcp.run", &consent(&preview), || true)
            .is_err()
    );
    let server = &link["server"];
    assert_eq!(server, &preview["server"]);
    let list = ws.execute(P, "mcp.list", &json!({}), || true)?;
    assert!(!list.to_string().contains("sdk-session"));
    let row = &list["servers"][0];
    assert_eq!(row["active"], true);
    assert_eq!(row["version"], LEGACY);
    assert_eq!(row["modern"], false);
    assert_eq!(row["tools"][0]["name"], "fixture_echo");
    assert_eq!(row["tools"][0]["allowed"], false);
    let call = json!({"action":"call","server":server,"tool":"fixture_echo","arguments":r#"{"text":"sample"}"#});
    let permission = |yes: bool| {
        ws.execute(
            P,
            "mcp.permission",
            &json!({
        "server":server,"tool":"fixture_echo","enabled":yes}),
            || true,
        )
    };
    assert!(ws.execute(P, "mcp.prepare", &call, || true).is_err());
    permission(true)?;
    let revoked = ws.execute(P, "mcp.prepare", &call, || true)?;
    permission(false)?;
    assert!(
        ws.execute(P, "mcp.run", &consent(&revoked), || true)
            .is_err()
    );
    permission(true)?;
    let approved = ws.execute(P, "mcp.prepare", &call, || true)?;
    assert_eq!(approved["methods"], json!(["tools/call"]));
    let result = ws.execute(P, "mcp.run", &consent(&approved), || true)?;
    assert_eq!(result["output"]["text"], "Echo sample");
    assert_eq!(result["output"]["error"], false);
    assert!(
        ws.execute(P, "mcp.run", &consent(&approved), || true)
            .is_err()
    );
    ws.execute(P, "mcp.disable", &json!({"server":server}), || true)?;
    let disabled = ws.execute(P, "mcp.list", &json!({}), || true)?;
    assert_eq!(disabled["servers"][0]["active"], false);
    assert_eq!(disabled["servers"][0]["tools"], json!([]));
    let reconnect = ws.execute(
        P,
        "mcp.prepare",
        &json!({"action":"connect","server":server}),
        || true,
    )?;
    assert_eq!(reconnect["methods"], preview["methods"]);
    assert_eq!(reconnect["compatibility"], false);
    ws.revoke_project(P);
    assert!(
        ws.execute(P, "mcp.run", &consent(&reconnect), || true)
            .is_err()
    );
    assert_eq!(
        ws.execute(P, "mcp.list", &json!({}), || true)?["servers"],
        json!([])
    );
    Ok(())
}

#[test]
fn separate_approval_for_initialize_and_single_call() -> Result<()> {
    serve(
        5,
        false,
        |n, h, r| {
            assert!(!h.contains_key("authorization"));
            assert_eq!(
                r["method"],
                [
                    "tools/list",
                    "initialize",
                    "notifications/initialized",
                    "tools/list",
                    "tools/call"
                ][n]
            );
            if n > 0 {
                assert!(!h.contains_key("mcp-method"));
                assert!(r["params"].get("_meta").is_none());
            }
            if n >= 2 {
                assert_eq!(h["mcp-session-id"], "sdk-session");
                assert_eq!(h["mcp-protocol-version"], LEGACY);
            } else {
                assert!(!h.contains_key("mcp-session-id"));
            }
            Ok(match n {
                0 => {
                    assert_eq!(h["mcp-protocol-version"], CURRENT);
                    challenge()
                }
                1 => {
                    assert!(!h.contains_key("mcp-protocol-version"));
                    assert_eq!(r["params"]["protocolVersion"], LEGACY);
                    response(
                        "200 OK",
                        "application/json",
                        "MCP-Session-Id: sdk-session\r\n",
                        &rpc(
                            &r,
                            json!({"protocolVersion":LEGACY,"capabilities":{"tools":{}},"serverInfo":{"name":"Fixture","version":"1"}}),
                        ),
                    )
                }
                2 => response("202 Accepted", "application/json", "", ""),
                3 => ok(
                    &r,
                    json!({"tools":[{"name":"fixture_echo","inputSchema":{"type":"object","properties":{"text":{"type":"string"}}}}]}),
                ),
                _ => {
                    assert_eq!(r["params"]["arguments"], json!({"text":"sample"}));
                    ok(
                        &r,
                        json!({"content":[{"type":"text","text":"Echo sample"}]}),
                    )
                }
            })
        },
        exercise,
    )
}

#[test]
fn cancellation_stop_and_revocation_discard_unapproved_legacy_review() -> Result<()> {
    for case in 0..4 {
        serve(
            1,
            false,
            |_, _, _| Ok(challenge()),
            |url| {
                let ws = Workspace::default();
                let retry = invitation(&ws, url)?;
                match case {
                    0 => {
                        ws.execute(P, "mcp.cancel", &retry, || true)?;
                    }
                    1 => ws.revoke_project(P),
                    2 => ws.revoke_all(),
                    _ => {
                        ws.execute(P, "mcp.list", &json!({}), || false)?;
                    }
                }
                assert!(ws.execute(P, "mcp.run", &consent(&retry), || true).is_err());
                assert!(
                    ws.lock()?.values().all(|p| p.pending.is_none()
                        && p.running.is_none()
                        && p.servers.is_empty())
                );
                Ok(())
            },
        )?;
    }
    Ok(())
}

#[test]
fn no_legacy_attempt_after_strict_version_auth_redirect_or_modern_error() -> Result<()> {
    for case in 0..8 {
        serve(
            1,
            false,
            |_, _, _| {
                Ok(match case {
                    0 | 1 => challenge(),
                    2 => response("401 Unauthorized", "application/json", "", ""),
                    3 => response("403 Forbidden", "application/json", "", ""),
                    4 => response(
                        "307 Temporary Redirect",
                        "application/json",
                        "Location: /another\r\n",
                        "",
                    ),
                    5 => response(
                        "400 Bad Request",
                        "application/json",
                        "",
                        r#"{"jsonrpc":"2.0","id":null,"error":{"code":-32022,"message":"REMOTE_TEXT","data":{"supported":["2025-11-25"]}}}"#,
                    ),
                    6 => response("404 Not Found", "application/json", "", ""),
                    _ => response("429 Too Many Requests", "application/json", "", ""),
                })
            },
            |url| {
                let ws = Workspace::default();
                let request = if case < 2 {
                    prepare(url, case == 0)
                } else {
                    guided(url)
                };
                let err = run(&ws, request).unwrap_err();
                assert!(!err.to_string().contains("REMOTE_TEXT"));
                assert!(ws.lock()?.get(P).is_none_or(|p| p.pending.is_none()
                    && p.running.is_none()
                    && p.servers.is_empty()));
                Ok(())
            },
        )?;
    }
    Ok(())
}

#[test]
fn call_or_next_page_errors_never_offer_protocol_switch() -> Result<()> {
    for paging in [false, true] {
        serve(
            2,
            false,
            |n, _, r| {
                if n == 0 {
                    return Ok(ok(
                        &r,
                        if paging {
                            json!({"tools":[],"nextCursor":"p2"})
                        } else {
                            json!({"tools":[{"name":"fixture_echo","inputSchema":{"type":"object"}}]})
                        },
                    ));
                }
                assert_eq!(
                    r["method"],
                    if paging { "tools/list" } else { "tools/call" }
                );
                if paging {
                    assert_eq!(r["params"]["cursor"], "p2")
                }
                Ok(challenge())
            },
            |url| {
                let ws = Workspace::default();
                let linked = run(&ws, guided(url));
                if paging {
                    assert!(linked.is_err());
                } else {
                    let link = linked?;
                    let server = &link["server"];
                    ws.execute(
                        P,
                        "mcp.permission",
                        &json!({"server":server,"tool":"fixture_echo","enabled":true}),
                        || true,
                    )?;
                    assert!(run(&ws,json!({"action":"call","server":server,"tool":"fixture_echo","arguments":"{}"})).is_err());
                }
                assert!(
                    ws.lock()?
                        .get(P)
                        .is_none_or(|p| p.pending.is_none() && p.running.is_none())
                );
                Ok(())
            },
        )?;
    }
    Ok(())
}

#[test]
fn a_new_approval_never_reuses_a_bearer() -> Result<()> {
    // Constructor only. No inventory request, lookup or connection.
    let mut p = Project::default();
    let mut args = guided("https://example.org/mcp");
    args["auth"] = json!(true);
    let first = p.prepare(&args)?;
    let mut initial = consent(&first);
    initial["token"] = json!("fixture-auth-first");
    let (plan, first_connection, _) = p.begin(&initial)?;
    let Plan::Connect { server, endpoint } = plan else {
        panic!("connect expected")
    };
    assert!(first_connection.token.is_some());
    drop(first_connection);
    p.running = None;
    let result = p.review_legacy(server, endpoint)?;
    assert!(!result.to_string().contains("fixture-auth-first"));
    let second = consent(&result["retry"]);
    assert!(p.begin(&second).is_err());
    assert!(p.servers.is_empty() && p.pending.is_none() && p.running.is_none());
    Ok(())
}

#[test]
#[ignore = "Requires the separate official TypeScript SDK 1.32.3 loopback fixture"]
fn official_sdk() -> Result<()> {
    ensure!(
        std::env::var("EDEN_MCP_QA").as_deref() == Ok("ts-1.32.3"),
        "Explicit SDK fixture required"
    );
    let port = std::env::var("EDEN_MCP_QA_PORT")?.parse::<u16>()?;
    ensure!(port >= 1024, "Expected fixture port");
    let suffix = std::env::var("EDEN_MCP_QA_SUFFIX")?;
    ensure!(
        suffix.len() == 32 && suffix.bytes().all(|c| c.is_ascii_hexdigit()),
        "Expected fixture path"
    );
    exercise(&format!("http://127.0.0.1:{port}/mcp-{suffix}"))
}
