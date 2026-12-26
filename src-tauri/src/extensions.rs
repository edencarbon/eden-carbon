//! Declarative extensions v1. A manifest is data, never executable code.
//! Every installation and every revision lives in a single project's object.
//! Changes and rollbacks revoke prior grants. Restore always disables the row.
use crate::{Service, util::*};
use anyhow::{Context, Result, bail, ensure};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashSet;
use std::sync::atomic::Ordering::SeqCst;

mod manifest;
mod runner;
#[cfg(test)]
mod tests;
use manifest::{INVALID, Kind, Manifest, version};

const CHANGED: &str = "Estensione modificata o rimossa. Aggiorna la lista e riprova.";
const DISABLED: &str = "Estensione disattivata. Verifica e autorizza i permessi nel progetto.";
const CONSENT: &str = "Conferma i dettagli dell’estensione prima di procedere.";
const STOPPED: &str = "Strumenti sospesi. Riprendi l’attività per usarli.";
const MAX_HISTORY: usize = 5;
const MAX_ROWS: i64 = 128;
const MAX_DATA: usize = 640 * 1024;

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Stored {
    schema: u8,
    enabled: bool,
    manifest: Manifest,
    history: Vec<Manifest>,
}
fn validate_package(m: &Manifest) -> Result<()> {
    m.verify()?;
    if m.id.starts_with("eden.") {
        ensure!(
            manifest::CATALOG.iter().any(
                |src| serde_json::from_str::<Manifest>(src).is_ok_and(|v| v.sha256 == m.sha256)
            ),
            "L’identificatore eden è riservato al catalogo incluso."
        );
    }
    Ok(())
}
impl Stored {
    fn validate(&self) -> Result<()> {
        ensure!(
            self.schema == 1 && self.history.len() <= MAX_HISTORY,
            INVALID
        );
        let mut seen = HashSet::new();
        for m in std::iter::once(&self.manifest).chain(&self.history) {
            validate_package(m)?;
            ensure!(
                m.id == self.manifest.id
                    && m.kind == self.manifest.kind
                    && seen.insert(m.sha256.as_str()),
                INVALID
            );
        }
        Ok(())
    }
    fn read(text: &str) -> Result<Self> {
        ensure!(text.len() <= MAX_DATA, INVALID);
        let package: Self = serde_json::from_str(text).context(INVALID)?;
        package.validate()?;
        Ok(package)
    }
    fn replace(&mut self, manifest: Manifest) {
        self.enabled = false;
        self.history.retain(|old| old.sha256 != manifest.sha256);
        self.history
            .insert(0, std::mem::replace(&mut self.manifest, manifest));
        self.history.truncate(MAX_HISTORY);
    }
}
pub(crate) fn restored(data: &Value) -> Result<Value> {
    let mut stored = Stored::read(&serde_json::to_string(data)?)?;
    stored.enabled = false;
    Ok(serde_json::to_value(stored)?)
}

