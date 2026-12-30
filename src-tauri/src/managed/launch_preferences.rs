//! Profile-local launch settings. These are suggestions for a manual start.
//! Only the exact global plan and a separate project grant can start at open.
use super::{BASALT_RUNTIME, Plan, hybrid, integrity::Candidate};
use crate::util::{set, setting};
use anyhow::Result;
use rusqlite::{Connection, Transaction};
use serde_json::{Value, json};

fn key(id: &str) -> String {
    format!("managedBasaltLast:{id}")
}

fn canonical(value: &Value) -> Option<Plan> {
    let plan = Plan::read(value).ok()?;
    (plan.save() == *value).then_some(plan)
}

fn legacy_window(db: &Connection) -> bool {
    let runtime = setting(db, "managedBasaltRuntime");
    runtime.is_null() || runtime == "Basalt-0.11.0"
}

// Called in the same transaction as the successful binding. A failed
// service choice, cancellation or preflight never replaces a good plan.
pub(crate) fn record(tx: &Transaction<'_>, prefs: &Value, is_hybrid: bool) -> Result<()> {
    let Some(plan) = canonical(prefs) else {
        return Ok(());
    };
    if is_hybrid {
        hybrid::check(&plan)?;
    }
    let previous = setting(tx, "managedBasalt");
    if previous != *prefs {
        tx.execute("DELETE FROM settings WHERE key GLOB 'managedAuto:*'", [])?;
    }
    // On the first switch after an upgrade, preserve the old global
    // choice before overwriting it. Its architecture is only known
    // when its verified catalog entry is visible again.
    if let Some(old) = canonical(&previous)
        && old.id != plan.id
        && setting(tx, &key(&old.id)).is_null()
    {
        let mut archived = old.save();
        if old.context == 8192 && legacy_window(tx) {
            archived["legacyWindow"] = json!(true);
        }
        set(tx, &key(&old.id), &archived)?;
    }
    set(tx, &key(&plan.id), prefs)?;
    set(tx, "managedBasalt", prefs)?;
    set(tx, "managedBasaltRuntime", &json!(BASALT_RUNTIME))
}

