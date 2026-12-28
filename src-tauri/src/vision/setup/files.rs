//! Only the three fixed visual artifacts can reach these read-only probes.
//! No traversal of the model library or inference engine is needed.
use super::*;
use crate::{
    media::locked_local_input,
    storage::relocate::{pin_directories, pin_directory},
    util::rows,
};
use std::{
    fs::File,
    io::ErrorKind,
    os::windows::{fs::MetadataExt, io::AsRawHandle},
    path::Path,
};
use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, GetFileInformationByHandle,
};

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum State {
    Missing,
    Present,
    Restore,
    Busy,
    Review,
}
use State::*;

impl State {
    pub(super) fn label(self) -> &'static str {
        match self {
            Missing => "missing",
            Present => "present",
            Restore => "restore",
            Busy => "busy",
            Review => "review",
        }
    }
}

#[derive(Clone, PartialEq, Eq)]
pub(super) struct Snapshot {
    pub(super) state: State,
    stamp: String,
}

fn absent(path: &Path) -> bool {
    path.symlink_metadata()
        .is_err_and(|e| e.kind() == ErrorKind::NotFound)
}

fn single(file: &File, bytes: u64) -> Result<()> {
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the live read handle remains owned by file and info is writable.
    let ok = unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) };
    ensure!(
        ok != 0 && info.nNumberOfLinks == 1 && file.metadata()?.len() == bytes,
        STALE
    );
    Ok(())
}

// The normal path helpers create absent folders. For a preview, walk from
// the pinned profile root and stop at the very first genuinely absent name.
fn exists(s: &Service, item: &Value, registered: bool) -> Result<bool> {
    let id = string(item, "id");
    let mut folder = s.root.join("Modelli");
    let external = item["external"] == true;
    let path = if external {
        let key = hash(format!("{}@{}", string(item, "repo"), string(item, "revision")).as_bytes());
        folder.push("Pacchetti");
        folder.push(&key[..20]);
        folder.join(string(item, "file"))
    } else {
        folder.join(format!("{id}.gguf"))
    };
    let mut current = s.root.clone();
    let mut pins = pin_directories(&current)?;
    let parent = path.parent().context(STALE)?;
    for segment in parent.strip_prefix(&s.root)?.components() {
        let std::path::Component::Normal(name) = segment else {
            bail!(STALE)
        };
        current.push(name);
        if absent(&current) {
            return Ok(false);
        }
        pins.push(pin_directory(&current)?);
    }
    ensure!(absent(&parent.join(format!("{id}.part"))), STALE);
    if !external && registered {
        // Respect an active relocation, including an unplugged secondary
        // volume. A failed read is never a reason to redownload the GGUF.
        let _base = crate::qwenvision::registered_text(s)?;
        return Ok(true);
    }
    if absent(&path) {
        return Ok(false);
    }
    let meta = path.symlink_metadata()?;
    ensure!(
        meta.is_file() && meta.file_attributes() & (0x400 | 0x1000 | 0x40000 | 0x400000) == 0,
        STALE
    );
    let file = locked_local_input(&path)?;
    single(&file, item["bytes"].as_u64().context(STALE)?)?;
    Ok(true)
}

fn matching(item: &Value, row: &Value) -> bool {
    let meta = &row["meta"];
    row["size"] == item["bytes"]
        && row["updated"].as_i64().is_some_and(|t| t > 0)
        && crate::hub::validate_item(meta).is_ok()
        && meta["ticket"].is_null()
        && meta["weightkit"].is_null()
        && [
            "id",
            "repo",
            "revision",
            "license",
            "bytes",
            "container",
            "file",
            "external",
        ]
        .iter()
        .all(|field| item[*field] == meta[*field])
}

fn classify(
    item: &Value,
    row: &Value,
    model: &Value,
    exists: impl FnOnce() -> Result<bool>,
) -> Result<State> {
    let ext = item["external"] == true;
    let registered = !model.is_null();
    if registered {
        ensure!(
            !ext && model["bytes"] == item["bytes"]
                && model["context"]
                    .as_u64()
                    .is_some_and(|n| n >= crate::local_cpu::CONTEXT as u64),
            STALE
        );
    }
    if row.is_null() {
        return Ok(if registered || exists()? {
            Review
        } else {
            Missing
        });
    }
    ensure!(matching(item, row), STALE);
    let status = string(row, "state");
    if matches!(
        status,
        "queued" | "running" | "checking" | "paused" | "error"
    ) {
        return Ok(Busy);
    }
    let present = exists()?;
    Ok(match status {
        "done" if row["done"] == row["size"] && present && (ext != registered) => Present,
        "done" if row["done"] == row["size"] && ext && !present => Restore,
        "removed" if row["done"] == 0 && !registered && !present => {
            if ext {
                Restore
            } else {
                Missing
            }
        }
        "cancelled" if row["done"] == 0 && !registered && !present => Missing,
        _ => Review,
    })
}

fn receipt(db: &Connection, mid: &str) -> Result<Value> {
    Ok(rows(
        db,
        "SELECT updated,state,size,done,meta meta_json FROM transfers WHERE id=?",
        [mid],
    )?
    .pop()
    .unwrap_or_default())
}

pub(super) fn submitted(s: &Service, item: &Value) -> Result<bool> {
    let row = receipt(&*s.conn()?, string(item, "id"))?;
    Ok(matching(item, &row)
        && matches!(
            string(&row, "state"),
            "queued" | "running" | "checking" | "done"
        ))
}

pub(super) fn inspect(s: &Service, item: &Value, reserved: bool) -> Result<Snapshot> {
    let mid = string(item, "id");
    if !reserved
        && s.transfers
            .lock()
            .map_err(|_| anyhow::anyhow!(STALE))?
            .contains_key(mid)
    {
        return Ok(Snapshot {
            state: Busy,
            stamp: String::new(),
        });
    }
    let (row, model) = {
        let db = s.conn()?;
        let row = receipt(&db, mid)?;
        let model = rows(&db, "SELECT bytes,context FROM models WHERE id=?", [mid])?
            .pop()
            .unwrap_or_default();
        (row, model)
    };
    let state =
        classify(item, &row, &model, || exists(s, item, !model.is_null())).unwrap_or(Review);
    let stamp = hash(&serde_json::to_vec(&(row, model))?);
    Ok(Snapshot { state, stamp })
}

#[cfg(test)]
mod tests;
