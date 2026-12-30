use crate::{Service, util::*};
use anyhow::{Context, Result, bail, ensure};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

mod recovery;
pub(crate) mod service_choice;

// Only an exact presentation-only change can skip revoking in-flight work.
// In particular, omitted fields and new or unknown keys are other changes.
fn appearance_only(mut stored: Value, next: &Value) -> bool {
    if !stored.is_object() || stored == *next {
        return false;
    }
    for key in [
        "accent",
        "theme",
        "density",
        "zoom",
        "backdrop",
        "motion",
        "motionOverride",
        "wavePaused",
    ] {
        if stored.get(key) == next.get(key) {
            continue;
        }
        let Some(value) = next.get(key) else {
            return false;
        };
        let valid = match key {
            "density" => matches!(value.as_str(), Some("normal" | "compact")),
            "zoom" => value.is_u64(),
            "motion" | "motionOverride" | "wavePaused" => value.is_boolean(),
            _ => value.is_string(),
        };
        if !valid {
            return false;
        }
        stored[key] = value.clone();
    }
    stored == *next
}

#[test]
fn home_wave_does_not_invalidate_work_but_other_profile_changes_do() {
    let base = json!({"locale":"it", "motion":true});
    let mut next = base.clone();
    next["wavePaused"] = json!(true);
    assert!(appearance_only(base.clone(), &next));
    next["locale"] = json!("fr");
    assert!(!appearance_only(base.clone(), &next));
    next["locale"] = json!("it");
    next["wavePaused"] = json!("false");
    assert!(!appearance_only(base, &next));
}

