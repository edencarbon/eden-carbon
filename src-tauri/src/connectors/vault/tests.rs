//! Synthetic headers and an in-memory database only. No Service, HTTP,
//! sockets, profile files, OS credential APIs or background work.
use super::*;
use crate::util::set;
use reqwest::header::HeaderValue;
use std::{
    cell::{Cell, RefCell},
    collections::HashMap,
};

const ACCOUNT: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const PROJECT: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const SESSION: &str = "cccccccccccccccccccccccccccccccc";
const OTHER: &str = "dddddddddddddddddddddddddddddddd";
const FIRST: &str = "synthetic-only-A";
const SECOND: &str = "synthetic-only-B";

#[derive(Default)]
struct Memory {
    values: RefCell<HashMap<String, Zeroizing<Vec<u8>>>>,
    reads: Cell<usize>,
    unavailable: Cell<bool>,
}

impl Store for Memory {
    fn present(&self, target: &str) -> Result<bool> {
        ensure!(!self.unavailable.get(), UNAVAILABLE);
        Ok(self.values.borrow().contains_key(target))
    }

    fn read(&self, target: &str) -> Result<Zeroizing<Vec<u8>>> {
        self.reads.set(self.reads.get() + 1);
        ensure!(!self.unavailable.get(), UNAVAILABLE);
        self.values
            .borrow()
            .get(target)
            .map(|key| Zeroizing::new(key.to_vec()))
            .context(MISSING)
    }

    fn write(&self, target: &str, key: &[u8]) -> Result<()> {
        ensure!(!self.unavailable.get(), UNAVAILABLE);
        self.values
            .borrow_mut()
            .insert(target.to_owned(), Zeroizing::new(key.to_vec()));
        Ok(())
    }

    fn forget(&self, target: &str) -> Result<()> {
        ensure!(!self.unavailable.get(), UNAVAILABLE);
        self.values.borrow_mut().remove(target);
        Ok(())
    }
}

fn database() -> Result<Connection> {
    let db = Connection::open_in_memory()?;
    db.execute_batch(
        "CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
         CREATE TABLE projects(id TEXT PRIMARY KEY, archived INTEGER NOT NULL);",
    )?;
    db.execute("INSERT INTO projects VALUES(?,0),(?,0)", [PROJECT, OTHER])?;
    set(&db, "profile", &json!({"id":ACCOUNT}))?;
    set(&db, "project", &json!(PROJECT))?;
    Ok(db)
}

fn args(engine: &str, resource: &str) -> Value {
    json!({"engine":engine, "resource":resource, "project":PROJECT, "chat":OTHER})
}

fn remember(a: &Value) -> Value {
    let mut op = a.clone();
    op["id"] = json!(SESSION);
    op["consent"] = json!(true);
    op
}

fn reuse(a: &Value) -> Value {
    let mut op = a.clone();
    op["consent"] = json!(true);
    op["authorized"] = json!(true);
    op["useSaved"] = json!(true);
    op
}

fn info(a: &Value, raw: &str, verified: bool) -> Result<ConnectionInfo> {
    // Constructor only validates fields. No API connection is attempted.
    let mut entry = ConnectionInfo::new(&json!({
        "engine":"Basalt", "port":8080, "model":"fixture"
    }))?;
    entry.id = SESSION.into();
    entry.engine = string(a, "engine").into();
    entry.resource = string(a, "resource").into();
    entry.port = 0;
    entry.model.clear();
    let mut header = match entry.engine.as_str() {
        "OpenAI" | "OpenRouter" => HeaderValue::from_str(&format!("Bearer {raw}"))?,
        _ => HeaderValue::from_str(raw)?,
    };
    header.set_sensitive(true);
    entry.auth = Some(header);
    entry.pending = !verified;
    if verified {
        entry.tested = 1;
        entry.models = vec!["synthetic-model".into()];
    }
    Ok(entry)
}

