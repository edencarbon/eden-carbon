//! Public release notices. No installer is downloaded or run.
use super::{Service, util::*};
use anyhow::{Context, Result, bail, ensure};
use chrono::{DateTime, SecondsFormat};
use rusqlite::Connection;
use semver::Version;
use serde_json::{Value, json};
use std::{io::Read, sync::atomic::Ordering::SeqCst, time::Duration};
const API: &str = "https://api.github.com/repos/edencarbon/eden-carbon/releases?per_page=30";
const RELEASES: &str = "https://github.com/edencarbon/eden-carbon/releases";
const CURRENT: &str = env!("CARGO_PKG_VERSION");
const INTERVAL: i64 = 24 * 60 * 60 * 1000;
const CACHE_FORMAT: u64 = 2;
fn parse_version(tag: &str) -> Option<Version> {
    if tag.len() > 47 {
        return None;
    }
    let v = Version::parse(tag.strip_prefix('v').unwrap_or(tag)).ok()?;
    if v.pre.is_empty() && v.build.is_empty() {
        Some(v)
    } else {
        None
    }
}
fn publication(date: &str) -> Option<String> {
    let instant = DateTime::parse_from_rfc3339(date).ok()?;
    // Keep an unambiguous ISO instant for the local calendar. Never slice
    // off a time-zone offset or roll an invalid calendar date forward.
    if !(0..253_402_300_800_000).contains(&instant.timestamp_millis()) {
        return None;
    }
    Some(
        instant
            .to_utc()
            .to_rfc3339_opts(SecondsFormat::Millis, true),
    )
}

fn valid_size(size: u64) -> bool {
    (1..=9_007_199_254_740_991).contains(&size)
}

fn valid_digest(hex: &str) -> bool {
    hex.len() == 64 && hex.bytes().all(|c| c.is_ascii_hexdigit())
}

fn installer_name(version: &Version) -> String {
    format!("EDEN-Carbon-Setup-{version}-x64.exe")
}

