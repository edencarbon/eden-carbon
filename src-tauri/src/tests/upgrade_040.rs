//! Open the pre-upgrade schema on disk. No production installer, system
//! profile, provider, inference engine or previously installed app is used.
use crate::{
    Service,
    util::{DbQuery, hash, rows},
};
use anyhow::Result;
use rusqlite::{Connection, params};
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Arc, atomic::Ordering},
    time::Duration,
};

// Frozen copy of f400075:src-tauri/src/schema.sql. Do not generate the old
// archive with store::init or the schema of the version under test.
const SCHEMA: &str = include_str!("../../../tests/fixtures/upgrade-0.4.0.sql");
const SPACE: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const PROJECT: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const CHAT: &str = "cccccccccccccccccccccccccccccccc";
const NOTE: &str = "dddddddddddddddddddddddddddddddd";
const USER: &str = "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const ANSWER: &str = "ffffffffffffffffffffffffffffffff";
const DRAFT: &str = "Unsent draft — 東京\nLine two.";
const REPLY: &str = "Original local answer Ω";
const TITLE: &str = "Migration";
const TEXT: [&str; 3] = ["Archivedalpha", "Archivedbeta", "Caffè corrente — Ω"];

// Match the old Markdown format, including the original modification time.
// A current renderer change should not rewrite or invalidate this file.
fn markdown(rev: usize) -> String {
    format!(
        "---\nid: {NOTE}\nprogetto_id: {PROJECT}\nspazio_id: {SPACE}\ntipo: note\ntitle: \"{TITLE}\"\nversione: {rev}\naggiornato: 2026-01-01T00:00:0{rev}+00:00\n---\n\n# {TITLE}\n\n{}\n",
        TEXT[rev - 1]
    )
}

fn old_rows(db: &Connection) -> Result<Vec<Vec<Value>>> {
    [
        "SELECT key,value FROM settings ORDER BY key",
        "SELECT id,name,icon,private FROM spaces ORDER BY id",
        "SELECT id,space,name,created,modified,archived,favorite,data FROM projects ORDER BY id",
        "SELECT id,project,title,draft,created,modified,refs FROM chats ORDER BY id",
        "SELECT seq,id,chat,role,text,created,status,meta FROM messages ORDER BY seq",
        "SELECT id,project,title,content,kind,modified,rev,hash,excluded,favorite,archived FROM notes ORDER BY id",
        "SELECT id,project,kind,name,modified,rev,data FROM objects ORDER BY id",
        "SELECT id,rev,modified,data FROM versions ORDER BY id,rev",
        "SELECT rowid,id,project,title,content FROM search ORDER BY rowid",
    ]
    .iter()
    .map(|sql| rows(db,sql,[]))
    .collect()
}

fn prior_versions(db: &Connection) -> Result<Vec<Value>> {
    rows(
        db,
        "SELECT id,rev,modified,data FROM versions WHERE id=? AND rev<=2 ORDER BY rev",
        [NOTE],
    )
}

struct Legacy {
    root: PathBuf,
    file: PathBuf,
    original: Vec<Vec<Value>>,
    history: Vec<Value>,
    _temp: tempfile::TempDir,
}

