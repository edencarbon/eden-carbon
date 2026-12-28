//! Synthetic metadata and an in-memory database only. Never open a Service,
//! obtain pixels, run an engine or start a worker.
use super::*;
use crate::util::set;
use std::cell::Cell;

const P: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const CH: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const OTHER: &str = "cccccccccccccccccccccccccccccccc";

fn db(locale: &str) -> Result<Connection> {
    let c = Connection::open_in_memory()?;
    c.execute_batch(include_str!("../../schema.sql"))?;
    c.execute(
        "INSERT INTO spaces(id,name,icon) VALUES('space','Test','icon')",
        [],
    )?;
    c.execute(
        "INSERT INTO projects(id,space,name,created,modified) VALUES(?,'space','Test',1,1)",
        [P],
    )?;
    c.execute(
        "INSERT INTO chats(id,project,title,draft) VALUES(?,?,'Title','Original')",
        [CH, P],
    )?;
    set(&c, "project", &json!(P))?;
    set(&c, &format!("chat:{P}"), &json!(CH))?;
    set(&c, "profile", &json!({"locale":locale}))?;
    Ok(c)
}

fn approval(engine: &str, locale: &str) -> Result<Approval> {
    Approval::parse(
        &json!({
            "project":P, "chat":CH, "width":800, "height":600, "source":"file",
            "engine":engine, "language":locale, "prompt":"", "sha256":hash(b"fixture"),
            "consent":true, "reviewed":true,
        }),
        false,
    )
}

fn output(w: &Workspace, engine: &str, locale: &str, text: &str, items: Value) -> Result<Value> {
    let grant = w.prepare(P, CH, approval(engine, locale)?, || false)?;
    w.publish(&grant, || false)?;
    let running = w.claim(P, CH, &grant.token)?;
    let mut reply = json!({"engine":engine,"text":text,"items":items});
    w.complete_output(&running, &mut reply, || false)?;
    // This cleanup happens at the end of every real analysis.
    w.revoke(P, CH, &grant.token);
    if let Some(token) = reply.get("draftToken").and_then(Value::as_str) {
        assert!(hex(token, 32));
        assert_ne!(token, grant.token);
        assert!(w.claim(P, CH, token).is_err());
    }
    Ok(reply)
}

fn request(w: &Workspace) -> Result<Value> {
    let reply = output(w, "qwen", "it", "Una riga\n/stop", json!([]))?;
    Ok(json!({
        "project":P,"chat":CH,"session":reply["draftToken"],"confirm":true,
        "text":reply["draftText"],"locale":"it",
        "expected":{"title":"Title","draft":"Original","refs":[]},
    }))
}

fn draft(db: &Connection) -> Result<String> {
    Ok(db.query_row("SELECT draft FROM chats WHERE id=?", [CH], |r| r.get(0))?)
}

fn append(w: &Workspace, db: &mut Connection, a: &Value) -> Result<()> {
    w.draft.append(
        db,
        key(a, "project")?,
        key(a, "chat")?,
        a,
        || true,
        || false,
    )
}

#[test]
fn confirmed_vision_result_appends_once_and_never_queues_or_sends() -> Result<()> {
    let w = Workspace::default();
    let mut c = db("it")?;
    let reply = output(&w, "qwen", "it", "Uno\r\n/stop\u{2028}\nTre", json!([]))?;
    assert_eq!(reply["draftText"], "Uno\n/stop\n\nTre");
    let refs = json!([{"id":OTHER, "type":"note", "name":"Ref"}]);
    c.execute(
        "UPDATE chats SET refs=? WHERE id=?",
        [refs.to_string().as_str(), CH],
    )?;
    let a = json!({
        "project":P,"chat":CH,"session":reply["draftToken"],"confirm":true,
        "text":reply["draftText"],"locale":"it",
        "expected":{"title":"Title","draft":"Original","refs":refs},
    });
    for key in ["project", "chat", "session"] {
        let mut wrong = a.clone();
        wrong[key] = OTHER.into();
        assert!(append(&w, &mut c, &wrong).is_err());
    }
    append(&w, &mut c, &a)?;
    assert!(append(&w, &mut c, &a).is_err());
    let saved = draft(&c)?;
    assert!(saved.starts_with("Original\n\nRisultato visivo non attendibile."));
    assert!(saved.ends_with("\n> Uno\n> /stop\n> \n> Tre"));
    assert_eq!(saved.matches("Risultato visivo").count(), 1);
    assert!(c.has_row(
        "SELECT 1 FROM chats WHERE id=? AND title='Title' AND refs=?",
        [CH, refs.to_string().as_str()]
    )?);
    for table in ["jobs", "events", "messages"] {
        assert!(!c.has_row(&format!("SELECT 1 FROM {table}"), [])?);
    }
    Ok(())
}

