//! Only the note id, revision, offsets, expiry and derived unit vectors are
//! persisted. Markdown is rechecked on both sides of any CPU work.
use super::{
    INVALID, STALE,
    vector::{self, Encoder, Vector},
};
use crate::{
    Service,
    components::pin,
    library,
    media::locked_local_input,
    util::{hash, id, now, string},
};
use anyhow::{Context, Result, ensure};
use rusqlite::{Connection, params};
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::BTreeMap;

const BATCH: usize = 48;
const PASSAGE: usize = 380;
pub(super) fn encoder() -> Result<&'static str> {
    Ok(string(pin(super::PACKAGE)?, "id"))
}

#[derive(Clone, Serialize)]
pub(super) struct Source {
    pub id: String,
    pub revision: i64,
    pub hash: String,
    pub bytes: usize,
    pub offset: usize,
    pub expires: i64,
    pub count: usize,
}
pub(super) struct Inventory {
    pub notes: Vec<Source>,
    pub revision: String,
}
impl Inventory {
    pub fn status(&self) -> Value {
        let eligible = self.notes.len();
        let complete = self.notes.iter().filter(|n| n.offset == n.bytes).count();
        let bytes: usize = self.notes.iter().map(|n| n.bytes).sum();
        let covered: usize = self.notes.iter().map(|n| n.offset).sum();
        let passages: usize = self.notes.iter().map(|n| n.count).sum();
        let expires = self
            .notes
            .iter()
            .filter(|n| n.expires > 0)
            .map(|n| n.expires)
            .min();
        json!({"revision":self.revision,"eligible":eligible,"complete":complete,"bytes":bytes,
            "covered":covered,"passages":passages,"expires":expires})
    }
}
pub(super) fn inventory(db: &Connection, p: &str) -> Result<Inventory> {
    let time = now();
    db.execute(
        "DELETE FROM recall_vectors WHERE expires>0 AND expires<=?",
        [time],
    )?;
    let mut stmt=db.prepare(
        "SELECT n.id,n.rev,n.hash,length(CAST(n.content AS BLOB)),coalesce(max(v.stop),0),coalesce(min(v.expires),0),count(v.start)
         FROM notes n LEFT JOIN recall_vectors v ON v.note=n.id AND v.rev=n.rev AND v.source=n.hash AND v.encoder=?1
         WHERE n.project=?2 AND n.excluded=0 AND n.archived=0 AND length(CAST(n.content AS BLOB))>0
         GROUP BY n.id ORDER BY n.id")?;
    let notes = stmt
        .query_map(params![encoder()?, p], |r| {
            Ok(Source {
                id: r.get(0)?,
                revision: r.get(1)?,
                hash: r.get(2)?,
                bytes: r.get::<_, u32>(3)? as usize,
                offset: r.get::<_, u32>(4)? as usize,
                expires: r.get(5)?,
                count: r.get::<_, u32>(6)? as usize,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    ensure!(
        notes
            .iter()
            .all(|n| n.bytes <= 2_000_000 && n.offset <= n.bytes),
        INVALID
    );
    let revision = hash(&serde_json::to_vec(&(p, encoder()?, &notes))?);
    Ok(Inventory { notes, revision })
}

pub(super) fn read_note(app: &Service, db: &Connection, p: &str, key: &str) -> Result<Value> {
    let n = library::find(db, p, key)?;
    ensure!(
        id(&n, "id")? == key && n["archived"] == 0 && n["excluded"] == 0,
        STALE
    );
    let path = library::path(&app.root, db, p, key, string(&n, "kind"))?;
    let mut raw = locked_local_input(&path).context(STALE)?;
    ensure!(raw.metadata()?.len() <= 2_010_000, STALE);
    use sha2::{Digest, Sha256};
    let mut digest = Sha256::new();
    std::io::copy(&mut raw, &mut digest)?;
    ensure!(format!("{:x}", digest.finalize()) == n["hash"], STALE);
    Ok(n)
}

fn boundary(s: &str, mut limit: usize) -> usize {
    limit = limit.min(s.len());
    while !s.is_char_boundary(limit) {
        limit -= 1
    }
    limit
}
pub(super) fn stop(s: &str) -> usize {
    let end = boundary(s, PASSAGE);
    if end == s.len() {
        return end;
    }
    // Avoid splitting a word or sentence where practical. Advance in bytes,
    // with an exact UTF-8 boundary even for long unbroken strings.
    let prefix = &s[..end];
    prefix
        .char_indices()
        .rev()
        .find(|(i, c)| *i >= end / 2 && c.is_whitespace())
        .map_or(end, |(i, c)| i + c.len_utf8())
}

struct Piece {
    note: String,
    start: usize,
    stop: usize,
    text: String,
    until: i64,
}
pub(super) struct Batch {
    pieces: Vec<Piece>,
    revision: String,
}
impl Batch {
    pub fn prepare(
        app: &Service,
        db: &Connection,
        p: &str,
        inv: Inventory,
        days: i64,
    ) -> Result<Self> {
        ensure!(matches!(days, 0 | 7 | 30 | 90), INVALID);
        let until = if days == 0 {
            0
        } else {
            now() + days * 86_400_000
        };
        let mut pieces = Vec::new();
        for src in inv.notes.iter().filter(|s| s.offset < s.bytes) {
            let n = read_note(app, db, p, &src.id)?;
            ensure!(n["rev"] == src.revision && n["hash"] == src.hash, STALE);
            let name = string(&n, "title");
            let title = &name[..boundary(name, 90)];
            let body = string(&n, "content");
            let mut start = src.offset;
            while start < src.bytes {
                let part = body.get(start..).context(INVALID)?;
                let width = stop(part);
                ensure!(width > 0, INVALID);
                let text = format!("{title}\n{}", &part[..width]);
                pieces.push(Piece {
                    note: src.id.clone(),
                    start,
                    stop: start + width,
                    text,
                    until: if src.count == 0 { until } else { src.expires },
                });
                start += width;
                if pieces.len() == BATCH {
                    break;
                }
            }
            if pieces.len() == BATCH {
                break;
            }
        }
        Ok(Self {
            pieces,
            revision: inv.revision,
        })
    }
    pub fn empty(&self) -> bool {
        self.pieces.is_empty()
    }
    pub fn encode(&self, worker: &mut Encoder<'_>) -> Result<Vec<Vector>> {
        let mut vectors = vec![];
        for group in self.pieces.chunks(4) {
            vectors.extend(vector::encode(
                worker,
                &group.iter().map(|r| r.text.as_str()).collect::<Vec<_>>(),
                false,
            )?);
        }
        Ok(vectors)
    }
    pub fn commit(
        self,
        app: &Service,
        db: &mut Connection,
        p: &str,
        vectors: &[Vector],
        cancelled: impl Fn() -> bool,
    ) -> Result<Value> {
        ensure!(!self.empty() && vectors.len() == self.pieces.len(), INVALID);
        let tx = db.transaction()?;
        let current = inventory(&tx, p)?;
        ensure!(current.revision == self.revision && !cancelled(), STALE);
        let mut checked = BTreeMap::new();
        for (r, vector) in self.pieces.iter().zip(vectors) {
            if !checked.contains_key(&r.note) {
                let n = read_note(app, &tx, p, &r.note)?;
                checked.insert(
                    r.note.clone(),
                    (
                        n["rev"].as_i64().context(STALE)?,
                        string(&n, "hash").to_owned(),
                    ),
                );
            }
            let (rev, source) = checked.get(&r.note).context(STALE)?;
            ensure!(!cancelled() && (r.until == 0 || r.until > now()), STALE);
            tx.execute(
                "INSERT INTO recall_vectors(note,rev,source,encoder,start,stop,expires,embedding)
                VALUES(?,?,?,?,?,?,?,?)",
                params![
                    r.note,
                    rev,
                    source,
                    encoder()?,
                    r.start as i64,
                    r.stop as i64,
                    r.until,
                    vector.bytes()
                ],
            )?;
        }
        let status = inventory(&tx, p)?.status();
        ensure!(!cancelled(), STALE);
        tx.commit()?;
        Ok(status)
    }
}
pub(super) fn clear(db: &Connection, p: &str) -> Result<usize> {
    Ok(db.execute(
        "DELETE FROM recall_vectors WHERE note IN (SELECT id FROM notes WHERE project=?)",
        [p],
    )?)
}