impl Legacy {
    fn create() -> Result<Self> {
        let temp = tempfile::tempdir()?;
        let root = temp.path().join("QA è").join("Dati");
        let memory = root
            .join("Biblioteca")
            .join("10 Spazi")
            .join("QA-aaaaaaaa")
            .join("Test-bbbbbbbb")
            .join("Memoria");
        fs::create_dir_all(&memory)?;
        let file = memory.join(format!("{NOTE}.md"));
        fs::write(&file, markdown(3))?;
        let mut db = Connection::open(root.join("carbon.sqlite"))?;
        db.execute_batch(SCHEMA)?;
        let tx = db.transaction()?;
        assert!(!tx.has_row(
            "SELECT 1 FROM sqlite_schema WHERE name IN ('daily_plans','daily_results','context_controls','model_relocation')", []
        )?);
        let profile = json!({"id":"00000000000000000000000000000001","name":"QA","locale":"it",
            "theme":"dark","offline":true,"mode":"simple","zoom":100,"start":"chat"});
        for (k, v) in [
            ("profile".to_owned(), profile),
            ("project".to_owned(), json!(PROJECT)),
            (format!("chat:{PROJECT}"), json!(CHAT)),
            ("intro".to_owned(), json!(true)),
        ] {
            tx.execute(
                "INSERT INTO settings(key,value) VALUES(?,?)",
                params![k, v.to_string()],
            )?;
        }
        tx.execute("INSERT INTO spaces VALUES(?,'QA','book',0)", [SPACE])?;
        tx.execute(
            "INSERT INTO projects(id,space,name,created,modified) VALUES(?,?,'Test',1,3)",
            [PROJECT, SPACE],
        )?;
        // A 0.4.0 schedule object is user content, never a 0.5.0 grant.
        let schedule = json!({"enabled":true,"time":"10:00","zone":"Europe/Rome"});
        tx.execute(
            "INSERT INTO objects(id,project,kind,name,modified,rev,data)
            VALUES('11111111111111111111111111111111',?,'schedule','Saved schedule',3,1,?)",
            params![PROJECT, schedule.to_string()],
        )?;
        let refs = json!([{"id":NOTE,"type":"note"}]);
        tx.execute("INSERT INTO chats(id,project,title,draft,created,modified,refs) VALUES(?,?,'Thread',?,1,3,?)",
            params![CHAT,PROJECT,DRAFT,refs.to_string()])?;
        // 0.4.0 stores usage on the assistant message. This answer reaches
        // exactly 75% of the original 1024-token context window.
        let metrics = json!({"engine":"llama.cpp b13665","backend":"cpu","prompt":760,
            "output":8,"total":768,"estimated":false,"context":1024});
        tx.execute(
            "INSERT INTO messages(id,chat,role,text,created,status,meta) VALUES
            (?1,?2,'user','First question',1,'done','{\"refs\":[]}'),
            (?3,?2,'assistant',?4,2,'done',?5)",
            params![USER, CHAT, ANSWER, REPLY, metrics.to_string()],
        )?;
        for rev in 1..=2_usize {
            let item = json!({"id":NOTE,"title":TITLE,"content":TEXT[rev-1],"kind":"note",
                "modified":rev,"rev":rev,"hash":hash(markdown(rev).as_bytes()),
                "favorite":1,"archived":0,"excluded":0});
            // The old versions.modified field records when the revision was
            // replaced. Its embedded data.modified is the original timestamp.
            tx.execute(
                "INSERT INTO versions(id,rev,modified,data) VALUES(?,?,?,?)",
                params![NOTE, rev as i64, (rev + 1) as i64, item.to_string()],
            )?;
        }
        tx.execute(
            "INSERT INTO notes(id,project,title,content,kind,modified,rev,hash,favorite)
            VALUES(?,?,?,?,'note',3,3,?,1)",
            params![NOTE, PROJECT, TITLE, TEXT[2], hash(markdown(3).as_bytes())],
        )?;
        tx.execute(
            "INSERT INTO search(id,project,title,content) VALUES(?,?,?,?)",
            [NOTE, PROJECT, TITLE, TEXT[2]],
        )?;
        tx.commit()?;
        let original = old_rows(&db)?;
        let history = prior_versions(&db)?;
        db.close().map_err(|(_, e)| e)?;
        Ok(Self {
            root,
            file,
            original,
            history,
            _temp: temp,
        })
    }

    fn assert_unchanged(&self, app: &Service) -> Result<()> {
        assert_eq!(fs::read(&self.file)?, markdown(3).as_bytes());
        let db = app.conn()?;
        assert_eq!(old_rows(&db)?, self.original);
        assert_eq!(
            db.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))?,
            1
        );
        assert_eq!(
            db.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))?,
            "ok"
        );
        assert!(!db.has_row("PRAGMA foreign_key_check", [])?);
        Ok(())
    }
}

struct Session(Arc<Service>);

