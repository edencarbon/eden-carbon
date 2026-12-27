//! Rank literal matches and close concepts independently. Return a passage
//! from each selected note, with enough provenance to verify a later copy.
use super::{
    INVALID, STALE,
    index::{self, read_note},
    vector::Vector,
};
use crate::{
    Service,
    util::{hash, id, now, string},
};
use anyhow::{Context, Result, ensure};
use rusqlite::{Connection, params};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Default)]
struct Match {
    literal: Option<usize>,
    semantic: Option<(f32, usize, usize, i64)>,
}
impl Match {
    fn rank(&self) -> f32 {
        // Keep exact term matches useful even on a partial semantic index.
        let word = self.literal.map_or(0., |i| 1. / (4. + i as f32));
        let semantic = self
            .semantic
            .map_or(0., |(score, ..)| ((score - 0.60) * 1.5).clamp(0., 0.6));
        word + semantic
    }
}
fn words(q: &str) -> Vec<String> {
    let tokens = q
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .take(64)
        .collect::<Vec<_>>();
    // In a question, a two-letter prefix such as "si" or "un" is rarely
    // useful. Keep short searches, numbers, acronyms and non-Latin scripts.
    let longer = tokens.iter().any(|w| w.chars().count() > 2);
    tokens
        .into_iter()
        .filter(|w| !longer || w.len() > 2 || !w.bytes().all(|c| c.is_ascii_lowercase()))
        .map(str::to_lowercase)
        .take(16)
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect()
}
fn literal_range(s: &str, terms: &[String]) -> (usize, usize) {
    let mut best = (0, 0, 0);
    let mut offset = 0;
    while offset < s.len() {
        let end = offset + index::stop(&s[offset..]);
        let text = s[offset..end].to_lowercase();
        let hits = terms.iter().filter(|w| text.contains(*w)).count();
        if best.2 == 0 || hits > best.0 {
            best = (hits, offset, end)
        }
        if hits == terms.len() {
            break;
        }
        offset = end;
    }
    (best.1, best.2)
}

fn ranges(
    db: &Connection,
    p: &str,
    terms: &[String],
    vector: Option<&Vector>,
    cancelled: &impl Fn() -> bool,
) -> Result<Vec<(String, Match)>> {
    let mut matches = BTreeMap::<String, Match>::new();
    if !terms.is_empty() {
        let query = terms
            .iter()
            .map(|t| format!("\"{t}\"*"))
            .collect::<Vec<_>>()
            .join(" OR ");
        let mut stmt=db.prepare(
            "SELECT n.id FROM search JOIN notes n ON n.id=search.id AND n.project=search.project
             WHERE search MATCH ?1 AND n.project=?2 AND n.excluded=0 AND n.archived=0 AND n.content<>''
             ORDER BY bm25(search,0,0,5,1),n.id LIMIT 40")?;
        for (i, key) in stmt
            .query_map(params![query, p], |r| r.get::<_, String>(0))?
            .enumerate()
        {
            matches.entry(key?).or_default().literal = Some(i);
        }
    }
    if let Some(q) = vector {
        let mut stmt = db.prepare(
            "SELECT v.note,v.start,v.stop,v.expires,v.embedding FROM recall_vectors v
             INNER JOIN notes n ON n.id=v.note WHERE n.project=?1 AND v.encoder=?2
             AND n.excluded=0 AND n.archived=0 AND n.rev=v.rev AND n.hash=v.source
             AND (v.expires=0 OR v.expires>?3)",
        )?;
        let mut rows = stmt.query(params![p, index::encoder()?, now()])?;
        while let Some(row) = rows.next()? {
            ensure!(!cancelled(), STALE);
            let similarity = Vector::load(row.get_ref(4)?.as_blob()?)?.similarity(q);
            // Do not surface arbitrary nearest neighbours for unrelated queries.
            if similarity < 0.68 {
                continue;
            }
            let entry = matches.entry(row.get(0)?).or_default();
            if entry.semantic.is_none_or(|(best, ..)| similarity > best) {
                entry.semantic = Some((
                    similarity,
                    row.get::<_, u32>(1)? as usize,
                    row.get::<_, u32>(2)? as usize,
                    row.get(3)?,
                ));
            }
        }
    }
    let mut results = matches.into_iter().collect::<Vec<_>>();
    results.sort_by(|(ai, a), (bi, b)| b.rank().total_cmp(&a.rank()).then_with(|| ai.cmp(bi)));
    Ok(results)
}
fn passage(
    p: &str,
    n: &Value,
    start: usize,
    end: usize,
    expires: i64,
    indexed: bool,
) -> Result<Value> {
    let s = string(n, "content");
    let text = s.get(start..end).context(INVALID)?;
    ensure!(
        !text.is_empty() && text.len() <= 380 && (expires == 0 || expires > now()),
        STALE
    );
    let stamp = hash(&serde_json::to_vec(&(
        p, &n["id"], &n["rev"], &n["hash"], start, end, expires, indexed, text,
    ))?);
    Ok(
        json!({"id":n["id"],"rev":n["rev"],"title":n["title"],"kind":n["kind"],
       "start":start,"end":end,"expires":expires,"stamp":stamp,"text":text,"tokens":text.len().div_ceil(3)}),
    )
}

pub(super) fn find(
    app: &Service,
    db: &Connection,
    p: &str,
    q: &str,
    vector: Option<&Vector>,
    cancelled: impl Fn() -> bool,
) -> Result<Value> {
    let terms = words(q);
    let mut found = Vec::new();
    let mut skipped = 0;
    for (key, hit) in ranges(db, p, &terms, vector, &cancelled)? {
        ensure!(!cancelled(), STALE);
        let Ok(n) = read_note(app, db, p, &key) else {
            skipped += 1;
            if skipped >= 12 {
                break;
            }
            continue;
        };
        let (start, end, expires, similarity) =
            if let Some((score, start, end, expires)) = hit.semantic {
                (start, end, expires, Some(score))
            } else {
                let (start, end) = literal_range(string(&n, "content"), &terms);
                (start, end, 0, None)
            };
        let mut item = passage(p, &n, start, end, expires, similarity.is_some())?;
        item["literal"] = json!(hit.literal.is_some());
        item["similarity"] = json!(similarity);
        found.push(item);
        if found.len() == 6 {
            break;
        }
    }
    ensure!(!cancelled(), STALE);
    Ok(json!({"hits":found,"skipped":skipped}))
}

pub(super) fn take(app: &Service, db: &Connection, p: &str, a: &Value) -> Result<Value> {
    let n = read_note(app, db, p, id(a, "id")?)?;
    let start = a["start"].as_u64().context(STALE)? as usize;
    let end = a["end"].as_u64().context(STALE)? as usize;
    let expires = a["expires"].as_i64().context(STALE)?;
    let indexed = !a["similarity"].is_null();
    let result = passage(p, &n, start, end, expires, indexed)?;
    ensure!(
        a["stamp"] == result["stamp"] && a["rev"] == result["rev"],
        STALE
    );
    if indexed {
        let exists:bool=db.query_row("SELECT EXISTS(SELECT 1 FROM recall_vectors
              WHERE note=?1 AND start=?2 AND stop=?3 AND expires=?4 AND encoder=?5 AND rev=?6 AND source=?7)",
            params![id(a,"id")?,start as i64,end as i64,expires,index::encoder()?,n["rev"].as_i64(),string(&n,"hash")],|row|row.get(0))?;
        ensure!(exists, STALE);
    }
    Ok(result)
}
