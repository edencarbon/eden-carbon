//! Explicit, copy-only exchange of a user-selected folder with a separate project.
use crate::{Service, library, store, util::*};
use anyhow::{Context, Result, bail, ensure};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{
    Mutex,
    atomic::{AtomicBool, Ordering::SeqCst},
};
mod attachment;
mod board;
mod links;
mod scan;
#[cfg(test)]
mod tests;
pub(crate) use attachment::{asset_name, decode_attachment, encode_attachment};
use board::canvas;
use links::Index;
pub(crate) use links::visit_note_links;
const MAX_ASSET: usize = 16_000_000;
struct Ticket {
    token: String,
    project: String,
    folder: PathBuf,
    seen: i64,
    plan: scan::Plan,
}
#[derive(Default)]
pub(crate) struct Vault {
    busy: Mutex<()>,
    cancelled: AtomicBool,
    preview: Mutex<Option<Ticket>>,
}
impl Vault {
    fn check(&self) -> Result<()> {
        ensure!(!self.cancelled.load(SeqCst), "Importazione annullata");
        Ok(())
    }
}
fn space(db: &Connection, p: &str) -> Result<String> {
    ensure_project(db, p)?;
    Ok(db.query_row("SELECT space FROM projects WHERE id=?", [p], |r| r.get(0))?)
}
fn new_project_name(db: &Connection, space: &str, title: &str) -> Result<String> {
    let mut used = std::collections::BTreeSet::new();
    for row in rows(db, "SELECT name FROM projects WHERE space=?", [space])? {
        used.insert(string(&row, "name").to_lowercase());
    }
    Ok(scan::unique(title, &mut used))
}
fn save_note(
    db: &Connection,
    dir: &Path,
    p: &str,
    s: &str,
    f: &scan::Item,
    text: &str,
) -> Result<()> {
    let doc = library::markdown(p, s, &f.uid, "note", &f.title, text, 1);
    let digest = hash(doc.as_bytes());
    atomic(
        &dir.join("Memoria").join(format!("{}.md", f.uid)),
        doc.as_bytes(),
    )?;
    db.execute("INSERT INTO notes(id,project,title,content,kind,modified,rev,hash) VALUES(?,?,?,?,'note',?,1,?)",params![f.uid,p,f.title,text,now(),digest])?;
    db.execute(
        "INSERT INTO search(id,project,title,content) VALUES(?,?,?,?)",
        [&f.uid, p, &f.title, text],
    )?;
    Ok(())
}
impl Service {
    fn vault_preview(&self, p: &str, folder: &Path) -> Result<Value> {
        self.vault.preview.lock().unwrap().take();
        let folder = scan::selected(&self.root, folder)?;
        let name = folder
            .file_name()
            .context("Scegli una sottocartella")?
            .to_string_lossy();
        let proposed = {
            let db = self.conn()?;
            new_project_name(&db, &space(&db, p)?, &name)?
        };
        let plan = scan::plan(&self.vault, &folder)?;
        let token = new_id();
        let mut report = plan.report();
        report["name"] = json!(proposed);
        report["ticket"] = json!(token);
        *self.vault.preview.lock().unwrap() = Some(Ticket {
            token,
            project: p.to_owned(),
            folder,
            seen: now(),
            plan,
        });
        Ok(report)
    }
    fn vault_copy(&self, p: &str, a: &Value) -> Result<Value> {
        ensure!(a["consent"] == true, "Conferma la copia nel nuovo progetto");
        let name = title(a, "name")?;
        let _guard = self
            .backup
            .busy
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Operazione di backup già attiva"))?;
        let mut check = self.vault.preview.lock().unwrap();
        let ticket = check.as_ref().context("Riapri l’anteprima")?;
        ensure!(
            ticket.project == p
                && ticket.token == a["ticket"]
                && (0..=15 * 60 * 1000).contains(&(now() - ticket.seen)),
            "Riapri l’anteprima"
        );
        ensure!(!ticket.plan.items.is_empty(), "Nessun file compatibile");
        let source = ticket.folder.canonicalize()?;
        ensure!(source == ticket.folder, "Cartella cambiata");
        let folder = &ticket.folder;
        let plan = &ticket.plan;
        space_ok(&self.root, plan.size * 5 + 10_000_000)?;
        let notes = plan.index(false);
        let boards = plan.index(true);
        let mut db = self.conn()?;
        let tx = db.transaction()?;
        let s = space(&tx, p)?;
        ensure!(
            setting(&tx, "project") == p,
            "Progetto cambiato. Riapri l’anteprima."
        );
        ensure!(
            !tx.has_row(
                "SELECT 1 FROM projects WHERE space=? AND lower(name)=lower(?)",
                [&s, &name]
            )?,
            "Nome già in uso in questo spazio"
        );
        self.check_desktop_project_change()?;
        let pid = new_id();
        let temp = tempfile::Builder::new()
            .prefix("import-")
            .tempdir_in(&self.root)?;
        store::project(temp.path(), &tx, &s, &pid, &name)?;
        let dir = store::project_path(temp.path(), &tx, &pid)?;
        let mut remapped = 0;
        for f in &plan.items {
            self.vault.check()?;
            ensure!(!self.closing.load(SeqCst), "Chiusura in corso");
            let data = scan::read(folder, &f.path, f.size)?;
            ensure!(
                data.len() as u64 == f.size && hash(&data) == f.digest,
                "Un file è cambiato dopo l’anteprima. Nessuna copia creata."
            );
            match f.kind.as_str() {
                "note" => {
                    let text = std::str::from_utf8(&data)?.trim_start_matches('\u{feff}');
                    let (result, _) = notes.rewrite(&f.path, text, true);
                    if text != result {
                        remapped += 1;
                    }
                    save_note(&tx, &dir, &pid, &s, f, &result)?;
                }
                "canvas" => {
                    let board = canvas(&data, Some((&boards, &f.path)))?;
                    tx.execute(
                        "INSERT INTO objects VALUES(?,?,'canvas',?,?,1,?)",
                        params![f.uid, pid, f.title, board.to_string(), now()],
                    )?;
                }
                _ => {
                    let path = dir.join("Allegati").join(format!(
                        "{}.{}",
                        f.uid,
                        attachment::suffix(&f.kind)?
                    ));
                    atomic(&path, &data)?;
                    tx.execute(
                        "INSERT INTO assets VALUES(?,?,?,?,?,?,?)",
                        params![f.uid, pid, f.title, f.kind, f.digest, f.size as i64, now()],
                    )?;
                }
            }
        }
        let mut report = plan.report();
        report["name"] = json!(name);
        report["remapped"] = json!(remapped);
        report["created"] = json!(now());
        tx.execute(
            "INSERT INTO objects VALUES(?,?,'vault',?,?,1,?)",
            params![new_id(), pid, "Import", report.to_string(), now()],
        )?;
        set(&tx, "project", &json!(pid))?;
        let relative = store::project_relative(&tx, &pid)?;
        let base = directory(&self.root, relative.parent().context("Cartella progetto")?)?;
        let dest = base.join(relative.file_name().context("Cartella progetto")?);
        ensure!(!dest.try_exists()?, "Cartella di destinazione già presente");
        self.vault.check()?;
        fs::rename(&dir, &dest)?;
        if let Err(e) = tx.commit() {
            fs::rename(&dest, &dir)
                .context("Conferma fallita. Copia separata conservata su disco.")?;
            return Err(e.into());
        }
        self.end_tool_sessions();
        check.take();
        Ok(json!({"project":pid,"report":report}))
    }
    pub fn vault_action(&self, method: &str, a: &Value) -> Result<Value> {
        if method == "vault.cancel" {
            self.vault.cancelled.store(true, SeqCst);
            if let Ok(mut guard) = self.vault.preview.try_lock() {
                guard.take();
            }
            return Ok(Value::Null);
        }
        let p = id(a, "project")?;
        let _busy = self
            .vault
            .busy
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Operazione già in corso"))?;
        self.vault.cancelled.store(false, SeqCst);
        match method {
            "vault.preview" => {
                let Some(dir) = self
                    .file_dialog()
                    .set_title("EDEN · Markdown / Obsidian")
                    .pick_folder()
                else {
                    return Ok(Value::Null);
                };
                self.vault_preview(p, &dir)
            }
            "vault.copy" => self.vault_copy(p, a),
            "vault.report" => {
                let db = self.conn()?;
                ensure_project(&db, p)?;
                let record:Option<String>=db.query_row("SELECT data FROM objects WHERE project=? AND kind='vault' ORDER BY modified DESC LIMIT 1",[p],|r|r.get(0)).optional()?;
                Ok(record.as_deref().map(parse).unwrap_or(Value::Null))
            }
            "vault.export" => {
                ensure!(a["consent"] == true, "Conferma esportazione");
                let Some(dir) = self
                    .file_dialog()
                    .set_title("EDEN · Markdown / JSON Canvas")
                    .pick_folder()
                else {
                    return Ok(Value::Null);
                };
                self.vault_export(p, &dir)
            }
            _ => bail!("Operazione non disponibile"),
        }
    }
}

