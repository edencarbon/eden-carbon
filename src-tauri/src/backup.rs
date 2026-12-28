//! Portable data snapshots. Never replace a live database or extract archive paths.
//! The only commit point is renaming a complete, validated sibling directory.
use crate::{Service, gguf, library, models, store, util::*};
use anyhow::{Context, Result, bail, ensure};
use rusqlite::{Connection, params};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File, OpenOptions};
use std::io::{BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{
    Mutex,
    atomic::{AtomicBool, Ordering::SeqCst},
};
use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};
mod restore;

const SCHEMA: u64 = 1;
const MAX_JSON: u64 = 128 * 1024 * 1024;
const MAX_WEIGHTS: u64 = 256 * 1024 * 1024 * 1024;
const MARKER: &str = "eden-restored.json";
const COPIES: &str = "Ripristini";

struct Ticket {
    id: String,
    path: PathBuf,
    digest: String,
    seen: i64,
}
#[derive(Default)]
pub(crate) struct Storage {
    pub(crate) busy: Mutex<()>,
    cancelled: AtomicBool,
    preview: Mutex<Option<Ticket>>,
}
impl Storage {
    pub fn cancel(&self) {
        self.cancelled.store(true, SeqCst)
    }
}

fn clean(v: &mut Value) {
    match v {
        Value::Array(a) => a.iter_mut().for_each(clean),
        Value::Object(m) => {
            m.retain(|k, _| {
                !matches!(
                    k.to_ascii_lowercase().replace(['-', '_'], "").as_str(),
                    "apikey"
                        | "authorization"
                        | "token"
                        | "accesskey"
                        | "accesstoken"
                        | "refreshtoken"
                        | "password"
                        | "secret"
                        | "credentials"
                        | "connection"
                        | "cookie"
                        | "auth"
                        | "headers"
                        | "sessionkey"
                        | "consented"
                        | "digest"
                )
            });
            m.values_mut().for_each(clean);
        }
        _ => (),
    }
}
fn array<'a>(v: &'a Value, k: &str) -> Result<&'a [Value]> {
    v[k].as_array()
        .map(Vec::as_slice)
        .context("Struttura del backup non valida")
}
fn numeric(v: &Value, k: &str) -> Result<i64> {
    v[k].as_i64()
        .filter(|n| *n >= 0)
        .context("Numero fuori intervallo nel backup")
}
fn is_id(s: &str) -> bool {
    s.len() == 32 && s.bytes().all(|c| c.is_ascii_hexdigit())
}
fn space_required(free: u64, needed: u64) -> Result<()> {
    ensure!(
        free >= needed.saturating_add(16 * 1024 * 1024),
        "Spazio insufficiente per la copia"
    );
    Ok(())
}
fn collect_project(root: &Path, db: &Connection, p: &str) -> Result<Value> {
    ensure!(is_id(p), "Progetto non valido");
    ensure!(!db.has_row("SELECT 1 FROM jobs WHERE project=? AND status IN ('queued','starting','running','writing','paused')",[p])?,"Termina i lavori nel progetto prima del backup");
    let mut project=rows(db,"SELECT id,space,name,created,modified,archived,favorite,data data_json FROM projects WHERE id=? AND archived IN (0,1)",[p])?.pop().context("Progetto non disponibile")?;
    project["settings"] = store::options(db, p);
    project["chat"] = setting(db, &format!("chat:{p}"));
    project["chats"] = crate::context::backup_chats(db, p)?;
    project["messages"] = json!(rows(
        db,
        "SELECT m.id,m.chat,m.role,m.text,m.created,m.status,m.meta meta_json FROM messages m JOIN chats c ON c.id=m.chat WHERE c.project=? ORDER BY m.seq",
        [p]
    )?);
    let notes = rows(
        db,
        "SELECT id,title,kind,content,modified,rev,excluded,favorite,archived,hash FROM notes WHERE project=? ORDER BY rowid",
        [p],
    )?;
    for n in &notes {
        let path = library::path(root, db, p, id(n, "id")?, string(n, "kind"))?;
        checked_file(&path)?;
        ensure!(
            file_hash(&path)? == n["hash"],
            "Una nota esterna è cambiata. Importa la nuova versione prima del backup"
        );
    }
    project["notes"] = json!(notes);
    let folder = directory(&store::project_path(root, db, p)?, "Allegati")?;
    let mut assets = rows(
        db,
        "SELECT id,name,kind,hash,bytes,created FROM assets WHERE project=? ORDER BY rowid",
        [p],
    )?;
    for a in &mut assets {
        crate::vault::encode_attachment(&folder, a)?;
    }
    project["assets"] = json!(assets);
    project["objects"] = json!(rows(
        db,
        "SELECT id,name,kind,data data_json,rev,modified FROM objects WHERE project=? AND kind IN ('preset','agent','delegation','routineTemplate','flow','bookmark','canvas','arena','benchmark','layout','research','studio','vault','extension') ORDER BY rowid",
        [p]
    )?);
    project["versions"] = json!(rows(
        db,
        "SELECT id,rev,modified,data data_json FROM versions WHERE id IN (SELECT id FROM notes WHERE project=?1 UNION SELECT id FROM objects WHERE project=?1 AND kind IN ('preset','agent','delegation','routineTemplate','flow','bookmark','canvas','arena','benchmark','layout','research','studio')) ORDER BY rowid",
        [p]
    )?);
    project["arena"] = json!(rows(
        db,
        "SELECT id,title,status,created,modified,spec spec_json,result result_json,parent FROM jobs WHERE project=? AND kind='arena' AND parent IN (SELECT id FROM objects WHERE kind='arena' AND project=?1) ORDER BY rowid",
        [p]
    )?);
    clean(&mut project);
    Ok(project)
}

