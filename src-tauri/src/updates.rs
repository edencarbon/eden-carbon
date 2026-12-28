//! Public release notices. No installer is downloaded or run.
use super::{Service, util::*};
use anyhow::{Context, Result, bail, ensure};
use rusqlite::Connection;
use semver::Version;
use serde_json::{Value, json};
use std::{io::Read, sync::atomic::Ordering::SeqCst, time::Duration};
const API: &str = "https://api.github.com/repos/edencarbon/eden-carbon/releases?per_page=30";
const RELEASES: &str = "https://github.com/edencarbon/eden-carbon/releases";
const CURRENT: &str = env!("CARGO_PKG_VERSION");
const INTERVAL: i64 = 24 * 60 * 60 * 1000;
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
// A source-only preview is not an app update. Only advertise the matching
// Windows installer and checksum pair. Never trust a link from remote JSON.
fn downloadable_preview(row: &Value, version: &Version) -> bool {
    let Some(assets) = row["assets"].as_array() else {
        return false;
    };
    let uploaded = |name: &str| {
        assets.iter().any(|a| {
            a["name"] == name
                && a["state"] == "uploaded"
                && a["size"].as_u64().is_some_and(|size| size > 0)
                && string(a, "digest")
                    .strip_prefix("sha256:")
                    .is_some_and(|hex| {
                        hex.len() == 64 && hex.bytes().all(|c| c.is_ascii_hexdigit())
                    })
        })
    };
    uploaded(&format!("EDEN-Carbon-Setup-{version}-x64.exe")) && uploaded("SHA256SUMS.txt")
}
fn latest(data: &Value) -> Result<Value> {
    let list = data
        .as_array()
        .context("Risposta aggiornamenti non valida")?;
    let best = list
        .iter()
        .filter(|v| v["draft"] == false && v["published_at"].is_string())
        .filter_map(|v| Some((parse_version(string(v, "tag_name"))?, v)))
        .filter(|(version, row)| {
            row["prerelease"] == false
                || (row["prerelease"] == true && downloadable_preview(row, version))
        })
        .max_by(|a, b| a.0.cmp(&b.0));
    if let Some((version, row)) = best {
        let body = string(row, "body")
            .chars()
            .filter(|c| !c.is_control() || *c == '\n')
            .take(2400)
            .collect::<String>();
        Ok(
            json!({"version":version.to_string(),"tag":row["tag_name"],"notes":body,"date":cut(string(row,"published_at"),32),"preview":row["prerelease"] == true}),
        )
    } else if list
        .iter()
        .any(|r| r["draft"] != true && r["prerelease"] != true)
    {
        bail!("Formato versione non riconosciuto")
    } else {
        Ok(Value::Null)
    }
}
// Cache contents describe the last successful response only. A failed
// request must still consume the daily startup check, including after restart.
fn reserve_check(db: &Connection, automatic: bool, at: i64) -> Result<bool> {
    let checked = setting(db, "updateCache")["checked"]
        .as_i64()
        .unwrap_or_default();
    let tried = setting(db, "updateAttempt").as_i64().unwrap_or_default();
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
    set(db, "updateAttempt", &json!(at))?;
    Ok(true)
}
pub fn snapshot(db: &Connection) -> Value {
    let rec = setting(db, "updateCache");
    let last = &rec["release"];
    let remote = parse_version(string(last, "version"));
    let available = remote.is_some_and(|v| v > Version::parse(CURRENT).expect("build version"));
    let dismissed = setting(db, "updateDismiss") == last["version"];
    let attempted = setting(db, "updateAttempt").as_i64().unwrap_or_default();
    let stale = attempted > rec["checked"].as_i64().unwrap_or_default();
    json!({"auto":setting(db,"updateAuto")==true,"checked":rec["checked"],"stale":stale,"latest":last,
        "available":available,"dismissed":dismissed,"version":CURRENT})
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
        let state = snapshot(&*self.conn()?);
        if method == "update.dismiss" {
            ensure!(
                state["available"] == true && state["latest"]["version"] == a["version"],
                "Avviso già aggiornato"
            );
            set(&*self.conn()?, "updateDismiss", &a["version"])?;
            return Ok(Value::Null);
        }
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
            let tag = string(&state["latest"], "tag");
            ensure!(
                state["available"] == true
                    && a["version"] == state["latest"]["version"]
                    && parse_version(tag) == parse_version(string(&state["latest"], "version")),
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
        let old = string(&cache, "etag");
        if !old.is_empty() && old.len() <= 256 {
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
            304 if cache["checked"].is_number() => cache,
            200 => {
                let mut buf = Vec::new();
                response.take(1_048_577).read_to_end(&mut buf)?;
                ensure!(
                    buf.len() <= 1_048_576,
                    "Risposta aggiornamenti troppo grande"
                );
                let release = latest(
                    &serde_json::from_slice(&buf).context("Risposta aggiornamenti non valida")?,
                )?;
                json!({"release":release,"etag":etag})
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
        set(&c, "updateCache", &rec)?;
        Ok(snapshot(&c))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn public_preview_requires_a_finished_installer_and_checksum_for_the_tag() -> Result<()> {
        let asset = |name: &str| json!({"name":name,"size":128,"state":"uploaded","digest":format!("sha256:{}","b".repeat(64))});
        let mut row = json!({"tag_name":"v1.2.3","draft":false,"prerelease":true,"published_at":"2026-02-01",
            "assets":[asset("EDEN-Carbon-Setup-1.2.3-x64.exe"),asset("SHA256SUMS.txt")]});
        let notice = latest(&json!([row]))?;
        assert_eq!(notice["version"], "1.2.3");
        assert_eq!(notice["preview"], true);
        for (field, bad) in [
            ("draft", json!(true)),
            ("tag_name", json!("v2.0.0")),
            ("published_at", Value::Null),
            ("assets", json!([row["assets"][0]])),
        ] {
            let mut other = row.clone();
            other[field] = bad;
            assert!(latest(&json!([other]))?.is_null());
        }
        for (field, bad) in [
            ("state", json!("starter")),
            ("size", json!(0)),
            ("digest", json!("sha256:bad")),
            ("name", json!("other.txt")),
        ] {
            let mut other = row.clone();
            other["assets"][1][field] = bad;
            assert!(latest(&json!([other]))?.is_null());
        }
        row["prerelease"] = json!(false);
        row["assets"] = json!([]);
        assert_eq!(latest(&json!([row]))?["preview"], false);
        Ok(())
    }
    #[test]
    fn startup_errors_are_throttled_across_restarts_without_replacing_success() -> Result<()> {
        let d = tempfile::tempdir()?;
        let path = d.path().join("settings.sqlite");
        let first = 12 * INTERVAL;
        let old = json!({"checked":first-2*INTERVAL,"release":{"version":"2.1.0","tag":"v2.1.0"}});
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
        assert_eq!(setting(&c, "updateCache"), old);
        assert!(reserve_check(&c, true, first + INTERVAL)?);
        assert!(reserve_check(&c, false, first + INTERVAL + 1)?);
        set(
            &c,
            "updateCache",
            &json!({"checked":first+INTERVAL+10,"release":null}),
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
        let row = |tag: &str| json!({"tag_name":tag,"published_at":"2026-01-02","draft":false,"prerelease":false,"html_url":"https://example.invalid","body":"Hi"});
        let mut draft = row("v4.0.0");
        draft["draft"] = json!(true);
        let mut preview = row("v3.0.0");
        preview["prerelease"] = json!(true);
        let info = latest(&json!([
            draft,
            preview,
            row("v2.9.9"),
            row("v2.10.0"),
            row("3.4.0-rc.2")
        ]))?;
        assert_eq!(info["version"], "2.10.0");
        assert!(!info.to_string().contains("example.invalid"));
        assert_eq!(latest(&json!([]))?, Value::Null);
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
        set(
            &*s.conn()?,
            "updateCache",
            &json!({"release":info,"checked":now()}),
        )?;
        assert_eq!(
            s.update_action("update.check", &json!({"startup":true}))?["available"],
            true
        );
        s.update_action("update.dismiss", &json!({"version":"2.10.0"}))?;
        assert_eq!(snapshot(&*s.conn()?)["dismissed"], true);
        s.offline.store(true, SeqCst);
        assert!(
            s.update_action("update.check", &json!({"consent":true}))
                .is_err()
        );
        assert!(
            s.update_action("update.open", &json!({"consent":true,"version":"2.10.0"}))
                .is_err()
        );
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
