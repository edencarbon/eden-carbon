//! Project-scoped lookups for the library sidebar. Unlike global search, these
//! return no snippets and never read saved files or versions outside SQLite.
use super::*;
use std::collections::BTreeSet;

const MAX_PREFIX: usize = 8192;
const MAX_TAGS: usize = 32;
const MAX_HITS: usize = 20_000;
const INVALID: &str = "Richiesta proprietà non valida.";
const STALE: &str = "Riapri la Biblioteca nel progetto attivo.";
const LONG: &str = "Cerca con un massimo di 512 caratteri.";

#[derive(Default)]
struct Properties {
    tags: BTreeSet<String>,
    partial: bool,
}

impl Properties {
    fn push(&mut self, raw: &str) {
        let s = raw.trim();
        let unquoted = if s.starts_with(['\'', '"']) {
            if s.len() < 2 || s.as_bytes().last() != s.as_bytes().first() {
                self.partial = true;
                return;
            }
            &s[1..s.len() - 1]
        } else {
            s
        };
        if s.starts_with('#') {
            return;
        }
        let tag = unquoted.trim().trim_start_matches('#').to_lowercase();
        if tag.is_empty()
            || tag.chars().count() > 64
            || !tag
                .chars()
                .all(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | '/' | ' '))
            || tag.split('/').any(|p| p.trim().is_empty())
            || (self.tags.len() >= MAX_TAGS && !self.tags.contains(&tag))
        {
            self.partial = true;
            return;
        }
        self.tags.insert(tag);
    }

    fn from_header(data: &[u8]) -> Self {
        // Never process arbitrary YAML, aliases, directives or objects. Only a
        // small explicit scalar / list syntax under a top-level tags key.
        let mut out = Self::default();
        let raw = data.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(data);
        if !raw.starts_with(b"---\n") && !raw.starts_with(b"---\r\n") {
            return out;
        }
        let mut used = data.len() - raw.len();
        let mut found = false;
        let mut in_list = false;
        for (i, line) in raw.split_inclusive(|&byte| byte == b'\n').enumerate() {
            used += line.len();
            if used > MAX_PREFIX {
                break;
            }
            if i == 0 {
                continue;
            }
            let Ok(text) = std::str::from_utf8(line) else {
                break;
            };
            let text = text.trim_end();
            if text == "---" {
                return out;
            }
            if text.is_empty() || text.trim_start().starts_with('#') {
                continue;
            }
            if in_list && let Some(s) = text.trim_start().strip_prefix("- ") {
                out.push(s);
                continue;
            }
            if in_list && (text.starts_with(char::is_whitespace) || text == "-") {
                out.partial = true;
            }
            in_list = false;
            let Some((key, value)) = text.split_once(':') else {
                continue;
            };
            if !key.trim_end().eq_ignore_ascii_case("tags") {
                continue;
            }
            if found {
                return Self {
                    partial: true,
                    ..Default::default()
                };
            }
            found = true;
            let value = value.trim();
            if value.is_empty() {
                in_list = true
            } else if let Some(list) = value.strip_prefix('[').and_then(|s| s.strip_suffix(']')) {
                if !list.trim().is_empty() {
                    for element in list.split(',') {
                        out.push(element)
                    }
                }
            } else {
                out.push(value);
            }
        }
        Self {
            partial: found || data.len() > MAX_PREFIX,
            ..Default::default()
        }
    }
}

fn current(c: &Connection, p: &str) -> Result<()> {
    ensure!(
        setting(c, "project") == p
            && c.has_row(
                "SELECT 1 FROM projects pr JOIN spaces s ON s.id=pr.space
         WHERE pr.id=? AND pr.archived=0 AND NOT EXISTS
         (SELECT 1 FROM space_bin b WHERE b.space=s.id)",
                [p]
            )?,
        STALE
    );
    Ok(())
}

pub(super) fn read(c: &Connection, p: &str, a: &Value) -> Result<Value> {
    current(c, p)?;
    let wanted = a["entries"].as_array().context(INVALID)?;
    ensure!((1..=96).contains(&wanted.len()), INVALID);
    let mut keys = BTreeSet::new();
    let mut rows = Vec::with_capacity(wanted.len());
    let mut statement = c.prepare(
        "SELECT substr(CAST(content AS BLOB),1,?4)
         FROM notes WHERE project=?1 AND id=?2 AND rev=?3",
    )?;
    for entry in wanted {
        let key = id(entry, "id").map_err(|_| anyhow::anyhow!(INVALID))?;
        let rev = entry["rev"].as_i64().filter(|n| *n > 0).context(INVALID)?;
        ensure!(keys.insert(key), INVALID);
        let prefix: Option<Vec<u8>> = statement
            .query_row(params![p, key, rev, (MAX_PREFIX + 1) as i64], |row| {
                row.get(0)
            })
            .optional()?;
        if let Some(prefix) = prefix {
            let props = Properties::from_header(&prefix);
            rows.push(json!({"id":key,"rev":rev,"tags":props.tags,"partial":props.partial}));
        }
    }
    Ok(json!({"project":p,"entries":rows}))
}

pub(super) fn matches(c: &Connection, p: &str, a: &Value) -> Result<Value> {
    current(c, p)?;
    let q = a["q"].as_str().context(INVALID)?;
    ensure!(q.chars().count() <= 512, LONG);
    let words = terms(q);
    let mut ids = Vec::new();
    if !words.is_empty() {
        let mut statement = c.prepare(
            "SELECT n.id FROM search JOIN notes n ON n.id=search.id AND n.project=search.project
             WHERE search MATCH ?1 AND search.project=?2 AND n.archived=0
             ORDER BY n.favorite DESC,n.modified DESC,n.id LIMIT ?3",
        )?;
        ids = statement
            .query_map(params![words, p, (MAX_HITS + 1) as i64], |row| {
                row.get::<_, String>(0)
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
    }
    let partial = ids.len() > MAX_HITS
        || q.split(|c: char| !c.is_alphanumeric())
            .filter(|w| !w.is_empty())
            .nth(16)
            .is_some();
    ids.truncate(MAX_HITS);
    Ok(json!({"project":p,"ids":ids,"partial":partial}))
}

#[cfg(test)]
mod tests;