fn package_data(s: &Service, a: &Value) -> Result<Value> {
    let db = s.conn()?;
    let ids = array(a, "projects")?;
    ensure!(!ids.is_empty(), "Seleziona almeno un progetto");
    let mut unique = BTreeSet::new();
    let mut spaces = BTreeSet::new();
    let mut projects = Vec::new();
    let mut size = 0u64;
    for key in ids {
        s.backup_active()?;
        let p = key.as_str().context("Identificativo non valido")?;
        ensure!(unique.insert(p), "Progetto duplicato");
        let item = collect_project(&s.root, &db, p)?;
        size += serde_json::to_vec(&item)?.len() as u64;
        ensure!(
            size <= MAX_JSON,
            "Seleziona meno progetti per ogni archivio"
        );
        spaces.insert(id(&item, "space")?.to_owned());
        projects.push(item);
    }
    let mut areas = rows(
        &db,
        "SELECT id,name,icon,private FROM spaces ORDER BY rowid",
        [],
    )?;
    areas.retain(|area| spaces.contains(string(area, "id")));
    let mut weights = BTreeSet::new();
    for v in array(a, "weights")? {
        weights.insert(models::digest_id(
            v.as_str().context("Modello non valido")?,
        )?);
    }
    let mut models = rows(
        &db,
        "SELECT id,name,bytes,architecture,context FROM models ORDER BY id",
        [],
    )?;
    for model in &mut models {
        model["included"] = json!(weights.remove(string(model, "id")));
    }
    ensure!(weights.is_empty(), "Modello non disponibile");
    let active = setting(&db, "project");
    let active = if unique.contains(active.as_str().unwrap_or_default()) {
        active
    } else {
        projects[0]["id"].clone()
    };
    Ok(
        json!({"schema":SCHEMA,"app":env!("CARGO_PKG_VERSION"),"project":active,"spaces":areas,"projects":projects,"models":models}),
    )
}
fn model_files(data: &Value) -> Result<BTreeMap<String, u64>> {
    let mut files = BTreeMap::new();
    let mut ids = BTreeSet::new();
    for m in array(data, "models")? {
        let key = models::digest_id(string(m, "id"))?;
        ensure!(
            key == key.to_ascii_lowercase() && ids.insert(key),
            "Identificatore di modello non valido"
        );
        let bytes = numeric(m, "bytes")? as u64;
        ensure!(
            (1024..=MAX_WEIGHTS).contains(&bytes),
            "Dimensione modello non valida"
        );
        if m["included"] == true {
            files.insert(key.to_owned(), bytes);
        }
    }
    ensure!(files.len() <= 1024, "Troppi file nel backup");
    Ok(files)
}
fn overview(data: &Value, bytes: u64) -> Result<Value> {
    let projects = array(data, "projects")?;
    ensure!(
        data["schema"] == SCHEMA && !projects.is_empty() && bytes <= MAX_JSON,
        "Formato o versione del backup non supportati"
    );
    let count = |key: &str| -> Result<usize> {
        projects
            .iter()
            .map(|p| array(p, key).map(|a| a.len()))
            .sum()
    };
    let weights = model_files(data)?;
    let total: u64 = weights.values().sum();
    Ok(
        json!({"schema":SCHEMA,"app":data["app"],"projects":projects.iter().map(|p|json!({"id":p["id"],"name":p["name"]})).collect::<Vec<_>>(),
        "chats":count("chats")?,"notes":count("notes")?,"assets":count("assets")?,"objects":count("objects")?,"messages":count("messages")?,
        "versions":count("versions")?,"models":array(data,"models")?.len(),"weights":weights.len(),"weightBytes":total,
        "bytes":bytes+total+512+weights.len() as u64*320,"needed":total+bytes*5+32*1024*1024}),
    )
}
fn model_name(mid: &str) -> String {
    format!("weights/{mid}.gguf")
}
fn raw_file(z: &mut ZipArchive<BufReader<File>>, name: &str, cap: u64) -> Result<Vec<u8>> {
    let f = z.by_name(name)?;
    ensure!(
        f.is_file() && f.compression() == CompressionMethod::Stored && f.size() <= cap,
        "File interno non valido"
    );
    let n = f.size();
    let mut body = Vec::new();
    f.take(cap + 1).read_to_end(&mut body)?;
    ensure!(body.len() as u64 == n, "Dimensione del backup non valida");
    Ok(body)
}
fn transfer(
    s: &Service,
    mut src: impl Read,
    mut dst: impl Write,
    bytes: u64,
    expected: &str,
) -> Result<()> {
    let mut digest = Sha256::new();
    let mut buffer = vec![0u8; 1024 * 1024];
    let mut done = 0;
    while done < bytes {
        s.backup_active()?;
        let n = src.read(&mut buffer)?;
        ensure!(n > 0 && done + n as u64 <= bytes, "Backup incompleto");
        digest.update(&buffer[..n]);
        dst.write_all(&buffer[..n])?;
        done += n as u64;
    }
    ensure!(
        src.read(&mut buffer[..1])? == 0 && format!("{:x}", digest.finalize()) == expected,
        "Checksum del file non valido"
    );
    Ok(())
}
impl Service {
    fn backup_active(&self) -> Result<()> {
        ensure!(
            !self.backup.cancelled.load(SeqCst)
                && !self.closing.load(SeqCst)
                && !self.emergency.load(SeqCst),
            "Backup interrotto"
        );
        Ok(())
    }
    fn save_bundle(&self, data: &Value, dest: &Path) -> Result<Value> {
        ensure!(
            dest.extension()
                .and_then(|x| x.to_str())
                .is_some_and(|x| x.eq_ignore_ascii_case("zip"))
                && !dest.try_exists()?,
            "Scegli un nuovo file ZIP"
        );
        let dir = dest.parent().context("Destinazione non disponibile")?;
        let body = serde_json::to_vec(data)?;
        let mut report = overview(data, body.len() as u64)?;
        space_required(
            fs2::available_space(dir)?,
            numeric(&report, "bytes")? as u64,
        )?;
        let manifest =
            json!({"format":"EDEN Carbon","schema":SCHEMA,"created":now(),"sha256":hash(&body)});
        let mut tmp = tempfile::NamedTempFile::new_in(dir)?;
        {
            let mode = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
            let mut z = ZipWriter::new(tmp.as_file_mut());
            z.start_file("manifest.json", mode)?;
            z.write_all(&serde_json::to_vec(&manifest)?)?;
            z.start_file("workspace.json", mode)?;
            z.write_all(&body)?;
            for (mid, len) in model_files(data)? {
                let target = self.registered_model(&mid)?;
                let file = target.reader(len)?;
                z.start_file(model_name(&mid), mode.large_file(len >= u32::MAX as u64))?;
                transfer(self, file, &mut z, len, &mid)?;
            }
            z.finish()?;
        }
        tmp.as_file().sync_all()?;
        self.backup_active()?;
        let (_, readback) = self.read_bundle(tmp.path(), None)?;
        ensure!(
            readback["sha256"] == manifest["sha256"],
            "Verifica del backup non riuscita"
        );
        report["sha256"] = manifest["sha256"].clone();
        report["created"] = manifest["created"].clone();
        report["bytes"] = json!(tmp.as_file().metadata()?.len());
        self.backup_active()?;
        tmp.persist_noclobber(dest).map_err(|e| e.error)?;
        Ok(report)
    }
    fn read_bundle(&self, path: &Path, staging: Option<&Path>) -> Result<(Value, Value)> {
        checked_file(path)?;
        let file = File::open(path)?;
        let length = file.metadata()?.len();
        let mut z = ZipArchive::new(BufReader::new(file)).context("Archivio ZIP non leggibile")?;
        ensure!((2..=1026).contains(&z.len()), "Contenuto ZIP non valido");
        let manifest: Value = serde_json::from_slice(&raw_file(&mut z, "manifest.json", 8192)?)?;
        ensure!(
            manifest["format"] == "EDEN Carbon" && manifest["schema"] == SCHEMA,
            "Versione del backup non supportata"
        );
        let body = raw_file(&mut z, "workspace.json", MAX_JSON)?;
        ensure!(
            hash(&body) == manifest["sha256"],
            "Checksum del backup non valido"
        );
        let data: Value = serde_json::from_slice(&body)?;
        let mut report = overview(&data, body.len() as u64)?;
        report["created"] = json!(numeric(&manifest, "created")?);
        report["sha256"] = manifest["sha256"].clone();
        report["bytes"] = json!(length);
        if let Some(dir) = staging {
            space_required(
                fs2::available_space(dir)?,
                numeric(&report, "needed")? as u64,
            )?;
        }
        let files = model_files(&data)?;
        ensure!(
            files.len() + 2 == z.len(),
            "Il backup contiene file inattesi"
        );
        for (mid, len) in files {
            let f = z.by_name(&model_name(&mid))?;
            ensure!(
                f.is_file()
                    && f.size() == len
                    && f.compressed_size() == len
                    && f.compression() == CompressionMethod::Stored,
                "Archivio del modello non valido"
            );
            if let Some(dir) = staging {
                let target = directory(dir, "Modelli")?.join(format!("{mid}.gguf"));
                let mut out = OpenOptions::new()
                    .create_new(true)
                    .write(true)
                    .open(&target)?;
                transfer(self, f, &mut out, len, &mid)?;
                out.sync_all()?;
                gguf::inspect(&target)?;
            } else {
                transfer(self, f, std::io::sink(), len, &mid)?;
            }
        }
        self.backup_active()?;
        Ok((data, report))
    }
}

