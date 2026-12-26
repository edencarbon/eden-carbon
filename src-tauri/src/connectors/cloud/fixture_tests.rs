//! Synthetic response and request checks. No transport, credentials, listener,
//! certificate, provider configuration, or worker is needed for a model call.
use super::*;
use crate::connectors::tests::isolated;
use rusqlite::{Connection, params};
mod multicloud;

const KEY: &str = "test-marker-with-no-api-access";
const PRIVATE: &str = "private-error-marker";
const MODEL: &str = "claude-fixture-b";

fn fixture() -> Result<ConnectionInfo> {
    let mut link = session(&json!({
        "engine":"Anthropic", "key":KEY, "consent":true, "authorized":true
    }))?;
    let mut models = BTreeSet::new();
    collect(
        &link.engine,
        &json!({"data":[
            {"id":"claude-fixture-a"},{"id":"claude-bad/name"},{"id":"gpt-fixture"},
            {"id":MODEL},{"id":MODEL}
        ]}),
        &mut models,
    )?;
    link.models = models.into_iter().collect();
    link.pending = false;
    Ok(link)
}

fn selected() -> Result<ConnectionInfo> {
    let mut link = fixture()?;
    activate(&mut link, &json!({"model":MODEL}))?;
    link.active = true;
    Ok(link)
}

fn received(code: u16, mime: &str, payload: &str, size: usize) -> Result<reqwest::Response> {
    // All chunks live in memory. Splits need not respect UTF-8 or SSE framing.
    let parts: Vec<_> = payload
        .as_bytes()
        .chunks(size)
        .map(|part| Ok::<_, std::io::Error>(part.to_vec()))
        .collect();
    let body = reqwest::Body::wrap_stream(futures_util::stream::iter(parts));
    Ok(tauri::http::Response::builder()
        .status(code)
        .header("content-type", mime)
        .body(body)?
        .into())
}

fn decode(
    link: &ConnectionInfo,
    res: reqwest::Response,
    reserve: u64,
    allowed: impl Fn() -> bool,
) -> Result<Value> {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_time()
        .build()?;
    let mut reply = Stream::default();
    let began = Instant::now();
    let mut seen = String::new();
    let outcome =
        rt.block_on(
            reply.read_reply(res, link, began, &allowed, &mut |part, complete| {
                seen.push_str(part);
                assert_eq!(seen, complete);
                Ok(())
            }),
        );
    let generation = reply.account(link, began, reserve, 4096, outcome)?;
    assert_eq!(seen, generation.text);
    Ok(json!({"text":generation.text,"metrics":generation.metrics}))
}

