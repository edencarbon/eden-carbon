//! Synthetic, in-memory tests only. No transport, model, profile or device.
use super::*;
use crate::{
    parallel::history::Outcome,
    util::{DbQuery, set},
};
use rusqlite::params;
use std::cell::{Cell, RefCell};

fn scope() -> Scope {
    Scope {
        project: new_id(),
        chat: new_id(),
    }
}

fn target() -> Target {
    Target {
        model: "Example".into(),
        generation: new_id(),
        link: new_id(),
        context: 8192,
        parallel: 3,
        reasoning: "none".into(),
    }
}

fn config(s: &Scope) -> Value {
    let agents = (0..6)
        .map(|i| {
            json!({
                "role":format!("role-{i}"), "context":format!("only-{i}")
            })
        })
        .collect::<Vec<_>>();
    json!({"project":s.project,"chat":s.chat,"goal":"Test goal",
           "agents":agents,"limit":128,"budget":4000,"concurrency":3})
}

fn fixture() -> Result<(Connection, Scope, Plan)> {
    let c = Connection::open_in_memory()?;
    c.execute_batch(include_str!("../schema.sql"))?;
    init(&c)?;
    let s = scope();
    let space = new_id();
    c.execute("INSERT INTO spaces VALUES(?,'Test','folder',0)", [&space])?;
    c.execute(
        "INSERT INTO projects(id,space,name,created,modified) VALUES(?,?,'Team',1,1)",
        params![s.project, space],
    )?;
    c.execute(
        "INSERT INTO chats(id,project,title) VALUES(?,?,'Example')",
        params![s.chat, s.project],
    )?;
    set(&c, "project", &json!(s.project))?;
    set(&c, &format!("chat:{}", s.project), &json!(s.chat))?;
    let plan = plan::prepare(&s, &config(&s), &target(), s.check(&c)?, false)?;
    Ok((c, s, plan))
}

fn flight(s: &Scope) -> Flight {
    Flight {
        scope: s.clone(),
        target: target(),
        id: new_id(),
        ceiling: 80_000,
        cancelled: AtomicBool::new(false),
        wake: Notify::new(),
    }
}

#[test]
fn preview_is_the_exact_text_only_request_and_reserves_all_members() -> Result<()> {
    let s = scope();
    let t = target();
    let a = config(&s);
    let p = plan::prepare(&s, &a, &t, 80000, false)?;
    assert_eq!(p.agents.len(), 6);
    assert_eq!(p.reserved, p.agents.iter().map(|m| m.reserved).sum::<u64>());
    assert_eq!(p.concurrency, 3);
    for (i, m) in p.agents.iter().enumerate() {
        assert_eq!(m.reserved, m.prompt.len() as u64 + 64 + 128);
        let req = p.request(i);
        assert_eq!(req["messages"], json!([{"role":"user","content":m.prompt}]));
        assert_eq!(req["stream"], false);
        assert!(req.get("tools").is_none());
        assert!(req.get("user").is_none());
        assert!(!m.prompt.contains(&s.project) && !m.prompt.contains(&s.chat));
        for j in 0..6 {
            assert_eq!(m.prompt.contains(&format!("only-{j}")), i == j);
        }
    }
    for (field, val) in [
        ("goal", json!("🤖".repeat(1001))),
        ("concurrency", json!(4)),
        ("budget", json!(p.reserved - 1)),
        ("limit", json!(4097)),
        ("limit", json!(0)),
        ("agents", json!([])),
        ("agents", json!(vec![a["agents"][0].clone(); 65])),
        ("tools", json!([])),
        ("url", json!("invalid")),
    ] {
        let mut bad = a.clone();
        bad[field] = val;
        assert!(plan::prepare(&s, &bad, &t, 80000, false).is_err());
    }
    let mut exact = a.clone();
    exact["budget"] = json!(p.reserved);
    plan::prepare(&s, &exact, &t, p.reserved, false)?;
    assert!(plan::prepare(&s, &exact, &t, p.reserved - 1, false).is_err());
    let mut smaller = t.clone();
    smaller.context = p.agents[0].reserved - 1;
    assert!(plan::prepare(&s, &exact, &smaller, p.reserved, false).is_err());
    let mut edited = a.clone();
    edited["agents"][0]["tool"] = json!("hidden");
    assert!(plan::prepare(&s, &edited, &t, 80000, false).is_err());
    Ok(())
}