struct Row {
    id: String,
    rev: i64,
    modified: i64,
    data: Stored,
}
impl Row {
    fn ui(&self) -> Value {
        let history = self
            .data
            .history
            .iter()
            .map(|m| json!({"name":m.name,"version":m.version,"sha256":m.sha256}))
            .collect::<Vec<_>>();
        json!({"id":self.id,"rev":self.rev,"modified":self.modified,"enabled":self.data.enabled,
    "manifest":self.data.manifest,"history":history})
    }
    fn persist(&mut self, c: &Connection, p: &str) -> Result<()> {
        self.data.validate()?;
        let text = serde_json::to_string(&self.data)?;
        ensure!(text.len() <= MAX_DATA, INVALID);
        let stamp = now();
        let name = &self.data.manifest.name;
        if self.rev == 0 {
            let count: i64 = c.query_row(
                "SELECT COUNT(*) FROM objects WHERE project=? AND kind='extension'",
                [p],
                |r| r.get(0),
            )?;
            ensure!(
                count < MAX_ROWS,
                "Il progetto ha raggiunto il limite di 128 estensioni."
            );
            c.execute("INSERT INTO objects(id,project,kind,name,data,rev,modified) VALUES(?,?,'extension',?,?,1,?)",params![self.id,p,name,text,stamp])?;
        } else {
            ensure!(c.execute("UPDATE objects SET name=?,data=?,rev=rev+1,modified=? WHERE id=? AND project=? AND kind='extension' AND rev=?",params![name,text,stamp,self.id,p,self.rev])?==1,CHANGED);
        }
        self.rev += 1;
        self.modified = stamp;
        Ok(())
    }
}
fn revision(a: &Value) -> Result<i64> {
    a["rev"]
        .as_i64()
        .filter(|n| *n > 0 && *n < i64::MAX)
        .context(CHANGED)
}
fn kind(a: &Value) -> Result<Kind> {
    serde_json::from_value(a["kind"].clone()).context(INVALID)
}
fn lookup(c: &Connection, p: &str, oid: &str) -> Result<Row> {
    let data = c
        .query_row(
            "SELECT rev,modified,data FROM objects WHERE id=? AND project=? AND kind='extension'",
            params![oid, p],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, String>(2)?,
                ))
            },
        )
        .optional()?
        .context(CHANGED)?;
    Ok(Row {
        id: oid.into(),
        rev: data.0,
        modified: data.1,
        data: Stored::read(&data.2)?,
    })
}
fn selected(c: &Connection, p: &str, a: &Value) -> Result<Row> {
    let row = lookup(c, p, id(a, "id")?)?;
    ensure!(row.rev == revision(a)?, CHANGED);
    Ok(row)
}
fn installed(c: &Connection, p: &str, pkg: &str) -> Result<Option<Row>> {
    let mut q=c.prepare("SELECT id FROM objects WHERE project=? AND kind='extension' AND CASE WHEN json_valid(data) THEN json_extract(data,'$.manifest.id') ELSE NULL END=? LIMIT 2")?;
    let ids = q
        .query_map(params![p, pkg], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    ensure!(
        ids.len() <= 1,
        "Identificatore duplicato in questo progetto."
    );
    ids.first().map(|id| lookup(c, p, id)).transpose()
}
fn list(c: &Connection, p: &str, a: &Value, invalid: bool) -> Result<Value> {
    let requested = kind(a)?;
    let active = a["activeOnly"] == true;
    let mut q=c.prepare("SELECT id,rev,modified,name,data FROM objects WHERE project=? AND kind='extension' ORDER BY modified DESC,rowid DESC")?;
    let mut rows = q.query([p])?;
    let mut out = Vec::new();
    while let Some(row) = rows.next()? {
        let oid = row.get::<_, String>(0)?;
        let rev = row.get::<_, i64>(1)?;
        let modified = row.get::<_, i64>(2)?;
        let name = row.get::<_, String>(3)?;
        let text = row.get::<_, String>(4)?;
        match Stored::read(&text) {
            Ok(data)
                if !invalid && data.manifest.kind == requested && (!active || data.enabled) =>
            {
                out.push(
                    Row {
                        id: oid,
                        rev,
                        modified,
                        data,
                    }
                    .ui(),
                );
            }
            Err(_) if invalid => {
                let clean = name
                    .chars()
                    .filter(|c| manifest::safe(*c))
                    .take(96)
                    .collect::<String>();
                out.push(json!({"id":oid,"rev":rev,"name":clean}));
            }
            _ => {}
        }
    }
    Ok(json!(out))
}

fn proposed(c: &Connection, p: &str, a: &Value) -> Result<Value> {
    let request_kind = kind(a)?;
    let source = string(a, "source");
    let raw = string(a, "text");
    let manifest = match source {
        "json" => Manifest::parse(raw)?,
        "markdown" => Manifest::markdown(raw)?,
        "local" => {
            let prior = if string(a, "id").is_empty() {
                None
            } else {
                Some(selected(c, p, a)?)
            };
            let highest = prior.as_ref().and_then(|row| {
                std::iter::once(&row.data.manifest)
                    .chain(&row.data.history)
                    .max_by_key(|m| version(&m.version).ok())
            });
            Manifest::local(a, highest)?
        }
        "rollback" => {
            let row = selected(c, p, a)?;
            row.data
                .history
                .into_iter()
                .find(|m| m.sha256 == string(a, "sha256"))
                .context(CHANGED)?
        }
        _ => bail!(INVALID),
    };
    validate_package(&manifest)?;
    ensure!(
        manifest.kind == request_kind,
        "Questo file appartiene all’altra sezione."
    );
    let old = installed(c, p, &manifest.id)?;
    let action = if source == "rollback" {
        ensure!(
            old.as_ref().is_some_and(|row| row.id == string(a, "id")),
            CHANGED
        );
        "rollback"
    } else if let Some(ref row) = old {
        ensure!(row.data.manifest.kind == manifest.kind, INVALID);
        ensure!(
            version(&manifest.version)? > version(&row.data.manifest.version)?,
            "Per aggiornare serve una versione superiore."
        );
        "update"
    } else {
        "install"
    };
    Ok(json!({"action":action,"manifest":manifest,"previous":old.as_ref().map(Row::ui)}))
}

fn commit(c: &Connection, p: &str, a: &Value) -> Result<Value> {
    ensure!(a["consent"] == true, CONSENT);
    let m = Manifest::parse(string(a, "text"))?;
    validate_package(&m)?;
    ensure!(
        kind(a)? == m.kind && string(a, "sha256") == m.sha256,
        CONSENT
    );
    let mut row = if let Some(mut old) = installed(c, p, &m.id)? {
        ensure!(
            old.id == id(a, "id")? && old.rev == revision(a)? && old.data.manifest.kind == m.kind,
            CHANGED
        );
        match string(a, "action") {
            "rollback" => ensure!(
                old.data.history.iter().any(|prev| prev.sha256 == m.sha256),
                CHANGED
            ),
            "update" => ensure!(
                version(&m.version)? > version(&old.data.manifest.version)?,
                "Per aggiornare serve una versione superiore."
            ),
            _ => bail!(CHANGED),
        }
        old.data.replace(m);
        old
    } else {
        ensure!(
            string(a, "action") == "install" && string(a, "id").is_empty() && a["rev"] == 0,
            CHANGED
        );
        Row {
            id: new_id(),
            rev: 0,
            modified: 0,
            data: Stored {
                schema: 1,
                enabled: false,
                manifest: m,
                history: Vec::new(),
            },
        }
    };
    row.persist(c, p)?;
    Ok(row.ui())
}

fn action(c: &Connection, p: &str, method: &str, a: &Value) -> Result<Value> {
    match method {
        "extension.list" | "extension.invalid" => list(c, p, a, method == "extension.invalid"),
        "extension.catalog" => Ok(json!(manifest::catalog(kind(a)?)?)),
        "extension.preview" => proposed(c, p, a),
        "extension.install" => commit(c, p, a),
        "extension.enable" => {
            let mut row = selected(c, p, a)?;
            let enabled = a["enabled"].as_bool().context(CONSENT)?;
            if enabled {
                ensure!(
                    a["consent"] == true && string(a, "sha256") == row.data.manifest.sha256,
                    CONSENT
                );
            }
            if enabled != row.data.enabled {
                row.data.enabled = enabled;
                row.persist(c, p)?;
            }
            Ok(row.ui())
        }
        "extension.remove" => {
            ensure!(a["consent"] == true, CONSENT);
            let oid = id(a, "id")?;
            let rev = revision(a)?;
            ensure!(
                c.execute(
                    "DELETE FROM objects WHERE project=? AND id=? AND kind='extension' AND rev=?",
                    params![p, oid, rev]
                )? == 1,
                CHANGED
            );
            Ok(Value::Null)
        }
        "extension.run" => {
            let row = selected(c, p, a)?;
            ensure!(row.data.enabled, DISABLED);
            let input = a["input"].as_str().context(INVALID)?;
            let profile = setting(c, "profile");
            runner::run(&row.data.manifest, input, string(&profile, "locale"))
        }
        _ => bail!(INVALID),
    }
}
impl Service {
    pub(crate) fn extension_action(&self, method: &str, a: &Value) -> Result<Value> {
        let p = id(a, "project")?;
        let enabled = || {
            !self.emergency.load(SeqCst) && !self.paused.load(SeqCst) && !self.closing.load(SeqCst)
        };
        if method == "extension.run" || method == "extension.enable" && a["enabled"] == true {
            ensure!(enabled(), STOPPED)
        }
        let mut conn = self.conn()?;
        let tx = conn.transaction()?;
        ensure_project(&tx, p)?;
        ensure!(
            setting(&tx, "project") == p,
            "Il progetto attivo è cambiato."
        );
        let result = action(&tx, p, method, a)?;
        if method == "extension.run" || method == "extension.enable" && a["enabled"] == true {
            ensure!(enabled(), STOPPED)
        }
        tx.commit()?;
        Ok(result)
    }
}