pub(super) fn read(
    db: &Connection,
    items: &[Candidate],
    saved: &Value,
    auto_start: bool,
) -> (Plan, Vec<Option<Plan>>) {
    let global = canonical(saved);
    let legacy = !auto_start && legacy_window(db);
    let mut selected = None;
    let mut last = Vec::with_capacity(items.len());
    for item in items {
        let current = global.as_ref().filter(|plan| plan.id == item.id);
        let (plan, forced) = if let Some(plan) = current {
            (Some(plan.clone()), legacy)
        } else {
            let mut value = setting(db, &key(&item.id));
            let old = value["legacyWindow"] == true;
            if old && let Some(fields) = value.as_object_mut() {
                fields.remove("legacyWindow");
            }
            (canonical(&value), old)
        };
        let mut plan =
            plan.filter(|plan| plan.id == item.id && (!item.hybrid || hybrid::check(plan).is_ok()));
        if current.is_some() || global.is_none() && items.len() == 1 {
            selected = Some(plan.clone().unwrap_or_else(|| Plan {
                id: item.id.clone(),
                parallel: 1,
                context: if item.hybrid {
                    hybrid::DEFAULT_CONTEXT
                } else {
                    8192
                },
                reasoning: if item.hybrid { "high" } else { "none" }.into(),
            }));
        }
        // Legacy Nano only offered 8K. Suggest the new window for a manual
        // start, but never claim that a 100K launch has already succeeded.
        if item.hybrid && forced && plan.as_ref().is_some_and(|p| p.context == 8192) {
            if let Some(active) = &mut selected
                && active.id == item.id
            {
                active.context = hybrid::DEFAULT_CONTEXT;
            }
            plan = None;
        }
        last.push(plan);
    }
    let plan = selected.unwrap_or_else(|| Plan {
        id: String::new(),
        parallel: 1,
        context: 8192,
        reasoning: "none".into(),
    });
    (plan, last)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{managed::autostart, util::new_id};

    fn profile() -> Result<Connection> {
        let db = Connection::open_in_memory()?;
        db.execute_batch("CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT)")?;
        Ok(db)
    }

    fn item(hash: &str, hybrid: bool) -> Candidate {
        Candidate {
            id: hash.repeat(64),
            name: "same label".into(),
            path: Default::default(),
            bytes: 42,
            hybrid,
        }
    }

    fn loaded(db: &Connection, value: &Value, hybrid: bool) -> Result<()> {
        let tx = db.unchecked_transaction()?;
        record(&tx, value, hybrid)?;
        tx.commit()?;
        Ok(())
    }

    fn view(db: &Connection, items: &[Candidate], project: &str) -> (Value, Vec<Value>) {
        let saved = setting(db, "managedBasalt");
        let (selected, last) = read(db, items, &saved, autostart::allowed(db, project, &saved));
        (
            selected.save(),
            last.into_iter()
                .map(|plan| plan.map_or(Value::Null, |v| v.save()))
                .collect(),
        )
    }

    #[test]
    fn successful_plans_follow_the_digest_across_projects_but_not_profiles() -> Result<()> {
        let db = profile()?;
        let items = [item("a", false), item("b", true)];
        let (p, other) = (new_id(), new_id());
        let first = json!({"id":items[0].id,"context":8192,"parallel":3,"reasoning":"medium"});
        let second = json!({"id":items[1].id,"context":32768,"parallel":1,"reasoning":"none"});
        // A pre-upgrade profile has only its global plan.
        set(&db, "managedBasalt", &first)?;
        autostart::rearm(&db, &p, &Plan::read(&first)?)?;
        assert_eq!(view(&db, &items, &other).1[0], first);
        assert!(!autostart::allowed(&db, &other, &first));
        let tx = db.unchecked_transaction()?;
        record(&tx, &second, true)?;
        tx.rollback()?;
        assert_eq!(view(&db, &items, &p).0, first);
        assert!(view(&db, &items, &p).1[1].is_null());
        assert!(autostart::allowed(&db, &p, &first));

        loaded(&db, &second, true)?;
        assert!(setting(&db, &format!("managedAuto:{p}")).is_null());
        assert_eq!(setting(&db, "managedBasalt"), second);
        let (selected, last) = view(&db, &items, &other);
        assert_eq!(selected, second);
        assert_eq!(last[0], first);
        assert_eq!(last[1], second);
        assert!(view(&profile()?, &items, &p).1.iter().all(Value::is_null));
        let mut changed = first.clone();
        changed["context"] = json!(65536);
        loaded(&db, &changed, false)?;
        assert_eq!(view(&db, &items, &p).1, [changed, second]);
        Ok(())
    }

    #[test]
    fn nano_offers_the_full_window_but_defaults_to_a_smaller_manual_start() -> Result<()> {
        let db = profile()?;
        let project = new_id();
        let items = [item("a", true)];
        let (initial, last) = read(&db, &items, &Value::Null, false);
        assert_eq!(initial.context, 100000);
        assert!(last[0].is_none());
        let choice = items[0].view(&initial);
        assert_eq!(choice["contextLimit"], 1048576);
        assert_eq!(choice["modelContext"], 1048576);
        assert_eq!(
            choice["contextMiB"],
            json!([
                20480, 20544, 20672, 20928, 21198, 21440, 22464, 24512, 28608
            ])
        );
        assert_eq!(choice["requiredMiB"], 21198);
        let mut explicit = initial.save();
        explicit["context"] = json!(1048576);
        loaded(&db, &explicit, true)?;
        assert_eq!(view(&db, &items, &project).1[0], explicit);
        assert!(!autostart::allowed(&db, &project, &explicit));
        Ok(())
    }

    #[test]
    fn a_forced_hybrid_window_is_not_a_manual_choice_or_a_larger_grant() -> Result<()> {
        let db = profile()?;
        let (p, other) = (new_id(), new_id());
        let items = [item("a", true), item("b", false)];
        let old = json!({"id":items[0].id,"context":8192,"parallel":1,"reasoning":"none"});
        assert_eq!(view(&db, &items[..1], &p).0["context"], 100000);
        set(&db, "managedBasalt", &old)?;
        autostart::rearm(&db, &p, &Plan::read(&old)?)?;
        for runtime in [Value::Null, json!("Basalt-0.11.0")] {
            set(&db, "managedBasaltRuntime", &runtime)?;
            assert_eq!(view(&db, &items, &p).0, old);
            assert_eq!(view(&db, &items, &p).1[0], old);
            let (proposed, last) = view(&db, &items, &other);
            assert_eq!(proposed["context"], 100000);
            assert_eq!(proposed["reasoning"], "none");
            assert!(last[0].is_null());
            assert!(autostart::allowed(&db, &p, &old));
        }
        let dense = json!({"id":items[1].id,"context":16384,"parallel":2,"reasoning":"medium"});
        loaded(&db, &dense, false)?;
        assert!(view(&db, &items, &p).1[0].is_null());
        // Explicit 8K on the new runtime must survive a round trip.
        loaded(&db, &old, true)?;
        autostart::rearm(&db, &p, &Plan::read(&old)?)?;
        loaded(&db, &old, true)?;
        assert!(autostart::allowed(&db, &p, &old));
        assert_eq!(view(&db, &items, &other).0, old);
        loaded(&db, &dense, false)?;
        assert_eq!(view(&db, &items, &p).1[0], old);
        Ok(())
    }

    #[test]
    fn malformed_or_incompatible_preferences_are_never_returned() -> Result<()> {
        let db = profile()?;
        let items = [item("a", true)];
        let p = new_id();
        let valid = json!({"id":items[0].id,"context":32768,"parallel":1,"reasoning":"high"});
        for (field, bad) in [
            ("id", json!("b".repeat(64))),
            ("id", json!("bad")),
            ("context", json!(1)),
            ("parallel", json!(2)),
            ("reasoning", json!("medium")),
            ("private", json!("synthetic")),
        ] {
            let mut plan = valid.clone();
            plan[field] = bad;
            set(&db, &key(&items[0].id), &plan)?;
            let (selected, last) = view(&db, &items, &p);
            assert!(last[0].is_null(), "{field}");
            assert_eq!(selected["context"], 100000);
        }
        set(&db, &key(&items[0].id), &valid)?;
        assert_eq!(view(&db, &items, &p).1[0], valid);
        loaded(&db, &valid, true)?;
        let mut bad = valid.clone();
        bad["parallel"] = json!(2);
        assert!(loaded(&db, &bad, true).is_err());
        assert_eq!(setting(&db, "managedBasalt"), valid);
        assert_eq!(setting(&db, &key(&items[0].id)), valid);
        Ok(())
    }
}
