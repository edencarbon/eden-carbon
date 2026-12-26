//! Offline counts from the active project's saved Chat and Arena receipts.
//! No prompt, response body, room identifier or credential leaves SQLite.
use crate::{
    Service,
    util::{DbQuery, id, now, setting, string},
};
use anyhow::{Context, Result, bail, ensure};
use rusqlite::{Connection, params, types::ValueRef};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;

#[cfg(test)]
mod tests;

const PERIOD: &str = "Scegli un intervallo valido per il consumo API.";
const STALE: &str = "Il progetto è cambiato. Riapri il riepilogo API.";
const FAILED: &str = "Riepilogo API non disponibile. Riprova.";
const DAY: i64 = 86_400_000;
const META: usize = 16 * 1024;
const PART: u64 = 10_000_000; // connectors/usage.rs
const TOTAL: u64 = 4 * PART;

#[derive(Clone, Copy)]
struct Limits {
    rows: usize,
    bytes: usize,
    models: usize,
}

// Stream rows rather than grouping arbitrary JSON in SQLite. At most 250
// named groups and one catch-all per provider. Even 50,000 * 40,000,000
// fits exactly in the JavaScript integer range.
const LIMITS: Limits = Limits {
    rows: 50_000,
    bytes: 24 * 1024 * 1024,
    models: 250,
};

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Metrics {
    cloud: bool,
    external: Option<bool>,
    engine: Option<String>,
    backend: Option<String>,
    model: Option<String>,
    prompt: Option<u64>,
    output: Option<u64>,
    cache_read: Option<u64>,
    cache_write: Option<u64>,
    cached_prompt: Option<u64>,
    reasoning: Option<u64>,
    total: Option<u64>,
    budget_tokens: Option<u64>,
    estimated: Option<bool>,
    partial_usage: bool,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Counts {
    requests: u64,
    reported_requests: u64,
    estimated_requests: u64,
    uncounted: u64,
    interrupted: u64,
    input: u64,
    output: u64,
    cache_read: u64,
    cache_write: u64,
    cached_prompt: u64,
    reasoning: u64,
    // Observations per field. A zero value and a missing count differ.
    input_known: u64,
    output_known: u64,
    cache_read_known: u64,
    cache_write_known: u64,
    cached_prompt_known: u64,
    reasoning_known: u64,
    reported_tokens: u64,
    estimated_tokens: u64,
    budget_tokens: u64,
}

impl Counts {
    fn add(&mut self, row: &Self) {
        self.requests += row.requests;
        self.reported_requests += row.reported_requests;
        self.estimated_requests += row.estimated_requests;
        self.uncounted += row.uncounted;
        self.interrupted += row.interrupted;
        self.input += row.input;
        self.output += row.output;
        self.cache_read += row.cache_read;
        self.cache_write += row.cache_write;
        self.cached_prompt += row.cached_prompt;
        self.reasoning += row.reasoning;
        self.input_known += row.input_known;
        self.output_known += row.output_known;
        self.cache_read_known += row.cache_read_known;
        self.cache_write_known += row.cache_write_known;
        self.cached_prompt_known += row.cached_prompt_known;
        self.reasoning_known += row.reasoning_known;
        self.reported_tokens += row.reported_tokens;
        self.estimated_tokens += row.estimated_tokens;
        self.budget_tokens += row.budget_tokens;
    }
}

impl Metrics {
    fn counts(&self, stopped: bool, partial: &mut bool) -> Counts {
        let mut row = Counts {
            requests: 1,
            interrupted: u64::from(stopped || self.partial_usage),
            ..Counts::default()
        };
        let fields = [
            self.prompt,
            self.output,
            self.cache_read,
            self.cache_write,
            self.cached_prompt,
            self.reasoning,
        ];
        if fields.into_iter().flatten().any(|n| n > PART)
            || self.total.is_some_and(|n| n > TOTAL)
            || self.budget_tokens.is_some_and(|n| n > TOTAL)
        {
            *partial = true;
            row.uncounted = 1;
            return row;
        }
        row.input = self.prompt.unwrap_or(0);
        row.output = self.output.unwrap_or(0);
        row.input_known = u64::from(self.prompt.is_some());
        row.output_known = u64::from(self.output.is_some());
        if self.backend.as_deref() == Some("Anthropic") {
            // Anthropic reports cache counters in addition to the prompt.
            row.cache_read = self.cache_read.unwrap_or(0);
            row.cache_write = self.cache_write.unwrap_or(0);
            row.cache_read_known = u64::from(self.cache_read.is_some());
            row.cache_write_known = u64::from(self.cache_write.is_some());
        } else if self.cache_read.is_some() || self.cache_write.is_some() {
            *partial = true;
        }
        // Cached prompt and reasoning are subsets, never additional debits.
        if let Some(cached) = self.cached_prompt {
            if self.prompt.is_some_and(|input| cached <= input) {
                row.cached_prompt = cached;
                row.cached_prompt_known = 1;
            } else {
                *partial = true;
            }
        }
        if let Some(reasoning) = self.reasoning {
            if self.output.is_some_and(|output| reasoning <= output) {
                row.reasoning = reasoning;
                row.reasoning_known = 1;
            } else {
                *partial = true;
            }
        }
        let observed = row.input + row.output + row.cache_read + row.cache_write;
        // Match chat_usage. Older estimates occupied total. Missing totals
        // are never synthesized from partial observations or a price table.
        let Some(debit) = self.budget_tokens.or(self.total) else {
            row.uncounted = 1;
            return row;
        };
        if debit < observed || self.total.is_some_and(|n| n != debit) {
            *partial = true;
            row.uncounted = 1;
            return row;
        }
        row.budget_tokens = debit;
        if self.estimated == Some(false) && self.total.is_some() {
            row.reported_requests = 1;
            row.reported_tokens = debit;
        } else {
            // With a debit but no explicit attribution, conservatively mark
            // it as an estimate and flag that the record is incomplete.
            *partial |= self.estimated != Some(true);
            row.estimated_requests = 1;
            row.estimated_tokens = debit;
        }
        row
    }
}

fn provider(name: Option<&str>) -> Option<&'static str> {
    [
        "Anthropic",
        "OpenAI",
        "Azure OpenAI",
        "Gemini",
        "OpenRouter",
    ]
    .into_iter()
    .find(|p| Some(*p) == name)
}

