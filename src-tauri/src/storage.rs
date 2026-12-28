//! Disk usage for the current EDEN data root. No paths from the renderer, no
//! enumeration of the user's vault, Downloads folder or other Windows profiles.
use crate::{Service, backup, components, models, store, util::*, vault};
use anyhow::{Context, Result, bail, ensure};
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, atomic::Ordering::SeqCst};

mod cleanup;
pub(crate) mod relocate;
#[cfg(test)]
mod tests;
pub(crate) use cleanup::Review;

#[derive(Default, Serialize)]
struct Meter {
    groups: BTreeMap<&'static str, u64>,
    files: usize,
    skipped: usize,
    total: u64,
    #[serde(skip)]
    visited: usize,
}
fn regular_dir(root: &Path) -> bool {
    root.symlink_metadata()
        .is_ok_and(|m| m.is_dir() && m.file_attributes() & 0x400 == 0)
}
fn category(path: &Path) -> &'static str {
    if path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("part"))
    {
        return "partial";
    }
    if let Ok(relative) = path.strip_prefix("Componenti/Pacchetti") {
        // The speech and recall workers read these exact files in place.
        // They are still needed after the executable bundle is installed.
        let code = relative.parent().and_then(Path::to_str).unwrap_or_default();
        if models::runtime_package(code)
            && components::pin(code).is_ok_and(|pin| {
                relative.file_name().and_then(|f| f.to_str()) == Some(string(pin, "file"))
            })
        {
            return if code == "whisper" {
                "runtimes"
            } else {
                "models"
            };
        }
        return "packages";
    }
    if path.starts_with("Componenti") {
        return "runtimes";
    }
    if path.starts_with("Modelli") {
        return "models";
    }
    if path.starts_with("Biblioteca") {
        if path
            .components()
            .any(|c| matches!(c.as_os_str().to_str(), Some("Report" | "Lavori")))
        {
            return "output";
        }
        return "library";
    }
    "other"
}
impl Meter {
    fn walk(&mut self, root: &Path, current: &Path, depth: usize, restored: bool) {
        if depth > 40 || !regular_dir(current) {
            self.skipped += 1;
            return;
        }
        let Ok(list) = fs::read_dir(current) else {
            self.skipped += 1;
            return;
        };
        for f in list {
            if self.visited >= 300_000 {
                self.skipped += 1;
                break;
            }
            self.visited += 1;
            let Ok(entry) = f else {
                self.skipped += 1;
                continue;
            };
            let path = entry.path();
            let Ok(meta) = path.symlink_metadata() else {
                self.skipped += 1;
                continue;
            };
            if meta.file_attributes() & 0x400 != 0 {
                self.skipped += 1;
                continue;
            }
            if meta.is_dir() {
                if depth == 0
                    && !matches!(
                        entry.file_name().to_str(),
                        Some("Modelli" | "Componenti" | "Biblioteca")
                    )
                {
                    self.skipped += 1;
                } else {
                    self.walk(root, &path, depth + 1, restored)
                }
            } else if meta.is_file() {
                let group = if restored {
                    "copies"
                } else {
                    category(path.strip_prefix(root).unwrap_or(&path))
                };
                let n = meta.len();
                *self.groups.entry(group).or_default() += n;
                self.files += 1;
                self.total += n;
            }
        }
    }
}
impl Service {
    fn measure(&self) -> Result<Value> {
        let mut meter = Meter::default();
        for group in [
            "models", "library", "output", "packages", "partial", "runtimes", "copies", "other",
        ] {
            meter.groups.insert(group, 0);
        }
        meter.walk(&self.root, &self.root, 0, false);
        // Only registered recovery folders on this profile. External ZIPs are never searched.
        if let Some(base) = self.root.parent() {
            let copies = base.join("Ripristini");
            if regular_dir(&copies) {
                for entry in fs::read_dir(&copies)?.take(1000).flatten() {
                    let name = entry.file_name();
                    if let Ok(folder) = backup::verified_copy(base, &name.to_string_lossy()) {
                        let data = folder.join("Dati");
                        meter.walk(&data, &data, 0, true);
                    } else {
                        meter.skipped += 1
                    }
                }
            }
        }
        let (mut catalog, ids) = {
            let db = self.conn()?;
            let catalog=rows(&db,"SELECT id,name,bytes,
             (SELECT count(*) FROM settings WHERE key LIKE 'options:%' AND json_extract(value,'$.model')=m.id) projects,
             (SELECT count(*) FROM objects WHERE kind IN ('flow','preset','agent') AND
               CASE WHEN kind='preset' AND json_valid(data) THEN json_extract(data,'$.model')=m.id
                    ELSE instr(data,m.id) END) refs,
             (SELECT count(*) FROM jobs WHERE instr(spec,m.id) AND status IN ('queued','running','starting','paused','approval')) jobs
             FROM models m ORDER BY bytes DESC",[])?;
            let ids = rows(
                &db,
                "SELECT id FROM transfers WHERE state='done' ORDER BY size DESC",
                [],
            )?;
            (catalog, ids)
        };
        for model in &mut catalog {
            model["loaded"] = json!(self.runtime.is_loaded(string(model, "id")))
        }
        let mut cache = Vec::new();
        for row in ids {
            let mid = string(&row, "id");
            if let Some(item) = self.cache_entry(mid)? {
                cache.push(item)
            }
        }
        Ok(json!({"meter":meter,"models":catalog,"packages":cache,
            "free":fs2::available_space(&self.root).ok(),"capacity":fs2::total_space(&self.root).ok(),"at":now()}))
    }

    // Hash only registered attachments with matching stored fingerprints.
    // Other projects are anonymous even for a repeated file.
    fn duplicates(&self) -> Result<Value> {
        let mut grouped: BTreeMap<String, Vec<(PathBuf, Value)>> = BTreeMap::new();
        let mut limited = false;
        {
            let db = self.conn()?;
            let mut locations = BTreeMap::new();
            for a in rows(&db,"SELECT id,project,name,kind,hash,bytes FROM assets
                WHERE hash IN (SELECT hash FROM assets WHERE bytes>0 GROUP BY hash HAVING count(*)>1)
                ORDER BY hash,project LIMIT 10001",[])?.into_iter().enumerate(){
                if a.0==10000 {limited=true;break}
                let a=a.1;
                let p=id(&a,"project")?;
                if !locations.contains_key(p){locations.insert(p.to_owned(), store::project_relative(&db,p)?.join("Allegati"));}
                let rel=locations[p].join(vault::asset_name(&a)?);
                grouped.entry(string(&a,"hash").to_owned()).or_default().push((rel,a));
            }
        }
        let mut groups = Vec::new();
        let mut skipped = 0;
        let mut extra = 0;
        let mut inspected = 0_u64;
        for (fingerprint, files) in grouped {
            let mut projects = BTreeSet::new();
            let mut n = 0;
            let mut size = 0;
            for (relative, record) in files {
                ensure!(
                    !self.emergency.load(SeqCst) && !self.closing.load(SeqCst),
                    "Verifica interrotta"
                );
                let bytes = record["bytes"].as_u64().unwrap_or(0);
                if bytes == 0 || bytes > 64 * 1024 * 1024 {
                    skipped += 1;
                    continue;
                }
                inspected += bytes;
                if inspected > 2 * 1024 * 1024 * 1024 {
                    limited = true;
                    break;
                }
                let path = self.root.join(&relative);
                let mut dir = self.root.clone();
                if !regular_dir(&dir)
                    || !relative.parent().unwrap().components().all(|c| {
                        dir.push(c);
                        regular_dir(&dir)
                    })
                    || checked_file(&path).is_err()
                    || !path.metadata().is_ok_and(|m| m.len() == bytes)
                    || !file_hash(&path).is_ok_and(|h| h == fingerprint)
                {
                    skipped += 1;
                    continue;
                }
                projects.insert(string(&record, "project").to_owned());
                n += 1;
                size = bytes;
            }
            if n > 1 {
                extra += size * (n - 1);
                groups.push(json!({"id":fingerprint,"count":n,"projects":projects.len(),"size":size,"extra":size*(n-1)}))
            }
        }
        groups.sort_by_key(|g| std::cmp::Reverse(g["extra"].as_u64().unwrap_or_default()));
        Ok(json!({"groups":groups,"skipped":skipped,"extra":extra,"limited":limited}))
    }
    pub fn storage_action(&self, method: &str, a: &Value) -> Result<Value> {
        let _scan = self
            .storage
            .lane
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Verifica dello spazio già attiva"))?;
        match method {
            "storage.scan" => self.measure(),
            "storage.duplicates" => self.duplicates(),
            "storage.preview" => self.review_cache(a),
            "storage.clean" => self.clean_cache(a),
            _ => bail!("Operazione non disponibile"),
        }
    }
}
