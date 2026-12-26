//! Explicit, profile- and project-scoped storage for verified cloud API keys.
//! No startup scan, credential list, network call or key-returning IPC command.
use super::{ConnectionInfo, Service, cloud};
use crate::util::{ensure_project, hash, id, required, setting, string};
use anyhow::{Context, Result, bail, ensure};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::sync::atomic::Ordering::SeqCst;
use windows_sys::Win32::Security::Credentials::CRED_MAX_CREDENTIAL_BLOB_SIZE;
use zeroize::Zeroizing;

#[cfg(test)]
mod tests;
mod windows;

const INVALID: &str = "Richiesta al Gestore credenziali non valida.";
const STALE: &str = "Il progetto o la sessione API è cambiato. Controlla la selezione.";
const VERIFY: &str = "Verifica il catalogo con la chiave prima di salvarla.";
const MISSING: &str = "Chiave salvata non trovata. Inseriscila per questa sessione.";
const EXISTS: &str = "Chiave già salvata. Conferma la sostituzione per aggiornarla.";
const LONG: &str =
    "La chiave supera i 2.560 byte consentiti da Windows. Usala solo per la sessione.";
const UNAVAILABLE: &str = "Gestore credenziali di Windows non disponibile. Riprova o usa una chiave solo per la sessione.";
const BAD_KEY: &str = "Formato chiave non valido";
const MAX: usize = CRED_MAX_CREDENTIAL_BLOB_SIZE as usize;

trait Store {
    fn present(&self, target: &str) -> Result<bool>;
    fn read(&self, target: &str) -> Result<Zeroizing<Vec<u8>>>;
    fn write(&self, target: &str, key: &[u8]) -> Result<()>;
    fn forget(&self, target: &str) -> Result<()>;
}

struct Windows;

// Unit tests cannot reach WinCred, even through the real dispatcher.
#[cfg(test)]
impl Store for Windows {
    fn present(&self, _: &str) -> Result<bool> {
        bail!(UNAVAILABLE)
    }
    fn read(&self, _: &str) -> Result<Zeroizing<Vec<u8>>> {
        bail!(UNAVAILABLE)
    }
    fn write(&self, _: &str, _: &[u8]) -> Result<()> {
        bail!(UNAVAILABLE)
    }
    fn forget(&self, _: &str) -> Result<()> {
        bail!(UNAVAILABLE)
    }
}

struct Scope<'a> {
    engine: &'a str,
    origin: String,
    target: String,
}

impl<'a> Scope<'a> {
    fn checked(db: &Connection, a: &'a Value) -> Result<Self> {
        let project = id(a, "project")?;
        ensure!(setting(db, "project") == project, STALE);
        ensure_project(db, project)?;
        let profile = setting(db, "profile");
        let account = id(&profile, "id").map_err(|_| anyhow::anyhow!(STALE))?;
        let engine = string(a, "engine");
        ensure!(
            matches!(
                engine,
                "Anthropic" | "OpenAI" | "Gemini" | "OpenRouter" | "Azure OpenAI"
            ),
            INVALID
        );
        let resource = match a.get("resource") {
            None => "",
            Some(value) => value.as_str().context(INVALID)?,
        };
        ensure!((engine == "Azure OpenAI") == !resource.is_empty(), INVALID);
        // Only the adapter chooses the canonical HTTPS origin. For Azure it
        // includes the validated resource name. Deployment is not a host.
        let origin = cloud::origin(engine, resource)?;
        ensure!(origin.starts_with("https://"), INVALID);
        let scope = json!(["EDEN Carbon/API/v1", account, project, engine, origin]);
        let target = format!(
            "EDEN Carbon/API/v1/{engine}/{}",
            hash(scope.to_string().as_bytes())
        );
        Ok(Self {
            engine,
            origin,
            target,
        })
    }

    fn matches(&self, info: &ConnectionInfo) -> bool {
        info.port == 0 && info.engine == self.engine && info.origin().as_ref() == Some(&self.origin)
    }

