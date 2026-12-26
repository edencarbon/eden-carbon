use super::*;
use std::collections::BTreeSet;
use std::io::Read;
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};

#[derive(Clone, Debug)]
pub(super) struct Item {
    pub path: String,
    pub kind: String,
    pub digest: String,
    pub size: u64,
    pub title: String,
    pub uid: String,
}
#[derive(Default)]
pub(super) struct Plan {
    pub items: Vec<Item>,
    pub ignored: Vec<Value>,
    pub skipped: usize,
    pub renamed: usize,
    pub renames: Vec<Value>,
    pub size: u64,
    pub unresolved: usize,
    visited: usize,
    examined: u64,
}
impl Plan {
    pub fn report(&self) -> Value {
        let notes = self.items.iter().filter(|x| x.kind == "note").count();
        let boards = self.items.iter().filter(|x| x.kind == "canvas").count();
        json!({"notes":notes,"canvases":boards,"attachments":self.items.len()-notes-boards,
          "skipped":self.skipped,"files":self.items.len(),"bytes":self.size,"ignored":self.ignored,
          "renamed":self.renamed,"renames":self.renames,"unresolved":self.unresolved})
    }
    fn skip(&mut self, path: &str, reason: &str) {
        self.skipped += 1;
        if self.ignored.len() < 200 {
            self.ignored
                .push(json!({"path":cut(path,240),"reason":reason}));
        }
    }
    pub fn index(&self, canvas: bool) -> Index {
        let mut index = Index::default();
        for f in &self.items {
            let target = match f.kind.as_str() {
                "note" if canvas => format!("Memoria/{}.md", f.uid),
                "note" => format!("{}.md", f.title),
                "canvas" => format!("{}.canvas", f.title),
                _ => format!(
                    "Allegati/{}.{}",
                    f.uid,
                    attachment::suffix(&f.kind).unwrap()
                ),
            };
            index.add(&f.path, &target);
        }
        index
    }
}
const REPARSE: u32 = 0x400;
fn normal(m: &fs::Metadata) -> bool {
    // Hidden, system, reparse, offline or cloud placeholders.
    m.file_attributes() & (0x2 | 0x4 | REPARSE | 0x1000 | 0x40000 | 0x400000) == 0
}
pub(super) fn selected(root: &Path, chosen: &Path) -> Result<PathBuf> {
    let s = chosen.to_string_lossy();
    ensure!(
        chosen.is_absolute()
            && chosen.parent().is_some()
            && !s.starts_with(r"\\")
            && normal(&fs::symlink_metadata(chosen)?)
            && chosen.is_dir(),
        "Seleziona una cartella locale senza collegamenti"
    );
    let path = chosen.canonicalize()?;
    let data = root.canonicalize()?;
    ensure!(
        !path.starts_with(&data) && !data.starts_with(&path),
        "Scegli una cartella esterna ai dati di EDEN"
    );
    Ok(path)
}
pub(super) fn read(folder: &Path, rel: &str, limit: u64) -> Result<Vec<u8>> {
    let mut path = folder.to_owned();
    for c in Path::new(rel).components() {
        let std::path::Component::Normal(part) = c else {
            bail!("Percorso non valido")
        };
        path.push(part);
        ensure!(normal(&fs::symlink_metadata(&path)?), "Percorso modificato");
    }
    checked_file(&path)?;
    ensure!(
        path.canonicalize()?.starts_with(folder),
        "Percorso esterno alla cartella"
    );
    let f = fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .custom_flags(0x00200000)
        .open(&path)?;
    let meta = f.metadata()?;
    ensure!(
        meta.is_file() && normal(&meta) && meta.len() <= limit,
        "File non disponibile o troppo grande"
    );
    let mut data = Vec::with_capacity(meta.len() as usize);
    f.take(limit + 1).read_to_end(&mut data)?;
    ensure!(
        data.len() as u64 == meta.len(),
        "File cambiato durante la lettura"
    );
    Ok(data)
}
fn category(path: &Path) -> Option<(&'static str, u64)> {
    Some(
        match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
            "md" | "markdown" => ("note", 2_000_000),
            "canvas" => ("canvas", 4_000_000),
            "txt" | "csv" => ("text", 1_000_000),
            "png" => ("png", MAX_ASSET as u64),
            "jpg" => ("jpg", MAX_ASSET as u64),
            "jpeg" => ("jpeg", MAX_ASSET as u64),
            "pdf" => ("pdf", MAX_ASSET as u64),
            "gif" => ("gif", MAX_ASSET as u64),
            "webp" => ("webp", MAX_ASSET as u64),
            _ => return None,
        },
    )
}
fn scan(state: &Vault, folder: &Path, dir: &Path, plan: &mut Plan, depth: u32) -> Result<()> {
    for entry in fs::read_dir(dir)? {
        state.check()?;
        let e = entry?;
        plan.visited += 1;
        ensure!(
            plan.visited <= 20000,
            "Cartella troppo grande. Scegli una sottocartella."
        );
        let path = e.path();
        let rel = path
            .strip_prefix(folder)?
            .to_string_lossy()
            .replace('\\', "/");
        let leaf = e.file_name().to_string_lossy().into_owned();
        if leaf.starts_with('.')
            || matches!(
                leaf.to_lowercase().as_str(),
                "plugins"
                    | "node_modules"
                    | "config"
                    | "__pycache__"
                    | "scripts"
                    | "system volume information"
                    | "desktop.ini"
            )
        {
            plan.skip(&rel, "config");
            continue;
        }
        let Ok(m) = fs::symlink_metadata(&path) else {
            plan.skip(&rel, "read");
            continue;
        };
        if !normal(&m) || path.to_str().is_none() {
            plan.skip(&rel, "link");
            continue;
        }
        if m.is_dir() {
            if depth >= 24 {
                plan.skip(&rel, "limit");
                continue;
            }
            if !path.canonicalize()?.starts_with(folder) {
                plan.skip(&rel, "link");
                continue;
            }
            scan(state, folder, &path, plan, depth + 1)?;
            continue;
        }
        let Some((kind, limit)) = category(&path) else {
            plan.skip(&rel, "format");
            continue;
        };
        if !m.is_file() || m.len() > limit {
            plan.skip(&rel, "limit");
            continue;
        }
        plan.examined += m.len();
        ensure!(
            plan.examined <= 64_000_000 && plan.items.len() < 3000,
            "Cartella troppo grande. Scegli una sottocartella."
        );
        let Ok(bytes) = read(folder, &rel, limit) else {
            plan.skip(&rel, "read");
            continue;
        };
        let valid = match kind {
            "note" => std::str::from_utf8(&bytes).is_ok() && !bytes.contains(&0),
            "canvas" => canvas(&bytes, None).is_ok(),
            _ => attachment::valid(kind, &bytes),
        };
        if !valid {
            plan.skip(&rel, "invalid");
            continue;
        }
        plan.size += m.len();
        plan.items.push(Item {
            path: rel,
            kind: kind.into(),
            digest: hash(&bytes),
            size: m.len(),
            title: String::new(),
            uid: new_id(),
        });
    }
    Ok(())
}
pub(super) fn safe_title(input: &str) -> String {
    let t: String = input
        .trim()
        .chars()
        .take(46)
        .map(|c| {
            if c.is_control() || r##"<>:"/\|?*#[]^%"##.contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let t = t.trim_matches([' ', '.']);
    if t.is_empty() {
        return "EDEN".to_owned();
    }
    let prefix = t.split('.').next().unwrap().to_ascii_uppercase();
    if matches!(
        prefix.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CLOCK$" | "CONIN$" | "CONOUT$"
    ) || (prefix.starts_with("COM") || prefix.starts_with("LPT")) && prefix.len() <= 5
    {
        format!("_{}", cut(t, 45).trim_end_matches([' ', '.']))
    } else {
        t.to_owned()
    }
}
pub(super) fn unique(name: &str, taken: &mut BTreeSet<String>) -> String {
    let initial = safe_title(name);
    if taken.insert(initial.to_lowercase()) {
        return initial;
    }
    let mut count = 1;
    numbered(&initial, &mut count, taken)
}

fn numbered(base: &str, count: &mut usize, taken: &mut BTreeSet<String>) -> String {
    loop {
        *count += 1;
        let suffix = format!(" · {}", *count);
        // Leave room for the suffix on the next import, even for long names.
        let candidate = format!("{}{suffix}", cut(base, 46 - suffix.chars().count()));
        if taken.insert(candidate.to_lowercase()) {
            return candidate;
        }
    }
}

// Reserve all stems before allocating a single suffix. A reference to a shared
// title must stay ambiguous, and an existing "Title · 1" keeps its own name.
pub(super) fn note_names<'a>(
    labels: impl IntoIterator<Item = &'a str>,
    taken: &mut BTreeSet<String>,
) -> Vec<String> {
    let mut repeated = std::collections::BTreeMap::new();
    let bases: Vec<_> = labels.into_iter().map(safe_title).collect();
    for base in &bases {
        let key = base.to_lowercase();
        if !taken.insert(key.clone()) {
            repeated.insert(key, 0);
        }
    }
    bases
        .into_iter()
        .map(|base| match repeated.get_mut(&base.to_lowercase()) {
            Some(count) => numbered(&base, count, taken),
            None => base,
        })
        .collect()
}
pub(super) fn plan(s: &Vault, folder: &Path) -> Result<Plan> {
    let mut p = Plan::default();
    scan(s, folder, folder, &mut p, 0)?;
    p.items.sort_by(|a, b| a.path.cmp(&b.path));
    let mut names = BTreeSet::new();
    let stems = p
        .items
        .iter()
        .filter(|item| item.kind == "note")
        .map(|item| {
            Path::new(&item.path)
                .file_stem()
                .and_then(|v| v.to_str())
                .context("Nome mancante")
        })
        .collect::<Result<Vec<_>>>()?;
    let mut titles = note_names(stems, &mut names).into_iter();
    for item in &mut p.items {
        let path = Path::new(&item.path);
        let label = if matches!(item.kind.as_str(), "note" | "canvas") {
            path.file_stem()
        } else {
            path.file_name()
        };
        let base = label.context("Nome mancante")?.to_string_lossy();
        item.title = if item.kind == "note" {
            titles.next().context("Nome mancante")?
        } else {
            unique(&base, &mut names)
        };
        if base != item.title {
            p.renamed += 1;
            if p.renames.len() < 200 {
                p.renames
                    .push(json!({"path":cut(&item.path,240),"title":item.title}));
            }
        }
    }
    let index = p.index(false);
    for f in p.items.iter().filter(|f| f.kind == "note") {
        s.check()?;
        let text = String::from_utf8(read(folder, &f.path, f.size)?)?;
        let (body, missing) = index.rewrite(&f.path, &text, true);
        ensure!(
            body.len() <= 2_000_000,
            "Nota troppo grande dopo la conversione"
        );
        p.unresolved += missing;
    }
    Ok(p)
}
