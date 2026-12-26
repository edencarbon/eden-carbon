use percent_encoding::percent_decode_str;
use regex::Regex;
use std::collections::BTreeMap;

#[derive(Default)]
pub(super) struct Index {
    // None marks an ambiguous file name. Never guess which same-title note was meant.
    full: BTreeMap<String, Option<String>>,
    leaf: BTreeMap<String, Option<String>>,
    // EDEN's titles and IDs use exactly the graph's resolver, while an
    // imported folder has ordinary filenames and does not have EDEN IDs.
    notes: Option<crate::library::NoteIndex>,
    pub(super) by_id: BTreeMap<String, String>,
}
fn store(map: &mut BTreeMap<String, Option<String>>, path: String, dest: &str) {
    map.entry(path.to_lowercase())
        .and_modify(|v| {
            if v.as_deref() != Some(dest) {
                *v = None;
            }
        })
        .or_insert_with(|| Some(dest.to_owned()));
}
fn within(base: &str, path: &str) -> Option<String> {
    let mut parts: Vec<&str> = base.split('/').filter(|s| !s.is_empty()).collect();
    for p in path.split('/') {
        match p {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            _ => parts.push(p),
        }
    }
    Some(parts.join("/").to_lowercase())
}

fn local_path(raw: &str) -> Option<String> {
    let decoded = percent_decode_str(raw.trim()).decode_utf8().ok()?;
    let clean = decoded.trim().replace('\\', "/");
    if clean.is_empty()
        || clean.starts_with('/')
        || clean.contains(':')
        || clean.chars().any(char::is_control)
    {
        return None;
    }
    Some(clean)
}
fn markdown_stem(path: &str) -> Option<&str> {
    let (stem, ext) = path.rsplit_once('.')?;
    (ext.eq_ignore_ascii_case("md") || ext.eq_ignore_ascii_case("markdown")).then_some(stem)
}
fn other_file(path: &str) -> bool {
    path.rsplit_once('.').is_some_and(|(_, ext)| {
        matches!(
            ext.to_ascii_lowercase().as_str(),
            "canvas" | "png" | "gif" | "webp" | "jpeg" | "jpg" | "pdf" | "txt" | "csv"
        )
    })
}

// Only the byte range of the destination changes on exchange. Fragments,
// aliases, captions, angle brackets and the surrounding text stay intact.
struct Link {
    at: usize,
    start: usize,
    end: usize,
    path: String,
    wiki: bool,
    embed: bool,
}

fn skip_code(line: &str, fence: &mut Option<(u8, usize)>) -> bool {
    let trimmed = line.trim_start_matches(' ');
    if line.len() - trimmed.len() >= 4 || trimmed.starts_with('\t') {
        return true;
    }
    let marker = trimmed.as_bytes().first().copied().unwrap_or_default();
    if matches!(marker, b'`' | b'~') {
        let run = trimmed.bytes().take_while(|&b| b == marker).count();
        let rest = &trimmed[run..];
        if let Some((open, width)) = *fence {
            if marker == open && run >= width && rest.trim().is_empty() {
                *fence = None;
            }
            return true;
        }
        if run >= 3 && (marker != b'`' || !rest.contains('`')) {
            *fence = Some((marker, run));
            return true;
        }
    }
    fence.is_some()
}