// Older databases and restores may contain arbitrary metadata. Return only
// bounded adapter-shaped model identifiers, never URLs, error strings or tags.
fn displayable(engine: &str, name: &str) -> bool {
    if name.is_empty()
        || name.len() > 180
        || !name.as_bytes()[0].is_ascii_alphanumeric()
        || name.contains("..")
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.:/".contains(&b))
    {
        return false;
    }
    let lower = name.to_ascii_lowercase();
    if lower.split(['/', ':']).any(|s| {
        [
            "sk-",
            "sk_",
            "aiza",
            "ghp_",
            "github_pat_",
            "bearer",
            "akia",
        ]
        .iter()
        .any(|prefix| s.starts_with(prefix))
    }) {
        return false;
    }
    let part = |value: &str| {
        value
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphanumeric)
            && value
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
    };
    match engine {
        "Anthropic" => name.starts_with("claude-") && !name.contains('/'),
        "OpenAI" => {
            !name.contains('/')
                && ["gpt-", "chatgpt-", "ft:gpt-", "o1", "o3", "o4"]
                    .iter()
                    .any(|prefix| name.starts_with(prefix))
        }
        "Azure OpenAI" => name.len() <= 64 && part(name),
        "Gemini" => (name.starts_with("gemini-") || name.starts_with("gemma-")) && part(name),
        "OpenRouter" => name
            .strip_suffix(":free")
            .unwrap_or(name)
            .split_once('/')
            .is_some_and(|(vendor, model)| {
                !vendor.eq_ignore_ascii_case("openrouter") && part(vendor) && part(model)
            }),
        _ => false,
    }
}

#[derive(Serialize)]
struct Group {
    provider: &'static str,
    model: Option<String>,
    #[serde(flatten)]
    counts: Counts,
}

// Chat has two copies of a receipt (assistant and job). Select only the
// assistant. Arena has no chat and stores the receipt with the result. A job
// specification alone cannot show whether a provider accepted anything.
// Keep JSON functions inside lazy CASE branches. An invalid, oversized or
// absent room must never expose names from a blind comparison.
const RECEIPTS: &str = "
    SELECT m.status <> 'done',
           CASE WHEN typeof(m.meta)='text' AND octet_length(m.meta)<=?4 THEN m.meta END,
           1, 0
    FROM chats c INDEXED BY chat_project
    CROSS JOIN messages m INDEXED BY message_order
    WHERE ?6 IN ('chat','all') AND c.project=?1 AND m.chat=c.id AND m.role='assistant'
      AND m.status IN ('done','cancelled','error','interrupted')
      AND m.created BETWEEN ?2 AND ?3
    UNION ALL
    SELECT j.status <> 'done',
           CASE WHEN typeof(j.result)='text' AND octet_length(j.result)<=?7 THEN
             CASE WHEN json_valid(j.result) THEN
               CASE coalesce(json_type(j.result,'$.metrics'),'null')
                 WHEN 'null' THEN '{}'
                 WHEN 'object' THEN
                   CASE WHEN octet_length(json_extract(j.result,'$.metrics'))<=?4
                        THEN json_extract(j.result,'$.metrics') END
               END
             END
           END,
           CASE WHEN typeof(o.data)='text' AND octet_length(o.data)<=?4 THEN
             CASE WHEN json_valid(o.data) THEN
               json_type(o.data,'$.revealed') IS 'true'
               AND json_type(o.data,'$.jobs') IS 'array'
               AND EXISTS(SELECT 1 FROM json_each(o.data,'$.jobs') member
                          WHERE member.type='text' AND member.value=j.id)
             ELSE 0 END
           ELSE 0 END,
           (CASE WHEN typeof(j.result)='text' AND octet_length(j.result)<=?7
                 THEN octet_length(j.result) ELSE 0 END)
           + (CASE WHEN typeof(o.data)='text' AND octet_length(o.data)<=?4
                   THEN octet_length(o.data) ELSE 0 END)
    FROM jobs j
    LEFT JOIN objects o ON o.id=j.parent AND o.project=j.project AND o.kind='arena'
    WHERE ?6 IN ('arena','all') AND j.project=?1 AND j.kind='arena' AND j.chat IS NULL
      AND j.status IN ('done','cancelled','error','interrupted')
      AND j.created BETWEEN ?2 AND ?3
    LIMIT ?5";

