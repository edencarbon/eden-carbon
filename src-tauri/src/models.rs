use crate::generation::comfypack::{Intent, LocalCopy};
use crate::{Service, generation::comfypack, gguf, store::options, util::*};
use anyhow::{Context, Result, bail, ensure};
use reqwest::{blocking::Client, header, redirect::Policy};
use rusqlite::params;
use serde_json::{Value, json};
use std::{
    fs::{self, OpenOptions},
    io::{ErrorKind, Read, Seek, SeekFrom, Write},
    os::windows::{
        fs::{MetadataExt, OpenOptionsExt},
        io::AsRawHandle,
    },
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicU8, Ordering::SeqCst},
    },
    time::{Duration, Instant},
};
use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, FILE_ATTRIBUTE_REPARSE_POINT, FILE_DISPOSITION_INFO,
    FILE_FLAG_OPEN_REPARSE_POINT, FILE_READ_ATTRIBUTES, FileDispositionInfo,
    GetFileInformationByHandle, SetFileInformationByHandle,
};

mod library;
#[cfg(test)]
mod network_tests;
pub(crate) mod removal;

const INSTALLER_UNAVAILABLE: &str =
    "Installer non disponibile. Controlla il pacchetto in Componenti e riprova.";
const INSTALLER_CHANGED: &str = "Il file non corrisponde all’installer ufficiale. Non eseguirlo. Controlla il pacchetto in Componenti.";
const PARTIAL_BUSY: &str =
    "Copia parziale non rimossa. Chiudi i file in uso e controlla la cartella.";

const TIMED_OUT: &str = "Tempo scaduto. Controlla la connessione e premi Riprova.";
const UNREACHABLE: &str = "Connessione non riuscita. Controlla la rete e premi Riprova.";
const INTERRUPTED: &str = "Rete interrotta. Premi Riprova per continuare.";
const ACCESS_DENIED: &str = "Accesso negato. Verifica le autorizzazioni alla fonte.";
const NOT_FOUND: &str = "File non disponibile alla fonte. Controlla il catalogo.";
const SERVER_ERROR: &str = "Il server non ha accettato il download. Riprova più tardi.";
const RESTARTED: &str = "Il server non supporta la ripresa. Download ricominciato da zero.";
const RETRIES: [&str; 2] = [
    "Nuovo tentativo automatico (2 di 3)",
    "Nuovo tentativo automatico (3 di 3)",
];

// Never persist reqwest's diagnostic: it can contain a signed redirect URL.
fn request_failure(error: &reqwest::Error) -> &'static str {
    match error.status().map(|status| status.as_u16()) {
        Some(401 | 403) => ACCESS_DENIED,
        Some(404 | 410) => NOT_FOUND,
        Some(_) => SERVER_ERROR,
        None if error.is_timeout() => TIMED_OUT,
        None if error.is_redirect() => SERVER_ERROR,
        None => UNREACHABLE,
    }
}

// Only data files shipped through the pinned model CDN. Never infer this
// from an arbitrary transfer's URL, filename, origin or claimed code.
fn weight_package(code: &str) -> bool {
    matches!(code, "whisper-tiny" | "recall-e5") || crate::components::pinned_voice_weight(code)
}

// These packages are opened in place at runtime. The shared Whisper CLI
// archive is also required, but remains an executable, not a model weight.
pub(crate) fn runtime_package(code: &str) -> bool {
    code == "whisper" || weight_package(code)
}

fn ordinary_model(item: &Value) -> bool {
    item["component"].is_null()
        && item["weightkit"] != true
        && !comfypack::reserved(string(item, "id"))
}

// Only absence means zero bytes. A transient metadata error must not turn a
// resumed transfer into a new full request that truncates its existing data.
fn partial_length(path: &Path) -> Result<u64> {
    let m = match path.symlink_metadata() {
        Ok(m) => m,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(0),
        Err(e) => return Err(e.into()),
    };
    ensure!(
        m.is_file() && m.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0,
        "Collegamenti e percorsi speciali non ammessi"
    );
    Ok(m.len())
}

fn single_partial_len(file: &fs::File) -> Result<u64> {
    let m = file.metadata()?;
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: this open file owns its handle and info is an initialized output buffer.
    let known = unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } != 0;
    ensure!(
        known
            && info.nNumberOfLinks == 1
            && m.is_file()
            && m.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0,
        "Collegamenti e percorsi speciali non ammessi"
    );
    Ok(m.len())
}