impl Session {
    fn open(root: &Path) -> Result<Self> {
        let app = Service::open(
            root.to_owned(),
            root.join("no-engine"),
            false,
            Box::new(|_| {}),
        )?;
        let session = Self(app);
        assert!(session.0.offline.load(Ordering::Acquire));
        Ok(session)
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.0.close();
        let stopped = self.0.wait_for_worker_exit(Duration::from_secs(8));
        if !std::thread::panicking() {
            assert!(
                stopped,
                "The previous service must release its archive before reopening"
            );
        }
    }
}

fn verify_legacy_state(app: &Arc<Service>) -> Result<Value> {
    let snap = app.snapshot()?;
    assert_eq!(snap["profile"]["locale"], "it");
    assert_eq!(snap["profile"]["offline"], true);
    assert_eq!(snap["objects"][0]["kind"], "schedule");
    assert_eq!(snap["objects"][0]["data"]["enabled"], true);
    assert_eq!(snap["project"], PROJECT);
    assert_eq!(snap["chat"], CHAT);
    assert_eq!(snap["chats"][0]["draft"], DRAFT);
    assert_eq!(snap["messages"][0]["id"], USER);
    assert_eq!(snap["messages"][1]["text"], REPLY);
    assert_eq!(snap["usage"], 768);
    assert_eq!(snap["usageEstimated"], false);
    assert_eq!(snap["notes"][0]["favorite"], 1);
    let note = json!({"project":PROJECT,"id":NOTE,"rev":3});
    assert_eq!(app.dispatch("note.read", &note)?["content"], TEXT[2]);
    let attachment = app.dispatch(
        "references",
        &json!({"project":PROJECT,"refs":snap["chats"][0]["refs"]}),
    )?;
    assert_eq!(attachment[0]["text"], TEXT[2]);
    let find = |q: &str| app.dispatch("search", &json!({"project":PROJECT,"q":q}));
    assert_eq!(find("caffe")?["notes"][0]["id"], NOTE);
    assert_eq!(find("Archivedalpha")?["notes"], json!([]));
    let history = app.dispatch("note.history", &note)?;
    assert_eq!(history["items"][0]["rev"], 2);
    assert_eq!(history["items"][0]["modified"], 2);
    assert_eq!(history["items"][1]["rev"], 1);
    assert_eq!(history["more"], false);
    for rev in 1..=2_usize {
        let row = app.dispatch(
            "note.history",
            &json!({"project":PROJECT,"id":NOTE,"rev":3,"version":rev}),
        )?;
        assert_eq!(row["content"], TEXT[rev - 1]);
    }
    Ok(snap)
}

fn no_new_permissions(app: &Arc<Service>) -> Result<()> {
    let scope = json!({"project":PROJECT});
    assert!(app.connection_info(PROJECT).is_null());
    let remote = app.dispatch("remote.status", &scope)?;
    assert_eq!(remote["running"], false);
    assert_eq!(remote["sessions"], json!([]));
    assert_eq!(
        app.dispatch("storage.moveStatus", &scope)?,
        json!({"record":null,"running":null})
    );
    let daily = app.dispatch("daily.read", &scope)?;
    assert_eq!(daily["enabled"], false);
    assert_eq!(daily["rev"], 0);
    assert!(daily["next"].is_null());
    assert_eq!(daily["history"], json!([]));
    let schedule =
        json!({"project":PROJECT,"rev":0,"enabled":true,"time":"10:00","zone":"Europe/Rome"});
    assert!(app.dispatch("daily.configure", &schedule).is_err());
    let once = json!({"project":PROJECT,"rev":0,"day":daily["yesterday"],"consent":false});
    assert!(app.dispatch("daily.run", &once).is_err());
    app.daily_tick()?;
    let db = app.conn()?;
    assert!(!db.has_row(
        "SELECT 1 FROM daily_plans UNION ALL SELECT 1 FROM daily_results
         UNION ALL SELECT 1 FROM model_relocation UNION ALL SELECT 1 FROM jobs",
        []
    )?);
    Ok(())
}

