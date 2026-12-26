//! The graph may truncate its output. Rename review always checks the whole project.
use super::*;
use crate::vault::visit_note_links;
use sha2::{Digest, Sha256};
use std::collections::HashMap;

#[derive(Default)]
pub(crate) struct Index {
    // An ambiguous title must never silently resolve to the first note in the DB.
    titles: HashMap<String, Option<String>>,
    ids: HashMap<String, (String, bool)>,
}
impl Index {
    pub(crate) fn build(db: &Connection, p: &str, change: Option<(&str, &str)>) -> Result<Self> {
        let mut index = Self::default();
        let mut statement =
            db.prepare("SELECT id,title,kind,archived FROM notes WHERE project=?")?;
        let mut rows = statement.query([p])?;
        while let Some(row) = rows.next()? {
            let uid: String = row.get(0)?;
            let title: String = row.get(1)?;
            let kind: String = row.get(2)?;
            let active = !row.get::<_, bool>(3)?;
            index
                .ids
                .insert(uid.clone(), (folder(&kind)?.to_lowercase(), active));
            if active {
                let name = change
                    .filter(|(id, _)| *id == uid)
                    .map_or(title.as_str(), |(_, s)| s);
                index
                    .titles
                    .entry(name.to_lowercase().replace('\\', "/"))
                    .and_modify(|v| *v = None)
                    .or_insert(Some(uid));
            }
        }
        Ok(index)
    }
    pub(crate) fn resolve(&self, raw: &str, origin: &str) -> Option<&str> {
        let normalized = raw.trim().to_lowercase().replace('\\', "/");
        let text = normalized.strip_prefix("./").unwrap_or(&normalized);
        let (dir, leaf) = text.rsplit_once('/').unwrap_or(("", text));
        if let Some((id, (folder, active))) = self.ids.get_key_value(leaf) {
            if dir.is_empty() || dir.strip_prefix("../").unwrap_or(dir) == folder {
                if !*active
                    || (normalized.starts_with("./")
                        && dir.is_empty()
                        && !folder.eq_ignore_ascii_case(origin))
                {
                    return None;
                }
                return Some(id);
            }
        }
        // Slashes are legal in a note title. Do not silently drop a folder prefix.
        self.titles.get(text).and_then(|v| v.as_deref())
    }
}
pub(super) fn graph(c: &Connection, p: &str, summary: bool) -> Result<Value> {
    let index = Index::build(c, p, None)?;
    let mut out = vec![];
    let mut truncated = false;
    let mut st =
        c.prepare("SELECT id,kind,content FROM notes WHERE project=? AND archived=0 ORDER BY id")?;
    let mut rs = st.query([p])?;
    while let Some(row) = rs.next()? {
        let n: String = row.get(0)?;
        let kind: String = row.get(1)?;
        let dir = folder(&kind)?;
        let text: String = row.get(2)?;
        visit_note_links(&text, |target, start| {
            if out.len() >= 20_000 {
                truncated = true;
                return false;
            }
            let to = index.resolve(target, dir);
            out.push(json!({"from":n,"to":to,"target":cut(target,150),"snippet":cut(&text[start..],110)}));
            true
        });
        if truncated {
            break;
        }
    }
    Ok(if summary {
        json!({"links":out,"truncated":truncated})
    } else {
        json!(out)
    })
}

// Never rewrite a second file on a single-note save. Bind permission to each
// affected version, its original file, the proposed title and the editor draft.
pub(super) fn impact(
    service: &Service,
    db: &Connection,
    p: &str,
    previous: &Value,
    title: &str,
    draft: &str,
) -> Result<Value> {
    let uid = id(previous, "id")?;
    let old = Index::build(db, p, None)?;
    let new = Index::build(db, p, Some((uid, title)))?;
    let mut digest = Sha256::new();
    digest.update(serde_json::to_vec(&json!([
        p,
        uid,
        previous["rev"],
        previous["hash"],
        previous["title"],
        title,
        hash(draft.as_bytes())
    ]))?);
    let mut count = 0usize;
    let mut archived = 0usize;
    let mut lost = 0usize;
    let mut affected = 0usize;
    let mut examples = Vec::new();
    let mut st = db.prepare("SELECT id,title,kind,rev,hash,archived,content FROM notes WHERE project=?1 AND (id=?2 OR instr(content,'[')>0) ORDER BY archived,id")?;
    let mut rows = st.query([p, uid])?;
    while let Some(row) = rows.next()? {
        let source: String = row.get(0)?;
        let label: String = row.get(1)?;
        let kind: String = row.get(2)?;
        let rev: i64 = row.get(3)?;
        let fingerprint: String = row.get(4)?;
        let hidden: bool = row.get(5)?;
        let original: String = row.get(6)?;
        let body = if source == uid { draft } else { &original };
        let dir = folder(&kind)?;
        let start_count = count;
        visit_note_links(body, |target, position| {
            let from = old.resolve(target, dir);
            let to = new.resolve(target, dir);
            if from == to {
                return true;
            }
            if from.is_some() {
                lost += 1;
            }
            if hidden {
                archived += 1;
            }
            if count == start_count && examples.len() < 24 {
                examples.push(json!({"source":source,"title":label,"archived":hidden,"before":from,"after":to,"target":cut(target,160),"sample":cut(&body[position..],110)}));
            }
            count += 1;
            // Each changing reference follows from these exact inputs.
            digest.update(position.to_le_bytes());
            digest.update(from.unwrap_or("-").as_bytes());
            digest.update(to.unwrap_or("-").as_bytes());
            true
        });
        if start_count != count {
            affected += 1;
            let source_file = path(&service.root, db, p, &source, &kind)?;
            checked_file(&source_file)?;
            ensure!(
                fs::metadata(&source_file)?.len() <= 2_010_000
                    && file_hash(&source_file)? == fingerprint,
                OUTSIDE
            );
            digest.update(serde_json::to_vec(&json!([
                source,
                rev,
                hidden,
                fingerprint
            ]))?);
        }
    }
    Ok(
        json!({"count":count,"lost":lost,"gained":count-lost,"archived":archived,
        "affected":affected,"examples":examples,"digest":format!("{:x}",digest.finalize())}),
    )
}
