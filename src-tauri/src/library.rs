use crate::{Service, store::project_path, util::*};
use anyhow::{Context, Result, bail, ensure};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use std::{fs, path::PathBuf};
mod links;
pub(crate) use links::Index as NoteIndex;
mod history;
mod properties;
#[cfg(test)]
mod tests;

const OUTSIDE: &str = "Il file Markdown è stato modificato fuori da EDEN Carbon. Importa una copia prima di continuare";
const CONFLICT: &str = "Conflitto. Apri la versione più recente o salva una copia";

fn fields(a: &Value) -> Result<(&str, &str)> {
    let name = required(a, "title", 384)?;
    ensure!(
        name.chars().count() <= 96 && !name.chars().any(char::is_control),
        "Usa un titolo di massimo 96 caratteri su una riga"
    );
    let text = string(a, "content");
    ensure!(
        text.len() <= 2_000_000 && !text.contains('\0'),
        "Nota troppo grande o dati non testuali"
    );
    Ok((name, text))
}

/// Keep untrusted excerpts literal in Markdown reports. Pick a fence longer
/// than any run in the text, including unfinished code blocks.
pub(crate) fn report_literal(text: &str) -> Option<String> {
    if text.trim().is_empty() || text.contains('\0') || text.len() > 2_000_000 {
        return None;
    }
    let mut consecutive = 0usize;
    let mut width = 3usize;
    for b in text.bytes() {
        consecutive = if b == b'`' { consecutive + 1 } else { 0 };
        width = width.max(consecutive + 1);
    }
    if width > 1024 || text.len() + 2 * width + 6 > 2_000_000 {
        return None;
    }
    let marker = "`".repeat(width);
    Some(format!("{marker}text\n{text}\n{marker}"))
}

pub(crate) fn folder(kind: &str) -> Result<&str> {
    match kind {
        "note" => Ok("Memoria"),
        "source" => Ok("Fonti"),
        "report" => Ok("Report"),
        "task" => Ok("Lavori"),
        _ => bail!("Tipo di nota non supportato"),
    }
}
pub fn find(c: &Connection, p: &str, n: &str) -> Result<Value> {
    rows(c,"SELECT id,title,kind,content,modified,rev,excluded,favorite,archived,hash FROM notes WHERE project=? AND id=?",[p,n])?.pop().context("Nota non presente in questo progetto")
}
pub fn path(
    root: &std::path::Path,
    c: &Connection,
    p: &str,
    n: &str,
    kind: &str,
) -> Result<PathBuf> {
    let d = project_path(root, c, p)?;
    Ok(directory(&d, folder(kind)?)?.join(format!("{n}.md")))
}
pub fn markdown(p: &str, s: &str, n: &str, kind: &str, name: &str, text: &str, rev: i64) -> String {
    format!(
        "---\nid: {n}\nprogetto_id: {p}\nspazio_id: {s}\ntipo: {kind}\ntitle: {}\nversione: {rev}\naggiornato: {}\n---\n\n# {name}\n\n{text}\n",
        json!(name),
        iso()
    )
}
fn terms(q: &str) -> String {
    q.split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .take(16)
        .map(|w| format!("\"{w}\"*"))
        .collect::<Vec<_>>()
        .join(" AND ")
}
fn search(c: &Connection, p: &str, q: &str) -> Result<Vec<Value>> {
    let words = terms(q);
    if words.is_empty() {
        return Ok(vec![]);
    }
    rows(
        c,
        "SELECT n.id,n.title,n.kind,n.excluded,snippet(search,3,'[',']',' … ',24) excerpt FROM search JOIN notes n ON n.id=search.id AND n.project=search.project WHERE search MATCH ? AND n.project=? AND n.archived=0 ORDER BY bm25(search,0,0,5,1) LIMIT 80",
        params![words, p],
    )
}
impl Service {
    pub fn save_note(&self, a: &Value) -> Result<Value> {
        self.save_note_checked(a, |_, _| Ok(()))
    }