fn scan(
    db: &Connection,
    project: &str,
    scope: &str,
    from: Option<i64>,
    as_of: i64,
    limits: Limits,
) -> Result<(Counts, Vec<Group>, bool)> {
    // One shared row/byte budget across both sources. Bound each Arena
    // envelope before parsing. Count that work even for a missing receipt.
    let mut statement = db.prepare(RECEIPTS)?;
    let mut rows = statement.query(params![
        project,
        from.unwrap_or(0),
        as_of,
        i64::try_from(META)?,
        i64::try_from(limits.rows)?.checked_add(1).context(FAILED)?,
        scope,
        i64::try_from(super::CAP + META)?,
    ])?;
    let mut groups = BTreeMap::<(&'static str, Option<String>), Counts>::new();
    let mut partial = false;
    let mut remaining = limits.bytes;
    let mut named = 0;
    let mut seen = 0;
    while let Some(row) = rows.next()? {
        if seen == limits.rows {
            partial = true;
            break;
        }
        seen += 1;
        let envelope = usize::try_from(row.get::<_, i64>(3)?)?;
        let data = row.get_ref(1)?;
        let bytes = match data {
            ValueRef::Text(raw) => envelope.max(raw.len()),
            _ => envelope,
        };
        if bytes > remaining {
            partial = true;
            break;
        }
        remaining -= bytes;
        let ValueRef::Text(raw) = data else {
            partial = true;
            continue;
        };
        let Ok(meta) = serde_json::from_slice::<Metrics>(raw) else {
            partial = true;
            continue;
        };
        if !meta.cloud {
            continue;
        }
        // Arena hides the provider as well as the model and measurements
        // until reveal. Do not expose even a separate provider aggregate.
        if !row.get::<_, bool>(2)? {
            partial = true;
            continue;
        }
        let Some(engine) = provider(meta.backend.as_deref()) else {
            partial = true;
            continue;
        };
        if meta.external == Some(false) || meta.engine.as_deref().is_some_and(|s| s != "API") {
            partial = true;
            continue;
        }
        let counts = meta.counts(row.get(0)?, &mut partial);
        let mut key = (engine, meta.model.filter(|m| displayable(engine, m)));
        if key.1.is_none() {
            partial = true;
        } else if !groups.contains_key(&key) {
            if named < limits.models {
                named += 1;
            } else {
                partial = true;
                key.1 = None;
            }
        }
        groups.entry(key).or_default().add(&counts);
    }
    let mut total = Counts::default();
    let rows = groups
        .into_iter()
        .map(|((provider, model), counts)| {
            total.add(&counts);
            Group {
                provider,
                model,
                counts,
            }
        })
        .collect();
    Ok((total, rows, partial))
}

fn report(db: &Connection, a: &Value, as_of: i64, limits: Limits) -> Result<Value> {
    let project = id(a, "project").map_err(|_| anyhow::anyhow!(STALE))?;
    let period = string(a, "period");
    // Omitted by older clients. "chat" includes all project conversations.
    let scope = match a.get("scope") {
        None => "chat",
        Some(Value::String(value)) if matches!(value.as_str(), "chat" | "arena" | "all") => {
            value.as_str()
        }
        _ => bail!(PERIOD),
    };
    ensure!(
        a.as_object().is_some_and(|o| o
            .keys()
            .all(|k| matches!(k.as_str(), "chat" | "project" | "period" | "scope"))),
        PERIOD
    );
    let midnight = as_of.div_euclid(DAY) * DAY;
    let from = match period {
        "today" => Some(midnight),
        "7d" => Some(midnight - 6 * DAY),
        "30d" => Some(midnight - 29 * DAY),
        "all" => None,
        _ => bail!(PERIOD),
    };
    ensure!(
        setting(db, "project") == project
            && db
                .has_row(
                    "SELECT 1 FROM projects p JOIN spaces s ON s.id=p.space
         WHERE p.id=? AND p.archived=0 AND NOT EXISTS
               (SELECT 1 FROM space_bin b WHERE b.space=s.id)",
                    [project]
                )
                .context(FAILED)?,
        STALE
    );
    let (totals, rows, partial) = scan(db, project, scope, from, as_of, limits).context(FAILED)?;
    Ok(
        json!({"project":project,"scope":scope,"period":period,"from":from,"asOf":as_of,
        "partial":partial,"totals":totals,"rows":rows}),
    )
}

pub(super) fn read(s: &Service, a: &Value) -> Result<Value> {
    let db = s.conn().context(FAILED)?;
    report(&db, a, now(), LIMITS)
}