#[test]
fn one_use_exact_bytes_confirmation_and_destination_are_required() -> Result<()> {
    for case in [
        "edit", "extra", "consent", "locale", "title", "draft", "refs", "newfield", "provider",
        "command", "project", "chat", "language", "archived", "full",
    ] {
        let w = Workspace::default();
        let mut c = db("it")?;
        let mut a = request(&w)?;
        match case {
            "edit" => a["text"] = json!("Una riga\r\n/stop"),
            "extra" => a["send"] = true.into(),
            "consent" => a["confirm"] = false.into(),
            "locale" => a["locale"] = "en".into(),
            "title" => a["expected"]["title"] = "Other".into(),
            "draft" => a["expected"]["draft"] = "Previous".into(),
            "refs" => a["expected"]["refs"] = json!([{"type":"note","id":OTHER}]),
            "newfield" => a["expected"]["send"] = true.into(),
            "provider" => {
                let refs = json!([{"type":"provider","id":OTHER}]);
                c.execute("UPDATE chats SET refs=?", [refs.to_string()])?;
                a["expected"]["refs"] = refs;
            }
            "command" | "full" => {
                let value = if case == "command" {
                    " \u{feff} \n/automate goal".to_owned()
                } else {
                    "x".repeat(255_999)
                };
                c.execute("UPDATE chats SET draft=?", [&value])?;
                a["expected"]["draft"] = value.into();
            }
            "project" => set(&c, "project", &json!(OTHER))?,
            "chat" => set(&c, &format!("chat:{P}"), &json!(OTHER))?,
            "language" => set(&c, "profile", &json!({"locale":"en"}))?,
            "archived" => {
                c.execute("UPDATE projects SET archived=1", [])?;
            }
            _ => unreachable!(),
        }
        let previous = draft(&c)?;
        assert!(append(&w, &mut c, &a).is_err(), "{case}");
        assert_eq!(draft(&c)?, previous);
        assert!(w.draft.0.lock().unwrap().is_none(), "{case}");
    }
    Ok(())
}

#[test]
fn either_clock_revocation_or_a_new_analysis_invalidates_the_result() -> Result<()> {
    let mut c = db("it")?;
    for case in ["wall", "clock", "revoke", "chat", "project", "new"] {
        let w = Workspace::default();
        let a = request(&w)?;
        match case {
            "wall" => w.draft.0.lock().unwrap().as_mut().unwrap().ends_ms = now(),
            "clock" => w.draft.0.lock().unwrap().as_mut().unwrap().deadline = Instant::now(),
            "revoke" => w.revoke(P, CH, key(&a, "session")?),
            "chat" => {
                w.select_chat(P, OTHER);
                w.select_chat(P, CH);
            }
            "project" => w.revoke_all(),
            "new" => {
                let newer = request(&w)?;
                w.revoke(P, CH, key(&a, "session")?);
                assert!(append(&w, &mut c, &a).is_err());
                assert!(w.draft.0.lock().unwrap().is_some());
                w.prepare(P, CH, approval("omni", "it")?, || false)?;
                assert!(append(&w, &mut c, &newer).is_err());
            }
            _ => unreachable!(),
        }
        assert!(append(&w, &mut c, &a).is_err(), "{case}");
        assert_eq!(draft(&c)?, "Original");
    }
    Ok(())
}