#[test]
fn claude_catalog_selection_consent_and_no_unreviewed_references() -> Result<()> {
    for (consent, authorized) in [(false, true), (true, false)] {
        assert!(
            session(&json!({"key":KEY,"engine":"Anthropic",
            "consent":consent,"authorized":authorized}))
            .is_err()
        );
    }
    let dir = tempfile::tempdir()?;
    let service = isolated(&dir)?;
    let state = service.snapshot()?;
    let p = string(&state, "project");
    let chat = string(&state, "chat");
    let other = state["projects"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| string(item, "id"))
        .find(|&v| v != p)
        .unwrap();
    let info = fixture()?;
    assert_eq!(info.models, vec!["claude-fixture-a", MODEL]);
    assert!(info.auth.as_ref().unwrap().is_sensitive());
    assert_eq!(info.url()?, "https://api.anthropic.com/v1/messages");
    let mut select = json!({"project":p,"id":info.id,"model":MODEL,"consent":false});
    service.connections.lock().unwrap().insert(p.into(), info);
    assert!(service.connector_action("connection.use", &select).is_err());
    select["consent"] = json!(true);
    select["model"] = json!("claude-not-in-catalog");
    assert!(service.connector_action("connection.use", &select).is_err());
    select["model"] = json!(MODEL);
    let link = service.connector_action("connection.use", &select)?;
    assert_eq!(link["model"], MODEL);
    assert!(link["active"] == true && link["authenticated"] == true);
    assert!(service.connection_info(other).is_null());
    let mut send = json!({"project":p,"chat":chat,"text":"Reviewed",
        "connection":link["id"],"refs":[],"history":false});
    let preview = service.connector_action("connection.preview", &send)?;
    assert_eq!(preview["text"], "Reviewed");
    let body = service.connections.lock().unwrap()[p].request(string(&preview, "text"), 32, 0.7);
    assert_eq!(
        body,
        json!({"model":MODEL, "messages":[{"role":"user","content":"Reviewed"}],
        "max_tokens":32, "stream":true})
    );
    send["digest"] = preview["digest"].clone();
    assert!(service.send(&send).is_err()); // missing explicit approval
    send["consent"] = json!(true);
    send["text"] = json!("Changed");
    assert!(service.send(&send).is_err());
    send["text"] = json!("Reviewed");
    let local =
        service.save_note(&json!({"project":p,"title":"Test","content":"Approved text"}))?;
    let foreign = service.save_note(&json!({"project":other,"title":"Other","content":PRIVATE}))?;
    send["refs"] = json!([{"id":foreign["id"],"type":"note"}]);
    assert!(
        service
            .connector_action("connection.preview", &send)
            .is_err()
    );
    send["refs"] = json!([{"id":local["id"],"type":"note"}]);
    let with_note = service.connector_action("connection.preview", &send)?;
    assert!(string(&with_note, "text").contains("Approved text"));
    assert!(!with_note.to_string().contains(PRIVATE));
    send["digest"] = with_note["digest"].clone();
    service.library(
        "note.toggle",
        &json!({"project":p,"id":local["id"],"field":"excluded"}),
    )?;
    assert!(
        service
            .connector_action("connection.preview", &send)
            .is_err()
    );
    assert!(service.send(&send).is_err());
    let rejected = service.snapshot()?;
    for field in ["jobs", "messages"] {
        assert_eq!(state[field], rejected[field]);
    }
    send["refs"] = json!([]);
    send["digest"] = preview["digest"].clone();
    let queued = service.send(&send)?;
    assert!(service.send(&send).is_err()); // no duplicate chargeable request
    let snapshot = service.snapshot()?;
    assert!(!snapshot.to_string().contains(KEY));
    assert_eq!(snapshot["jobs"].as_array().unwrap().len(), 1);
    service.connector_action("connection.disable", &json!({"project":p,"id":link["id"]}))?;
    let db = service.conn()?;
    assert!(db.has_row(
        "SELECT 1 FROM jobs WHERE id=? AND status='cancelled' AND attempt=0",
        [string(&queued, "id")]
    )?);
    assert_eq!(chat_usage(&db, chat)?, (0, false));
    Ok(())
}

#[test]
fn http_rejections_have_no_token_debit_and_no_provider_body() -> Result<()> {
    let link = selected()?;
    let openai = openai_fixture()?;
    for (status, kind, code, expected) in [
        (400, "invalid_request_error", "", "Richiesta rifiutata."),
        (400, "billing_error", "", "Problema di fatturazione API."),
        (401, "billing_error", "", "Accesso rifiutato."),
        (402, "billing_error", "", "Problema di fatturazione API."),
        (403, "permission_error", "", "Accesso rifiutato."),
        (404, "not_found_error", "", "Modello non disponibile"),
        (429, "rate_limit_error", "", "Troppe richieste API."),
        (
            429,
            "insufficient_quota",
            "credit_balance_exhausted",
            "Crediti API esauriti.",
        ),
        (
            429,
            "insufficient_quota",
            "organization_spend_limit_exceeded",
            "Limite di spesa API",
        ),
        (
            429,
            "insufficient_quota",
            "insufficient_quota",
            "Quota API esaurita.",
        ),
        (429, "unknown", "", "Limite di utilizzo del servizio"),
        (503, "billing_error", "", "Servizio temporaneamente"),
        (529, "overloaded_error", "", "Servizio temporaneamente"),
        (307, "billing_error", "", "Reindirizzamento rifiutato"),
    ] {
        let body = json!({"error":{"type":kind,"code":code,
            "message":format!("{PRIVATE} {KEY} credit_balance_exhausted")}})
        .to_string();
        let provider = if kind == "insufficient_quota" {
            &openai
        } else {
            &link
        };
        let reply = decode(
            provider,
            received(status, "application/json", &body, 3)?,
            250,
            || true,
        );
        assert!(interrupted_metrics(&reply).is_none());
        let error = reply.unwrap_err();
        assert!(crate::jobs::safe_error(&error).starts_with(expected));
        assert!(!format!("{error:#}").contains(PRIVATE));
        assert!(!format!("{error:#}").contains(KEY));
    }
    // Never use a partial body to classify an error, even if the code comes first.
    let large =
        json!({"error":{"code":"credit_balance_exhausted","message":"x".repeat(9000)}}).to_string();
    for body in ["not JSON", &large] {
        let reply = decode(
            &link,
            received(429, "application/json", body, 257)?,
            250,
            || true,
        );
        assert!(interrupted_metrics(&reply).is_none());
        assert_eq!(
            reply.unwrap_err().to_string(),
            "Limite di utilizzo del servizio raggiunto"
        );
    }
    Ok(())
}