    fn verified_key<'b>(&self, info: &'b ConnectionInfo, a: &Value) -> Result<&'b [u8]> {
        ensure!(id(a, "id")? == info.id && self.matches(info), STALE);
        ensure!(
            !info.pending && info.tested > 0 && !info.models.is_empty(),
            VERIFY
        );
        let header = info
            .auth
            .as_ref()
            .filter(|h| h.is_sensitive())
            .context(VERIFY)?;
        let key = match self.engine {
            "OpenAI" | "OpenRouter" => header
                .as_bytes()
                .strip_prefix(b"Bearer ")
                .context(BAD_KEY)?,
            "Anthropic" | "Gemini" | "Azure OpenAI" => header.as_bytes(),
            _ => bail!(INVALID),
        };
        validate(key)?;
        Ok(key)
    }
}

fn validate(bytes: &[u8]) -> Result<()> {
    ensure!(bytes.len() <= MAX, LONG);
    ensure!(
        bytes.len() >= 8 && bytes.iter().all(u8::is_ascii_graphic),
        BAD_KEY
    );
    Ok(())
}

fn fields(a: &Value, extra: &[&str]) -> Result<()> {
    ensure!(
        a.as_object().is_some_and(|o| o.keys().all(|k| {
            matches!(
                k.as_str(),
                "project" | "chat" | "engine" | "resource" | "consent"
            ) || extra.contains(&k.as_str())
        })),
        INVALID
    );
    Ok(())
}

// The caller holds the database lock through the operation. Remember also
// holds the session lock, so a concurrent disconnect cannot swap the key.
fn action(
    store: &impl Store,
    db: &Connection,
    method: &str,
    a: &Value,
    info: Option<&ConnectionInfo>,
) -> Result<Value> {
    let scope = Scope::checked(db, a)?;
    let saved = match method {
        "connection.saved" => {
            fields(a, &[])?;
            store.present(&scope.target)?
        }
        "connection.remember" => {
            fields(a, &["id", "replace"])?;
            ensure!(a["consent"] == true, INVALID);
            let replace = match a.get("replace") {
                None => false,
                Some(v) => v.as_bool().context(INVALID)?,
            };
            let key = scope.verified_key(info.context(VERIFY)?, a)?;
            match (store.present(&scope.target)?, replace) {
                (true, false) => bail!(EXISTS),
                (false, true) => bail!(MISSING),
                _ => {}
            }
            store.write(&scope.target, key)?;
            true
        }
        "connection.forget" => {
            fields(a, &[])?;
            ensure!(a["consent"] == true, INVALID);
            store.forget(&scope.target)?;
            false
        }
        _ => bail!(INVALID),
    };
    Ok(json!({"saved":saved}))
}

pub(super) fn manage(s: &Service, method: &str, a: &Value) -> Result<Value> {
    ensure!(!s.closing.load(SeqCst), STALE);
    let db = s.conn()?;
    if method == "connection.remember" {
        let project = id(a, "project")?;
        let slots = s.connections.lock().unwrap();
        action(&Windows, &db, method, a, slots.get(project))
    } else {
        action(&Windows, &db, method, a, None)
    }
}

// Construct the existing pending cloud session directly. Never materialize
// a saved key in a JSON value, frontend object, job, persistent state or log.
// Caller checks network permission and an empty connection slot beforehand.
pub(super) fn session(
    db: &Connection,
    a: &Value,
    build: impl FnOnce(&str) -> Result<ConnectionInfo>,
) -> Result<ConnectionInfo> {
    session_with(&Windows, db, a, build)
}

fn session_with(
    store: &impl Store,
    db: &Connection,
    a: &Value,
    build: impl FnOnce(&str) -> Result<ConnectionInfo>,
) -> Result<ConnectionInfo> {
    ensure!(
        a["consent"] == true && a["authorized"] == true,
        "Conferma di essere autorizzato a usare questa API"
    );
    match a.get("useSaved") {
        None | Some(Value::Bool(false)) => return build(required(a, "key", 4096)?),
        Some(Value::Bool(true)) => {}
        _ => bail!(INVALID),
    }
    fields(a, &["authorized", "useSaved", "deployment"])?;
    let scope = Scope::checked(db, a)?;
    let key = store.read(&scope.target)?;
    validate(&key)?;
    let info = build(std::str::from_utf8(&key).context(BAD_KEY)?)?;
    ensure!(scope.matches(&info) && info.pending && !info.active, STALE);
    Ok(info)
}