// For either channel, advertise a download only with the matching Windows
// installer and checksum pair. Never trust a link from remote JSON.
fn installer_asset(row: &Value, version: &Version) -> Option<Value> {
    let assets = row["assets"].as_array()?;
    let uploaded = |name: &str| {
        let mut matches = assets.iter().filter(|a| a["name"] == name);
        let file = matches.next()?;
        if matches.next().is_some() || file["state"] != "uploaded" {
            return None;
        }
        let size = file["size"].as_u64().filter(|size| valid_size(*size))?;
        let hex = string(file, "digest").strip_prefix("sha256:")?;
        if !valid_digest(hex) {
            return None;
        }
        Some((size, hex.to_ascii_lowercase()))
    };
    uploaded("SHA256SUMS.txt")?;
    let name = installer_name(version);
    let (size, sha256) = uploaded(&name)?;
    // The local comparison reads only the user-selected file. Store no asset
    // URLs, downloaded content, executable paths, or verification history.
    Some(json!({"name":name, "size":size, "sha256":sha256}))
}
fn release(
    version: &Version,
    tag: &str,
    date: String,
    preview: bool,
    notes: &str,
    installer: Option<Value>,
) -> Value {
    let notes: String = notes
        .chars()
        .filter(|c| {
            (!c.is_control() || *c == '\n')
                && !matches!(*c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
        .take(2400)
        .collect();
    let kind = if preview { "preview" } else { "stable" };
    let fingerprint = installer
        .as_ref()
        .map(|i| format!("{}:{}", i["size"], string(i, "sha256")))
        .unwrap_or_else(|| "notes".into());
    // A previous dismissal or an already-visible button cannot silently
    // refer to another binary or a promotion under the very same tag.
    let receipt = format!("{tag}|{kind}|{date}|{fingerprint}");
    json!({"version":version.to_string(),"tag":tag,"notes":notes,"date":date,
           "preview":preview,"installer":installer,"receipt":receipt})
}

type Ranked = (Version, Value);
fn newer(a: &Ranked, b: &Ranked) -> bool {
    a.0.cmp(&b.0)
        .then_with(|| (a.1["preview"] == false).cmp(&(b.1["preview"] == false)))
        .then_with(|| string(&a.1, "date").cmp(string(&b.1, "date")))
        .then_with(|| string(&a.1, "tag").cmp(string(&b.1, "tag")))
        .is_gt()
}

// Preserve a newer notes-only publication without allowing it to hide
// the newest usable installer. Equal versions prefer the stable channel.
fn latest(data: &Value) -> Result<Value> {
    let list = data
        .as_array()
        .context("Risposta aggiornamenti non valida")?;
    let (mut setup, mut guide): (Option<Ranked>, Option<Ranked>) = (None, None);
    for row in list.iter().filter(|row| row["draft"] == false) {
        let tag = string(row, "tag_name");
        let (Some(version), Some(date), Some(preview)) = (
            parse_version(tag),
            publication(string(row, "published_at")),
            row["prerelease"].as_bool(),
        ) else {
            continue;
        };
        let installer = installer_asset(row, &version);
        let slot = if installer.is_some() {
            &mut setup
        } else {
            &mut guide
        };
        let entry = release(&version, tag, date, preview, string(row, "body"), installer);
        let candidate = (version, entry);
        if slot.as_ref().is_none_or(|old| newer(&candidate, old)) {
            *slot = Some(candidate);
        }
    }
    if setup.is_none() && guide.is_none() && list.iter().any(|r| r["draft"] != true) {
        bail!("Formato versione non riconosciuto")
    }
    let guide = guide.filter(|g| setup.as_ref().is_none_or(|s| newer(g, s)));
    Ok(json!({"format":CACHE_FORMAT,"release":setup.map(|r| r.1),"guide":guide.map(|r| r.1)}))
}
// Cache contents describe the last successful response only. A failed
// request must still consume the daily startup check, including after restart.
fn reserve_check(db: &Connection, automatic: bool, at: i64) -> Result<bool> {
    let checked = setting(db, "updateCache")["checked"]
        .as_i64()
        .unwrap_or_default();
    let last = setting(db, "updateAttempt");
    let tried = last
        .as_i64()
        .or_else(|| last["at"].as_i64())
        .unwrap_or_default();
    if automatic {
        ensure!(setting(db, "updateAuto") == true, "Conferma la preferenza");
        if [tried, checked]
            .into_iter()
            .any(|t| t > 0 && (0..INTERVAL).contains(&at.saturating_sub(t)))
        {
            return Ok(false);
        }
    }
    // Reserve before building the network client, so even connection errors
    // are rate limited. A fresh manual check is still available on request.
    // An unsuccessful or interrupted check stays visible even if the
    // machine clock moves backwards or two attempts share a timestamp.
    set(db, "updateAttempt", &json!({"at":at}))?;
    Ok(true)
}
fn publish_cache(db: &Connection, record: &Value) -> Result<()> {
    let checked = checked_at(record).context("Formato versione non riconosciuto")?;
    let tx = db.unchecked_transaction()?;
    set(&tx, "updateCache", record)?;
    set(&tx, "updateAttempt", &json!(checked))?;
    tx.commit()?;
    Ok(())
}
fn checked_at(cache: &Value) -> Option<i64> {
    cache["checked"]
        .as_i64()
        .filter(|n| (1..253_402_300_800_000).contains(n))
}

// Only project the same bounded fields as a fresh response. A well-formed
// older installer remains comparable offline, but old notes without a
// receipt are never promoted to an available download.
fn read_entry(row: &Value, with_setup: bool, legacy: bool) -> Option<Value> {
    if row.is_null() {
        return Some(Value::Null);
    }
    let tag = string(row, "tag");
    let version = parse_version(tag)?;
    if row["version"] != version.to_string() {
        return None;
    }
    let date = publication(string(row, "date"))?;
    let preview = row["preview"].as_bool()?;
    let installer = if with_setup {
        let item = &row["installer"];
        let name = installer_name(&version);
        let size = item["size"].as_u64()?;
        let sha256 = string(item, "sha256");
        if item["name"] != name || !valid_size(size) || !valid_digest(sha256) {
            return None;
        }
        Some(json!({"name":name,"size":size,"sha256":sha256.to_ascii_lowercase()}))
    } else {
        if !row.get("installer")?.is_null() {
            return None;
        }
        None
    };
    let entry = release(
        &version,
        tag,
        date,
        preview,
        string(row, "notes"),
        installer,
    );
    if (!legacy || row.get("receipt").is_some()) && row["receipt"] != entry["receipt"] {
        return None;
    }
    Some(entry)
}

fn read_cache(cache: &Value) -> Option<(Value, Value)> {
    checked_at(cache)?;
    let legacy = cache.get("format").is_none();
    if !legacy && cache["format"] != CACHE_FORMAT {
        return None;
    }
    let setup = read_entry(cache.get("release")?, true, legacy)?;
    let guide = if legacy {
        if setup.is_null() || cache.get("guide").is_some() {
            return None;
        }
        Value::Null
    } else {
        read_entry(cache.get("guide")?, false, false)?
    };
    Some((setup, guide))
}

// A 304 must never extend the life of an incomplete or legacy receipt.
fn cached_etag(cache: &Value) -> Option<&str> {
    let tag = string(cache, "etag");
    if cache["format"] != CACHE_FORMAT
        || tag.is_empty()
        || tag.len() > 256
        || !tag.bytes().all(|b| b.is_ascii_graphic())
        || read_cache(cache).is_none()
    {
        return None;
    }
    Some(tag)
}

pub fn snapshot(db: &Connection) -> Value {
    let rec = setting(db, "updateCache");
    let checked = checked_at(&rec);
    let cached = read_cache(&rec);
    let needs_check = !rec.is_null() && cached.is_none();
    let (last, guide) = cached.unwrap_or_default();
    let remote = parse_version(string(&last, "version"));
    let available = remote.is_some_and(|v| v > Version::parse(CURRENT).expect("build version"));
    let dismissed = available && setting(db, "updateDismiss") == last["receipt"];
    let attempted = setting(db, "updateAttempt");
    let stale = attempted.is_object()
        || attempted.as_i64().unwrap_or_default() > checked.unwrap_or_default();
    json!({"auto":setting(db,"updateAuto")==true,"checked":checked,"stale":stale,"latest":last,
        "guide":guide,"needsCheck":needs_check,
        "available":available,"dismissed":dismissed,"version":CURRENT})
}
fn matches_receipt(entry: &Value, request: &Value) -> bool {
    entry["receipt"].is_string()
        && entry["receipt"] == request["receipt"]
        && entry["version"] == request["version"]
}
fn release_page(tag: &str) -> Result<String> {
    ensure!(parse_version(tag).is_some(), "Versione non valida");
    Ok(format!("{RELEASES}/tag/{tag}"))
}
impl Service {
    pub fn update_action(&self, method: &str, a: &Value) -> Result<Value> {
        if method == "update.auto" {
            ensure!(
                a["enabled"].is_boolean() && a["consent"] == true,
                "Conferma la preferenza"
            );
            set(&*self.conn()?, "updateAuto", &a["enabled"])?;
            return Ok(Value::Null);
        }
        if method == "update.dismiss" {
            let db = self.conn()?;
            let state = snapshot(&db);
            ensure!(
                state["available"] == true
                    && state["stale"] == false
                    && matches_receipt(&state["latest"], a),
                "Avviso già aggiornato"
            );
            set(&db, "updateDismiss", &state["latest"]["receipt"])?;
            return Ok(Value::Null);
        }
        let state = snapshot(&*self.conn()?);
        let automatic = method == "update.check" && a["startup"] == true;
        ensure!(
            !self.emergency.load(SeqCst) && !self.offline.load(SeqCst),
            "Solo locale o arresto globale attivo"
        );
        ensure!(
            if automatic {
                state["auto"] == true
            } else {
                a["consent"] == true
            },
            "Conferma il controllo aggiornamenti"
        );
        if method == "update.open" {
            let guide = a["guide"] == true;
            let entry = if guide {
                &state["guide"]
            } else {
                &state["latest"]
            };
            let tag = string(entry, "tag");
            ensure!(
                state["stale"] == false
                    && (guide || state["available"] == true || entry["version"] == CURRENT)
                    && matches_receipt(entry, a)
                    && parse_version(tag) == parse_version(string(entry, "version")),
                "Nessun aggiornamento disponibile"
            );
            let url = release_page(tag)?;
            let wide = url.encode_utf16().chain([0]).collect::<Vec<_>>();
            // SAFETY: this is a fixed GitHub origin followed by a strict stable version tag.
            let outcome = unsafe {
                windows_sys::Win32::UI::Shell::ShellExecuteW(
                    std::ptr::null_mut(),
                    std::ptr::null(),
                    wide.as_ptr(),
                    std::ptr::null(),
                    std::ptr::null(),
                    1,
                )
            };
            ensure!((outcome as isize) > 32, "Apertura browser non riuscita");
            return Ok(Value::Null);
        }
        let _guard = self
            .checking_updates
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Verifica in corso"))?;
        let cache = {
            let db = self.conn()?;
            ensure!(
                !self.closing.load(SeqCst)
                    && !self.emergency.load(SeqCst)
                    && !self.offline.load(SeqCst),
                "Controllo interrotto"
            );
            if !reserve_check(&db, automatic, now())? {
                return Ok(snapshot(&db));
            }
            setting(&db, "updateCache")
        };
        let client = reqwest::blocking::Client::builder()
            .https_only(true)
            .user_agent("EDEN-Carbon-Update-Check")
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(12))
            .build()?;
        let mut request = client
            .get(API)
            .header("Accept", "application/vnd.github+json");
        let can_reuse = cached_etag(&cache);
        if let Some(old) = can_reuse {
            request = request.header(reqwest::header::IF_NONE_MATCH, old)
        }
        ensure!(
            !self.closing.load(SeqCst)
                && !self.emergency.load(SeqCst)
                && !self.offline.load(SeqCst)
                && (!automatic || setting(&*self.conn()?, "updateAuto") == true),
            "Controllo interrotto"
        );
        let response = request
            .send()
            .context("GitHub non raggiungibile. Riprova più tardi")?;
        let etag = response
            .headers()
            .get(reqwest::header::ETAG)
            .and_then(|v| v.to_str().ok())
            .filter(|v| v.len() <= 256)
            .unwrap_or_default()
            .to_owned();
        let mut rec = match response.status().as_u16() {
            304 if can_reuse.is_some() => cache,
            200 => {
                let mut buf = Vec::new();
                response.take(1_048_577).read_to_end(&mut buf)?;
                ensure!(
                    buf.len() <= 1_048_576,
                    "Risposta aggiornamenti troppo grande"
                );
                let mut records = latest(
                    &serde_json::from_slice(&buf).context("Risposta aggiornamenti non valida")?,
                )?;
                records["etag"] = json!(etag);
                records
            }
            403 | 429 => bail!("Limite GitHub raggiunto. Riprova più tardi"),
            _ => bail!("Canale aggiornamenti non disponibile"),
        };
        ensure!(
            !self.closing.load(SeqCst)
                && !self.offline.load(SeqCst)
                && !self.emergency.load(SeqCst),
            "Controllo interrotto"
        );
        rec["checked"] = json!(now());
        let c = self.conn()?;
        publish_cache(&c, &rec)?;
        Ok(snapshot(&c))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn tagged(tag: &str, preview: bool) -> Value {
        let version = parse_version(tag).unwrap();
        let asset = |name: &str| {
            json!({"name":name,"size":128,"state":"uploaded",
            "digest":format!("sha256:{}","b".repeat(64))})
        };
        json!({"tag_name":tag,"draft":false,"prerelease":preview,
            "published_at":"2026-02-01T10:00:00Z",
            "assets":[asset(&installer_name(&version)),asset("SHA256SUMS.txt")]})
    }

    fn cached(rows: Value) -> Value {
        let mut result = latest(&rows).unwrap();
        result["checked"] = json!(42);
        result["etag"] = json!("fixture");
        result
    }

    #[test]
    fn public_preview_requires_a_finished_installer_and_checksum_for_the_tag() -> Result<()> {
        for preview in [false, true] {
            let row = tagged("v1.2.3", preview);
            let records = latest(&json!([row]))?;
            let notice = &records["release"];
            assert_eq!(notice["version"], "1.2.3");
            assert_eq!(notice["preview"], preview);
            assert_eq!(
                notice["installer"],
                json!({
                    "name":"EDEN-Carbon-Setup-1.2.3-x64.exe","size":128,"sha256":"b".repeat(64)
                })
            );
            assert!(records["guide"].is_null());
            for index in [0, 1] {
                let mut duplicate = row.clone();
                duplicate["assets"]
                    .as_array_mut()
                    .unwrap()
                    .push(row["assets"][index].clone());
                assert!(latest(&json!([duplicate]))?["release"].is_null());
                for (field, bad) in [
                    ("state", json!("starter")),
                    ("size", json!(0)),
                    ("size", json!(9_007_199_254_740_992_u64)),
                    ("digest", json!("sha256:bad")),
                    ("name", json!("other.txt")),
                ] {
                    let mut other = row.clone();
                    other["assets"][index][field] = bad;
                    let result = latest(&json!([other]))?;
                    assert!(result["release"].is_null());
                    assert!(result["guide"]["installer"].is_null());
                    assert_eq!(result["guide"]["preview"], preview);
                }
            }
            let mut confusing = row.clone();
            confusing["assets"][0]["digest"] = json!(format!("sha256:{}", "A".repeat(64)));
            confusing["assets"][0]["browser_download_url"] =
                json!("https://example.invalid/file.exe");
            let record = latest(&json!([confusing]))?;
            assert_eq!(record["release"]["installer"]["sha256"], "a".repeat(64));
            assert_eq!(record["release"]["installer"].as_object().unwrap().len(), 3);
            assert!(!record.to_string().contains("example.invalid"));
            assert_ne!(record["release"]["receipt"], notice["receipt"]);
            let mut old = row;
            old["tag_name"] = json!("v2.0.0");
            let record = latest(&json!([old]))?;
            assert!(record["release"].is_null());
            assert_eq!(record["guide"]["version"], "2.0.0");
        }
        Ok(())
    }

    #[test]
    fn newer_notes_do_not_hide_an_installer_or_impersonate_one() -> Result<()> {
        let preview = tagged("v2.10.0", true);
        let older = tagged("v2.9.9", false);
        let mut notes = tagged("v2.11.0", false);
        notes["assets"] = json!([]);
        let result = latest(&json!([notes, older, preview]))?;
        assert_eq!(result["release"]["version"], "2.10.0");
        assert_eq!(result["release"]["preview"], true);
        assert_eq!(result["guide"]["version"], "2.11.0");
        assert_eq!(result["guide"]["preview"], false);
        let stable = tagged("2.10.0", false);
        for rows in [json!([stable, preview]), json!([preview, stable])] {
            let winner = latest(&rows)?;
            assert_eq!(winner["release"]["preview"], false);
        }
        Ok(())
    }

    #[test]
    fn published_instants_are_calendar_dates_with_an_explicit_time_zone() -> Result<()> {
        let mut row = tagged("v1.2.3", true);
        row["published_at"] = json!("2028-02-29T23:15:12.123-04:00");
        assert_eq!(
            latest(&json!([row]))?["release"]["date"],
            "2028-03-01T03:15:12.123Z"
        );
        let known = tagged("v1.0.0", false);
        for invalid in [
            Value::Null,
            json!(""),
            json!("2026-02-29T09:00:00Z"),
            json!("2026-01-02T09:00:00"),
            json!("untrusted"),
        ] {
            row["published_at"] = invalid;
            assert!(latest(&json!([row])).is_err());
            assert_eq!(latest(&json!([known, row]))?["release"]["version"], "1.0.0");
        }
        Ok(())
    }

    #[test]
    fn old_or_invalid_installer_caches_must_refresh_before_reusing_an_etag() {
        let row = tagged("v0.5.11", true);
        let current = cached(json!([row]));
        assert_eq!(cached_etag(&current), Some("fixture"));
        let mut legacy = json!({"release":current["release"],"checked":42,"etag":"fixture"});
        legacy["release"].as_object_mut().unwrap().remove("receipt");
        assert!(read_cache(&legacy).is_some());
        assert_eq!(cached_etag(&legacy), None);
        legacy["release"]["installer"] = Value::Null;
        assert!(read_cache(&legacy).is_none());
        legacy["release"] = Value::Null;
        assert!(read_cache(&legacy).is_none());
        assert_eq!(cached_etag(&cached(json!([]))), Some("fixture"));
        let mut broken = current.clone();
        broken["etag"] = json!("broken\nheader");
        assert_eq!(cached_etag(&broken), None);
        broken["etag"] = json!("x".repeat(257));
        assert_eq!(cached_etag(&broken), None);
        for (pointer, value) in [
            (
                "/release/installer/name",
                json!("EDEN-Carbon-Setup-0.5.10-x64.exe"),
            ),
            ("/release/installer/sha256", json!("1".repeat(64))),
            ("/release/preview", json!(false)),
            ("/release/date", json!("invalid")),
            ("/release/tag", json!("v1.2.3")),
            ("/checked", json!(0)),
        ] {
            let mut invalid = current.clone();
            *invalid.pointer_mut(pointer).unwrap() = value;
            assert_eq!(cached_etag(&invalid), None);
            assert!(read_cache(&invalid).is_none());
        }
    }

    #[test]
    fn changing_the_channel_or_asset_retires_dismissal_and_stale_buttons() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let s = Service::open(
            dir.path().join("d"),
            dir.path().join("e"),
            false,
            Box::new(|_| {}),
        )?;
        let mut row = tagged("v90.0.0", true);
        let preview = cached(json!([row]));
        set(&*s.conn()?, "updateCache", &preview)?;
        let action =
            json!({"version":"90.0.0","receipt":preview["release"]["receipt"],"consent":true});
        s.update_action("update.dismiss", &action)?;
        assert_eq!(snapshot(&*s.conn()?)["dismissed"], true);
        for next in [tagged("v90.0.0", false), {
            row["assets"][0]["digest"] = json!(format!("sha256:{}", "a".repeat(64)));
            row
        }] {
            let replacement = cached(json!([next]));
            set(&*s.conn()?, "updateCache", &replacement)?;
            assert_eq!(snapshot(&*s.conn()?)["dismissed"], false);
            assert!(s.update_action("update.dismiss", &action).is_err());
            // Validate the predicate directly so no test ever opens a browser.
            assert!(!matches_receipt(&replacement["release"], &action));
        }
        set(
            &*s.conn()?,
            "updateCache",
            &json!({"checked":42,"release":{"version":"90.0.0",
            "tag":"v90.0.0","preview":true}}),
        )?;
        let legacy = snapshot(&*s.conn()?);
        assert_eq!(legacy["available"], false);
        assert_eq!(legacy["needsCheck"], true);
        assert!(legacy["latest"].is_null());
        s.close();
        Ok(())
    }

    #[test]
    fn clock_correction_cannot_hide_a_failed_update_check() -> Result<()> {
        let c = Connection::open_in_memory()?;
        c.execute(
            "CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)",
            [],
        )?;
        let mut previous = cached(json!([tagged("v2.1.0", true)]));
        previous["checked"] = json!(10000);
        publish_cache(&c, &previous)?;
        for at in [10000, 9000] {
            assert!(reserve_check(&c, false, at)?);
            assert_eq!(snapshot(&c)["stale"], true);
            assert_eq!(snapshot(&c)["latest"]["version"], "2.1.0");
            assert!(publish_cache(&c, &json!({})).is_err());
            assert_eq!(snapshot(&c)["stale"], true);
            previous["checked"] = json!(at);
            publish_cache(&c, &previous)?;
            assert_eq!(snapshot(&c)["stale"], false);
        }
        Ok(())
    }

    #[test]
    fn startup_errors_are_throttled_across_restarts_without_replacing_success() -> Result<()> {
        let d = tempfile::tempdir()?;
        let path = d.path().join("settings.sqlite");
        let first = 12 * INTERVAL;
        let mut old = cached(json!([tagged("v2.1.0", true)]));
        old["checked"] = json!(first - 2 * INTERVAL);
        {
            let c = Connection::open(&path)?;
            c.execute(
                "CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)",
                [],
            )?;
            assert!(reserve_check(&c, true, first).is_err());
            assert!(setting(&c, "updateAttempt").is_null());
            set(&c, "updateAuto", &json!(true))?;
            set(&c, "updateCache", &old)?;
            assert!(reserve_check(&c, true, first)?);
            // Simulate a network error or closing before the HTTP response.
        }
        let c = Connection::open(path)?;
        assert!(!reserve_check(&c, true, first + 1)?);
        assert!(!reserve_check(&c, true, first + INTERVAL - 1)?);
        assert_eq!(snapshot(&c)["stale"], true);
        assert_eq!(snapshot(&c)["latest"]["version"], "2.1.0");
        assert_eq!(setting(&c, "updateCache"), old);
        assert!(reserve_check(&c, true, first + INTERVAL)?);
        assert!(reserve_check(&c, false, first + INTERVAL + 1)?);
        publish_cache(
            &c,
            &json!({"format":CACHE_FORMAT,"checked":first+INTERVAL+10,"release":null,"guide":null}),
        )?;
        assert_eq!(snapshot(&c)["stale"], false);
        assert!(!reserve_check(&c, true, first + 2 * INTERVAL + 2)?);
        assert!(reserve_check(&c, true, first + 2 * INTERVAL + 10)?);
        Ok(())
    }
    #[test]
    fn notice_requires_consent_and_strict_release_tags() -> Result<()> {
        let d = tempfile::tempdir()?;
        let s = Service::open(
            d.path().join("d"),
            d.path().join("e"),
            false,
            Box::new(|_| {}),
        )?;
        let row = |tag: &str| tagged(tag, false);
        let mut draft = row("v4.0.0");
        draft["draft"] = json!(true);
        let mut preview = tagged("v3.0.0", true);
        preview["assets"] = json!([]);
        preview["html_url"] = json!("https://example.invalid");
        let mut info = latest(&json!([
            draft,
            preview,
            row("v2.9.9"),
            row("v2.10.0"),
            {"tag_name":"3.4.0-rc.2","draft":false,"published_at":"2026-01-01T10:00:00Z","prerelease":true}
        ]))?;
        assert_eq!(info["release"]["version"], "2.10.0");
        assert_eq!(info["guide"]["version"], "3.0.0");
        assert!(!info.to_string().contains("example.invalid"));
        assert!(latest(&json!([]))?["release"].is_null());
        for bad in [
            "../../../",
            "v1.0.1/",
            "1.2.3?link=true",
            "v-2",
            "v4.0.0-rc.1",
            "v02.8.8",
            "v2.1.1+dev",
        ] {
            assert!(release_page(bad).is_err());
        }
        assert!(
            s.update_action("update.check", &json!({"startup":true}))
                .is_err()
        );
        assert!(s.update_action("update.check", &json!({})).is_err());
        s.update_action("update.auto", &json!({"enabled":true,"consent":true}))?;
        info["checked"] = json!(now());
        set(&*s.conn()?, "updateCache", &info)?;
        assert_eq!(
            s.update_action("update.check", &json!({"startup":true}))?["available"],
            true
        );
        let action =
            json!({"version":"2.10.0","receipt":info["release"]["receipt"],"consent":true});
        s.update_action("update.dismiss", &action)?;
        assert_eq!(snapshot(&*s.conn()?)["dismissed"], true);
        s.offline.store(true, SeqCst);
        assert!(
            s.update_action("update.check", &json!({"consent":true}))
                .is_err()
        );
        assert!(s.update_action("update.open", &action).is_err());
        s.close();
        Ok(())
    }
    #[test]
    #[ignore = "Checks public GitHub release metadata, no artifacts"]
    fn public_channel() -> Result<()> {
        let d = tempfile::tempdir()?;
        let s = Service::open(
            d.path().join("a"),
            d.path().join("b"),
            false,
            Box::new(|_| {}),
        )?;
        for _ in 0..2 {
            let status = s.update_action("update.check", &json!({"consent":true}))?;
            assert!(status["checked"].is_number());
            println!("release: {:?}", status["latest"]["version"]);
        }
        s.close();
        Ok(())
    }
}