fn visit_links(text: &str, mut visitor: impl FnMut(Link) -> bool) {
    static RE: std::sync::LazyLock<Regex> = std::sync::LazyLock::new(|| {
        Regex::new(
            r#"(`+)|(!?)\[\[([^\[\]|#\r\n]+)(?:[#|][^\[\]\r\n]*)?\]\]|(!?)\[(?:\\.|[^\[\]\\\r\n])*\]\((<[^<>\r\n]+>|(?:[^()<>\r\n]|\([^()\r\n]*\))+)\)"#,
        ).unwrap()
    });
    let mut fence = None;
    let mut offset = 0;
    for line in text.split_inclusive('\n') {
        let base = offset;
        offset += line.len();
        if skip_code(line, &mut fence) || !line.contains('[') {
            continue;
        }
        let mut inline = 0;
        for pair in RE.captures_iter(line) {
            let at = pair.get(0).expect("link or code").start();
            let escaped = line.as_bytes()[..at]
                .iter()
                .rev()
                .take_while(|&&b| b == b'\\')
                .count()
                % 2
                != 0;
            if let Some(ticks) = pair.get(1) {
                if inline == 0 && !escaped {
                    inline = ticks.as_str().len();
                } else if inline == ticks.as_str().len() {
                    inline = 0;
                }
                continue;
            }
            if inline != 0 || escaped {
                continue;
            }
            let wiki = pair.get(3).is_some();
            let raw = pair
                .get(if wiki { 3 } else { 5 })
                .expect("link destination");
            let mut start = base + raw.start();
            let mut target = raw.as_str();
            if !wiki && target.starts_with('<') && target.ends_with('>') {
                target = &target[1..target.len() - 1];
                start += 1;
            }
            let path_part = target.split_once('#').map_or(target, |(path, _)| path);
            let Some(path) = local_path(path_part) else {
                continue;
            };
            if !visitor(Link {
                at: base + at,
                start,
                end: start + path_part.len(),
                path,
                wiki,
                embed: &pair[if wiki { 2 } else { 4 }] == "!",
            }) {
                return;
            }
        }
    }
}

/// Stream decoded note targets and the UTF-8 start of each link. Keep folders
/// for the project resolver. Returning false stops before scanning further.
pub(crate) fn visit_note_links(text: &str, mut visitor: impl FnMut(&str, usize) -> bool) {
    visit_links(text, |link| {
        if !link.wiki && link.embed {
            return true;
        }
        let target = match markdown_stem(&link.path) {
            Some(stem) => stem,
            None if link.wiki && !other_file(&link.path) => link.path.as_str(),
            None => return true,
        };
        target.is_empty() || visitor(target, link.at)
    });
}

impl Index {
    pub fn exporting(notes: crate::library::NoteIndex) -> Self {
        Self {
            notes: Some(notes),
            ..Self::default()
        }
    }
    pub fn add(&mut self, src: &str, dest: &str) {
        store(&mut self.full, src.into(), dest);
        store(
            &mut self.leaf,
            src.rsplit('/').next().unwrap_or(src).to_string(),
            dest,
        );
    }
    pub fn resolve(&self, origin: &str, raw: &str) -> Option<&str> {
        self.resolve_path(origin, &local_path(raw)?)
    }
    fn resolve_path(&self, origin: &str, clean: &str) -> Option<&str> {
        let base = origin.rsplit_once('/').map_or("", |x| x.0);
        let stem = markdown_stem(clean).unwrap_or(clean);
        if let Some(notes) = &self.notes {
            if !other_file(clean) {
                let uid = notes.resolve(stem, base)?;
                return self.by_id.get(uid).map(String::as_str);
            }
        }
        for path in [
            clean.to_owned(),
            format!("{stem}.md"),
            format!("{stem}.markdown"),
        ] {
            for dir in [base, ""] {
                if let Some(key) = within(dir, &path) {
                    if let Some(hit) = self.full.get(&key) {
                        return hit.as_deref();
                    }
                }
            }
            if !path.contains('/') {
                if let Some(hit) = self.leaf.get(&path.to_lowercase()) {
                    return hit.as_deref();
                }
            }
        }
        None
    }
    pub fn rewrite(&self, origin: &str, s: &str, to_eden: bool) -> (String, usize) {
        let mut out = String::with_capacity(s.len());
        let mut missing = 0;
        let mut last = 0;
        visit_links(s, |link| {
            let Some(dest) = self.resolve_path(origin, &link.path) else {
                missing += 1;
                return true;
            };
            out.push_str(&s[last..link.start]);
            last = link.end;
            if link.wiki {
                let stem = dest.strip_suffix(".md").unwrap_or(dest);
                // A title that already ends in a file extension needs the
                // explicit .md suffix to stay distinguishable on reimport.
                out.push_str(if markdown_stem(stem).is_some() || other_file(stem) {
                    dest
                } else {
                    stem
                });
            } else {
                if to_eden && dest.starts_with("Allegati/") {
                    out.push_str("../");
                }
                out.push_str(
                    &dest
                        .replace('%', "%25")
                        .replace(' ', "%20")
                        .replace('(', "%28")
                        .replace(')', "%29")
                        .replace('#', "%23"),
                );
            }
            true
        });
        out.push_str(&s[last..]);
        (out, missing)
    }
}