#[test]
fn explicit_save_reuse_replace_and_forget_return_only_confirmation() -> Result<()> {
    for (provider, resource) in [
        ("Anthropic", ""),
        ("OpenAI", ""),
        ("OpenRouter", ""),
        ("Gemini", ""),
        ("Azure OpenAI", "first-lab"),
    ] {
        let db = database()?;
        let store = Memory::default();
        let base = args(provider, resource);
        let mut save = remember(&base);
        let mut reuse = reuse(&base);
        if !resource.is_empty() {
            reuse["deployment"] = json!("another-deployment");
        }
        let first = info(&base, FIRST, true)?;
        let second = info(&base, SECOND, true)?;
        let status = || action(&store, &db, "connection.saved", &base, None);
        assert_eq!(status()?, json!({"saved":false}));
        save["replace"] = json!(true);
        assert!(action(&store, &db, "connection.remember", &save, Some(&first)).is_err());
        save["replace"] = json!(false);
        assert_eq!(
            action(&store, &db, "connection.remember", &save, Some(&first))?,
            json!({"saved":true})
        );
        assert_eq!(status()?, json!({"saved":true}));
        assert_eq!(store.reads.get(), 0);
        assert!(action(&store, &db, "connection.remember", &save, Some(&second)).is_err());
        let build = |raw: &str| info(&base, raw, false);
        let pending = session_with(&store, &db, &reuse, build)?;
        assert!(pending.pending && !pending.active && pending.models.is_empty());
        assert_eq!(pending.auth, first.auth);
        assert!(!pending.describe().to_string().contains(FIRST));
        assert_eq!(store.reads.get(), 1);
        save["replace"] = json!(true);
        action(&store, &db, "connection.remember", &save, Some(&second))?;
        let pending = session_with(&store, &db, &reuse, build)?;
        assert_eq!(pending.auth, second.auth);
        assert_eq!(store.values.borrow().len(), 1);
        let mut remove = base.clone();
        assert!(action(&store, &db, "connection.forget", &remove, None).is_err());
        remove["consent"] = json!(true);
        for _ in 0..2 {
            assert_eq!(
                action(&store, &db, "connection.forget", &remove, None)?,
                json!({"saved":false})
            );
        }
        assert_eq!(status()?, json!({"saved":false}));
        assert!(session_with(&store, &db, &reuse, build).is_err());
        assert_eq!(pending.auth, second.auth); // Forgetting is independent of disconnect.
        assert_eq!(
            db.query_row("SELECT count(*) FROM settings", [], |r| r.get::<_, i64>(0))?,
            2
        );
        assert_eq!(setting(&db, "profile"), json!({"id":ACCOUNT}));
        assert_eq!(setting(&db, "project"), json!(PROJECT));
    }
    Ok(())
}

#[test]
fn scope_follows_profile_active_project_provider_and_azure_resource() -> Result<()> {
    let db = database()?;
    let store = Memory::default();
    let base = args("Azure OpenAI", "first-lab");
    let other = args("Azure OpenAI", "second-lab");
    let active = info(&base, FIRST, true)?;
    action(
        &store,
        &db,
        "connection.remember",
        &remember(&base),
        Some(&active),
    )?;
    let stored = |a: &Value| action(&store, &db, "connection.saved", a, None);
    assert_eq!(stored(&other)?, json!({"saved":false}));
    assert_eq!(stored(&args("OpenAI", ""))?, json!({"saved":false}));
    assert!(stored(&args("OpenAI", "first-lab")).is_err());
    assert!(stored(&args("Azure OpenAI", "a.invalid/path")).is_err());
    assert!(stored(&args("Basalt", "")).is_err());
    assert!(
        action(
            &store,
            &db,
            "connection.remember",
            &remember(&other),
            Some(&active)
        )
        .is_err()
    );
    assert!(session_with(&store, &db, &reuse(&base), |raw| info(&other, raw, false)).is_err());
    let target = Scope::checked(&db, &base)?.target;
    for private in [ACCOUNT, PROJECT, SESSION, "first-lab", FIRST] {
        assert!(!target.contains(private));
    }
    set(&db, "profile", &json!({"id":OTHER}))?;
    assert_eq!(stored(&base)?, json!({"saved":false}));
    set(&db, "profile", &json!({"id":ACCOUNT}))?;
    set(&db, "project", &json!(OTHER))?;
    assert!(stored(&base).is_err());
    let mut moved = base.clone();
    moved["project"] = json!(OTHER);
    assert_eq!(stored(&moved)?, json!({"saved":false}));
    set(&db, "project", &json!(PROJECT))?;
    assert_eq!(stored(&base)?, json!({"saved":true}));
    db.execute("UPDATE projects SET archived=1 WHERE id=?", [PROJECT])?;
    assert!(stored(&base).is_err());
    Ok(())
}