fn openai_fixture() -> Result<ConnectionInfo> {
    let mut link = session(&json!({"key":KEY,"engine":"OpenAI",
        "consent":true,"authorized":true}))?;
    link.models = vec!["gpt-fixture".into()];
    link.pending = false;
    activate(&mut link, &json!({"model":"gpt-fixture"}))?;
    link.active = true;
    Ok(link)
}

#[test]
fn responses_failure_uses_safe_quota_message_and_completed_usage_remains_exact() -> Result<()> {
    let link = openai_fixture()?;
    let started = json!({"type":"response.output_text.delta","delta":"Hi"});
    let failure = json!({"type":"response.failed","response":{"error":{
        "code":"organization_spend_limit_exceeded","message":PRIVATE}}});
    let stream = format!("data: {started}\n\ndata: {failure}\n\n");
    let rejected = decode(
        &link,
        received(200, "text/event-stream", &stream, 3)?,
        250,
        || true,
    );
    let partial = interrupted_metrics(&rejected).unwrap();
    assert!(partial["estimated"] == true && partial["partialUsage"] == true);
    assert!(!partial.to_string().contains(PRIVATE));
    let detail = rejected.unwrap_err().to_string();
    assert_eq!(detail, "Limite di spesa API dell’organizzazione raggiunto.");
    let mut json_body = json!({"object":"response","status":"failed","output":[
        {"type":"message","content":[{"type":"output_text","text":"Hi"}]}],
        "usage":{"input_tokens":8,"output_tokens":2,"total_tokens":10}});
    let failed = decode(
        &link,
        received(200, "application/json", &json_body.to_string(), 20)?,
        250,
        || true,
    );
    assert!(failed.is_err());
    json_body["status"] = json!("completed");
    let completed = decode(
        &link,
        received(200, "application/json", &json_body.to_string(), 20)?,
        250,
        || true,
    )?;
    assert_eq!(completed["text"], "Hi");
    assert_eq!(completed["metrics"]["total"], 10);
    assert_eq!(completed["metrics"]["budgetTokens"], 10);
    assert!(completed["metrics"]["estimated"] == false);
    Ok(())
}