fn partial_writer(path: &Path, requested: u64, offset: u64) -> Result<fs::File> {
    // The local file can change while we wait for the response. Confirm its
    // length on the open handle, including before restarting after HTTP 200.
    let mut file = OpenOptions::new()
        .create(requested == 0)
        .read(true)
        .write(true)
        .share_mode(0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    ensure!(
        single_partial_len(&file)? == requested && (offset == 0 || offset == requested),
        "Ripresa non valida. Annulla e ricomincia"
    );
    if offset == 0 && requested > 0 {
        file.set_len(0)?;
    }
    file.seek(SeekFrom::Start(offset))?;
    Ok(file)
}

// Paths come only from partial_path. Pin the directory, then delete the
// inspected handle itself so a swapped link cannot redirect cancellation.
fn remove_ordinary_partial(path: &Path, expected: u64) -> Result<()> {
    ensure!(
        path.extension().is_some_and(|ext| ext == "part") && expected > 0,
        PARTIAL_BUSY
    );
    let _pins = crate::storage::relocate::pin_directories(path.parent().context(PARTIAL_BUSY)?)?;
    const DELETE_ACCESS: u32 = 0x0001_0000;
    let file = match fs::File::options()
        .read(true)
        .access_mode(FILE_READ_ATTRIBUTES | DELETE_ACCESS)
        .share_mode(0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
    {
        Ok(file) => file,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e.into()),
    };
    ensure!(single_partial_len(&file)? <= expected, PARTIAL_BUSY);
    let disposition = FILE_DISPOSITION_INFO {
        DeleteFile: true.into(),
    };
    // SAFETY: the checked exclusive handle is live and the disposition
    // points to the initialized structure of the specified size.
    ensure!(
        unsafe {
            SetFileInformationByHandle(
                file.as_raw_handle(),
                FileDispositionInfo,
                std::ptr::from_ref(&disposition).cast(),
                std::mem::size_of::<FILE_DISPOSITION_INFO>() as u32,
            )
        } != 0,
        PARTIAL_BUSY
    );
    drop(file);
    ensure!(
        matches!(path.symlink_metadata(), Err(e) if e.kind() == ErrorKind::NotFound),
        PARTIAL_BUSY
    );
    Ok(())
}

pub fn catalog() -> Value {
    parse(include_str!("../catalog.json"))
}
pub fn digest_id(id: &str) -> Result<&str> {
    ensure!(
        id.len() == 64 && id.bytes().all(|c| c.is_ascii_hexdigit()),
        "Modello non valido"
    );
    Ok(id)
}
pub(crate) fn catalog_item(mid: &str) -> Result<Value> {
    if let Some(item) = crate::components::pinned(mid) {
        return Ok(item);
    }
    if let Some(item) = crate::devices::cuda_catalog()
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["id"] == mid)
    {
        return Ok(item.clone());
    }
    catalog()
        .as_array()
        .unwrap()
        .iter()
        .find(|it| it["id"] == mid)
        .cloned()
        .context("Il file non è nel catalogo controllato")
}
pub(crate) fn client(component: bool) -> Result<Client> {
    Ok(Client::builder()
        .https_only(true)
        .user_agent("EDEN-Carbon/0.1")
        .redirect(download_policy(component))
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(30))
        .build()?)
}
fn download_policy(component: bool) -> Policy {
    Policy::custom(move |a| {
        let host = a.url().host_str().unwrap_or("");
        if a.previous().len() < 6
            && a.url().scheme() == "https"
            && if component {
                matches!(
                    host,
                    "github.com"
                        | "release-assets.githubusercontent.com"
                        | "objects.githubusercontent.com"
                        | "files.pythonhosted.org"
                        | "download.pytorch.org"
                        | "download-r2.pytorch.org"
                        | "www.python.org"
                        | "releases.ubuntu.com"
                )
            } else {
                host == "huggingface.co"
                    || host.ends_with(".huggingface.co")
                    || host.ends_with(".hf.co")
            }
        {
            a.follow()
        } else {
            a.error("Destinazione non consentita")
        }
    })
}
pub struct Import {
    pub file: PathBuf,
    pub ticket: String,
}
impl Service {
    pub(crate) fn download_path(&self, item: &Value) -> Result<PathBuf> {
        let id = digest_id(string(item, "id"))?;
        if item["component"] == "comfypack" {
            return self.archive_path(item);
        }
        if item["external"] == true {
            return self.external_file(item);
        }
        if item["component"] == "package" {
            let pin = crate::components::pinned(id).context("Pacchetto sconosciuto")?;
            Ok(directory(&self.packages()?, string(&pin, "code"))?.join(string(&pin, "file")))
        } else if item["component"] == "cuda" {
            Ok(self.packages()?.join(format!("{id}.zip")))
        } else {
            self.model_file(id)
        }
    }
    fn partial_path(&self, item: &Value) -> Result<PathBuf> {
        let target = self.download_path(item)?;
        if item["external"] == true || item["component"] == "comfypack" {
            return Ok(target.with_file_name(format!("{}.part", digest_id(string(item, "id"))?)));
        }
        Ok(target.with_extension("part"))
    }
    pub fn model_file(&self, mid: &str) -> Result<PathBuf> {
        let id = digest_id(mid)?;
        Ok(directory(&self.root, "Modelli")?.join(format!("{id}.gguf")))
    }