#[test]
fn approvals_are_one_shot_scoped_expiring_and_resident_bound() -> Result<()> {
    let s = scope();
    let t = target();
    let a = config(&s);
    let plan = plan::prepare(&s, &a, &t, 80000, false)?;
    let ticket = new_id();
    let approval = || Approval {
        ticket: ticket.clone(),
        scope: s.clone(),
        target: t.clone(),
        fingerprint: plan.digest().unwrap(),
        ceiling: 80000,
        epoch: 0,
        issued: Instant::now(),
        at: now(),
    };
    let mut slots = Slots {
        pending: Some(approval()),
        ..Default::default()
    };
    let mut confirm = a.clone();
    confirm["ticket"] = json!(ticket);
    assert!(slots.consume(&s, &confirm).is_err());
    assert!(slots.pending.is_none());
    confirm["consent"] = json!(true);
    slots.pending = Some(approval());
    assert!(slots.consume(&scope(), &confirm).is_err());
    let taken = slots.consume(&s, &confirm)?;
    let identical = plan::prepare(&s, &confirm, &t, 80000, true)?;
    taken.valid(&t, &identical, 80000, 0)?;
    assert!(slots.consume(&s, &confirm).is_err());
    let mut other = t.clone();
    other.link = new_id();
    assert!(taken.valid(&other, &identical, 80000, 0).is_err());
    other = t.clone();
    other.generation = new_id();
    assert!(taken.valid(&other, &identical, 80000, 0).is_err());
    assert!(taken.valid(&t, &identical, 80001, 0).is_err());
    assert!(taken.valid(&t, &identical, 80000, 1).is_err());
    confirm["agents"][2]["context"] = json!("Edited");
    let edited = plan::prepare(&s, &confirm, &t, 80000, true)?;
    assert!(taken.valid(&t, &edited, 80000, 0).is_err());
    let mut expired = approval();
    expired.at -= 120_001;
    assert!(expired.valid(&t, &plan, 80000, 0).is_err());
    let w = Workspace::default();
    let run = Arc::new(flight(&s));
    w.lock().pending = Some(expired);
    assert!(!w.uses_generation(&t.generation));
    w.lock().pending = Some(approval());
    assert!(w.uses_generation(&t.generation));
    w.lock().active = Some(run.clone());
    assert!(w.uses_generation(&run.target.generation));
    assert!(!w.uses_generation(&new_id()));
    w.revoke_project(&new_id());
    assert!(!run.cancelled.load(SeqCst));
    w.select_chat(&s.project, &s.chat);
    assert!(w.lock().pending.is_some());
    w.select_chat(&s.project, &new_id());
    assert!(w.lock().pending.is_none() && run.cancelled.load(SeqCst));
    assert!(w.uses_generation(&run.target.generation));
    w.release(&run);
    assert!(!w.uses_generation(&run.target.generation));
    Ok(())
}

#[test]
fn durable_interruption_counts_only_attempts_and_purge_cascades() -> Result<()> {
    let (db, s, plan) = fixture()?;
    let run = new_id();
    history::insert(&db, &run, &plan)?;
    assert!(history::insert(&db, &new_id(), &plan).is_err());
    assert!(history::read(&db, &new_id(), &run).is_err());
    assert!(history::list(&db, &new_id())?.is_empty());
    for idx in [2, 0, 1] {
        history::begin(&db, &s.project, &run, idx)?;
        assert!(history::begin(&db, &s.project, &run, idx).is_err());
    }
    let done = Outcome {
        text: "Completed".into(),
        input: Some(7),
        output: Some(0),
        partial: false,
    };
    history::record(&db, &s.project, &run, 2, &done)?;
    assert!(history::record(&db, &s.project, &run, 2, &done).is_err());
    history::record(
        &db,
        &s.project,
        &run,
        1,
        &Outcome {
            input: Some(7),
            ..Default::default()
        },
    )?;
    init(&db)?;
    let view = history::read(&db, &s.project, &run)?;
    assert_eq!(view["status"], "interrupted");
    assert_eq!(view["results"][0]["status"], "interrupted");
    assert_eq!(view["results"][1]["status"], "failed");
    assert_eq!(view["results"][2]["text"], "Completed");
    assert_eq!(view["results"][2]["output"], 0);
    assert!(view["results"][1]["output"].is_null());
    assert_eq!(view["used"], 7);
    assert_eq!(
        view["withheld"],
        plan.agents[0].reserved + plan.agents[1].reserved
    );
    assert_eq!(view["results"][5]["status"], "interrupted");
    assert_eq!(view["plan"]["goal"], "Test goal");
    init(&db)?;
    assert_eq!(view, history::read(&db, &s.project, &run)?);
    assert!(history::record(&db, &s.project, &run, 0, &done).is_err());
    db.execute("UPDATE projects SET archived=1 WHERE id=?", [&s.project])?;
    assert!(s.check(&db).is_err());
    db.execute("UPDATE projects SET archived=0 WHERE id=?", [&s.project])?;
    s.check(&db)?;
    assert_eq!(view, history::read(&db, &s.project, &run)?);
    db.execute("DELETE FROM chats WHERE project=?", [&s.project])?;
    db.execute("DELETE FROM projects WHERE id=?", [&s.project])?;
    assert!(!db.has_row("SELECT 1 FROM parallel_results", [])?);
    assert!(!db.has_row("SELECT 1 FROM parallel_runs", [])?);
    assert!(!db.has_row("PRAGMA foreign_key_check", [])?);
    Ok(())
}