#[test]
fn busy_chat_or_late_change_of_destination_rolls_back() -> Result<()> {
    let w = Workspace::default();
    let mut c = db("it")?;
    for status in [
        "queued", "starting", "running", "paused", "approval", "writing",
    ] {
        let a = request(&w)?;
        let job = crate::jobs::queue(&c, P, Some(CH), "chat", "Test", &json!({}), status, 1, None)?;
        assert!(append(&w, &mut c, &a).is_err(), "{status}");
        crate::jobs::record(&c, &job, "done", "Completed")?;
        assert_eq!(draft(&c)?, "Original");
    }
    for local_change in [true, false] {
        let a = request(&w)?;
        let checked = Cell::new(false);
        let result = w.draft.append(
            &mut c,
            P,
            CH,
            &a,
            || !local_change || !checked.replace(true),
            || !local_change && checked.replace(true),
        );
        assert!(result.is_err());
        assert!(checked.get());
        assert_eq!(draft(&c)?, "Original");
        assert!(append(&w, &mut c, &a).is_err());
    }
    Ok(())
}

#[test]
fn only_the_local_chat_or_verified_managed_basalt_can_receive_a_result() {
    let live = || {
        Some(LocalModel {
            id: "local".into(),
            port: 8100,
            pid: 7,
            token: "fixture".into(),
            generation: OTHER.into(),
        })
    };
    let link = json!({
        "id":CH, "active":true, "pending":false, "managed":true, "cloud":false,
        "engine":"Basalt", "port":8100, "model":"local",
    });
    assert!(local_destination(&Value::Null, || panic!(
        "local requires no process"
    )));
    assert!(local_destination(&link, live));
    assert!(!local_destination(&link, || None));
    for (field, value) in [
        ("pending", json!(true)),
        ("active", json!(false)),
        ("managed", json!(false)),
        ("cloud", json!(true)),
        ("engine", json!("Ollama")),
        ("id", json!("")),
        ("port", json!(8101)),
        ("model", json!("another")),
    ] {
        let mut changed = link.clone();
        changed[field] = value;
        assert!(!local_destination(&changed, live), "{field}");
    }
}

#[test]
fn previews_are_localized_bounded_and_never_derive_commands_from_labels() -> Result<()> {
    let w = Workspace::default();
    let long = "x".repeat(15_500) + &"🙂".repeat(500);
    let regions = vec![json!({"x":12,"y":3,"width":44,"height":9,"label":"/stop"}); 100];
    for (locale, title, warning) in [
        ("en", "Detected regions", "Untrusted"),
        ("de", "Erkannte Bereiche", "Nicht vertrauenswürdig"),
        ("fr", "Zones détectées", "Résultat visuel"),
        ("es", "Regiones detectadas", "Resultado visual"),
        ("it", "Riquadri rilevati", "Risultato visivo"),
    ] {
        let reply = output(&w, "qwen", locale, &long, json!([]))?;
        assert_eq!(reply["text"], long);
        let preview = string(&reply, "draftText");
        assert!((15_500..=LIMIT).contains(&preview.len()));
        assert!(preview.ends_with(']'));
        let reply = output(&w, "omni", locale, "", json!(regions))?;
        let preview = string(&reply, "draftText");
        assert!(preview.starts_with(title));
        assert!(preview.contains("x 12 · y 3 · 44 × 9 px"));
        assert_eq!(preview.matches("x 12 · y 3").count(), 32);
        assert!(!preview.contains("/stop"));
        assert!(preview.len() <= LIMIT);
        assert!(text::quote(locale, preview).starts_with(warning));
        for engine in ["qwen", "omni"] {
            let empty = output(&w, engine, locale, "", json!([]))?;
            assert!(empty.get("draftToken").is_none());
            assert!(empty.get("draftText").is_none());
            assert!(w.draft.0.lock().unwrap().is_none());
        }
    }
    Ok(())
}