#[test]
fn fragmented_claude_response_counts_cache_and_bounds_next_send() -> Result<()> {
    let link = selected()?;
    let payload = concat!(
        ": keepalive\r\n",
        "event: message_start\r\n",
        "data: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":7,\"output_tokens\":0,",
        "\"cache_read_input_tokens\":3,\"cache_creation_input_tokens\":2}}}\r\n\r\n",
        "data: {\"type\":\"ping\",\"usage\":{\"total_tokens\":1},\"choices\":[{\"delta\":{\"content\":\"private-error-marker\"}}]}\n\n",
        "data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"thinking_delta\",\"thinking\":\"private-error-marker\"}}\n\n",
        "data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"Città\"}}\n\n",
        "data: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"max_tokens\"},\"usage\":{\"output_tokens\":4}}\n\n",
        "data: {\"type\":\"message_stop\"}"
    );
    let cfg = json!({"context":4096,"limit":4,"budget":4096});
    let reserve = checks::reserve("Anthropic", "read", &cfg, 0)?;
    assert_eq!(reserve, 72);
    let reply = decode(
        &link,
        received(200, "text/event-stream", payload, 1)?,
        reserve,
        || true,
    )?;
    assert_eq!(reply["text"], "Città");
    assert!(!reply.to_string().contains(PRIVATE));
    let m = &reply["metrics"];
    assert_eq!(m["model"], MODEL);
    assert_eq!(m["finish"], "length");
    assert_eq!(m["prompt"], 7);
    assert_eq!(m["output"], 4);
    assert_eq!(m["cacheRead"], 3);
    assert_eq!(m["cacheWrite"], 2);
    assert_eq!(m["total"], 16);
    assert_eq!(m["budgetTokens"], 16);
    assert!(m["estimated"] == false && m["partialUsage"] == false);
    assert!(m.get("cost").is_none()); // no unsupported price claim
    let db = Connection::open_in_memory()?;
    db.execute_batch("CREATE TABLE messages(chat TEXT,role TEXT,meta TEXT)")?;
    db.execute(
        "INSERT INTO messages VALUES('x','assistant',?)",
        [m.to_string()],
    )?;
    let (used, estimated) = chat_usage(&db, "x")?;
    assert_eq!((used, estimated), (16, false));
    let exact = json!({"context":4096,"limit":4,"budget":used+reserve});
    assert_eq!(checks::reserve("Anthropic", "read", &exact, used)?, reserve);
    assert!(checks::reserve("Anthropic", "read!", &exact, used).is_err());
    Ok(())
}

#[test]
fn incomplete_cloud_replies_are_estimates_and_never_accepted_as_success() -> Result<()> {
    let link = selected()?;
    let delta = r#"{"type":"content_block_delta","delta":{"type":"text_delta","text":"part"}}"#;
    let sse = format!("data: {delta}\n\n");
    let error = json!({"type":"error","error":{"type":"billing_error","message":PRIVATE}});
    let broken = format!("{sse}data: {error}\n\n");
    let interrupted = format!("{sse}data: [DONE]\n");
    for (mime, payload) in [
        ("application/json", delta),
        ("text/event-stream", sse.as_str()),
        ("text/event-stream", broken.as_str()),
        ("text/event-stream", interrupted.as_str()),
    ] {
        let result = decode(&link, received(200, mime, payload, 7)?, 140, || true);
        let metrics = interrupted_metrics(&result).unwrap();
        assert!(metrics["estimated"] == true && metrics["partialUsage"] == true);
        assert_eq!(metrics["budgetTokens"], 140);
        assert!(metrics["total"].is_null());
        assert!(!metrics.to_string().contains(PRIVATE));
        let detail = result.unwrap_err().to_string();
        assert!(!detail.contains(PRIVATE));
        if payload == broken {
            assert!(detail.starts_with("Problema di fatturazione API."));
        }
    }
    let res = decode(
        &link,
        received(200, "text/event-stream", &sse, 1)?,
        140,
        || false,
    );
    assert_eq!(interrupted_metrics(&res).unwrap()["budgetTokens"], 140);
    assert_eq!(res.unwrap_err().to_string(), "Operazione interrotta");
    Ok(())
}