    // Component inventory deliberately only probes metadata. Re-check the
    // actual EXE on explicit reveal, hashing the locked handle itself. Keep
    // that handle and its parent directories pinned until Explorer starts.
    fn checked_installer(&self, path: &Path, pin: &Value) -> Result<(Vec<fs::File>, fs::File)> {
        ensure!(
            pin["component"] == "package"
                && pin["code"] == "strata"
                && path.file_name().is_some_and(|s| s == string(pin, "file"))
                && path
                    .extension()
                    .is_some_and(|s| s.eq_ignore_ascii_case("exe")),
            INSTALLER_UNAVAILABLE
        );
        let pins = crate::storage::relocate::pin_directories(
            path.parent().context(INSTALLER_UNAVAILABLE)?,
        )
        .context(INSTALLER_UNAVAILABLE)?;
        let meta = path.symlink_metadata().context(INSTALLER_UNAVAILABLE)?;
        ensure!(
            meta.is_file() && meta.file_attributes() & (0x400 | 0x1000 | 0x40000 | 0x400000) == 0,
            INSTALLER_UNAVAILABLE
        );
        let file = crate::media::locked_local_input(path).context(INSTALLER_UNAVAILABLE)?;
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        // SAFETY: the live file owns this handle and info is an initialized output buffer.
        ensure!(
            unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } != 0
                && info.nNumberOfLinks == 1,
            INSTALLER_UNAVAILABLE
        );
        let bytes = pin["bytes"].as_u64().context(INSTALLER_UNAVAILABLE)?;
        ensure!(
            file.metadata()?.len() == bytes && self.hash_model(&file, bytes)? == string(pin, "id"),
            INSTALLER_CHANGED
        );
        Ok((pins, file))
    }

    pub fn model_action(self: &Arc<Self>, method: &str, a: &Value) -> Result<Value> {
        let mid = string(a, "id");
        match method {
            "model.inventory" => self.model_inventory(a),
            "model.recover" => self.recover_model(a),
            "model.restorePackage" => self.restore_package(a),
            "hub.search" | "hub.files" => self.hub(method, a),
            "download.location" | "download.verify" | "download.remove" => {
                let item = self.saved_download(mid)?;
                if method == "download.remove" && self.remove_model_package(a, &item)? {
                    return Ok(Value::Null);
                }
                let _guard = if method == "download.remove"
                    && (item["component"] == "package" || item["component"] == "comfypack")
                {
                    Some(self.begin_installer("remove")?)
                } else {
                    None
                };
                ensure!(
                    item["external"] == true
                        || item["component"] == "package"
                        || item["component"] == "comfypack",
                    "Solo per pacchetti di dati"
                );
                let path = self.download_path(&item)?;
                checked_file(&path)?;
                match method {
                    "download.location" => Ok(json!(path)),
                    "download.verify" => {
                        ensure!(
                            file_hash(&path)? == mid,
                            "Integrità non valida. Controlla la copia"
                        );
                        Ok(json!(true))
                    }
                    _ => {
                        ensure!(
                            a["consent"] == true
                                && !self.transfers.lock().unwrap().contains_key(mid),
                            "Conferma la rimozione e attendi il download"
                        );
                        self.remove_download_copy(&item, &path)?;
                        Ok(Value::Null)
                    }
                }
            }
            "download.folder" => {
                let item = self.saved_download(mid)?;
                let held;
                let _admission;
                let path = if item["component"].is_null() && item["external"] != true {
                    _admission = self.relocate.admit()?;
                    held = self.registered_model(mid)?;
                    held.path().to_owned()
                } else {
                    self.download_path(&item)?
                };
                let _installer = if item["component"] == "package" && item["code"] == "strata" {
                    // Never accept a file name or digest from the webview.
                    let pin = crate::components::pin("strata")?;
                    ensure!(&item == pin && pin["id"] == mid, INSTALLER_UNAVAILABLE);
                    Some(self.checked_installer(&path, pin)?)
                } else {
                    checked_file(&path)?;
                    None
                };
                let exe = crate::hardware::system_dir()
                    .and_then(|s| s.parent().map(|p| p.join("explorer.exe")))
                    .context("Esplora file non disponibile")?;
                std::process::Command::new(exe)
                    .arg("/select,")
                    .arg(path)
                    .spawn()?;
                Ok(Value::Null)
            }
            "model.pick" => {
                let Some(path) = self
                    .file_dialog()
                    .set_title("Seleziona un GGUF di provenienza attendibile")
                    .add_filter("Modello GGUF", &["gguf"])
                    .pick_file()
                else {
                    return Ok(Value::Null);
                };
                self.inspect_import(path)
            }
            "model.import" => {
                ensure!(a["consent"] == true, "Conferma prima di importare");
                let mut guard = self.import.lock().unwrap();
                ensure!(
                    guard
                        .as_ref()
                        .is_some_and(|x| x.ticket == string(a, "ticket")),
                    "Seleziona nuovamente il file"
                );
                let src = guard.take().unwrap().file;
                drop(guard);
                self.import_model(&src)
            }
            "model.verify" => {
                let _admission = self.relocate.admit()?;
                let target = self.registered_model(mid)?;
                let path = target.path();
                let info = gguf::inspect(path)?;
                ensure!(
                    file_hash(path)? == mid,
                    "Integrità non valida. Reimporta il modello dalla fonte originale"
                );
                Ok(json!({"arch":info.arch,"bytes":info.bytes,"context":info.context}))
            }
            "model.use" => {
                let _admission = self.relocate.admit()?;
                let p = id(a, "project")?;
                let target = self.registered_model(mid)?;
                checked_file(target.path())?;
                let mut c = self.conn()?;
                let t = c.transaction()?;
                ensure_project(&t, p)?;
                let ctx = t
                    .query_row("SELECT context FROM models WHERE id=?", [mid], |r| {
                        r.get::<_, i64>(0)
                    })
                    .context("Importa prima il modello")? as u64;
                let mut opts = options(&t, p);
                opts["model"] = json!(mid);
                opts["context"] = json!(opts["context"].as_u64().unwrap_or(4096).min(ctx));
                opts["limit"] = json!(opts["limit"].as_u64().unwrap_or(512).min(ctx - 128));
                set(&t, &format!("options:{p}"), &opts)?;
                // The automation picker selects only the project's local model.
                // Keep the active chat connection and the cross-project default.
                let routine = a["scope"] == "routine";
                if !routine {
                    self.require_idle_connection(&t, p)?;
                }
                if !routine && (a["default"] == true || setting(&t, "defaultModel").is_null()) {
                    set(&t, "defaultModel", &json!(mid))?;
                }
                t.commit()?;
                if !routine {
                    self.forget_connection(p);
                }
                Ok(opts)
            }
            "model.removalCheck" => {
                let active = self.transfers.lock().unwrap().contains_key(mid);
                let block = removal::check(&*self.conn()?, a, false)?;
                Ok(json!({"blocked":block.or(active.then_some("transfer"))}))
            }
            "model.unpinPreset" => removal::unpin(&mut *self.conn()?, a),
            "model.remove" => {
                let _admission = self.relocate.admit()?;
                ensure!(
                    a["consent"] == true,
                    "Conferma la rimozione della copia gestita"
                );
                let _backup = self
                    .backup
                    .busy
                    .try_lock()
                    .map_err(|_| anyhow::anyhow!("Operazione di backup già attiva"))?;
                let _runtime = self
                    .runtime
                    .lane
                    .try_lock()
                    .map_err(|_| anyhow::anyhow!("Motore occupato"))?;
                ensure!(
                    !self.transfers.lock().unwrap().contains_key(mid),
                    "Trasferimento già attivo"
                );
                ensure!(
                    !self.runtime.is_loaded(mid),
                    "Scarica prima il modello dalla RAM in Sistema"
                );
                self.remove_registered_gguf(a)
            }
            "download.recheck" if a.get("updated").is_some() => self.recheck_package(a),
            "download.start" | "download.resume" | "download.recheck" => {
                let intent = match method {
                    "download.resume" => Intent::Resume,
                    "download.recheck" => {
                        ensure!(
                            a.as_object().is_some_and(|o| o.keys().all(|k| {
                                matches!(k.as_str(), "id" | "project" | "chat" | "consent")
                            })),
                            "Download non coerente"
                        );
                        Intent::Recheck
                    }
                    _ => Intent::Fresh,
                };
                ensure!(
                    a["consent"] == true,
                    "Conferma origine e dimensione del download"
                );
                let item = if intent != Intent::Fresh {
                    self.saved_download(mid)?
                } else if a["ticket"].is_string() {
                    self.resolve_ticket(mid, string(a, "ticket"))?
                } else {
                    catalog_item(mid)?
                };
                ensure!(item["id"] == mid, "Download non coerente");
                if item["component"] == "comfypack" {
                    ensure!(intent != Intent::Fresh, comfypack::RESTART);
                } else {
                    ensure!(!comfypack::reserved(mid), "Download non coerente");
                    ensure!(
                        intent != Intent::Fresh || item["weightkit"] != true,
                        "Download non coerente"
                    );
                }
                self.enqueue_file(item, intent, || Ok(()))
            }
            "download.pause" | "download.cancel" => {
                let mid = digest_id(mid)?;
                let cancel = method == "download.cancel";
                {
                    let mut running = self.transfers.lock().unwrap();
                    if let Some(flag) = running.get(mid) {
                        if cancel {
                            flag.store(2, SeqCst);
                        } else {
                            let _ = flag.compare_exchange(0, 1, SeqCst, SeqCst);
                        }
                        return Ok(Value::Null);
                    }
                    if !cancel {
                        return Ok(Value::Null);
                    }
                    // Prevent a simultaneous resume while a paused row is
                    // being discarded. No filesystem operation holds this lock.
                    running.insert(mid.into(), Arc::new(AtomicU8::new(2)));
                }
                let result = self.cancel_pending(mid);
                self.transfers.lock().unwrap().remove(mid);
                result
            }
            _ => bail!("Operazione modello sconosciuta"),
        }
    }

    fn cancel_pending(&self, mid: &str) -> Result<Value> {
        let item = self.saved_download(mid)?;
        ensure!(
            self.conn()?.has_row(
                "SELECT 1 FROM transfers WHERE id=? AND state IN ('error','paused','queued')",
                [mid],
            )?,
            "Download già terminato"
        );
        self.discard_partial(&item)?;
        Ok(Value::Null)
    }

    fn record_discard(&self, item: &Value, n: u64, state: &str, reason: &str) -> Result<()> {
        // Discarding an unsuccessful attempt is not a new download. Update
        // that attempt in place so its history stays visible or hidden even
        // if the user cleared it while the file was being removed.
        let updated = self.conn()?.execute(
            "UPDATE transfers SET state=?,done=?,updated=?,reason=? WHERE id=? AND state='error'",
            params![state, n as i64, now(), reason, string(item, "id")],
        )?;
        if updated == 0 {
            // A queued, running or paused attempt still needs its first result.
            self.transfer_update(item, n, state, reason, 0.)?;
            if state != "error" {
                return Ok(());
            }
        }
        // A failed cancel has no success refresh from the UI. Load the
        // actual history entry (including null for an already hidden row).
        self.emit(json!({"kind":"refresh"}));
        Ok(())
    }

    fn discard_partial(&self, item: &Value) -> Result<()> {
        let size = item["bytes"].as_u64().unwrap_or_default();
        let managed = comfypack::managed(item);
        let path = self.partial_path(item).ok();
        let result = path.as_deref().context(PARTIAL_BUSY).and_then(|path| {
            if managed {
                comfypack::discard(item, path)
            } else {
                remove_ordinary_partial(path, size).context(PARTIAL_BUSY)
            }
        });
        if let Err(e) = result {
            let n = path
                .as_deref()
                .and_then(|p| comfypack::observed_bytes(p, size))
                .or_else(|| {
                    if !managed {
                        return None;
                    }
                    comfypack::observed_bytes(&self.download_path(item).ok()?, size)
                })
                .unwrap_or_else(|| {
                    // An exclusive external handle may even deny metadata reads.
                    // Retain the last recorded count instead of reporting deletion.
                    self.conn()
                        .ok()
                        .and_then(|db| {
                            db.query_row(
                                "SELECT done FROM transfers WHERE id=? AND done BETWEEN 0 AND size",
                                [string(item, "id")],
                                |row| row.get::<_, i64>(0),
                            )
                            .ok()
                            .and_then(|v| u64::try_from(v).ok())
                        })
                        .unwrap_or_default()
                        .min(size)
                });
            self.record_discard(item, n, "error", &cut(&e.to_string(), 220))?;
            return Err(e);
        }
        self.record_discard(item, 0, "cancelled", "Annullato")
    }

    pub(crate) fn enqueue_file(
        self: &Arc<Self>,
        item: Value,
        intent: Intent,
        confirm: impl FnOnce() -> Result<()>,
    ) -> Result<Value> {
        // Keep admission until self.transfers owns the ID. The relocation
        // gate checks that registry before any file operation.
        let _admission = if item["component"].is_null() && item["external"] != true {
            Some(self.relocate.admit()?)
        } else {
            None
        };
        let owned_id = digest_id(string(&item, "id"))?.to_owned();
        let mid = owned_id.as_str();
        let managed = comfypack::managed(&item);
        let ordinary = ordinary_model(&item);
        ensure!(
            intent != Intent::Recheck || managed || ordinary,
            "Download non coerente"
        );
        ensure!(
            (intent == Intent::Recheck || !self.offline.load(SeqCst))
                && !self.emergency.load(SeqCst)
                && !self.closing.load(SeqCst),
            "Trasferimenti sospesi. Controlla Solo locale e l’arresto globale"
        );
        ensure!(
            (ordinary && intent != Intent::Fresh && item["external"] != true)
                || !self
                    .conn()?
                    .has_row("SELECT 1 FROM models WHERE id=?", [mid])?,
            "Modello già presente"
        );
        let dest = self.download_path(&item)?;
        let _guard = if item["component"].is_string() {
            Some(self.begin_installer("download")?)
        } else {
            None
        };
        if item["component"].is_string() && item["component"] != "comfypack" && dest.is_file() {
            checked_file(&dest)?;
            if file_hash(&dest)? == mid {
                self.transfer_update(
                    &item,
                    item["bytes"].as_u64().unwrap(),
                    "done",
                    "Copia verificata",
                    0.,
                )?;
                return Ok(json!({"id":mid}));
            }
            bail!("Copia modificata. Spostala dalla cartella prima di riprovare");
        }
        let flag = Arc::new(AtomicU8::new(0));
        {
            let mut running = self.transfers.lock().unwrap();
            ensure!(
                running.len() < 64,
                "Coda piena. Attendi il termine di un download"
            );
            ensure!(!running.contains_key(mid), "Trasferimento già attivo");
            running.insert(mid.into(), flag.clone());
        }

        let admitted = (|| -> Result<(u64, Option<LocalCopy>)> {
            let partial = self.partial_path(&item)?;
            let (done, local) = if managed {
                self.prepare_comfy_transfer(&item, intent, &dest, &partial)?
            } else if ordinary {
                if intent != Intent::Fresh {
                    ensure!(
                        self.saved_download(mid)? == item && self.conn()?.has_row(
                            "SELECT 1 FROM transfers WHERE id=? AND (state IN ('paused','error')
                             OR (state='cancelled' AND ?))",
                            params![mid, intent == Intent::Resume],
                        )?,
                        "Download non coerente"
                    );
                }
                self.prepare_model_transfer(&item, intent, &dest, &partial)?
            } else {
                (partial_length(&partial)?, None)
            };
            // Rechecking a file cannot silently turn into a network request.
            ensure!(
                intent != Intent::Recheck || local.is_some(),
                "Download non coerente"
            );
            if local.is_none() {
                space_ok(
                    &self.root,
                    item["bytes"].as_u64().unwrap_or(0).saturating_sub(done),
                )?;
            }
            confirm()?;
            ensure!(
                !self.emergency.load(SeqCst)
                    && !self.closing.load(SeqCst)
                    && (!(managed || local.is_some()) || !self.paused.load(SeqCst))
                    && (local.is_some() || !self.offline.load(SeqCst)),
                "Trasferimento fermato"
            );
            let reason = if local.is_some() {
                "Verifica integrità"
            } else {
                ""
            };
            self.transfer_update(&item, done, "queued", reason, 0.)?;
            Ok((done, local))
        })();
        let (done, local) = admitted.inspect_err(|_| {
            self.transfers.lock().unwrap().remove(mid);
        })?;

        self.downloads.enqueue(mid);
        let service = self.clone();
        let task = item.clone();
        let spawned = std::thread::Builder::new().spawn(move || {
            let mid = string(&task, "id");
            if let Err(e) = service.download_file(&task, &flag, local) {
                let _ = service.record_transfer_failure(&task, flag.load(SeqCst), local, e);
            }
            service.transfers.lock().unwrap().remove(mid);
            service.emit(json!({"kind":"refresh"}));
        });
        if spawned.is_err() {
            self.downloads.withdraw(mid);
            let failure = self.transfer_update(&item, done, "error", "Trasferimento fermato", 0.);
            self.transfers.lock().unwrap().remove(mid);
            failure?;
            bail!("Trasferimento fermato");
        }
        Ok(json!({"id":mid}))
    }

    fn record_transfer_failure(
        &self,
        item: &Value,
        state: u8,
        local: Option<LocalCopy>,
        error: anyhow::Error,
    ) -> Result<()> {
        // Only a successful discard may mark the transfer cancelled. A
        // stopped local check preserves both final and partial bytes.
        if state == 2 && local.is_none() {
            return self.discard_partial(item);
        }
        let path = if local == Some(LocalCopy::Published) {
            self.download_path(item)
        } else {
            self.partial_path(item)
        };
        let Ok(path) = path else {
            return self.transfer_update(item, 0, "error", "Destinazione non raggiungibile", 0.);
        };
        let n = if comfypack::managed(item) {
            let size = item["bytes"].as_u64().unwrap_or_default();
            comfypack::observed_bytes(&path, size).unwrap_or_default()
        } else {
            path.metadata().map(|m| m.len()).unwrap_or_default()
        };
        let (status, reason) = match state {
            1 | 2 => ("paused", "In pausa".into()),
            _ => {
                let message = if let Some(source) = error.downcast_ref::<reqwest::Error>() {
                    request_failure(source).into()
                } else if error.to_string().contains("http") {
                    UNREACHABLE.into()
                } else {
                    cut(&error.to_string(), 220)
                };
                ("error", message)
            }
        };
        self.transfer_update(item, n, status, &reason, 0.)
    }
    pub fn inspect_import(&self, path: PathBuf) -> Result<Value> {
        let info = gguf::inspect(&path)?;
        let ticket = new_id();
        let data = json!({"name":path.file_name().unwrap_or_default().to_string_lossy(),"bytes":info.bytes,"arch":info.arch,"context":info.context,"ticket":ticket,
            "checkExisting":self.may_have_copy(&path, info.bytes)?});
        *self.import.lock().unwrap() = Some(Import { file: path, ticket });
        Ok(data)
    }
    pub fn import_model(&self, src: &Path) -> Result<Value> {
        let _admission = self.relocate.admit()?;
        let info = gguf::inspect(src)?;
        let mut input = fs::File::options().read(true).share_mode(1).open(src)?;
        if self.may_have_copy(src, info.bytes)? {
            // A name or length match is only a reason to check. Compare the
            // full content before reserving scratch space for a second copy.
            let mid = self.hash_model(&input, info.bytes)?;
            let target = self.import_location(&mid)?;
            if target.existing() {
                let reader = target.reader(info.bytes)?;
                ensure!(
                    src == target.path() || self.hash_model(reader, info.bytes)? == mid,
                    "Una copia locale è danneggiata. Rimuovi prima la copia gestita"
                );
                let saved = gguf::inspect(target.path())?;
                let name = self.import_name(&mid, src);
                let mut result = self.register(&mid, &name, "Importazione locale", &saved)?;
                result["reused"] = json!(true);
                return Ok(result);
            }
            input.rewind()?;
        }
        let dir = directory(&self.root, "Modelli")?;
        space_ok(&dir, info.bytes)?;
        let mut file = tempfile::NamedTempFile::new_in(&dir)?;
        let mut buf = vec![0u8; 1024 * 1024];
        let mut copied = 0u64;
        let mut clock = Instant::now();
        use sha2::{Digest, Sha256};
        let mut h = Sha256::new();
        loop {
            ensure!(!self.emergency.load(SeqCst), "Importazione interrotta");
            let n = input.read(&mut buf)?;
            if n == 0 {
                break;
            }
            copied += n as u64;
            ensure!(copied <= info.bytes, "Il file è cambiato durante la copia");
            file.write_all(&buf[..n])?;
            h.update(&buf[..n]);
            if clock.elapsed().as_millis() > 150 {
                self.emit(json!({"kind":"import","done":copied,"size":info.bytes}));
                clock = Instant::now();
            }
        }
        ensure!(copied == info.bytes, "File non completo");
        file.as_file().sync_all()?;
        let mid = format!("{:x}", h.finalize());
        // Deduplicate against the active location, never publish an import
        // to it or fall back silently if the secondary disk is unavailable.
        let target = self.import_location(&mid)?;
        let dest = target.path();
        if target.existing() {
            checked_file(dest)?;
            ensure!(
                file_hash(dest)? == mid,
                "Una copia locale è danneggiata. Rimuovi prima la copia gestita"
            );
        } else {
            file.persist_noclobber(dest).map_err(|e| e.error)?;
        }
        let name = self.import_name(&mid, src);
        self.register(&mid, &name, "Importazione locale", &info)
    }
    fn import_name(&self, mid: &str, src: &Path) -> String {
        let cat = catalog_item(mid).unwrap_or_default();
        let name = cat["name"]
            .as_str()
            .unwrap_or_else(|| src.file_stem().and_then(|v| v.to_str()).unwrap_or("GGUF"));
        cut(name, 110)
    }
    fn register(&self, mid: &str, name: &str, source: &str, info: &gguf::Info) -> Result<Value> {
        Self::register_in(&*self.conn()?, mid, name, source, info)
    }

    fn register_in(
        db: &rusqlite::Connection,
        mid: &str,
        name: &str,
        source: &str,
        info: &gguf::Info,
    ) -> Result<Value> {
        db.execute(
            "INSERT OR IGNORE INTO models(id,name,bytes,source,installed,context,architecture)
             VALUES(?,?,?,?,?,?,?)",
            params![
                mid,
                name,
                info.bytes as i64,
                source,
                now(),
                info.context as i64,
                info.arch
            ],
        )?;
        // A reimport can have a different filename. Report the retained catalog entry.
        let (name, context): (String, i64) = db.query_row(
            "SELECT name, context FROM models WHERE id=?",
            [mid],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        Ok(json!({"id":mid,"name":name,"context":context}))
    }
    pub(crate) fn transfer_update(
        &self,
        item: &Value,
        n: u64,
        state: &str,
        reason: &str,
        speed: f64,
    ) -> Result<()> {
        let event = Self::record_transfer(&*self.conn()?, item, n, state, reason, speed)?;
        self.emit(event);
        Ok(())
    }

    fn record_transfer(
        db: &rusqlite::Connection,
        item: &Value,
        n: u64,
        state: &str,
        reason: &str,
        speed: f64,
    ) -> Result<Value> {
        // The confirmation shown by the UI and the stored receipt must
        // refer to exactly the same update, even on a slow disk.
        let updated = now();
        db.execute(
            "INSERT OR REPLACE INTO transfers VALUES(?,?,?,?,?,?,?)",
            params![
                string(item, "id"),
                state,
                item["bytes"].as_i64(),
                n as i64,
                updated,
                reason,
                item.to_string()
            ],
        )?;
        Ok(
            json!({"kind":"transfer","id":item["id"],"state":state,"done":n,"size":item["bytes"],"speed":speed,"reason":reason,"time":updated}),
        )
    }

    fn finish_download(
        &self,
        item: &Value,
        bytes: u64,
        reason: &str,
        info: Option<gguf::Info>,
    ) -> Result<()> {
        if let Some(info) = info {
            let mid = string(item, "id");
            let name = string(item, "name");
            let repo = string(item, "repo");
            if mid == crate::qwenvision::TEXT_ID {
                // Qwen vision needs both records. Publish a single completion
                // event only after the two writes and their triggers commit.
                let event = {
                    let mut db = self.conn()?;
                    let tx = db.transaction()?;
                    Self::register_in(&tx, mid, name, repo, &info)?;
                    let event = Self::record_transfer(&tx, item, bytes, "done", reason, 0.)?;
                    tx.commit()?;
                    event
                };
                self.emit(event);
                return Ok(());
            }
            self.register(mid, name, repo, &info)?;
        }
        self.transfer_update(item, bytes, "done", reason, 0.)
    }
    fn download_file(&self, item: &Value, flag: &AtomicU8, local: Option<LocalCopy>) -> Result<()> {
        let _slot = self.reserve_download(string(item, "id"), flag, local.is_some())?;
        self.emit(json!({"kind":"refresh"}));
        if let Some(source) = local {
            let target = self.download_path(item)?;
            let partial = self.partial_path(item)?;
            if ordinary_model(item) {
                return self.recheck_model_transfer(item, source, flag, &target, &partial);
            }
            return self.recover_comfy_file(item, source, flag, &target, &partial);
        }
        if item["component"] == "comfypack" {
            let (http, url) = comfypack::client(item)?;
            return self.transfer_from(item, flag, &http, &url);
        }
        let component = item["component"].is_string();
        let (url, pinned_weight) = if item["component"] == "package" {
            let pin =
                crate::components::pinned(string(item, "id")).context("Pacchetto non previsto")?;
            (
                string(&pin, "source").to_owned(),
                weight_package(string(&pin, "code")),
            )
        } else if component {
            (
                format!(
                    "https://github.com/ggml-org/llama.cpp/releases/download/b13665/{}",
                    string(item, "file")
                ),
                false,
            )
        } else {
            (crate::hub::file_url(item)?, false)
        };
        let http = reqwest::Client::builder()
            .https_only(true)
            .user_agent("EDEN-Carbon/0.1")
            .redirect(download_policy(component && !pinned_weight))
            .connect_timeout(Duration::from_secs(12))
            .read_timeout(Duration::from_secs(35))
            .build()?;
        self.transfer_from(item, flag, &http, &url)
    }
    fn transfer_from(
        &self,
        item: &Value,
        flag: &AtomicU8,
        client: &reqwest::Client,
        url: &str,
    ) -> Result<()> {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()?;
        rt.block_on(async{
          tokio::select!{
            result=self.receive(item,flag,client,url)=>result,
            _=async{while !self.transfer_idle(flag){tokio::time::sleep(Duration::from_millis(80)).await;}}=>bail!("Trasferimento fermato")
          }
        })
    }
    // Both failed connections and broken bodies spend the same two retries.
    // Announce the next attempt once, before the backoff. The next request
    // keeps that notice until data starts flowing or another failure occurs.
    async fn wait_for_retry(
        &self,
        item: &Value,
        offset: u64,
        failures: &mut usize,
        message: &'static str,
    ) -> Result<()> {
        let notice = RETRIES.get(*failures).context(message)?;
        *failures += 1;
        self.transfer_update(item, offset, "running", notice, 0.)?;
        let unit = if cfg!(test) {
            Duration::from_millis(40)
        } else {
            Duration::from_secs(1)
        };
        tokio::time::sleep(unit * *failures as u32).await;
        Ok(())
    }
    async fn receive(
        &self,
        item: &Value,
        flag: &AtomicU8,
        client: &reqwest::Client,
        url: &str,
    ) -> Result<()> {
        let mid = string(item, "id");
        let expected = item["bytes"].as_u64().context("Dimensione file assente")?;
        let final_path = self.download_path(item)?;
        let partial = self.partial_path(item)?;
        let managed = comfypack::managed(item);
        let ordinary = ordinary_model(item);
        // Keep the original download directory pinned until publication.
        // A queue wait can outlive a restore, import or reconnected drive.
        let _model_pins = if ordinary {
            Some(crate::storage::relocate::pin_directories(
                final_path.parent().context("Cartella non valida")?,
            )?)
        } else {
            None
        };
        let _asset_guards = if managed {
            Some(comfypack::protect(item, &final_path, &partial)?)
        } else {
            None
        };
        let check = || -> Result<()> {
            if self.offline.load(SeqCst) || self.emergency.load(SeqCst) || self.closing.load(SeqCst)
            {
                let _ = flag.compare_exchange(0, 1, SeqCst, SeqCst);
            }
            ensure!(flag.load(SeqCst) == 0, "Trasferimento fermato");
            Ok(())
        };

        check()?;
        let component = item["component"].is_string();

        let mut failures = 0;
        let mut progress_reason = "";
        loop {
            check()?;
            if ordinary {
                let (_, local) =
                    self.prepare_model_transfer(item, Intent::Resume, &final_path, &partial)?;
                if let Some(source) = local {
                    return self.recheck_model_transfer(item, source, flag, &final_path, &partial);
                }
            }
            let mut offset = if managed {
                comfypack::partial_len(item, &partial)?
            } else {
                partial_length(&partial)?
            };
            if offset > expected {
                ensure!(
                    !managed,
                    "Copia parziale di ComfyUI non riconosciuta. Controlla la cartella dei pacchetti."
                );
                fs::remove_file(&partial)?;
                offset = 0
            }
            if offset == expected {
                break;
            }
            space_ok(&self.root, expected - offset)?;
            if failures == 0 {
                self.transfer_update(item, offset, "running", "", 0.)?;
            }
            let requested = offset;
            let mut request = client.get(url);
            if offset > 0 {
                request = request.header(header::RANGE, format!("bytes={offset}-"));
            }
            let mut response = match request.send().await.and_then(|r| r.error_for_status()) {
                Ok(response) => response,
                Err(error) => {
                    self.wait_for_retry(item, offset, &mut failures, request_failure(&error))
                        .await?;
                    continue;
                }
            };
            if response.status() == 206 {
                let range = response
                    .headers()
                    .get(header::CONTENT_RANGE)
                    .and_then(|h| h.to_str().ok())
                    .unwrap_or_default();
                ensure!(
                    range == format!("bytes {offset}-{}/{expected}", expected - 1),
                    "Ripresa non valida. Annulla e ricomincia"
                );
            } else {
                ensure!(response.status() == 200, SERVER_ERROR);
                offset = 0;
            }
            if let Some(n) = response.content_length() {
                ensure!(n == expected - offset, "Dimensione pubblicata cambiata");
            }
            check()?;
            if ordinary {
                // A download must never truncate the pending copy if a
                // complete model was restored while the server responded.
                self.ensure_unpublished(item, &final_path)?;
            }
            let mut f = if managed {
                // If the server ignores Range, verify the original length
                // again before truncating and budget for the missing bytes.
                comfypack::writer(item, &partial, requested, offset)?
            } else {
                partial_writer(&partial, requested, offset)?
            };
            if requested > 0 && offset == 0 {
                progress_reason = RESTARTED;
                self.transfer_update(item, 0, "running", progress_reason, 0.)?;
            }
            let mut prev = offset;
            let mut timer = Instant::now();
            let mut flush_start = timer;
            let mut flushed = offset;
            let mut cap = self.downloads.per_slot_cap();
            let mut defer = self.downloads.defer_inference();
            let incomplete = loop {
                check()?;
                if defer && self.active.lock().unwrap().is_some() {
                    self.transfer_update(
                        item,
                        offset,
                        "running",
                        "Attendo la fine della generazione",
                        0.,
                    )?;
                    while self.downloads.defer_inference() && self.active.lock().unwrap().is_some()
                    {
                        check()?;
                        tokio::time::sleep(Duration::from_millis(200)).await;
                    }
                    // The user can lift the wait and change the bandwidth
                    // limit together. A stale defer flag would reset the
                    // sampling clock on every chunk while generation runs.
                    defer = self.downloads.defer_inference();
                    cap = self.downloads.per_slot_cap();
                    timer = Instant::now();
                    self.transfer_metrics(mid, offset - prev, 0);
                    prev = offset;
                    self.transfer_update(item, offset, "running", progress_reason, 0.)?;
                }
                let block = match response.chunk().await {
                    Ok(Some(v)) => v,
                    Err(error) if error.is_timeout() => break TIMED_OUT,
                    _ => break INTERRUPTED,
                };
                let n = block.len() as u64;
                ensure!(offset + n <= expected, "File più grande del previsto");
                f.write_all(&block)?;
                offset += n;
                if cap > 0 {
                    let wanted = Duration::from_secs_f64((offset - prev) as f64 / cap as f64);
                    if let Some(d) = wanted.checked_sub(timer.elapsed()) {
                        tokio::time::sleep(d).await;
                    }
                }
                if timer.elapsed().as_millis() >= 350 {
                    let bytes = offset - prev;
                    let speed = bytes as f64 / timer.elapsed().as_secs_f64();
                    let mut disk = 0;
                    if flush_start.elapsed().as_secs() >= 1 {
                        f.sync_data()?;
                        disk = offset - flushed;
                        flushed = offset;
                        flush_start = Instant::now()
                    }
                    self.transfer_metrics(mid, bytes, disk);
                    self.transfer_update(item, offset, "running", progress_reason, speed)?;
                    cap = self.downloads.per_slot_cap();
                    defer = self.downloads.defer_inference();
                    timer = Instant::now();
                    prev = offset;
                }
            };
            check()?;
            f.sync_all()?;
            self.transfer_metrics(mid, offset - prev, offset - flushed);
            drop(f);
            if offset == expected {
                break;
            }
            self.wait_for_retry(item, offset, &mut failures, incomplete)
                .await?;
        }
        self.transfer_update(item, expected, "checking", progress_reason, 0.)?;
        check()?;
        let verify = |file: &std::path::Path| {
            if managed {
                self.verify_comfy_file(item, file, flag, false)
            } else {
                Ok(file_hash(file)? == mid)
            }
        };
        if !verify(&partial)? {
            if managed {
                comfypack::discard(item, &partial)?;
            } else {
                fs::remove_file(&partial)?;
            }
            bail!("SHA-256 non corrispondente. Copia temporanea eliminata");
        }
        let info = if component || item["external"] == true {
            None
        } else {
            Some(gguf::inspect(&partial)?)
        };
        check()?;
        if managed {
            self.publish_comfy_file(item, &partial, &final_path, flag, false)?;
        } else if ordinary {
            library::publish_model(&partial, &final_path)?;
        } else if final_path.try_exists()? {
            checked_file(&final_path)?;
            ensure!(
                verify(&final_path)?,
                "Destinazione occupata da una copia diversa"
            );
            fs::remove_file(partial)?;
        } else {
            fs::rename(partial, &final_path)?;
        }
        self.finish_download(item, expected, progress_reason, info)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::net::TcpListener;

    #[test]
    fn registering_same_hash_returns_retained_name_and_context() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let s = Service::open(
            dir.path().join("Data"),
            PathBuf::new(),
            false,
            Box::new(|_| {}),
        )?;
        s.offline.store(true, SeqCst);
        let bytes = crate::storage::relocate::tests::synthetic(43);
        let mid = hash(&bytes);
        let mut info = gguf::Info {
            arch: "sample".into(),
            context: 4096,
            bytes: bytes.len() as u64,
            quant: None,
        };
        let first = s.register(&mid, "Original", "test/catalog", &info)?;
        assert_eq!(first, json!({"id":mid,"name":"Original","context":4096}));
        info.context = 8192;
        let second = s.register(&mid, "Renamed", "Importazione locale", &info)?;
        assert_eq!(second, first);
        let saved = rows(
            &*s.conn()?,
            "SELECT name, context, source FROM models WHERE id=?",
            [&mid],
        )?;
        assert_eq!(
            saved,
            vec![json!({"name":"Original","context":4096,"source":"test/catalog"})]
        );
        s.close();
        Ok(())
    }

    #[test]
    fn strata_installer_reveal_checks_the_bytes_on_a_locked_handle() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let s = Service::open(
            dir.path().join("Data"),
            PathBuf::new(),
            false,
            Box::new(|_| {}),
        )?;
        s.offline.store(true, SeqCst);
        let bytes = b"synthetic fixture only";
        let mut pin = crate::components::pin("strata")?.clone();
        let path = s.download_path(&pin)?;
        pin["id"] = json!(hash(bytes));
        pin["bytes"] = json!(bytes.len());
        assert!(s.checked_installer(&path, &pin).is_err());
        fs::write(&path, bytes)?;
        let held = s.checked_installer(&path, &pin)?;
        assert!(fs::write(&path, b"cannot replace").is_err());
        drop(held);
        assert_eq!(fs::read(&path)?, bytes);
        let alias = dir.path().join("alias");
        fs::hard_link(&path, &alias)?;
        assert!(s.checked_installer(&path, &pin).is_err());
        fs::remove_file(alias)?;
        let changed = vec![b'x'; bytes.len()];
        fs::write(&path, &changed)?;
        assert_eq!(
            s.checked_installer(&path, &pin).unwrap_err().to_string(),
            INSTALLER_CHANGED
        );
        assert_eq!(fs::read(path)?, changed);
        s.close();
        Ok(())
    }

    pub(super) fn fixture(data: &[u8], id: String) -> Value {
        json!({"origin":"hf","file":"folder/test.strata","repo":"lab/fixture","revision":"a".repeat(40),
          "name":"Test","id":id,"external":true,"container":"Strata","license":"test","bytes":data.len(),"blocked":""})
    }
    pub(super) fn request_offset(input: impl Read) -> Result<Option<usize>> {
        let mut reader = BufReader::new(input.take(16 * 1024));
        let mut line = String::new();
        reader.read_line(&mut line)?;
        ensure!(
            line == "GET /fixture HTTP/1.1\r\n",
            "Unexpected fixture request"
        );
        let mut offset = None;
        loop {
            line.clear();
            // Never interpret EOF, WouldBlock or an incomplete message as an
            // HTTP request without a Range header.
            reader.read_line(&mut line)?;
            let header = line
                .strip_suffix("\r\n")
                .context("Incomplete fixture headers")?;
            if header.is_empty() {
                return Ok(offset);
            }
            let (name, value) = header.split_once(':').context("Invalid fixture header")?;
            if name.eq_ignore_ascii_case("range") {
                ensure!(offset.is_none(), "Repeated Range header");
                let start = value
                    .trim()
                    .strip_prefix("bytes=")
                    .and_then(|v| v.strip_suffix('-'))
                    .context("Invalid byte range")?;
                offset = Some(start.parse::<usize>()?);
            }
        }
    }

    pub(super) fn accept_fixture(
        listener: &TcpListener,
        started: Instant,
    ) -> Result<std::net::TcpStream> {
        loop {
            ensure!(
                started.elapsed() < Duration::from_secs(8),
                "Fixture accept timed out"
            );
            let req = match listener.accept() {
                Ok((socket, _)) => socket,
                Err(e) if e.kind() == ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(10));
                    continue;
                }
                Err(e) if e.kind() == ErrorKind::Interrupted => continue,
                Err(e) => return Err(e.into()),
            };
            // On Windows a connection may inherit the listener's mode.
            // Keep accept bounded but wait for the full request on this socket.
            req.set_nonblocking(false)?;
            req.set_read_timeout(Some(Duration::from_secs(4)))?;
            req.set_write_timeout(Some(Duration::from_secs(4)))?;
            return Ok(req);
        }
    }

    fn server(
        data: Vec<u8>,
        interrupt: bool,
    ) -> (String, std::thread::JoinHandle<Result<Vec<u64>>>) {
        let s = TcpListener::bind("127.0.0.1:0").unwrap();
        s.set_nonblocking(true).unwrap();
        let addr = s.local_addr().unwrap();
        let handle = std::thread::spawn(move || -> Result<Vec<u64>> {
            let mut offsets = vec![];
            let started = Instant::now();
            let target = if interrupt { 2 } else { 1 };
            while offsets.len() < target {
                let mut req = accept_fixture(&s, started)?;
                let range = request_offset(&req)?;
                let offset = range.unwrap_or(0);
                ensure!(offset < data.len(), "Offset outside fixture");
                offsets.push(offset as u64);
                if range.is_some() {
                    write!(
                        req,
                        "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {offset}-{}/{}\r\n",
                        data.len() - 1,
                        data.len()
                    )?;
                } else {
                    write!(req, "HTTP/1.1 200 OK\r\n")?;
                }
                write!(
                    req,
                    "Content-Length: {}\r\nConnection: close\r\n\r\n",
                    data.len() - offset
                )?;
                let end = if interrupt && offsets.len() == 1 {
                    data.len() / 2
                } else {
                    data.len()
                };
                ensure!(offset < end, "No fixture bytes to deliver");
                req.write_all(&data[offset..end])?;
                if end < data.len() {
                    req.shutdown(std::net::Shutdown::Write)?;
                }
            }
            Ok(offsets)
        });
        (format!("http://{addr}/fixture"), handle)
    }

    #[test]
    fn fixture_requires_complete_headers_before_reporting_an_offset() -> Result<()> {
        let start = b"GET /fixture HTTP/1.1\r\nHost: localhost\r\n";
        let range = b"RaNgE: bytes=2345-\r\n\r\n";
        assert_eq!(
            request_offset(start.as_slice().chain(range.as_slice()))?,
            Some(2345)
        );
        assert_eq!(request_offset(start.as_slice().chain(&b"\r\n"[..]))?, None);
        assert!(request_offset(start.as_slice()).is_err());
        assert!(request_offset(start.as_slice().chain(&range[..range.len() - 2])).is_err());
        struct NotReady;
        impl Read for NotReady {
            fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
                Err(ErrorKind::WouldBlock.into())
            }
        }
        let err = request_offset(start.as_slice().chain(NotReady)).unwrap_err();
        assert_eq!(
            err.downcast_ref::<std::io::Error>().unwrap().kind(),
            ErrorKind::WouldBlock
        );
        Ok(())
    }

    #[test]
    fn ordinary_resume_rechecks_the_file_before_append_or_restart() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("test.part");
        assert_eq!(partial_length(&path)?, 0);
        assert!(partial_length(dir.path()).is_err());
        assert!(partial_writer(&path, 3, 3).is_err());
        assert!(!path.exists());
        fs::write(&path, b"saved")?;
        assert!(partial_writer(&path, 3, 0).is_err());
        assert!(partial_writer(&path, 3, 3).is_err());
        assert_eq!(fs::read(&path)?, b"saved");
        partial_writer(&path, 5, 5)?.write_all(b"!")?;
        assert_eq!(fs::read(&path)?, b"saved!");
        partial_writer(&path, 6, 0)?.write_all(b"new")?;
        assert_eq!(fs::read(&path)?, b"new");
        Ok(())
    }
    #[test]
    fn linked_partial_cannot_modify_another_file() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let source = dir.path().join("source");
        let alias = dir.path().join("download.part");
        fs::write(&source, b"saved")?;
        fs::hard_link(&source, &alias)?;
        assert!(partial_writer(&alias, 5, 0).is_err());
        assert!(partial_writer(&alias, 5, 5).is_err());
        assert_eq!(fs::read(&source)?, b"saved");
        Ok(())
    }
    #[test]
    fn download_interrupt_resume_hash_and_remove() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let root = dir.path().join("Dati");
        let s = Service::open(root, PathBuf::new(), false, Box::new(|_| {}))?;
        // Distinct blocks expose misplaced chunks even when the size is correct.
        let bytes: Vec<u8> = (0..125_000u32).flat_map(u32::to_le_bytes).collect();
        let value = fixture(&bytes, hash(&bytes));
        let client = reqwest::Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(8))
            .build()?;
        let interrupted = AtomicU8::new(1);
        let temp = s.partial_path(&value)?;
        fs::write(&temp, &bytes[..2345])?;
        let (url, server1) = server(bytes.clone(), true);
        assert!(
            s.transfer_from(&value, &interrupted, &client, &url)
                .is_err()
        );
        assert_eq!(fs::metadata(&temp)?.len(), 2345);
        assert_eq!(fs::read(&temp)?, &bytes[..2345]);
        interrupted.store(0, SeqCst);
        let completed = s.transfer_from(&value, &interrupted, &client, &url);
        let offsets = server1.join().unwrap()?;
        completed?;
        assert_eq!(offsets.len(), 2);
        assert_eq!(offsets[0], 2345);
        assert!(offsets[1] > offsets[0] && offsets[1] < bytes.len() as u64);
        assert!(!temp.exists());
        let target = s.external_file(&value)?;
        assert_eq!(fs::read(&target)?, bytes);
        let a = json!({"id":value["id"]});
        assert_eq!(s.dispatch("download.verify", &a)?, true);
        assert!(s.dispatch("download.remove", &a).is_err());
        s.dispatch("download.remove", &json!({"id":value["id"],"consent":true}))?;
        assert!(!target.exists());
        let wrong = fixture(&bytes, "0".repeat(64));
        let (other, server2) = server(bytes, false);
        let err = s
            .transfer_from(&wrong, &interrupted, &client, &other)
            .unwrap_err();
        assert!(err.to_string().contains("SHA-256"));
        assert!(!target.exists() && !s.partial_path(&wrong)?.exists());
        assert_eq!(server2.join().unwrap()?, vec![0]);
        s.close();
        Ok(())
    }
}