fn check_dir(p: &Path) -> Result<()> {
    use std::os::windows::fs::MetadataExt;
    let m = fs::symlink_metadata(p)?;
    ensure!(
        m.is_dir() && m.file_attributes() & 0x400 == 0,
        "Cartella di ripristino non valida"
    );
    Ok(())
}
pub(crate) fn verified_copy(base: &Path, uid: &str) -> Result<PathBuf> {
    ensure!(is_id(uid), "Identificatore di ripristino non valido");
    let parent = base.join(COPIES);
    check_dir(&parent)?;
    let dir = parent.join(uid);
    check_dir(&dir)?;
    check_dir(&dir.join("Dati"))?;
    let marker = dir.join(MARKER);
    checked_file(&marker)?;
    ensure!(
        marker.metadata()?.len() <= MAX_JSON,
        "Cartella di ripristino non valida"
    );
    let info = parse(&fs::read_to_string(marker)?);
    ensure!(
        info["id"] == uid && info["schema"] == SCHEMA,
        "Cartella di ripristino non valida"
    );
    checked_file(&dir.join("Dati/carbon.sqlite"))?;
    Ok(dir)
}
fn plan(s: &Service, a: &Value) -> Result<(Value, Value)> {
    let data = package_data(s, a)?;
    let body = serde_json::to_vec(&data)?;
    let mut report = overview(&data, body.len() as u64)?;
    report["digest"] = json!(hash(&body));
    Ok((data, report))
}
impl Service {
    fn copy_base(&self) -> Result<PathBuf> {
        let parent = self.root.parent().context("Archivio non disponibile")?;
        if parent
            .parent()
            .and_then(Path::file_name)
            .is_some_and(|s| s == COPIES)
        {
            return Ok(parent
                .parent()
                .and_then(Path::parent)
                .context("Percorso di ripristino non valido")?
                .to_owned());
        }
        Ok(parent.to_owned())
    }
    fn backup_inspect(&self, path: PathBuf) -> Result<Value> {
        let (data, mut report) = self.read_bundle(&path, None)?;
        let c = self.conn()?;
        let mut conflicts = vec![];
        for project in array(&data, "projects")? {
            if c.has_row(
                "SELECT 1 FROM projects WHERE id=? OR name=?",
                [id(project, "id")?, string(project, "name")],
            )? {
                conflicts.push(project["name"].clone());
            }
        }
        let ticket = new_id();
        *self.backup.preview.lock().unwrap() = Some(Ticket {
            id: ticket.clone(),
            path,
            digest: string(&report, "sha256").to_owned(),
            seen: now(),
        });
        report["ticket"] = json!(ticket);
        report["conflicts"] = json!(conflicts);
        report["free"] = json!(fs2::available_space(&self.root)?);
        Ok(report)
    }
    fn restore_checked(&self, a: &Value) -> Result<Value> {
        ensure!(a["consent"] == true, "Conferma il ripristino");
        let preview = self
            .backup
            .preview
            .lock()
            .unwrap()
            .take()
            .context("Apri nuovamente il file")?;
        ensure!(
            preview.id == a["ticket"] && (0..=1_800_000).contains(&(now() - preview.seen)),
            "Anteprima scaduta. Riapri il backup"
        );
        let parent = directory(&self.copy_base()?, COPIES)?;
        let temp = tempfile::Builder::new()
            .prefix("staging-")
            .tempdir_in(&parent)?;
        let root = directory(temp.path(), "Dati")?;
        let locale = setting(&*self.conn()?, "profile")["locale"]
            .as_str()
            .unwrap_or("en")
            .to_owned();
        let (mut data, mut report) = self.read_bundle(&preview.path, Some(&root))?;
        ensure!(
            preview.digest == report["sha256"],
            "Il backup è cambiato dopo l’anteprima"
        );
        clean(&mut data);
        restore::materialize(self, &root, &data, &locale)?;
        self.backup_active()?;
        let uid = new_id();
        report["id"] = json!(uid);
        report["restored"] = json!(now());
        atomic(&temp.path().join(MARKER), &serde_json::to_vec(&report)?)?;
        let dest = parent.join(&uid);
        ensure!(!dest.try_exists()?, "Destinazione occupata");
        fs::rename(temp.path(), &dest).context("Copia non attivata. Verifica spazio e permessi")?;
        let _ = temp.keep();
        Ok(report)
    }
    fn list_copies(&self) -> Result<Value> {
        let base = self.copy_base()?;
        let parent = directory(&base, COPIES)?;
        let mut copies = Vec::new();
        for entry in fs::read_dir(parent)?.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if let Ok(dir) = verified_copy(&base, &name) {
                if let Ok(raw) = fs::read_to_string(dir.join(MARKER)) {
                    let mut record = parse(&raw);
                    record["active"] = json!(dir.join("Dati") == self.root);
                    copies.push(record);
                }
            }
        }
        copies.sort_by_key(|r| std::cmp::Reverse(r["restored"].as_i64().unwrap_or(0)));
        Ok(
            json!({"copies":copies,"free":fs2::available_space(&self.root)?,"restored":setting(&*self.conn()?,"restored")}),
        )
    }
    pub fn backup_action(&self, method: &str, a: &Value) -> Result<Value> {
        if method == "backup.cancel" {
            self.backup.cancel();
            return Ok(Value::Null);
        }
        if method == "backup.list" {
            return self.list_copies();
        }
        let _lock = self
            .backup
            .busy
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Operazione di backup già attiva"))?;
        self.backup.cancelled.store(false, SeqCst);
        self.backup_active()?;
        match method {
            "backup.plan" => Ok(plan(self, a)?.1),
            "backup.save" => {
                ensure!(a["consent"] == true, "Conferma il backup");
                let Some(path) = self
                    .file_dialog()
                    .set_title("Salva backup EDEN")
                    .add_filter("EDEN Carbon", &["zip"])
                    .set_file_name(format!(
                        "EDEN-{}.zip",
                        chrono::Local::now().format("%Y-%m-%d-%H%M%S")
                    ))
                    .save_file()
                else {
                    return Ok(Value::Null);
                };
                let (data, report) = plan(self, a)?;
                ensure!(
                    a["digest"] == report["digest"],
                    "Dati modificati. Verifica di nuovo il riepilogo"
                );
                self.save_bundle(&data, &path)
            }
            "backup.check" => {
                *self.backup.preview.lock().unwrap() = None;
                let Some(path) = self
                    .file_dialog()
                    .set_title("Apri backup EDEN")
                    .add_filter("EDEN Carbon", &["zip"])
                    .pick_file()
                else {
                    return Ok(Value::Null);
                };
                self.backup_inspect(path)
            }
            "backup.restore" => self.restore_checked(a),
            "backup.open" => {
                let uid = id(a, "id")?;
                let base = self.copy_base()?;
                let copy = verified_copy(&base, uid)?;
                ensure!(copy.join("Dati") != self.root, "Copia già aperta");
                let launch = crate::startup::Launch::current()?;
                let profile = if base
                    .parent()
                    .and_then(Path::file_name)
                    .is_some_and(|s| s == "Profili")
                {
                    let profile = base
                        .file_name()
                        .and_then(|v| v.to_str())
                        .filter(|v| is_id(v))
                        .context("Profilo non valido")?;
                    Some(profile)
                } else {
                    None
                };
                let args = launch.child_args(profile, Some(uid), None)?;
                if launch.secondary {
                    ensure!(
                        !crate::profiles::session_in_use(&copy.join("Dati"))?,
                        "La copia è già aperta in un’altra finestra."
                    );
                }
                std::process::Command::new(std::env::current_exe()?)
                    .args(args)
                    .spawn()?;
                Ok(Value::Null)
            }
            _ => bail!("Comando di backup non valido"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    fn start(dir: &Path) -> Result<Arc<Service>> {
        Service::open(
            dir.join("Dati"),
            Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/engine"),
            false,
            Box::new(|_| {}),
        )
    }
    fn create_data(app: &Service) -> Result<Value> {
        let state = app.snapshot()?;
        let p = &state["project"];
        let ch = &state["chat"];
        let n = app.save_note(
            &json!({"project":p,"title":"È pronto?","content":"V1 testo [[Seconda]]"}),
        )?;
        app.save_note(&json!({"project":p,"id":n["id"],"rev":1,"title":"È pronto?","content":"Quaderno [[Seconda]]"}))?;
        let f = app.library(
            "asset.add",
            &json!({"project":p,"name":"prova.txt","text":"Tè e caffè"}),
        )?;
        app.store(
            "draft",
            &json!({"project":p,"chat":ch,"text":"bozza Ω","refs":[f]}),
        )?;
        let object=app.store("object.save",&json!({"project":p,"kind":"agent","name":"Locale","data":{"instructions":"Redigi","apiKey":"SESSION_FIXTURE"}}))?;
        app.store("object.save",&json!({"project":p,"kind":"agent","name":"Locale","id":object["id"],"rev":1,"data":{"instructions":"Rivedi","token":"SESSION_FIXTURE"}}))?;
        let db = app.conn()?;
        db.execute("INSERT INTO messages(id,chat,role,text,created,status,meta) VALUES(?,?,'user','Dati prova',?,'done','{}')",params![new_id(),ch.as_str().unwrap(),now()])?;
        drop(db);
        Ok(json!({"projects":[p],"weights":[]}))
    }
    #[test]
    fn backup_restores_routine_templates_with_revisions_but_no_permissions() -> Result<()> {
        let d = tempfile::tempdir()?;
        let output = tempfile::tempdir()?;
        let app = start(d.path())?;
        let snapshot = app.snapshot()?;
        let p = id(&snapshot, "project")?;
        let plan_v1 = json!({"schema":1,"goal":"Launch","steps":[{"agent":"A03","task":"Check"}]});
        let mut doc = json!({"project":p,"kind":"routineTemplate","name":"Check","data":plan_v1});
        let mut dirty = doc.clone();
        dirty["data"]["ticket"] = json!("invalid");
        assert!(app.store("object.save", &dirty).is_err());
        let created = app.store("object.save", &doc)?;
        doc["id"] = created["id"].clone();
        doc["rev"] = created["rev"].clone();
        doc["data"]["goal"] = json!("Launch plan");
        assert_eq!(app.store("object.save", &doc)?["rev"], 2);
        assert!(app.store("object.save", &doc).is_err());
        assert!(app.store("object.delete", &doc).is_err());
        assert!(
            app.store("object.delete", &json!({"project":p,"id":doc["id"]}))
                .is_err()
        );

        let (bundle, _) = plan(&app, &json!({"projects":[p],"weights":[]}))?;
        let zip = output.path().join("templates.zip");
        app.save_bundle(&bundle, &zip)?;
        let ticket = app.backup_inspect(zip)?;
        let restored = app.restore_checked(&json!({"ticket":ticket["ticket"],"consent":true}))?;
        let dir = verified_copy(d.path(), string(&restored, "id"))?;
        let copy = start(&dir)?;
        assert_eq!(copy.store("object.read", &doc)?["data"], doc["data"]);
        assert_eq!(copy.store("versions", &doc)?[0]["data"], plan_v1);
        assert_eq!(copy.snapshot()?["jobs"], json!([]));
        doc["rev"] = json!(2);
        copy.store("object.delete", &doc)?;
        assert!(copy.store("object.read", &doc).is_err());
        assert!(copy.store("object.save", &doc).is_err());
        copy.close();
        app.close();
        Ok(())
    }

    #[test]
    fn draft_handoff_creates_a_chat_atomically_and_never_queues_work() -> Result<()> {
        let d = tempfile::tempdir()?;
        let app = start(d.path())?;
        let info = app.snapshot()?;
        let p = id(&info, "project")?;
        let draft = "Città · 日本語\nSecond line";
        for bad in [
            json!("é".repeat(128_001)),
            json!("bad\0draft"),
            json!(null),
            json!([]),
        ] {
            assert!(
                app.store("chat.new", &json!({"project":p,"draft":bad}))
                    .is_err()
            );
        }
        let clean = app.snapshot()?;
        assert_eq!(clean["chats"], info["chats"]);
        let saved = app.store("chat.new", &json!({"project":p,"draft":draft}))?;
        let now = app.snapshot()?;
        assert_eq!(now["chat"], saved["id"]);
        let chat = now["chats"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["id"] == saved["id"])
            .unwrap();
        assert_eq!(chat["draft"], draft);
        assert_eq!(chat["refs"], json!([]));
        let stale = json!({"project":p,"chat":saved["id"],"refs":[],"expectedMcpDraft":"older","text":"late"});
        assert!(app.store("draft", &stale).is_err());
        assert_eq!(app.snapshot()?["chats"], now["chats"]);
        assert_eq!(now["jobs"], info["jobs"]);
        app.close();
        Ok(())
    }

    #[test]
    fn backup_restores_delegation_revisions_without_work_or_approvals() -> Result<()> {
        let d = tempfile::tempdir()?;
        let output = tempfile::tempdir()?;
        let app = start(d.path())?;
        let info = app.snapshot()?;
        let p = id(&info, "project")?;
        let step = new_id();
        let first = json!({
            "version":1,"goal":"Initial plan",
            "steps":[{"id":step,"parent":"","agent":"A01","task":"Write","priority":5,"needs":[]}]
        });
        let mut doc = json!({"project":p,"kind":"delegation","name":"Team","data":first});
        let saved = app.store("object.save", &doc)?;
        let team = id(&saved, "id")?;
        doc["id"] = json!(team);
        doc["rev"] = saved["rev"].clone();
        doc["data"]["goal"] = json!("New plan");
        doc["data"]["teamBudget"] = json!(600);
        assert_eq!(app.store("object.save", &doc)?["rev"], 2);
        // Historical data only. This never schedules a worker or loads weights.
        let prior = crate::jobs::queue(
            &*app.conn()?,
            p,
            None,
            "agent",
            "History",
            &json!({"step":step,"prompt":"PRIVATE_TEAM_FIXTURE","shared":[new_id()],
                     "teamBudget":600,"teamReserve":600}),
            "done",
            5,
            Some(team),
        )?;
        {
            let db = app.conn()?;
            db.execute("UPDATE jobs SET attempt=1 WHERE id=?", [&prior])?;
            db.execute(
                "INSERT INTO team_usage(job,attempt,reserved,prompt,input_tokens,output_tokens)
                 VALUES(?,1,120,100,100,4)",
                [&prior],
            )?;
        }
        let query = json!({"project":p,"id":team,"rev":2,"step":step,"usage":true});
        assert_eq!(
            app.dispatch("delegation.jobs", &query)?["budget"]["used"],
            104
        );
        let (bundle, _) = plan(&app, &json!({"projects":[p],"weights":[]}))?;
        assert!(!bundle.to_string().contains("PRIVATE_TEAM_FIXTURE"));
        assert!(!bundle.to_string().contains(&prior));
        let zip = output.path().join("team.zip");
        app.save_bundle(&bundle, &zip)?;
        let ticket = app.backup_inspect(zip)?;
        let restored = app.restore_checked(&json!({"ticket":ticket["ticket"],"consent":true}))?;
        let dir = verified_copy(d.path(), string(&restored, "id"))?;
        let copy = start(&dir)?;
        assert_eq!(copy.store("object.read", &doc)?["data"], doc["data"]);
        assert_eq!(copy.store("versions", &doc)?[0]["data"], first);
        assert_eq!(copy.snapshot()?["jobs"], json!([]));
        let restored_usage = copy.dispatch("delegation.jobs", &query)?;
        assert_eq!(restored_usage["budget"]["remaining"], 600);
        assert_eq!(restored_usage["budget"]["used"], 0);
        assert!(!copy.conn()?.has_row("SELECT 1 FROM team_usage", [])?);
        doc["rev"] = json!(2);
        doc["data"]["goal"] = json!("Independent plan");
        assert!(app.store("object.save", &doc).is_err());
        assert_eq!(copy.store("object.save", &doc)?["rev"], 3);
        copy.close();
        app.close();
        Ok(())
    }
    #[test]
    fn backup_restores_skill_without_grant_or_generic_mutation() -> Result<()> {
        let d = tempfile::tempdir()?;
        let output = tempfile::tempdir()?;
        let app = start(d.path())?;
        let p = app.snapshot()?["project"].clone();
        let data = app.extension_action(
            "extension.preview",
            &json!({
                "project":p, "source":"markdown", "kind":"skill",
                "text":include_str!("../../docs/extensions/SKILL.md")
            }),
        )?;
        let manifest = &data["manifest"];
        let row = app.extension_action(
            "extension.install",
            &json!({
                "project":p,"kind":"skill","action":"install","id":"","rev":0,"consent":true,
                "sha256":manifest["sha256"],"text":manifest.to_string()
            }),
        )?;
        let enabled = app.extension_action(
            "extension.enable",
            &json!({
                "project":p,"id":row["id"],"rev":row["rev"],"enabled":true,
                "consent":true,"sha256":manifest["sha256"]
            }),
        )?;
        assert_eq!(enabled["enabled"], true);
        assert!(
            app.store("object.delete", &json!({"project":p,"id":row["id"]}))
                .is_err()
        );
        assert!(app.store("object.save",&json!({"project":p,"id":row["id"],"rev":enabled["rev"],"name":"test","kind":"extension","data":{}})).is_err());
        let (bundle, _) = plan(&app, &json!({"projects":[p],"weights":[]}))?;
        let zip = output.path().join("extensions.zip");
        app.save_bundle(&bundle, &zip)?;
        let ticket = app.backup_inspect(zip)?;
        let restored = app.restore_checked(&json!({"ticket":ticket["ticket"],"consent":true}))?;
        let dir = verified_copy(d.path(), string(&restored, "id"))?;
        let copy = start(&dir)?;
        let request = json!({"project":p,"kind":"skill"});
        let rows = copy.extension_action("extension.list", &request)?;
        assert_eq!(rows[0]["manifest"], *manifest);
        assert_eq!(rows[0]["enabled"], false);
        assert_eq!(
            app.extension_action("extension.list", &request)?[0]["enabled"],
            true
        );
        copy.close();
        app.close();
        Ok(())
    }
    #[test]
    fn backup_round_trip_binary_attachment_and_canvas() -> Result<()> {
        let d = tempfile::tempdir()?;
        let output = tempfile::tempdir()?;
        let app = start(d.path())?;
        let info = app.snapshot()?;
        let p = id(&info, "project")?;
        let uid = new_id();
        let data = b"%PDF-1.7\nSynthetic fixture\n%%EOF";
        {
            let db = app.conn()?;
            let folder = store::project_path(&app.root, &db, p)?.join("Allegati");
            atomic(&folder.join(format!("{uid}.pdf")), data)?;
            db.execute(
                "INSERT INTO assets VALUES(?,?,?,'pdf',?,?,?)",
                params![uid, p, "Prova.pdf", hash(data), data.len() as i64, now()],
            )?;
            db.execute(
                "INSERT INTO objects VALUES(?,?,'vault','Import',?,1,?)",
                params![new_id(), p, json!({"files":1}).to_string(), now()],
            )?;
        }
        app.store(
            "object.save",
            &json!({"project":p,"kind":"canvas","name":"Una mappa","data":{"nodes":[],"edges":[]}}),
        )?;
        let (bundle, _) = plan(&app, &json!({"projects":[p],"weights":[]}))?;
        let zip = output.path().join("Copia.zip");
        app.save_bundle(&bundle, &zip)?;
        let ticket = app.backup_inspect(zip)?;
        let restored = app.restore_checked(&json!({"ticket":ticket["ticket"],"consent":true}))?;
        let folder = verified_copy(d.path(), string(&restored, "id"))?;
        let copy = start(&folder)?;
        let state = copy.snapshot()?;
        assert_eq!(state["assets"][0]["kind"], "pdf");
        assert!(
            state["objects"]
                .as_array()
                .unwrap()
                .iter()
                .any(|o| o["kind"] == "canvas")
        );
        let dir = store::project_path(&copy.root, &*copy.conn()?, p)?;
        assert_eq!(
            fs::read(dir.join("Allegati").join(format!("{uid}.pdf")))?,
            data
        );
        assert_eq!(
            copy.vault_action("vault.report", &json!({"project":p}))?["files"],
            1
        );
        copy.close();
        app.close();
        Ok(())
    }
    #[test]
    fn backup_round_trip_and_offline_copy() -> Result<()> {
        let d = tempfile::tempdir()?;
        let output = tempfile::tempdir()?;
        let app = start(d.path())?;
        let request = create_data(&app)?;
        let initial = app.snapshot()?;
        let through = new_id();
        let metadata =
            json!({"engine":"llama.cpp b13665","context":4096,"total":3072,"estimated":false});
        app.conn()?.execute(
            "INSERT INTO messages(id,chat,role,text,created,status,meta)
             VALUES(?,?,'assistant','Local answer',?,'done',?)",
            params![through, id(&initial, "chat")?, now(), metadata.to_string()],
        )?;
        let mut origin = json!({"project":initial["project"],"chat":initial["chat"],
            "through":through,"revision":0,"consent":true});
        let old = app.dispatch("context.read", &origin)?;
        app.dispatch("context.revoke", &origin)?;
        let (data, view) = plan(&app, &request)?;
        assert!(!data.to_string().contains("SESSION_FIXTURE"));
        assert_eq!(data["projects"][0]["messages"][1]["id"], through);
        assert_eq!(data["projects"][0]["chats"][0]["contextRevoked"], 1);
        assert!(!data.to_string().contains(string(&old, "digest")));
        assert_eq!(view["weights"], 0);
        assert_eq!(view["versions"], 2);
        let zip = output.path().join("Città Ω.zip");
        let done = app.save_bundle(&data, &zip)?;
        assert!(app.save_bundle(&data, &zip).is_err());
        assert_eq!(done["sha256"], view["digest"]);
        let inspected = app.backup_inspect(zip.clone())?;
        assert_eq!(inspected["conflicts"].as_array().unwrap().len(), 1);
        assert!(
            app.restore_checked(&json!({"ticket":inspected["ticket"]}))
                .is_err()
        );
        let approved = json!({"ticket":inspected["ticket"],"consent":true});
        let restored = app.restore_checked(&approved)?;
        assert!(app.restore_checked(&approved).is_err());
        let folder = verified_copy(d.path(), string(&restored, "id"))?;
        let copy = start(&folder)?;
        let snapshot = copy.snapshot()?;
        assert_eq!(snapshot["restored"], true);
        assert_eq!(snapshot["profile"]["offline"], true);
        assert_eq!(snapshot["projects"].as_array().unwrap().len(), 1);
        assert_eq!(snapshot["chats"][0]["draft"], "bozza Ω");
        assert_eq!(snapshot["messages"][0]["text"], "Dati prova");
        assert_eq!(snapshot["contextSummary"]["revoked"], true);
        origin["revision"] = snapshot["contextSummary"]["revision"].clone();
        assert!(copy.dispatch("context.read", &origin).is_err());
        let enabled = copy.dispatch("context.enable", &origin)?;
        origin["revision"] = enabled["revision"].clone();
        let report = copy.dispatch("context.read", &origin)?;
        assert_ne!(report["digest"], old["digest"]);
        let mut reviewed = json!({"project":origin["project"],"chat":origin["chat"],
            "draft":"Edited before reuse","contextSource":{"through":through,"consent":true,
                "revision":origin["revision"],"digest":old["digest"]}});
        assert!(copy.dispatch("chat.new", &reviewed).is_err());
        assert_eq!(copy.snapshot()?["chats"], snapshot["chats"]);
        reviewed["contextSource"]["digest"] = report["digest"].clone();
        let created = copy.dispatch("chat.new", &reviewed)?;
        let fresh = copy.snapshot()?;
        assert_eq!(fresh["chat"], created["id"]);
        let target = fresh["chats"]
            .as_array()
            .unwrap()
            .iter()
            .find(|chat| chat["id"] == created["id"])
            .unwrap();
        assert_eq!(target["draft"], reviewed["draft"]);
        assert_eq!(target["refs"], json!([]));
        assert_eq!(fresh["messages"], json!([]));
        assert_eq!(fresh["jobs"], json!([]));
        copy.dispatch("chat.select", &origin)?;
        let original = copy.snapshot()?;
        assert_eq!(original["messages"], snapshot["messages"]);
        let previous = original["chats"]
            .as_array()
            .unwrap()
            .iter()
            .find(|chat| chat["id"] == origin["chat"])
            .unwrap();
        assert_eq!(previous["draft"], "bozza Ω");
        assert_eq!(previous["refs"], snapshot["chats"][0]["refs"]);
        assert!(copy.dispatch("chat.new", &reviewed).is_err());
        assert_eq!(snapshot["notes"][0]["rev"], 2);
        assert_eq!(snapshot["objects"][0]["data"]["instructions"], "Rivedi");
        assert_eq!(snapshot["jobs"], json!([]));
        assert_eq!(snapshot["connection"], Value::Null);
        let p = &snapshot["project"];
        let results = copy.library(
            "references",
            &json!({"project":p,"refs":snapshot["chats"][0]["refs"]}),
        )?;
        assert_eq!(results[0]["text"], "Tè e caffè");
        let count: i64 = copy.conn()?.query_row(
            "SELECT COUNT(*) FROM search WHERE search MATCH 'quaderno'",
            [],
            |r| r.get(0),
        )?;
        assert_eq!(count, 1);
        copy.save_note(&json!({"project":p,"title":"Solo nella copia","content":"A"}))?;
        assert_eq!(app.snapshot()?["notes"].as_array().unwrap().len(), 1);
        assert_eq!(app.list_copies()?["copies"][0]["active"], false);
        assert_eq!(copy.list_copies()?["copies"][0]["active"], true);
        copy.close();
        app.close();
        Ok(())
    }
    #[test]
    fn backup_blocks_corruption_changed_preview_and_invalid_records() -> Result<()> {
        let d = tempfile::tempdir()?;
        let app = start(d.path())?;
        let request = create_data(&app)?;
        let (mut data, _) = plan(&app, &request)?;
        let zip = d.path().join("copia.zip");
        app.save_bundle(&data, &zip)?;
        let preview = app.backup_inspect(zip.clone())?;
        let before = app.snapshot()?;
        let mut bytes = fs::read(&zip)?;
        let index = bytes.windows(8).position(|v| v == b"Quaderno").unwrap();
        bytes[index] = b'X';
        fs::write(&zip, bytes)?;
        assert!(app.read_bundle(&zip, None).is_err());
        assert!(
            app.restore_checked(&json!({"ticket":preview["ticket"],"consent":true}))
                .is_err()
        );
        assert_eq!(app.list_copies()?["copies"], json!([]));
        assert!(space_required(1, 10).is_err());
        let target = d.path().join("later.zip");
        data["projects"][0]["notes"][0]["id"] = json!("../../escape");
        app.save_bundle(&data, &target)?;
        let preview = app.backup_inspect(target)?;
        assert!(
            app.restore_checked(&json!({"ticket":preview["ticket"],"consent":true}))
                .is_err()
        );
        assert!(fs::read_dir(d.path().join(COPIES))?.next().is_none());
        assert_eq!(before["notes"], app.snapshot()?["notes"]);
        assert!(verified_copy(d.path(), "../../").is_err());
        let interrupted = d.path().join("abort.zip");
        app.backup.cancel();
        assert!(app.save_bundle(&data, &interrupted).is_err());
        assert!(!interrupted.exists());
        app.close();
        Ok(())
    }
    #[test]
    fn relocated_weights_backup_restore_and_return_are_isolated() -> Result<()> {
        use crate::storage::relocate::{
            check_store,
            tests::{move_fixture, synthetic},
        };
        let d = tempfile::tempdir()?;
        let selection = tempfile::tempdir()?;
        let isolated = |dir: &Path| -> Result<Arc<Service>> {
            let app = Service::open(
                dir.join("Dati"),
                dir.join("engine"),
                false,
                Box::new(|_| {}),
            )?;
            // No jobs or model inference. Drain the empty worker so it cannot
            // occasionally compete with a deliberately held test lease.
            app.closing.store(true, SeqCst);
            app.wake();
            assert!(app.wait_for_worker_exit(std::time::Duration::from_secs(8)));
            app.closing.store(false, SeqCst);
            Ok(app)
        };
        let app = isolated(d.path())?;
        let source = d.path().join("fixture.gguf");
        fs::write(&source, synthetic(9))?;
        let key = app.import_model(&source)?;
        let mid = string(&key, "id");
        let primary = app.model_file(mid)?;
        let project = setting(&*app.conn()?, "project");
        let archive = d.path().join("snapshot.zip");
        let req = json!({"projects":[project],"weights":[mid]});
        let (original, _) = plan(&app, &req)?;
        let alias = d.path().join("temporary-alias.gguf");
        fs::hard_link(&primary, &alias)?;
        assert!(app.save_bundle(&original, &archive).is_err());
        assert!(!archive.exists());
        fs::remove_file(alias)?;
        {
            let _guard = app.backup.busy.lock().unwrap();
            assert!(move_fixture(&app, selection.path()).is_err());
        }
        {
            let _guard = app.runtime.lane.lock().unwrap();
            assert!(move_fixture(&app, selection.path()).is_err());
        }
        assert_eq!(fs::read_dir(selection.path())?.count(), 0);
        assert_eq!(check_store(&*app.conn()?)?, 1);
        let result = move_fixture(&app, selection.path())?;
        let folder = PathBuf::from(string(&result, "folder"));
        let id = &result["id"];
        assert_eq!(result["bytes"], 4096);
        assert_eq!(check_store(&*app.conn()?)?, 2);
        let mut review = crate::models::removal::fixture(&*app.conn()?, mid)?;
        assert_eq!(
            app.dispatch("model.removalCheck", &review)?["blocked"],
            "drive"
        );
        review["consent"] = json!(true);
        assert!(app.dispatch("model.remove", &review).is_err());
        assert_eq!(file_hash(&primary)?, mid);
        drop(app);
        let app = isolated(d.path())?;
        let status = app.dispatch("storage.moveStatus", &json!({}))?;
        assert_eq!(status["record"]["id"], *id);
        assert!(status["running"].is_null());
        assert_eq!(check_store(&*app.conn()?)?, 2);
        let (data, view) = plan(&app, &req)?;
        assert_eq!(view["weights"], 1);
        assert_eq!(original, data);
        assert!(!data.to_string().contains("EDEN-GGUF-"));
        let detached = selection.path().join("offline");
        fs::rename(&folder, &detached)?;
        assert!(app.save_bundle(&data, &archive).is_err());
        assert!(!archive.exists());
        fs::rename(&detached, &folder)?;
        // Force backup to read the secondary file. The primary is restored
        // before an explicit return can be requested.
        let aside = d.path().join("original.held");
        fs::rename(&primary, &aside)?;
        app.save_bundle(&data, &archive)?;
        fs::rename(&aside, &primary)?;
        let preview = app.backup_inspect(archive)?;
        let report = app.restore_checked(&json!({"ticket":preview["ticket"],"consent":true}))?;
        let restored = isolated(&verified_copy(d.path(), string(&report, "id"))?)?;
        assert_eq!(check_store(&*restored.conn()?)?, 1);
        assert!(restored.dispatch("storage.moveStatus", &json!({}))?["record"].is_null());
        assert_eq!(file_hash(&restored.model_file(mid)?)?, mid);
        fs::rename(&folder, &detached)?;
        let review = app.dispatch(
            "storage.moveReturnPreview",
            &json!({"project":project,"id":id}),
        )?;
        let back = json!({"project":project,"ticket":review["ticket"],"consent":true});
        app.dispatch("storage.moveReturn", &back)?;
        assert!(app.dispatch("storage.moveReturn", &back).is_err());
        assert_eq!(check_store(&*app.conn()?)?, 1);
        assert_eq!(file_hash(app.registered_model(mid)?.path())?, mid);
        assert_eq!(file_hash(&detached.join(format!("{mid}.gguf")))?, mid);
        Ok(())
    }

    #[test]
    #[ignore = "Uses only the explicitly supplied test GGUF"]
    fn backup_weights_opt_in() -> Result<()> {
        let d = tempfile::tempdir()?;
        let app = start(d.path())?;
        let key = app.import_model(&PathBuf::from(std::env::var("EDEN_TEST_MODEL")?))?;
        let mut req = create_data(&app)?;
        let (manifest, plain) = plan(&app, &req)?;
        assert_eq!(plain["models"], 1);
        assert_eq!(plain["weights"], 0);
        assert!(model_files(&manifest)?.is_empty());
        req["weights"] = json!([key["id"]]);
        let (data, view) = plan(&app, &req)?;
        assert_eq!(view["weights"], 1);
        let dest = d.path().join("with-model.zip");
        app.save_bundle(&data, &dest)?;
        let preview = app.backup_inspect(dest)?;
        let report = app.restore_checked(&json!({"ticket":preview["ticket"],"consent":true}))?;
        let copy = start(&verified_copy(d.path(), string(&report, "id"))?)?;
        let model = copy.snapshot()?["models"][0].clone();
        assert_eq!(model["id"], key["id"]);
        assert_eq!(
            file_hash(&copy.model_file(string(&model, "id"))?)?,
            key["id"]
        );
        copy.close();
        app.close();
        Ok(())
    }
}
