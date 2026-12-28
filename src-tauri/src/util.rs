use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{Read, Write},
    path::{Path, PathBuf},
};

pub trait DbQuery {
    fn has_row<P: rusqlite::Params>(&self, sql: &str, params: P) -> rusqlite::Result<bool>;
}
impl DbQuery for rusqlite::Connection {
    fn has_row<P: rusqlite::Params>(&self, sql: &str, params: P) -> rusqlite::Result<bool> {
        self.prepare_cached(sql)?.exists(params)
    }
}
pub fn new_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}
pub fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
pub fn iso() -> String {
    chrono::Utc::now()
        .with_timezone(&chrono_tz::Europe::Rome)
        .to_rfc3339()
}
pub fn string<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or_default()
}
pub fn required<'a>(v: &'a Value, k: &str, max: usize) -> Result<&'a str> {
    let s = string(v, k).trim();
    ensure!(
        !s.is_empty() && s.len() <= max && !s.contains('\0'),
        "Campo {k} mancante o troppo lungo"
    );
    Ok(s)
}
pub fn id<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    let s = required(v, k, 64)?;
    ensure!(
        s.len() == 32 && s.bytes().all(|b| b.is_ascii_hexdigit()),
        "Identificatore {k} non valido"
    );
    Ok(s)
}
pub fn title(v: &Value, k: &str) -> Result<String> {
    let s = required(v, k, 240)?;
    ensure!(
        s.chars().count() <= 96
            && !s
                .chars()
                .any(|c| c.is_control() || r#"<>:"/\|?*"#.contains(c))
            && !s.ends_with('.'),
        "Usa un titolo breve senza caratteri riservati"
    );
    Ok(s.into())
}
pub fn cut(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}
pub fn hash(data: &[u8]) -> String {
    format!("{:x}", Sha256::digest(data))
}
pub fn file_hash(p: &Path) -> Result<String> {
    file_hash_while(p, || true)
}
pub(crate) fn file_hash_while(p: &Path, keep: impl FnMut() -> bool) -> Result<String> {
    let file = File::open(p).context("File locale non disponibile")?;
    hash_reader(file, keep)
}
fn hash_reader(mut f: impl Read, mut keep: impl FnMut() -> bool) -> Result<String> {
    let mut digest = Sha256::new();
    let mut buf = vec![0; 1024 * 1024];
    loop {
        ensure!(keep(), "Verifica interrotta");
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        digest.update(&buf[..n]);
    }
    Ok(format!("{:x}", digest.finalize()))
}

#[test]
fn interrupted_verification_never_returns_a_partial_digest() -> Result<()> {
    let bytes = vec![17u8; 1024 * 1024 + 1];
    let mut input = bytes.as_slice();
    let mut step = 0;
    let stopped = hash_reader(&mut input, || {
        step += 1;
        step == 1
    });
    assert!(stopped.is_err());
    assert_eq!(input.len(), 1);
    assert_eq!(hash_reader(bytes.as_slice(), || true)?, hash(&bytes));
    Ok(())
}
pub fn checked_file(path: &Path) -> Result<()> {
    use std::os::windows::fs::MetadataExt;
    let m = fs::symlink_metadata(path).context("File assente o non accessibile")?;
    ensure!(
        m.file_type().is_file() && m.file_attributes() & 0x400 == 0,
        "Collegamenti e percorsi speciali non ammessi"
    );
    Ok(())
}
pub fn directory(parent: &Path, rel: impl AsRef<Path>) -> Result<PathBuf> {
    use std::os::windows::fs::MetadataExt;
    let mut cur = parent.to_path_buf();
    for c in rel.as_ref().components() {
        let std::path::Component::Normal(c) = c else {
            bail!("Percorso non valido")
        };
        cur.push(c);
        if !cur.try_exists()? {
            if let Err(e) = fs::create_dir(&cur) {
                if e.kind() != std::io::ErrorKind::AlreadyExists {
                    return Err(e.into());
                }
            }
        }
        let m = fs::symlink_metadata(&cur)?;
        ensure!(
            m.is_dir() && m.file_attributes() & 0x400 == 0,
            "Cartella non sicura o collegamento esterno"
        );
    }
    Ok(cur)
}
pub fn atomic(p: &Path, data: &[u8]) -> Result<()> {
    let mut f = tempfile::NamedTempFile::new_in(p.parent().context("Cartella non valida")?)?;
    f.write_all(data)?;
    f.as_file().sync_all()?;
    f.persist(p)
        .map_err(|e| e.error)
        .context("Impossibile salvare il file. Verifica spazio e permessi")?;
    Ok(())
}
pub fn parse(s: &str) -> Value {
    serde_json::from_str(s).unwrap_or(Value::Null)
}
pub fn rows<P: rusqlite::Params>(
    db: &rusqlite::Connection,
    sql: &str,
    args: P,
) -> Result<Vec<Value>> {
    use rusqlite::types::ValueRef as V;
    let mut stmt = db.prepare(sql)?;
    let names: Vec<String> = stmt.column_names().into_iter().map(String::from).collect();
    let result = stmt
        .query_map(args, |r| {
            let mut row = serde_json::Map::new();
            for (i, col) in names.iter().enumerate() {
                let val = match r.get_ref(i)? {
                    V::Text(s) if col.ends_with("_json") => {
                        serde_json::from_slice(s).unwrap_or_default()
                    }
                    V::Text(s) => Value::String(String::from_utf8_lossy(s).into_owned()),
                    V::Integer(n) => json!(n),
                    V::Real(n) => json!(n),
                    _ => Value::Null,
                };
                row.insert(col.trim_end_matches("_json").into(), val);
            }
            Ok(Value::Object(row))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(result)
}
pub fn setting(c: &rusqlite::Connection, k: &str) -> Value {
    c.query_row("SELECT value FROM settings WHERE key=?", [k], |r| {
        r.get::<_, String>(0)
    })
    .map(|s| parse(&s))
    .unwrap_or_default()
}
pub fn set(c: &rusqlite::Connection, k: &str, v: &Value) -> Result<()> {
    c.execute("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[k,&v.to_string()])?;
    Ok(())
}
pub fn ensure_project(c: &rusqlite::Connection, p: &str) -> Result<()> {
    ensure!(
        c.has_row("SELECT 1 FROM projects WHERE id=? AND archived=0", [p])?,
        "Progetto non disponibile"
    );
    Ok(())
}
pub fn ensure_chat(c: &rusqlite::Connection, p: &str, ch: &str) -> Result<()> {
    ensure_project(c, p)?;
    ensure!(
        c.has_row("SELECT 1 FROM chats WHERE project=? AND id=?", [p, ch])?,
        "Chat esterna al progetto"
    );
    Ok(())
}
pub fn space_ok(root: &Path, required: u64) -> Result<()> {
    ensure!(
        fs2::available_space(root)? >= required.saturating_add(32 * 1024 * 1024),
        "Spazio insufficiente. Libera spazio su disco e riprova"
    );
    Ok(())
}