#[test]
fn json_text_only_and_local_completion_compatibility() -> Result<()> {
    let link = selected()?;
    let body = json!({"type":"message","role":"assistant","content":[
        {"type":"thinking","thinking":PRIVATE},{"type":"tool_use","input":PRIVATE},
        {"type":"text","text":"yes"}],"stop_reason":"end_turn",
        "usage":{"input_tokens":3,"output_tokens":1}})
    .to_string();
    let answer = decode(
        &link,
        received(200, "application/json; charset=utf-8", &body, 2)?,
        96,
        || true,
    )?;
    assert_eq!(answer["text"], "yes");
    assert_eq!(answer["metrics"]["budgetTokens"], 4);
    assert!(!answer.to_string().contains(PRIVATE));
    let local = ConnectionInfo::new(&json!({"engine":"Compatibile","model":"test","port":8000}))?;
    let part = r#"{"choices":[{"delta":{"content":"yes"},"finish_reason":"stop"}]}"#;
    for (mime, data) in [
        (
            "text/event-stream",
            format!("data: {part}\n\ndata: [DONE]\n\n"),
        ),
        ("application/json", part.into()),
    ] {
        let result = decode(&local, received(200, mime, &data, 5)?, 96, || true)?;
        assert_eq!(result["text"], "yes");
        assert!(result["metrics"]["cloud"] == false);
    }
    Ok(())
}

#[test]
fn history_never_pairs_across_failed_turns_or_chat_boundaries() -> Result<()> {
    let db = Connection::open_in_memory()?;
    db.execute_batch(
        "CREATE TABLE messages(
        seq INTEGER PRIMARY KEY,chat TEXT,role TEXT,text TEXT,status TEXT);
        INSERT INTO messages VALUES
            (1, 'a', 'user', 'First', 'done'),
            (2, 'a', 'assistant', 'Old version', 'done'),
            (3, 'a', 'assistant', 'New version', 'done'),
            (4, 'b', 'user', 'Different chat', 'done'),
            (5, 'a', 'assistant', 'Incomplete regeneration', 'cancelled'),
            (6, 'a', 'user', 'Failed prompt', 'done'),
            (7, 'a', 'assistant', 'Failed response', 'error'),
            (8, 'a', 'user', 'Stopped prompt', 'done'),
            (9, 'a', 'assistant', 'Stopped response', 'interrupted'),
            (10,'a', 'user', 'Last', 'done'),
            (11,'a', 'assistant', 'Complete', 'done'),
            (12,'a', 'user', 'Unfinished', 'done'),
            (13,'a', 'assistant', 'In flight', 'streaming');",
    )?;
    let first = vec![
        json!({"role":"user","text":"First"}),
        json!({"role":"assistant","text":"New version"}),
    ];
    let last = vec![
        json!({"role":"user","text":"Last"}),
        json!({"role":"assistant","text":"Complete"}),
    ];
    assert_eq!(completed_turns(&db, "a", 10, 8)?, first);
    // The opening user row lies outside this window. Its reply must not
    // leak into the latest exchange, even when a regeneration succeeded.
    assert_eq!(completed_turns(&db, "a", i64::MAX, 8)?, last);
    assert_eq!(
        completed_turns(&db, "a", i64::MAX, 16)?,
        [first, last].concat()
    );
    assert_eq!(include_history(&db, "b", i64::MAX, "Next")?, "Next");
    db.execute_batch("UPDATE messages SET status='done' WHERE seq=13;")?;
    let reviewed = include_history(&db, "a", 12, "Next")?;
    assert!(reviewed.contains("Last") && reviewed.contains("Complete"));
    for denied in [
        "Failed",
        "Stopped",
        "Unfinished",
        "In flight",
        "Different chat",
    ] {
        assert!(!reviewed.contains(denied));
    }
    Ok(())
}