#[test]
fn consent_and_catalog_session_are_required_before_access() -> Result<()> {
    let db = database()?;
    let store = Memory::default();
    let base = args("OpenAI", "");
    let save = remember(&base);
    let active = info(&base, FIRST, true)?;
    let reject = |a: &Value, entry: &ConnectionInfo| {
        let failure = action(&store, &db, "connection.remember", a, Some(entry)).unwrap_err();
        assert!(!failure.to_string().contains(FIRST));
        assert!(store.values.borrow().is_empty());
    };
    for (name, value) in [
        ("id", json!(OTHER)),
        ("consent", json!(false)),
        ("replace", json!("yes")),
        ("key", json!(FIRST)),
        ("engine", json!("Anthropic")),
        ("url", json!("untrusted")),
    ] {
        let mut edited = save.clone();
        edited[name] = value;
        reject(&edited, &active);
    }
    let mut changed = active.clone();
    changed.pending = true;
    reject(&save, &changed);
    changed = active.clone();
    changed.tested = 0;
    reject(&save, &changed);
    changed = active.clone();
    changed.models.clear();
    reject(&save, &changed);
    changed = active.clone();
    changed.auth = None;
    reject(&save, &changed);
    changed = active.clone();
    changed.port = 8080;
    reject(&save, &changed);
    changed = active.clone();
    changed.auth.as_mut().unwrap().set_sensitive(false);
    reject(&save, &changed);
    changed.auth = info(&args("Anthropic", ""), FIRST, true)?.auth;
    reject(&save, &changed);

    for (field, value) in [
        ("authorized", json!(false)),
        ("consent", json!(false)),
        ("useSaved", json!("true")),
        ("key", json!("")),
        ("key", json!(FIRST)),
        ("host", json!("untrusted")),
    ] {
        let mut op = reuse(&base);
        op[field] = value;
        assert!(session_with(&store, &db, &op, |_| panic!("unexpected build")).is_err());
    }
    assert_eq!(store.reads.get(), 0);
    Ok(())
}

#[test]
fn storage_limit_and_failures_never_truncate_or_fall_back() -> Result<()> {
    let db = database()?;
    let store = Memory::default();
    let base = args("Anthropic", "");
    let op = remember(&base);
    assert!(validate(b"short").is_err());
    assert!(validate(b"split\nheader").is_err());
    assert!(validate(b"key-with spaces").is_err());
    assert!(validate(&[0x80; 8]).is_err());
    let long = "x".repeat(MAX + 1);
    let oversized = info(&base, &long, true)?;
    assert_eq!(
        action(&store, &db, "connection.remember", &op, Some(&oversized))
            .unwrap_err()
            .to_string(),
        LONG
    );
    assert!(store.values.borrow().is_empty());

    let max = "x".repeat(MAX);
    action(
        &store,
        &db,
        "connection.remember",
        &op,
        Some(&info(&base, &max, true)?),
    )?;
    let key = Scope::checked(&db, &base)?.target;
    assert_eq!(store.values.borrow()[&key].len(), MAX);
    store
        .values
        .borrow_mut()
        .insert(key, Zeroizing::new(b"bad\nheader".to_vec()));
    assert!(session_with(&store, &db, &reuse(&base), |_| panic!("invalid blob")).is_err());
    store.unavailable.set(true);
    assert!(action(&store, &db, "connection.saved", &base, None).is_err());
    assert!(session_with(&store, &db, &reuse(&base), |_| panic!("unavailable vault")).is_err());
    let before = store.reads.get();
    let mut direct = reuse(&base);
    direct.as_object_mut().unwrap().remove("useSaved");
    direct["key"] = json!("x".repeat(4096));
    let entry = session_with(&store, &db, &direct, |raw| info(&base, raw, false))?;
    assert_eq!(entry.auth.as_ref().unwrap().as_bytes().len(), 4096);
    assert_eq!(store.reads.get(), before);
    Ok(())
}
