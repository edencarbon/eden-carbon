use super::{BAD_RESPONSE, RATE_LIMIT, Request, Source};
use anyhow::{Context, Result, bail, ensure};
use regex::Regex;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;
use std::sync::LazyLock;

#[derive(Debug, Serialize)]
pub(super) struct Entry {
    pub(super) title: String,
    pub(super) url: String,
    pub(super) excerpt: String,
    pub(super) author: String,
    pub(super) venue: String,
    pub(super) published: String,
    pub(super) identifier: String,
}
pub(super) struct Batch {
    pub(super) entries: Vec<Entry>,
    pub(super) discarded: usize,
}

// Rendered as plain React text. None of the returned markup, URLs, image tags
// or markdown from a provider can become a clickable link or an embed.
fn clean(raw: Option<&str>, limit: usize) -> String {
    static TAG: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?is)</?[a-z][^<>]{0,1024}>").unwrap());
    static ENTITY: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"&(amp|quot|apos|lt|gt|nbsp|#[0-9]{1,7}|#x[0-9a-fA-F]{1,6});").unwrap()
    });
    let Some(raw) = raw else { return String::new() };
    let short: String = raw.chars().take(limit * 10 + 256).collect();
    let no_html = TAG.replace_all(&short, "");
    let decoded = ENTITY.replace_all(&no_html, |caps: &regex::Captures<'_>| {
        match &caps[1] {
            "amp" => '&',
            "quot" => '"',
            "apos" => '\'',
            "lt" => '<',
            "gt" => '>',
            "nbsp" => ' ',
            text => {
                let n = if let Some(hex) = text.strip_prefix("#x") {
                    u32::from_str_radix(hex, 16).ok()
                } else {
                    text[1..].parse().ok()
                };
                n.and_then(char::from_u32).unwrap_or(' ')
            }
        }
        .to_string()
    });
    let mut out = String::new();
    let mut whitespace = false;
    let mut count = 0;
    for c in decoded.chars() {
        if c.is_control()
            || c.is_whitespace()
            || matches!(c,'\u{200b}'..='\u{200f}'|'\u{202a}'..='\u{202e}'|'\u{2060}'..='\u{206f}'|'\u{feff}')
        {
            whitespace = !out.is_empty();
            continue;
        }
        if count >= limit {
            out.push('…');
            break;
        }
        if whitespace {
            out.push(' ');
            whitespace = false
        }
        if c == '<' || c == '>' {
            out.push(if c == '<' { '‹' } else { '›' })
        } else {
            out.push(c)
        }
        count += 1;
    }
    out
}
fn wikipedia(r: &Request, row: &Value) -> Option<Entry> {
    let title = clean(row["title"].as_str(), 220);
    let id = row["pageid"].as_u64()?;
    if title.is_empty() || id == 0 || row["ns"] != 0 {
        return None;
    }
    let published = row["timestamp"]
        .as_str()
        .and_then(|stamp| chrono::DateTime::parse_from_rfc3339(stamp).ok())
        .map(|stamp| stamp.date_naive().to_string())
        .unwrap_or_default();
    Some(Entry {
        title,
        url: format!("https://{}/?curid={id}", r.host(Source::Wikipedia)),
        excerpt: clean(row["snippet"].as_str(), 235),
        author: String::new(),
        venue: String::new(),
        published,
        identifier: id.to_string(),
    })
}
fn crossref_date(data: &Value) -> Option<String> {
    let parts = data["date-parts"][0].as_array()?;
    let year = u32::try_from(parts.first()?.as_u64()?).ok()?;
    if !(1000..=9999).contains(&year) {
        return None;
    }
    let Some(month) = parts.get(1) else {
        return Some(year.to_string());
    };
    let month = u32::try_from(month.as_u64()?).ok()?;
    if !(1..=12).contains(&month) {
        return None;
    }
    let Some(day) = parts.get(2) else {
        return Some(format!("{year}-{month:02}"));
    };
    chrono::NaiveDate::from_ymd_opt(year as i32, month, u32::try_from(day.as_u64()?).ok()?)
        .map(|d| d.to_string())
}
fn crossref(row: &Value) -> Option<Entry> {
    static DOI: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^10\.[0-9]{4,9}/[A-Za-z0-9._;()+:/-]{1,200}$").unwrap());
    let doi = row["DOI"].as_str()?;
    if !DOI.is_match(doi) || doi.split('/').any(|part| matches!(part, "" | "." | "..")) {
        return None;
    }
    let title = clean(row["title"][0].as_str(), 220);
    if title.is_empty() {
        return None;
    }
    let mut authors = Vec::new();
    if let Some(list) = row["author"].as_array() {
        for person in list.iter().take(4) {
            let mut name = clean(person["name"].as_str(), 72);
            if name.is_empty() {
                name = format!(
                    "{} {}",
                    clean(person["given"].as_str(), 36),
                    clean(person["family"].as_str(), 54)
                )
                .trim()
                .to_owned();
            }
            if !name.is_empty() {
                authors.push(name)
            }
        }
        if list.len() > 4 && !authors.is_empty() {
            authors.push("et al.".to_owned())
        }
    }
    let mut venue = clean(row["container-title"][0].as_str(), 135);
    if venue.is_empty() {
        venue = clean(row["publisher"].as_str(), 135)
    }
    let safe_doi = doi.replace('(', "%28").replace(')', "%29");
    Some(Entry {
        title,
        url: format!("https://doi.org/{safe_doi}"),
        // Deliberately use the publication's subtitle. The connector does not
        // request, copy or suggest it has read an abstract or full article.
        excerpt: clean(row["subtitle"][0].as_str(), 180),
        author: authors.join(", "),
        venue,
        published: crossref_date(&row["published"]).unwrap_or_default(),
        identifier: doi.to_owned(),
    })
}
pub(super) fn read(r: &Request, provider: Source, data: &Value) -> Result<Batch> {
    let items = match provider {
        Source::Wikipedia => {
            if matches!(
                data["error"]["code"].as_str(),
                Some("ratelimited" | "maxlag")
            ) {
                bail!(RATE_LIMIT)
            }
            ensure!(data["error"].is_null(), BAD_RESPONSE);
            &data["query"]["search"]
        }
        Source::Crossref => {
            ensure!(data["status"] == "ok", BAD_RESPONSE);
            &data["message"]["items"]
        }
    }
    .as_array()
    .context(BAD_RESPONSE)?;
    let mut seen = HashSet::new();
    let mut entries = Vec::new();
    for row in items.iter().take(r.limit as usize) {
        let item = match provider {
            Source::Wikipedia => wikipedia(r, row),
            Source::Crossref => crossref(row),
        };
        if let Some(item) = item
            && seen.insert(item.identifier.to_ascii_lowercase())
        {
            entries.push(item)
        }
    }
    Ok(Batch {
        discarded: items.len() - entries.len(),
        entries,
    })
}