#[test]
fn final_commit_and_cancel_cannot_rewrite_each_other() -> Result<()> {
    let (db, s, plan) = fixture()?;
    let run = new_id();
    history::insert(&db, &run, &plan)?;
    for index in (0..6).rev() {
        history::begin(&db, &s.project, &run, index)?;
        history::record(
            &db,
            &s.project,
            &run,
            index,
            &Outcome {
                text: index.to_string(),
                input: Some(9),
                output: Some(2),
                partial: index == 2,
            },
        )?;
    }
    history::finish(&db, &s.project, &run, "cancelled")?;
    let view = history::read(&db, &s.project, &run)?;
    assert_eq!(view["status"], "done");
    assert_eq!(view["done"], 6);
    assert_eq!(view["results"][2]["text"], "2");
    assert_eq!(view["results"][2]["partial"], true);
    assert_eq!(view["used"], 66);
    assert_eq!(view["withheld"], 0);
    let other = new_id();
    history::insert(&db, &other, &plan)?;
    history::begin(&db, &s.project, &other, 0)?;
    history::finish(&db, &s.project, &other, "cancelled")?;
    assert!(history::record(&db, &s.project, &other, 0, &Outcome::default()).is_err());
    let cancelled = history::read(&db, &s.project, &other)?;
    assert_eq!(cancelled["status"], "cancelled");
    assert_eq!(cancelled["withheld"], plan.agents[0].reserved);
    assert_eq!(history::list(&db, &s.project)?.len(), 2);
    Ok(())
}

#[test]
fn responses_reject_tool_calls_and_no_failure_includes_server_text() {
    let mut data = json!({"choices":[{"finish_reason":"length",
        "message":{"role":"assistant","content":"Plain text"}}],
        "usage":{"prompt_tokens":12,"completion_tokens":9}});
    let parsed = worker::decode(&data);
    assert!(parsed.partial && parsed.text == "Plain text" && parsed.output == Some(9));
    data["choices"][0]["message"]["tool_calls"] = json!([{"name":"never"}]);
    let invalid = worker::decode(&data);
    assert!(invalid.text.is_empty() && invalid.input == Some(12));
    data["choices"][0]["message"]["tool_calls"] = Value::Null;
    data["error"] = json!("Synthetic error detail");
    assert!(worker::decode(&data).text.is_empty());
    data["error"] = Value::Null;
    data["choices"][0]["message"]["content"] = json!("X".repeat(32 * 1024 + 1));
    assert!(worker::decode(&data).text.is_empty());
    let scrubbed = safe(anyhow::anyhow!("Synthetic error detail")).to_string();
    assert!(scrubbed.starts_with("PT-LOCAL") && !scrubbed.contains("Synthetic"));
}

#[test]
fn scheduler_caps_concurrency_refuses_late_outputs_and_stops_on_overrun() -> Result<()> {
    let (_, s, mut plan) = fixture()?;
    let run = flight(&s);
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_time()
        .build()?;
    rt.block_on(async {
        let active = Cell::new(0usize);
        let peak = Cell::new(0usize);
        let gate = tokio::sync::Barrier::new(3);
        let order = RefCell::new(Vec::new());
        let synthetic = |index: usize| {
            let (active, peak, gate) = (&active, &peak, &gate);
            async move {
                active.set(active.get() + 1);
                peak.set(peak.get().max(active.get()));
                gate.wait().await;
                active.set(active.get() - 1);
                Ok((index, Outcome::default()))
            }
        };
        tokio::time::timeout(
            Duration::from_secs(2),
            worker::supervise(
                &run,
                &plan,
                synthetic,
                || Ok(()),
                |i, _| {
                    order.borrow_mut().push(i);
                    Ok(())
                },
            ),
        )
        .await??;
        assert_eq!(peak.get(), 3);
        let mut indices = order.into_inner();
        indices.sort_unstable();
        assert_eq!(indices, vec![0, 1, 2, 3, 4, 5]);
        plan.concurrency = 1;
        let calls = Cell::new(0);
        let over = worker::supervise(
            &run,
            &plan,
            |idx| {
                calls.set(calls.get() + 1);
                async move {
                    Ok((
                        idx,
                        Outcome {
                            text: "Exceeded".into(),
                            output: Some(129),
                            ..Default::default()
                        },
                    ))
                }
            },
            || Ok(()),
            |_, out| {
                assert!(out.text.is_empty());
                Ok(())
            },
        )
        .await;
        assert!(over.is_err());
        assert_eq!(calls.get(), 1);
        let late = worker::supervise(
            &run,
            &plan,
            |idx| {
                let r = &run;
                async move {
                    r.cancel();
                    Ok((idx, Outcome::default()))
                }
            },
            || Ok(()),
            |_, _| panic!("cancelled output committed"),
        )
        .await;
        assert!(late.is_err());
        Ok::<(), anyhow::Error>(())
    })
}