#[test]
fn existing_archive_opens_without_grants_and_revocation_survives_restart() -> Result<()> {
    let fixture = Legacy::create()?;
    let request = json!({"project":PROJECT,"chat":CHAT,"through":ANSWER,"revision":0});
    let (source, mut reuse) = {
        let session = Session::open(&fixture.root)?;
        let app = &session.0;
        let snap = verify_legacy_state(app)?;
        no_new_permissions(app)?;
        fixture.assert_unchanged(app)?;
        assert_eq!(snap["contextSummary"]["revision"], 0);
        assert_eq!(snap["contextSummary"]["through"], ANSWER);
        let preview = app.dispatch("context.read", &request)?;
        assert_eq!(preview["items"][0]["id"], USER);
        assert_eq!(preview["items"][1]["text"], REPLY);
        let source = json!({"project":PROJECT,"chat":CHAT,"through":ANSWER,"revision":0,
            "id":ANSWER,"digest":preview["digest"]});
        assert_eq!(app.dispatch("context.source", &source)?["text"], REPLY);
        let reuse = json!({"project":PROJECT,"chat":CHAT,"draft":preview["draft"],
            "contextSource":{"through":ANSWER,"digest":preview["digest"],"revision":0,"consent":false}});
        assert!(app.dispatch("chat.new", &reuse).is_err());
        assert!(app.dispatch("context.revoke", &request).is_err());
        assert!(!app.conn()?.has_row("SELECT 1 FROM context_controls", [])?);
        let mut revoke = request.clone();
        revoke["consent"] = json!(true);
        assert_eq!(
            app.dispatch("context.revoke", &revoke)?,
            json!({"revoked":true,"revision":1})
        );
        fixture.assert_unchanged(app)?;
        (source, reuse)
    };
    let session = Session::open(&fixture.root)?;
    let app = &session.0;
    let snap = verify_legacy_state(app)?;
    no_new_permissions(app)?;
    assert_eq!(snap["contextSummary"]["revoked"], true);
    assert_eq!(snap["contextSummary"]["revision"], 1);
    let current = json!({"project":PROJECT,"chat":CHAT,"through":ANSWER,"revision":1});
    assert!(app.dispatch("context.read", &current).is_err());
    assert!(app.dispatch("context.enable", &current).is_err());
    assert!(app.dispatch("context.source", &source).is_err());
    reuse["contextSource"]["consent"] = json!(true);
    assert!(app.dispatch("chat.new", &reuse).is_err());
    fixture.assert_unchanged(app)?;
    Ok(())
}

#[test]
fn editing_an_upgraded_note_keeps_older_revisions_and_replaces_the_index() -> Result<()> {
    let fixture = Legacy::create()?;
    let new_body = "Updatedelta";
    let edit = json!({"project":PROJECT,"id":NOTE,"kind":"note","rev":3,
        "title":TITLE,"content":new_body});
    {
        let session = Session::open(&fixture.root)?;
        let app = &session.0;
        fixture.assert_unchanged(app)?;
        assert_eq!(app.dispatch("note.save", &edit)?["rev"], 4);
    }
    let session = Session::open(&fixture.root)?;
    let app = &session.0;
    assert!(app.dispatch("note.save", &edit).is_err());
    let old = app.dispatch(
        "note.history",
        &json!({"project":PROJECT,"id":NOTE,"rev":4,"version":3}),
    )?;
    assert_eq!(old["content"], TEXT[2]);
    assert_eq!(prior_versions(&*app.conn()?)?, fixture.history);
    let find = |q: &str| app.dispatch("search", &json!({"project":PROJECT,"q":q}));
    assert_eq!(find("caffe")?["notes"], json!([]));
    assert_eq!(find(new_body)?["notes"][0]["id"], NOTE);
    let note = app.dispatch("note.read", &json!({"project":PROJECT,"id":NOTE}))?;
    assert_eq!(note["rev"], 4);
    assert_eq!(note["hash"], hash(&fs::read(&fixture.file)?));
    assert_eq!(app.snapshot()?["chats"][0]["draft"], DRAFT);
    no_new_permissions(app)?;
    Ok(())
}