    pub(crate) fn save_note_checked(
        &self,
        a: &Value,
        before_commit: impl FnOnce(&Connection, &Value) -> Result<()>,
    ) -> Result<Value> {
        let p = id(a, "project")?;
        // The on-disk name is an internal id. Natural-language titles may end
        // with punctuation or contain separators such as "Q/A".
        let (name, text) = fields(a)?;
        let kind = if string(a, "kind").is_empty() {
            "note"
        } else {
            string(a, "kind")
        };
        let n = if string(a, "id").is_empty() {
            new_id()
        } else {
            id(a, "id")?.to_owned()
        };
        let mut c = self.conn()?;
        let tx = c.transaction()?;
        ensure_project(&tx, p)?;
        ensure!(
            !tx.has_row("SELECT 1 FROM objects WHERE id=?", [&n])?,
            "Identificatore già in uso"
        );
        let dest = path(&self.root, &tx, p, &n, kind)?;
        let mut rev = 1;
        let old: Option<Vec<u8>> = if tx.has_row("SELECT 1 FROM notes WHERE id=?", [&n])? {
            let prev = find(&tx, p, &n)?;
            ensure!(a["rev"] == prev["rev"] && prev["kind"] == kind, CONFLICT);
            if name != string(&prev, "title") {
                let review = links::impact(self, &tx, p, &prev, name, text)?;
                ensure!(
                    (review["count"] == 0 && a["rename"].is_null())
                        || (a["rename"]["digest"] == review["digest"]
                            && (review["count"] == 0 || a["rename"]["consent"] == true)),
                    "I collegamenti sono cambiati. Controlla la rinomina e salva di nuovo."
                );
            }
            checked_file(&dest)?;
            ensure!(fs::metadata(&dest)?.len() <= 2_010_000, OUTSIDE);
            let bytes = fs::read(&dest)?;
            ensure!(hash(&bytes) == prev["hash"], OUTSIDE);
            rev = prev["rev"].as_i64().unwrap_or(0) + 1;
            tx.execute(
                "INSERT INTO versions VALUES(?,?,?,?)",
                params![
                    n,
                    rev - 1,
                    prev["modified"].as_i64().unwrap_or_else(now),
                    prev.to_string()
                ],
            )?;
            Some(bytes)
        } else {
            ensure!(string(a, "id").is_empty() || a["rev"].is_null(), CONFLICT);
            ensure!(!dest.try_exists()?, "Il file esiste già");
            None
        };
        let space: String =
            tx.query_row("SELECT space FROM projects WHERE id=?", [p], |r| r.get(0))?;
        let md = markdown(p, &space, &n, kind, &name, text, rev);
        tx.execute("INSERT INTO notes(id,project,title,content,kind,modified,rev,hash) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,content=excluded.content,modified=excluded.modified,rev=excluded.rev,hash=excluded.hash",params![n,p,name,text,kind,now(),rev,hash(md.as_bytes())])?;
        tx.execute("DELETE FROM search WHERE id=? AND project=?", [&n, p])?;
        tx.execute(
            "INSERT INTO search(id,project,title,content) VALUES(?,?,?,?)",
            [n.as_str(), p, name, text],
        )?;
        tx.execute(
            "UPDATE projects SET modified=? WHERE id=?",
            params![now(), p],
        )?;
        let r = find(&tx, p, &n)?;
        before_commit(&tx, &r)?;
        atomic(&dest, md.as_bytes())?;
        if let Err(e) = tx.commit() {
            if let Some(b) = old {
                atomic(&dest, &b)?
            } else {
                fs::remove_file(dest)?
            }
            return Err(e.into());
        }
        Ok(r)
    }
    pub fn library(&self, method: &str, a: &Value) -> Result<Value> {
        if method == "note.save" {
            return self.save_note(a);
        }
        let p = id(a, "project")?;
        let mut c = self.conn()?;
        ensure_project(&c, p)?;
        match method {
            "note.properties" => properties::read(&c, p, a),
            "note.matches" => properties::matches(&c, p, a),
            "note.read" => find(&c, p, id(a, "id")?),
            "note.history" => history::read(&c, p, a),
            "note.rename.preview" => {
                let (name, text) = fields(a)?;
                let prev = find(&c, p, id(a, "id")?)?;
                ensure!(
                    prev["rev"] == a["rev"] && prev["kind"] == a["kind"],
                    CONFLICT
                );
                links::impact(self, &c, p, &prev, name, text)
            }
            "note.toggle" => {
                let n = id(a, "id")?;
                let _ = find(&c, p, n)?;
                let k = required(a, "field", 14)?;
                ensure!(
                    matches!(k, "excluded" | "favorite" | "archived"),
                    "Proprietà sconosciuta"
                );
                let t = c.transaction()?;
                t.execute(
                    &format!("UPDATE notes SET {k}=1-{k} WHERE id=? AND project=?"),
                    [n, p],
                )?;
                if k == "archived" {
                    t.execute("DELETE FROM search WHERE id=? AND project=?", [n, p])?;
                    t.execute("INSERT INTO search(id,project,title,content) SELECT id,project,title,content FROM notes WHERE id=? AND project=? AND archived=0",[n,p])?;
                }
                t.commit()?;
                find(&c, p, n)
            }
            "note.reindex" => {
                let tx = c.transaction()?;
                tx.execute("DELETE FROM search WHERE project=?", [p])?;
                let count=tx.execute("INSERT INTO search(id,project,title,content) SELECT id,project,title,content FROM notes WHERE project=? AND archived=0",[p])?;
                tx.commit()?;
                Ok(json!({"count":count}))
            }
            "note.links" => links::graph(&c, p, a["summary"] == true),
            "search" => {
                let q = required(a, "q", 250)?;
                let notes = search(&c, p, q)?;
                // Seek backwards within each chat. Joining the single winning
                // sequence preserves title-only hits without duplicating chats.
                let chats = rows(
                    &c,
                    "SELECT ch.id,ch.title,hit.seq AS matchSeq
                     FROM chats ch
                     LEFT JOIN messages hit ON hit.seq=(
                         SELECT m.seq FROM messages m
                         WHERE m.chat=ch.id AND instr(lower(m.text),lower(?2))>0
                         ORDER BY m.seq DESC LIMIT 1
                     )
                     WHERE ch.project=?1
                       AND (hit.seq IS NOT NULL OR instr(lower(ch.title),lower(?2))>0)
                     ORDER BY ch.modified DESC,ch.rowid DESC LIMIT 50",
                    params![p, q],
                )?;
                Ok(json!({"notes":notes,"chats":chats}))
            }
            "asset.add" => {
                let name = title(a, "name")?;
                let text = string(a, "text");
                ensure!(
                    !text.is_empty() && text.len() <= 1_000_000 && !text.contains('\0'),
                    "Usa file di testo UTF-8 fino a 1 MB"
                );
                let d = directory(&project_path(&self.root, &c, p)?, "Allegati")?;
                let asset = new_id();
                let dest = d.join(format!("{asset}.txt"));
                let tx = c.transaction()?;
                tx.execute(
                    "INSERT INTO assets VALUES(?,?,?,'text',?,?,?)",
                    params![
                        asset,
                        p,
                        name,
                        hash(text.as_bytes()),
                        text.len() as i64,
                        now()
                    ],
                )?;
                atomic(&dest, text.as_bytes())?;
                tx.commit()?;
                Ok(json!({"id":asset,"name":name,"type":"file","bytes":text.len()}))
            }
            "references" => Ok(json!(self.references(&c, p, &a["refs"])?)),
            _ => bail!("Comando sconosciuto"),
        }
    }
    pub fn references(&self, c: &Connection, p: &str, refs: &Value) -> Result<Vec<Value>> {
        let mut result = vec![];
        let mut total = 0;
        if let Some(list) = refs.as_array() {
            ensure!(list.len() <= 12, "Seleziona al massimo 12 riferimenti");
            for item in list {
                let n = id(item, "id")?;
                let (name, body) = match string(item, "type") {
                    "note" => {
                        let v = find(c, p, n)?;
                        ensure!(
                            v["archived"] == 0 && v["excluded"] == 0,
                            "Nota archiviata o esclusa dalla memoria"
                        );
                        let path = path(&self.root, c, p, n, string(&v, "kind"))?;
                        checked_file(&path)?;
                        ensure!(
                            file_hash(&path)? == v["hash"],
                            "Nota modificata fuori dall'app. Verifica prima di allegarla"
                        );
                        (
                            string(&v, "title").to_string(),
                            string(&v, "content").to_string(),
                        )
                    }
                    "file" => {
                        let (name,digest):(String,String)=c.query_row("SELECT name,hash FROM assets WHERE id=? AND project=? AND kind='text'",[n,p],|r|Ok((r.get(0)?,r.get(1)?))).optional()?.context("File esterno al progetto")?;
                        let path = directory(&project_path(&self.root, c, p)?, "Allegati")?
                            .join(format!("{n}.txt"));
                        checked_file(&path)?;
                        ensure!(path.metadata()?.len() <= 1_000_000, "File troppo grande");
                        let body = fs::read_to_string(path)?;
                        ensure!(
                            hash(body.as_bytes()) == digest,
                            "Allegato modificato sul disco"
                        );
                        (name, body)
                    }
                    "chat" => {
                        ensure_chat(c, p, n)?;
                        let name: String =
                            c.query_row("SELECT title FROM chats WHERE id=?", [n], |r| r.get(0))?;
                        let msgs = crate::connectors::completed_turns(c, n, i64::MAX, 16)?;
                        (name, json!(msgs).to_string())
                    }
                    _ => bail!("Riferimento non supportato"),
                };
                total += body.len();
                ensure!(
                    total <= 1_200_000,
                    "Allegati troppo grandi per la richiesta"
                );
                result.push(json!({"id":n,"type":item["type"],"name":name,"text":body}));
            }
        }
        Ok(result)
    }
}