impl Service {
    fn vault_export(&self, p: &str, chosen: &Path) -> Result<Value> {
        let target = scan::selected(&self.root, chosen)?;
        let db = self.conn()?;
        ensure_project(&db, p)?;
        let name: String =
            db.query_row("SELECT name FROM projects WHERE id=?", [p], |r| r.get(0))?;
        let root = store::project_path(&self.root, &db, p)?;
        let stage = tempfile::Builder::new()
            .prefix("EDEN-")
            .tempdir_in(&target)?;
        let dir = stage.path();
        let mut names = std::collections::BTreeSet::new();
        let mut refs = Index::exporting(library::NoteIndex::build(&db, p, None)?);
        // Flattening folders must never turn an unresolved ./id or an
        // archived ID into a link to a different note titled like that ID.
        for row in rows(
            &db,
            "SELECT id FROM notes WHERE project=? AND archived=1",
            [p],
        )? {
            names.insert(id(&row, "id")?.to_lowercase());
        }
        let notes = rows(
            &db,
            "SELECT id,title,kind,content,hash FROM notes WHERE project=? AND archived=0 ORDER BY rowid",
            [p],
        )?;
        let assets = rows(
            &db,
            "SELECT id,name,kind,hash FROM assets WHERE project=? ORDER BY rowid",
            [p],
        )?;
        let boards = rows(
            &db,
            "SELECT id,name,data FROM objects WHERE project=? AND kind='canvas' ORDER BY rowid",
            [p],
        )?;
        for n in &notes {
            names.insert(id(n, "id")?.to_lowercase());
        }
        let labels = scan::note_names(notes.iter().map(|n| string(n, "title")), &mut names);
        let mut renamed = 0usize;
        for (n, label) in notes.iter().zip(labels) {
            self.vault.check()?;
            let uid = id(n, "id")?;
            let kind = string(n, "kind");
            let title = string(n, "title");
            let path = library::path(&self.root, &db, p, uid, kind)?;
            checked_file(&path)?;
            ensure!(
                file_hash(&path)? == n["hash"],
                "Una nota esterna è cambiata. Importa una copia prima di esportare."
            );
            if label != title {
                renamed += 1;
            }
            let rel = format!("{label}.md");
            refs.by_id.insert(uid.to_owned(), rel);
        }
        let mut files = std::collections::BTreeSet::new();
        for f in &assets {
            self.vault.check()?;
            let src = asset_name(f)?;
            let bytes = attachment::attachment_bytes(&root.join("Allegati"), f)?;
            let name = Path::new(string(f, "name"));
            let stem = name.file_stem().and_then(|v| v.to_str()).unwrap_or("File");
            let label = scan::unique(stem, &mut files);
            let kind = string(f, "kind");
            let ext = if kind == "text"
                && name
                    .extension()
                    .is_some_and(|v| v.eq_ignore_ascii_case("csv"))
            {
                "csv"
            } else {
                attachment::suffix(kind)?
            };
            let file = format!("{label}.{ext}");
            atomic(&directory(dir, "Allegati")?.join(&file), &bytes)?;
            refs.add(&format!("Allegati/{src}"), &format!("Allegati/{file}"));
        }
        for b in &boards {
            let label = scan::unique(string(b, "name"), &mut names);
            let rel = format!("{label}.canvas");
            refs.add(&format!("{}.canvas", string(b, "name")), &rel);
            refs.by_id.insert(id(b, "id")?.to_owned(), rel);
        }
        let mut unresolved = 0usize;
        for n in &notes {
            self.vault.check()?;
            let rel = &refs.by_id[id(n, "id")?];
            let origin = format!(
                "{}/{}.md",
                library::folder(string(n, "kind"))?,
                id(n, "id")?
            );
            let (body, missing) = refs.rewrite(&origin, string(n, "content"), false);
            unresolved += missing;
            atomic(&dir.join(rel), body.as_bytes())?;
        }
        for b in &boards {
            self.vault.check()?;
            let rel = &refs.by_id[id(b, "id")?];
            let map = canvas(string(b, "data").as_bytes(), Some((&refs, rel)))?;
            atomic(&dir.join(rel), &serde_json::to_vec_pretty(&map)?)?;
        }
        ensure!(
            !notes.is_empty() || !assets.is_empty() || !boards.is_empty(),
            "Nessun file compatibile"
        );
        let out = format!("EDEN - {} - {}", scan::safe_title(&name), cut(&new_id(), 8));
        let folder = target.join(&out);
        ensure!(
            !folder.try_exists()?,
            "Cartella di destinazione già presente"
        );
        self.vault.check()?;
        fs::rename(dir, folder)?;
        Ok(
            json!({"folder":out,"notes":notes.len(),"canvases":boards.len(),"attachments":assets.len(),"renamed":renamed,"unresolved":unresolved}),
        )
    }
}