const DEFAULTS: [(&str, &str); 7] = [
    ("Studio e compiti", "book"),
    ("Coding e app", "code"),
    ("Ricerca e AI", "search"),
    ("Creatività", "eye"),
    ("Gaming e PC", "monitor"),
    ("Personale", "message"),
    ("Lavoro e progetti", "folder"),
];
pub fn init(root: &Path) -> Result<Connection> {
    let mut db = Connection::open(root.join("carbon.sqlite"))?;
    let version = crate::storage::relocate::check_store(&db)?;
    db.execute_batch(include_str!("schema.sql"))?;
    let tx = db.transaction()?;
    crate::downloads::init_history(&tx)?;
    // Active secondary locations stay at v2 until the user returns.
    if version == 0 {
        tx.pragma_update(None, "user_version", 1_i64)?;
    }
    for name in [
        "00 Home",
        "01 Inbox",
        "02 Agenti",
        "03 Lavori",
        "04 Conoscenza",
        "05 Ricerca",
        "06 Report",
        "07 Sistema",
        "08 Modelli note",
        "09 Allegati",
        "10 Spazi",
        "99 Archivio",
    ] {
        directory(root, Path::new("Biblioteca").join(name))?;
    }
    directory(root, "Modelli")?;
    if !tx.has_row("SELECT 1 FROM spaces", [])? {
        for (name, icon) in DEFAULTS {
            let sid = new_id();
            let pid = new_id();
            tx.execute(
                "INSERT INTO spaces VALUES(?,?,?,?)",
                params![sid, name, icon, name == "Personale"],
            )?;
            project(root, &tx, &sid, &pid, "Generale")?;
            if name == DEFAULTS[0].0 {
                set(&tx, "project", &json!(pid))?;
            }
        }
        set(
            &tx,
            "profile",
            &json!({"id":new_id(),"name":"Utente","greeting":"Bentornato","locale":"en","theme":"dark","start":"home","zoom":100,"density":"normal","mode":"simple","energy":"balanced","timezone":"Europe/Rome","offline":false}),
        )?;
    }
    tx.execute(
        "UPDATE messages SET status='interrupted' WHERE status IN ('queued','streaming')",
        [],
    )?;
    // Record recovery once, before the state update makes these rows
    // ineligible. A repeated open cannot produce a second interruption.
    let at = now();
    let writing = "Salvataggio interrotto. Verifica la destinazione prima di ripetere.";
    tx.execute(
        "INSERT INTO events(job,status,at,info)
         SELECT id,'interrupted',?1,
                CASE WHEN status='writing' THEN ?2 ELSE 'Lavoro interrotto alla chiusura precedente.' END
         FROM jobs WHERE status IN ('running','queued','starting','writing')",
        params![at, writing],
    )?;
    tx.execute(
        "UPDATE jobs SET status='interrupted', modified=? WHERE status IN ('running','queued','starting')",
        [at],
    )?;
    tx.execute("UPDATE transfers SET state='paused', reason='Interrotto alla chiusura' WHERE state IN ('running','queued','checking')",[])?;
    tx.execute(
        "UPDATE jobs SET status='interrupted',result=json_set(coalesce(result,'{}'),'$.error',?)
         WHERE status='writing'",
        [writing],
    )?;
    tx.commit()?;
    Ok(db)
}
pub(crate) fn project(root: &Path, c: &Connection, space: &str, p: &str, name: &str) -> Result<()> {
    ensure!(
        c.has_row(
            "SELECT 1 FROM spaces WHERE id=? AND id NOT IN (SELECT space FROM space_bin)",
            [space]
        )?,
        "Spazio assente"
    );
    ensure!(
        !c.has_row(
            "SELECT 1 FROM projects WHERE space=? AND name=? AND archived=2",
            [space, name]
        )?,
        "Nome già nel cestino. Ripristina il progetto o scegli un altro nome"
    );
    ensure!(
        !c.has_row(
            "SELECT 1 FROM projects WHERE space=? AND name=?",
            [space, name]
        )?,
        "Nome già in uso in questo spazio"
    );
    c.execute(
        "INSERT INTO projects(id,space,name,created,modified) VALUES(?,?,?,?,?)",
        params![p, space, name, now(), now()],
    )?;
    let d = project_path(root, c, p)?;
    for item in PROJECT_DIRS {
        directory(&d, item)?;
    }
    atomic(
        &d.join("Home").join("Indice.md"),
        index_md(p, space, name).as_bytes(),
    )?;
    new_chat(c, p)?;
    Ok(())
}
pub const PROJECT_DIRS: [&str; 8] = [
    "Home", "Chat", "Lavori", "Memoria", "Fonti", "Allegati", "Report", "Archivio",
];
pub fn index_md(p: &str, space: &str, name: &str) -> String {
    format!(
        "---\nprogetto_id: {p}\nspazio_id: {space}\n---\n\n# {name}\n\n[Memoria](../Memoria/) · [Report](../Report/) · [Fonti](../Fonti/)\n"
    )
}
pub fn project_path(root: &Path, c: &Connection, p: &str) -> Result<PathBuf> {
    directory(root, project_relative(c, p)?)
}
pub fn project_relative(c: &Connection, p: &str) -> Result<PathBuf> {
    let (space, name): (String, String) =
        c.query_row("SELECT space,name FROM projects WHERE id=?", [p], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?;
    Ok(space_relative(c, &space)?.join(format!("{}-{}", safe_dir(&name), cut(p, 8))))
}
fn safe_dir(s: &str) -> String {
    cut(s, 30)
        .replace(['<', '>', ':', '"', '/', '\\', '|', '?', '*'], "_")
        .trim_end_matches(['.', ' '])
        .to_owned()
}
pub fn space_relative(c: &Connection, space: &str) -> Result<PathBuf> {
    let name: String = c.query_row("SELECT name FROM spaces WHERE id=?", [space], |r| r.get(0))?;
    Ok(Path::new("Biblioteca").join("10 Spazi").join(format!(
        "{}-{}",
        safe_dir(&name),
        cut(space, 8)
    )))
}
pub fn new_chat(db: &Connection, p: &str) -> Result<String> {
    ensure_project(db, p)?;
    let ch = new_id();
    db.execute(
        "INSERT INTO chats(id,project,title,created,modified) VALUES(?,?,'Nuova chat',?,?)",
        params![ch, p, now(), now()],
    )?;
    set(db, &format!("chat:{p}"), &json!(ch))?;
    Ok(ch)
}
pub fn options(db: &Connection, p: &str) -> Value {
    let v = setting(db, &format!("options:{p}"));
    let mut cfg = if v.is_object() {
        v
    } else {
        json!({"model":setting(db,"defaultModel").as_str().unwrap_or(""),"preset":"Bilanciato","task":"Chat","context":4096,"limit":512,"budget":80000,"temperature":0.55,"mode":"Diretta","instructions":""})
    };
    cfg["locale"] = setting(db, "profile")["locale"].clone();
    cfg
}
// Native token positions are signed. Model and resident windows may be smaller.
pub(crate) const MAX_CONTEXT: u64 = i32::MAX as u64;

pub fn validate_options(v: &Value) -> Result<()> {
    ensure!(
        crate::devices::is_local_backend(string(v, "backend")),
        "Backend non riconosciuto"
    );
    let ctx = v["context"].as_u64().unwrap_or(0);
    let limit = v["limit"].as_u64().unwrap_or(0);
    ensure!(
        (512..=MAX_CONTEXT).contains(&ctx) && (1..=16384).contains(&limit) && limit + 128 <= ctx,
        "La risposta deve lasciare spazio alle istruzioni e al messaggio"
    );
    ensure!(
        (0.0..=2.0).contains(&v["temperature"].as_f64().unwrap_or(-1.0)),
        "Temperatura fuori intervallo"
    );
    ensure!(
        (1..=100_000_000).contains(&v["budget"].as_u64().unwrap_or(0)),
        "Budget non valido"
    );
    ensure!(v.to_string().len() < 20000, "Configurazione troppo lunga");
    Ok(())
}

// Keep the initial window and older pages identical in shape. The (chat, seq)
// index lets both reads seek directly, even when other chats interleave or
// new replies arrive. Never read an extra message body just to check for more.
fn add_message_page(
    db: &Connection,
    chat: &str,
    through: i64,
    limit: i64,
    result: &mut Value,
) -> Result<()> {
    let mut messages = rows(
        db,
        "SELECT seq,id,role,text,status,created,meta meta_json FROM messages
         WHERE chat=?1 AND seq<=?2 ORDER BY seq DESC LIMIT ?3",
        params![chat, through, limit],
    )?;
    let earlier = if messages.len() == limit as usize {
        let oldest = messages
            .last()
            .and_then(|row| row["seq"].as_i64())
            .context("Messaggio non disponibile")?;
        db.has_row(
            "SELECT 1 FROM messages WHERE chat=?1 AND seq<?2",
            params![chat, oldest],
        )?
    } else {
        false
    };
    messages.reverse();
    result["messages"] = Value::Array(messages);
    result["hasEarlier"] = Value::Bool(earlier);
    Ok(())
}

impl Service {
    pub(crate) fn chat_history(&self, a: &Value) -> Result<Value> {
        const STALE: &str = "Cronologia non disponibile. Riapri la chat e riprova.";
        let project = id(a, "project")?;
        let chat = id(a, "chat")?;
        // Scrolling excludes the visible boundary. A search jump includes
        // the matched row. Treat even a null second cursor as ambiguous.
        let (cursor, inclusive) = match (a.get("before"), a.get("through")) {
            (Some(value), None) => (value, false),
            (None, Some(value)) => (value, true),
            _ => bail!(STALE),
        };
        let seq = cursor
            .as_i64()
            .filter(|seq| (1..=9_007_199_254_740_991).contains(seq))
            .context(STALE)?;

        // Use only this window's profile database. Validate the active scope
        // and the cursor in the same read transaction as the page itself.
        let mut db = self.conn()?;
        let tx = db.transaction()?;
        ensure!(
            setting(&tx, "project") == project && setting(&tx, &format!("chat:{project}")) == chat,
            STALE
        );
        ensure_chat(&tx, project, chat)?;
        ensure!(
            tx.has_row(
                "SELECT 1 FROM messages WHERE chat=?1 AND seq=?2",
                params![chat, seq],
            )?,
            STALE
        );
        let through = if inclusive { seq } else { seq - 1 };
        let mut result = json!({});
        add_message_page(&tx, chat, through, 48, &mut result)?;
        tx.commit()?;
        Ok(result)
    }

    pub fn snapshot(&self) -> Result<Value> {
        let c = self.conn()?;
        let p = setting(&c, "project")
            .as_str()
            .context("Progetto attivo assente")?
            .to_owned();
        ensure_project(&c, &p)?;
        let ch = setting(&c, &format!("chat:{p}"))
            .as_str()
            .context("Chat assente")?
            .to_owned();
        ensure_chat(&c, &p, &ch)?;
        // Keep the draft flag in step with String.trim() in the composer.
        // SQLite's one-argument trim removes ASCII spaces only.
        const DRAFT_SPACES: &str = concat!(
            "\u{0009}\u{000a}\u{000b}\u{000c}\u{000d} \u{00a0}\u{1680}",
            "\u{2000}\u{2001}\u{2002}\u{2003}\u{2004}\u{2005}\u{2006}\u{2007}",
            "\u{2008}\u{2009}\u{200a}\u{2028}\u{2029}\u{202f}\u{205f}\u{3000}\u{feff}"
        );
        let mut result = json!({
            "personalProfile":setting(&c,"setupOwner").as_str().is_some_and(|id|self.root.parent().and_then(Path::file_name).is_some_and(|name|name==id)),
            "startupFallback":self.startup_fallback.load(std::sync::atomic::Ordering::SeqCst),
            "lightLaunch":self.light_launch,
            "personalCount":self.personal_count.load(std::sync::atomic::Ordering::SeqCst),
            "managedInstalled":self.managed_installed(),
            "managedBusy":self.managed.busy(),
            "restored":setting(&c,"restored"),"profile":setting(&c,"profile"),"update":crate::updates::snapshot(&c),"intro":setting(&c,"intro"),"project":p,"chat":ch,
            "downloads":self.downloads.view(),"hubFavorites":setting(&c,"hubFavorites"),"connection":self.connection_info(&p),"settings":options(&c,&p),"favorites":setting(&c,"favorites"),"recent":setting(&c,"recent"),
            "spaces":rows(&c,"SELECT id,name,icon,private FROM spaces WHERE id NOT IN(SELECT space FROM space_bin) ORDER BY rowid",[])?,
            "removedSpaces":c.query_row("SELECT count(*) FROM space_bin",[],|r|r.get::<_,i64>(0))?,
            "projects":rows(&c,"SELECT id,space,name,modified,archived,favorite,CASE WHEN id=? THEN data ELSE '{}' END AS data_json FROM projects WHERE archived IN (0,1) ORDER BY favorite DESC,modified DESC,rowid",[&p])?,
            "chats":rows(&c,"SELECT id,title,modified,
                CASE WHEN id=?1 THEN draft ELSE '' END AS draft,
                CASE WHEN id=?1 THEN refs ELSE '[]' END AS refs_json,
                CASE WHEN (draft<>'' AND trim(draft,?3)<>'')
                     OR refs NOT IN ('[]','','null') THEN 'true' ELSE 'false' END AS hasDraft_json
                FROM chats WHERE project=?2 ORDER BY modified DESC,rowid DESC",params![ch,p,DRAFT_SPACES])?,
            "models":rows(&c,"SELECT * FROM models ORDER BY installed DESC",[])?,
            "transfers":rows(&c,"SELECT t.id,t.state,t.size,t.done,t.updated,t.reason,t.meta meta_json,h.entry historyEntry FROM transfers t LEFT JOIN download_history h ON h.id=t.id ORDER BY t.updated DESC",[])?,
            "notes":rows(&c,"SELECT id,title,kind,modified,rev,excluded,favorite,archived,substr(content,1,145) excerpt FROM notes WHERE project=? ORDER BY favorite DESC,modified DESC",[&p])?,
            "objects":rows(&c,"SELECT id,name,kind,modified,rev,CASE WHEN kind IN ('preset','agent','delegation','flow','bookmark','canvas','arena','benchmark','schedule') THEN data WHEN kind='studio' THEN json_object('type',substr(json_extract(data,'$.type'),1,16),'version',cast(json_extract(data,'$.version') as integer)) ELSE '{}' END AS data_json FROM objects WHERE project=? ORDER BY modified DESC",[&p])?,
            "assets":rows(&c,"SELECT id,name,kind,bytes,created FROM assets WHERE project=? ORDER BY created DESC",[&p])?,
            "jobs":rows(&c,"SELECT id,kind,title,status,priority,created,modified,CASE WHEN kind='routine' THEN json_remove(spec,'$.frozen','$.prompt','$.settings.instructions','$.chainKey','$.identity') ELSE spec END spec_json,result result_json,attempt,parent,
                CASE WHEN kind='chat' AND NOT EXISTS (
                    SELECT 1 FROM chats c WHERE c.id=jobs.chat AND c.project=jobs.project
                ) THEN 'true' ELSE 'false' END AS chatDeleted_json
                FROM jobs WHERE project=?1 AND (
                    status IN ('queued','starting','running','writing','paused') OR
                    rowid IN (SELECT rowid FROM jobs WHERE project=?1 ORDER BY created DESC,rowid DESC LIMIT 150)
                ) ORDER BY created DESC,rowid DESC",[&p])?,
            "stopped":self.emergency.load(std::sync::atomic::Ordering::Acquire),"paused":self.paused.load(std::sync::atomic::Ordering::Acquire),
            "portable":self.portable,
            "catalog":crate::models::catalog(),
        });
        add_message_page(&c, &ch, i64::MAX, 200, &mut result)?;
        let (used, estimated) = crate::connectors::chat_usage(&c, &ch)?;
        result["usage"] = json!(used);
        result["usageEstimated"] = json!(estimated);
        let context = crate::context::snapshot(&c, &p, &ch, &result)?;
        result["contextSummary"] = context;
        self.add_managed_choice(&c, &p, &mut result)?;
        Ok(result)
    }

    pub fn store(&self, method: &str, a: &Value) -> Result<Value> {
        let mut db = self.conn()?;
        let tx = db.transaction()?;
        let p = string(a, "project");
        let switching = matches!(method, "space.create" | "project.create")
            || (method == "project.select" && setting(&tx, "project") != p);
        if switching {
            self.check_desktop_project_change()?;
        }
        if !matches!(
            method,
            "space.create" | "project.create" | "project.select" | "profile" | "preferences"
        ) {
            id(a, "project")?;
            ensure_project(&tx, p)?;
        }
        let mut out = json!({});
        match method {
            "profile" => {
                let mut v = a["value"].clone();
                required(&v, "name", 100)?;
                ensure!(v.to_string().len() < 300_000, "Profilo troppo grande");
                let previous = setting(&tx, "profile");
                v["id"] = previous["id"].clone();
                ensure!(
                    v["zoom"]
                        .as_i64()
                        .is_some_and(|pct| (75..=200).contains(&pct)),
                    "Dimensione testo non valida"
                );
                ensure!(
                    matches!(string(&v, "locale"), "" | "en" | "it" | "es" | "de" | "fr"),
                    "Lingua non disponibile"
                );
                ensure!(
                    matches!(string(&v, "mode"), "" | "simple" | "advanced"),
                    "Modalità interfaccia non valida"
                );
                ensure!(
                    matches!(
                        string(&v, "theme"),
                        "" | "system"
                            | "light"
                            | "dark"
                            | "graphite"
                            | "midnight"
                            | "nebula"
                            | "alpine"
                            | "cinder"
                            | "forest"
                            | "plum"
                            | "ink"
                            | "slate"
                    ),
                    "Tema non disponibile"
                );
                ensure!(
                    v.get("accent").is_none_or(|value| matches!(
                        value.as_str(),
                        Some(
                            "default"
                                | "amethyst"
                                | "ocean"
                                | "amber"
                                | "leaf"
                                | "rose"
                                | "iris"
                                | "sky"
                                | "cyan"
                                | "jade"
                                | "lime"
                                | "lemon"
                                | "coral"
                                | "crimson"
                                | "orchid"
                                | "peach"
                        )
                    )),
                    "Colore non disponibile"
                );
                ensure!(
                    v.get("motion").is_none_or(Value::is_boolean)
                        && v.get("motionOverride").is_none_or(Value::is_boolean)
                        && v.get("wavePaused").is_none_or(Value::is_boolean)
                        && v.get("backdrop").is_none_or(|value| {
                            matches!(value.as_str(), Some("interactive" | "still" | "off"))
                        }),
                    "Sfondo non disponibile"
                );
                ensure!(
                    matches!(string(&v, "energy"), "" | "eco" | "balanced" | "fast"),
                    "Profilo energetico non valido"
                );
                ensure!(
                    v.get("gpuMonitor").is_none_or(Value::is_boolean),
                    "Impostazione monitoraggio GPU non valida"
                );
                if self.offline.load(std::sync::atomic::Ordering::Acquire) == (v["offline"] == true)
                    && self.gpu_monitor.load(std::sync::atomic::Ordering::Acquire)
                        == (v["gpuMonitor"] != false)
                    && appearance_only(previous, &v)
                {
                    set(&tx, "profile", &v)?;
                    tx.commit()?;
                    return Ok(out);
                }
                if v["offline"] == true {
                    self.offline
                        .store(true, std::sync::atomic::Ordering::Release);
                }
                set(&tx, "profile", &v)?;
            }
            "preferences" => {
                let k = required(a, "key", 30)?;
                ensure!(
                    matches!(
                        k,
                        "intro"
                            | "favorites"
                            | "recent"
                            | "view"
                            | "downloadSettings"
                            | "hubFavorites"
                    ),
                    "Preferenza non ammessa"
                );
                ensure!(a["value"].to_string().len() <= 30000, "Troppi elementi");
                if k == "downloadSettings" {
                    crate::downloads::validate(&a["value"])?;
                }
                set(&tx, k, &a["value"])?;
            }
            "space.create" => {
                let s = new_id();
                let p = new_id();
                let n = title(a, "name")?;
                ensure!(!tx.has_row("SELECT 1 FROM spaces JOIN space_bin ON space_bin.space=spaces.id WHERE spaces.name=?",[&n])?,"Nome già nel cestino degli spazi. Ripristina lo spazio o scegli un altro nome");
                ensure!(
                    !tx.has_row("SELECT 1 FROM spaces WHERE name=?", [&n])?,
                    "Spazio già presente"
                );
                tx.execute(
                    "INSERT INTO spaces VALUES(?,?,?,?)",
                    params![s, n, cut(string(a, "icon"), 20), a["private"] == true],
                )?;
                project(&self.root, &tx, &s, &p, "Generale")?;
                set(&tx, "project", &json!(p))?;
                out = json!({"id":p});
            }
            "project.create" => {
                let s = id(a, "space")?;
                let p = new_id();
                project(&self.root, &tx, s, &p, &title(a, "name")?)?;
                set(&tx, "project", &json!(p))?;
                out = json!({"id":p});
            }
            "project.select" => {
                id(a, "project")?;
                ensure_project(&tx, p)?;
                set(&tx, "project", &json!(p))?;
                tx.execute(
                    "UPDATE projects SET modified=? WHERE id=?",
                    params![now(), p],
                )?;
            }
            "project.update" => {
                ensure!(
                    a["data"].is_object() && a["data"].to_string().len() < 15000,
                    "Dati progetto non validi"
                );
                tx.execute(
                    "UPDATE projects SET data=?,favorite=?,modified=? WHERE id=?",
                    params![a["data"].to_string(), a["favorite"] == true, now(), p],
                )?;
            }
            "chat.delete" => out = crate::chat_delete::delete(&tx, a)?,
            "chat.new" => {
                if let Some(source) = a.get("contextSource") {
                    self.authorize_context_draft(&tx, a, source)?;
                }
                let draft = a.get("draft");
                if let Some(text) = draft {
                    ensure!(setting(&tx, "project") == p, "Progetto non disponibile");
                    ensure!(
                        text.as_str()
                            .is_some_and(|s| s.len() <= 256_000 && !s.contains('\0')),
                        "Bozza troppo lunga"
                    );
                }
                let chat = new_chat(&tx, p)?;
                if let Some(text) = draft {
                    tx.execute(
                        "UPDATE chats SET draft=? WHERE id=? AND project=?",
                        params![text.as_str(), chat, p],
                    )?;
                }
                out = json!({"id":chat});
            }
            "chat.select" | "chat.title" | "draft" => {
                let ch = id(a, "chat")?;
                ensure_chat(&tx, p, ch)?;
                match method {
                    "chat.select" => set(&tx, &format!("chat:{p}"), &json!(ch))?,
                    "chat.title" => {
                        tx.execute(
                            "UPDATE chats SET title=? WHERE id=?",
                            params![required(a, "title", 200)?, ch],
                        )?;
                    }
                    _ => {
                        ensure!(
                            string(a, "text").len() <= 256000
                                && a["refs"].is_array()
                                && a["refs"].to_string().len() <= 20000,
                            "Bozza troppo lunga"
                        );
                        if let Some(recovery) = a.get("expectedRecovery") {
                            self.validate_recovery(&tx, p, ch, a, recovery)?;
                        }
                        if let Some(expected) = a.get("expectedMcpDraft") {
                            // The user approved appending to exactly one draft. Abort on
                            // edits, a project switch or a privacy change during review.
                            use std::sync::atomic::Ordering::Acquire;
                            ensure!(
                                !self.closing.load(Acquire)
                                    && !self.emergency.load(Acquire)
                                    && !self.paused.load(Acquire)
                                    && !self.offline.load(Acquire)
                                    && setting(&tx,"profile")["offline"] != true
                                    && setting(&tx,"project") == p
                                    && setting(&tx,&format!("chat:{p}")) == ch
                                    && expected.is_string()
                                    && tx.has_row(
                                        "SELECT 1 FROM chats WHERE id=? AND project=? AND draft=? AND refs=?",
                                        params![ch, p, expected.as_str().unwrap_or_default(), a["refs"].to_string()]
                                    )?,
                                "La chat attiva è cambiata. Riapri la bozza."
                            );
                        }
                        tx.execute(
                            "UPDATE chats SET draft=?,refs=? WHERE id=?",
                            params![string(a, "text"), a["refs"].to_string(), ch],
                        )?;
                    }
                }
            }
            "options" => {
                // A voice turn rechecks the approved settings at worker admission
                // and before inference. Serialize both save paths with enqueue.
                ensure!(
                    !tx.has_row(
                        "SELECT 1 FROM jobs WHERE project=? AND kind='chat'
                         AND status IN ('queued','starting','running')
                         AND CASE WHEN json_valid(spec) THEN json_type(spec,'$.voiceCall')='true'
                                  ELSE 0 END",
                        [p],
                    )?,
                    "Attendi la risposta vocale o termina la chiamata prima di modificare i parametri."
                );
                if a.get("connection").is_some() {
                    return self.save_service_options(tx, p, a);
                }
                let v = &a["value"];
                validate_options(v)?;
                let m = string(v, "model");
                ensure!(
                    m.is_empty()
                        || tx.has_row(
                            "SELECT 1 FROM models WHERE id=? AND context>=?",
                            params![m, v["context"].as_i64()]
                        )?,
                    "Modello mancante o contesto superiore al limite dichiarato"
                );
                set(&tx, &format!("options:{p}"), v)?;
                if a["default"] == true {
                    set(&tx, "defaultModel", &json!(m))?
                }
            }
            "object.save" => {
                let kind = required(a, "kind", 20)?;
                ensure!(
                    matches!(
                        kind,
                        "flow"
                            | "preset"
                            | "agent"
                            | "delegation"
                            | "routineTemplate"
                            | "bookmark"
                            | "canvas"
                            | "benchmark"
                            | "schedule"
                            | "studio"
                            | "layout"
                            | "research"
                    ),
                    "Tipo non ammesso"
                );
                let name = required(a, "name", 200)?;
                let oid = if string(a, "id").is_empty() {
                    new_id()
                } else {
                    id(a, "id")?.into()
                };
                let data = a["data"].to_string();
                ensure!(data.len() < 8_000_000, "Documento troppo grande");
                let old = tx
                    .query_row(
                        "SELECT rev,data FROM objects WHERE id=? AND project=? AND kind=?",
                        params![oid, p, kind],
                        |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)),
                    )
                    .optional()?;
                let rev = old.as_ref().map(|x| x.0).unwrap_or_default();
                if kind == "routineTemplate" {
                    ensure!(setting(&tx, "project") == p, "Progetto non disponibile");
                    crate::routines::validate_template(name, &a["data"])?;
                }
                if kind == "delegation" {
                    crate::delegation::check_save(&tx, p, &oid, &a["data"])?;
                }
                ensure!(
                    !tx.has_row("SELECT 1 FROM notes WHERE id=?", [&oid])?,
                    "Identificatore già in uso"
                );
                if old.is_none()
                    && matches!(kind, "canvas" | "studio" | "delegation" | "routineTemplate")
                {
                    ensure!(
                        a["rev"].as_i64().unwrap_or_default() == 0,
                        match kind {
                            "studio" | "routineTemplate" =>
                                "Documento non trovato. Salva una copia.",
                            "delegation" => "Il piano è cambiato. Riapri la squadra",
                            _ => "Canvas non trovato. Salva una copia.",
                        }
                    );
                }
                if let Some((_, old)) = old {
                    ensure!(
                        a["rev"].as_i64() == Some(rev),
                        "Esiste già una versione più recente. Riapri prima di salvare"
                    );
                    tx.execute(
                        "INSERT INTO versions VALUES(?,?,?,?)",
                        params![oid, rev, now(), old],
                    )?;
                    tx.execute("UPDATE objects SET name=?,data=?,rev=rev+1,modified=? WHERE id=? AND project=?",params![name,data,now(),oid,p])?;
                } else {
                    tx.execute(
                        "INSERT INTO objects VALUES(?,?,?,?,?,1,?)",
                        params![oid, p, kind, name, data, now()],
                    )?;
                }
                out = json!({"id":oid,"rev":rev+1});
            }
            "object.read" => {
                out = rows(
                    &tx,
                    "SELECT id,name,kind,data data_json,rev FROM objects WHERE id=? AND project=?",
                    params![id(a, "id")?, p],
                )?
                .pop()
                .context("Elemento non trovato")?;
            }
            "object.delete" => {
                let oid = id(a, "id")?;
                crate::agent_delete::check(&tx, p, oid, a)?;
                if tx.has_row(
                    "SELECT 1 FROM objects WHERE id=? AND project=? AND kind='routineTemplate'",
                    [oid, p],
                )? {
                    ensure!(
                        setting(&tx, "project") == p
                            && a["kind"] == "routineTemplate"
                            && a["rev"].is_i64(),
                        "Elemento assente o aggiornato. Riapri e riprova."
                    );
                }
                let affected=tx.execute(
                    "DELETE FROM objects WHERE id=?1 AND project=?2 AND kind!='extension' AND (?3='' OR kind=?3) AND (?4 IS NULL OR rev=?4)",
                    params![oid,p,string(a,"kind"),a["rev"].as_i64()],
                )?;
                ensure!(
                    affected == 1,
                    "Elemento assente o aggiornato. Riapri e riprova."
                );
                tx.execute("DELETE FROM versions WHERE id=?1 AND NOT EXISTS (SELECT 1 FROM notes WHERE id=?1)",[oid])?;
            }
            "versions" => {
                let obj = id(a, "id")?;
                ensure!(tx.has_row("SELECT 1 FROM objects WHERE id=?1 AND project=?2 UNION SELECT 1 FROM notes WHERE id=?1 AND project=?2",[obj,p])?,"Documento non trovato");
                out = json!(rows(
                    &tx,
                    "SELECT rev,modified,data data_json FROM versions WHERE id=? ORDER BY rev DESC LIMIT 25",
                    [obj]
                )?);
            }
            _ => bail!("Operazione non disponibile"),
        }
        // Retire the actual grant at the transition. A quick switch back to
        // the same chat cannot bring an earlier recognition or worker back.
        let selected_chat = match method {
            "chat.new" => Some(string(&out, "id")),
            "chat.delete" => out["selected"].as_str(),
            "chat.select" => Some(id(a, "chat")?),
            _ => None,
        };
        let pending = if switching {
            self.voice.revoke_call()
        } else {
            selected_chat.and_then(|selected| {
                self.voice
                    .revoke_call_if(|project, chat| project == p && chat != selected)
            })
        };
        if let Some(turn) = pending {
            turn.cancel_in(&tx)?;
        }
        tx.commit()?;
        if let Some(chat) = selected_chat {
            self.revoke_virtual_views();
            self.desktop.select_chat(p, chat);
            self.vision.select_chat(p, chat);
            self.parallel.select_chat(p, chat);
            self.recall.stop();
            self.managed_media.select_chat(p, chat);
            self.cancel_managed_start();
        } else if method == "profile" {
            self.desktop.clear_windows();
            self.vision.revoke_all();
        }
        if switching {
            self.desktop.clear_windows();
            self.end_tool_sessions();
        }
        if method == "preferences" && a["key"] == "downloadSettings" {
            self.downloads.configure(a["value"].clone());
        }
        if method == "profile" {
            self.gpu_monitor.store(
                a["value"]["gpuMonitor"] != false,
                std::sync::atomic::Ordering::Release,
            );
            let offline = a["value"]["offline"] == true;
            self.offline
                .store(offline, std::sync::atomic::Ordering::Release);
            if offline {
                self.stop_network_tools();
                let revoked = self.revoke_connections(&db, None);
                drop(db);
                self.stop_owned_noca();
                revoked?;
            }
        }
        Ok(out)
    }
}