#[test]
fn attached_chat_has_no_failed_title_or_orphaned_prompt_and_requires_ownership() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let service = isolated(&dir)?;
    let state = service.snapshot()?;
    let p = string(&state, "project");
    let chat = string(&state, "chat");
    let link = selected()?;
    let mut args = json!({"project":p,"chat":chat,"text":"Next","connection":link.id,
        "history":true,"refs":[{"type":"chat","id":chat}]});
    service.connections.lock().unwrap().insert(p.into(), link);
    let foreign: String;
    {
        let db = service.conn()?;
        foreign = db.query_row(
            "SELECT id FROM chats WHERE project<>? LIMIT 1",
            [p],
            |row| row.get(0),
        )?;
        db.execute(
            "UPDATE chats SET title=? WHERE id=?",
            params![PRIVATE, chat],
        )?;
        for (role, text, status) in [
            ("user", PRIVATE, "done"),
            ("assistant", "Rejected", "error"),
            ("user", "Allowed prompt", "done"),
            ("assistant", "Allowed answer", "done"),
        ] {
            db.execute(
                "INSERT INTO messages(id,chat,role,text,status,created)
                VALUES(?,?,?,?,?,1)",
                params![new_id(), chat, role, text, status],
            )?;
        }
    }
    let preview = service.connector_action("connection.preview", &args)?;
    assert!(!preview.to_string().contains(PRIVATE));
    let text = string(&preview, "text");
    assert!(text.contains("Allowed prompt") && text.contains("Allowed answer"));
    let mut wrong = args.clone();
    wrong["refs"][0]["id"] = json!(foreign);
    assert!(
        service
            .connector_action("connection.preview", &wrong)
            .is_err()
    );
    wrong["chat"] = json!(foreign);
    wrong["refs"] = json!([]);
    assert!(
        service
            .connector_action("connection.preview", &wrong)
            .is_err()
    );
    args["consent"] = json!(true);
    args["digest"] = preview["digest"].clone();
    let job = service.send(&args)?;
    {
        let db = service.conn()?;
        let before: i64 = db.query_row(
            "SELECT max(seq) FROM messages WHERE chat=? AND role='user'",
            [chat],
            |row| row.get(0),
        )?;
        let refs = service.references(&db, p, &args["refs"])?;
        let again = include_history(&db, chat, before, &reference_prompt("Next", &refs))?;
        assert_eq!(again, text);
        assert_eq!(digest(&again, &state["settings"]), preview["digest"]);
        // Model a terminal provider rejection without invoking the worker.
        crate::jobs::record(&db, string(&job, "id"), "error", "Synthetic rejection")?;
        db.execute(
            "UPDATE messages SET status='error' WHERE id=?",
            [string(&job, "message")],
        )?;
    }
    for action in ["resume", "start"] {
        assert!(
            service
                .job_action(
                    "job.action",
                    &json!({
                        "project":p,"id":job["id"],"action":action
                    })
                )
                .is_err()
        );
    }
    let db = service.conn()?;
    assert!(db.has_row(
        "SELECT 1 FROM jobs WHERE id=? AND status='error' AND attempt=0",
        [string(&job, "id")]
    )?);
    Ok(())
}

#[test]
fn reopening_does_not_requeue_or_persist_credentials() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let service = isolated(&dir)?;
    let state = service.snapshot()?;
    let p = string(&state, "project");
    let chat = string(&state, "chat");
    let model = selected()?;
    let mut args = json!({"project":p,"chat":chat,"text":"Unsent","refs":[],
        "connection":model.id,"consent":true});
    service.connections.lock().unwrap().insert(p.into(), model);
    args["digest"] = service.connector_action("connection.preview", &args)?["digest"].clone();
    let job = service.send(&args)?;
    let root = service.root.clone();
    drop(service);
    // Reopen only SQLite and the disposable project directories, never a worker.
    let db = crate::store::init(&root)?;
    assert!(db.has_row(
        "SELECT 1 FROM jobs WHERE id=? AND status='interrupted' AND attempt=0",
        [string(&job, "id")]
    )?);
    assert!(db.has_row(
        "SELECT 1 FROM messages WHERE id=? AND status='interrupted'",
        [string(&job, "message")]
    )?);
    assert_eq!(include_history(&db, chat, i64::MAX, "Next")?, "Next");
    assert_eq!(chat_usage(&db, chat)?, (0, false));
    for sql in [
        "SELECT 1 FROM jobs WHERE instr(spec,?1) OR instr(result,?1) OR instr(title,?1)",
        "SELECT 1 FROM messages WHERE instr(text,?1) OR instr(meta,?1)",
        "SELECT 1 FROM events WHERE instr(info,?1)",
        "SELECT 1 FROM settings WHERE instr(value,?1)",
        "SELECT 1 FROM chats WHERE instr(title,?1) OR instr(draft,?1) OR instr(refs,?1)",
    ] {
        assert!(!db.has_row(sql, [KEY])?);
    }
    Ok(())
}
