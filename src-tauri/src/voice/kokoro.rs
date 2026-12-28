//! Offline neural speech. The voice selector resolves only compiled asset IDs.
//! Audio stays at Kokoro's native 24 kHz. Nothing opens the microphone here.
use super::{Service, Task, worker};
use crate::{
    components::{package_issue, pin},
    runtime::memory,
};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::{Command, Stdio};
use zeroize::Zeroizing;

pub(super) const HZ: u32 = 24_000;
const LIMIT: usize = 2 << 30;
const ERROR: &str = "Lettura non disponibile con questa voce";
const MISSING: &str = "Verifica il pacchetto voce in Componenti";

struct Style {
    key: &'static str,
    asset: &'static str,
    name: &'static str,
    lang: &'static str,
    primary: bool,
}
const STYLES: [Style; 7] = [
    Style {
        key: "if_sara",
        asset: "kokoro-if-sara",
        name: "Sara",
        lang: "it",
        primary: true,
    },
    Style {
        key: "im_nicola",
        asset: "kokoro-im-nicola",
        name: "Nicola",
        lang: "it",
        primary: false,
    },
    Style {
        key: "af_heart",
        asset: "kokoro-af-heart",
        name: "Heart",
        lang: "en",
        primary: true,
    },
    Style {
        key: "am_michael",
        asset: "kokoro-am-michael",
        name: "Michael",
        lang: "en",
        primary: false,
    },
    Style {
        key: "ef_dora",
        asset: "kokoro-ef-dora",
        name: "Dora",
        lang: "es",
        primary: true,
    },
    Style {
        key: "em_alex",
        asset: "kokoro-em-alex",
        name: "Alex",
        lang: "es",
        primary: false,
    },
    Style {
        key: "ff_siwis",
        asset: "kokoro-ff-siwis",
        name: "Siwis",
        lang: "fr",
        primary: true,
    },
];

fn select(engine: &str) -> Result<&'static Style> {
    STYLES
        .iter()
        .find(|row| engine.strip_prefix("kokoro:") == Some(row.key))
        .context(super::MISSING)
}

fn entries(ready: impl Fn(&str) -> bool) -> Vec<Value> {
    if !ready("voice-kit") || !ready("kokoro-lexicon") {
        return vec![];
    }
    STYLES
        .iter()
        .filter(|row| ready(row.asset))
        .map(|row| {
            json!({
                "id":format!("kokoro:{}",row.key),"lang":row.lang,"mode":"voice",
                "name":format!("Kokoro · {}",row.name),"recommended":row.primary
            })
        })
        .collect()
}

pub(super) fn add(app: &Service, engines: &mut Vec<Value>) {
    if app.voice_runtime_present() {
        engines.extend(entries(|code| {
            pin(code).is_ok_and(|item| {
                item["component"] == "package" && package_issue(&app.root, item).is_none()
            })
        }));
    }
}

fn command(
    root: &Path,
    sys: &Path,
    style: &Style,
    rate: i32,
    paths: [&Path; 3],
) -> Result<Command> {
    let windows = sys.parent().context(ERROR)?;
    ensure!((-4..=4).contains(&rate), ERROR);
    let mut cmd = Command::new(root.join("python.exe"));
    cmd.current_dir(root)
        .env_clear()
        .env("PATH", sys)
        .env("SystemRoot", windows)
        .env("WINDIR", windows)
        .env("TEMP", root)
        .env("TMP", root)
        .env("CUDA_VISIBLE_DEVICES", "-1")
        .creation_flags(0x08000000)
        .args(["-I", "-S", "-B", "-X", "utf8"])
        .arg(root.join("speak.py"))
        .arg(style.key)
        .arg(rate.to_string())
        .args(paths)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    Ok(cmd)
}

pub(super) const TIMEOUT: std::time::Duration = std::time::Duration::from_secs(90);

pub(super) fn synthesize(
    task: &Task<'_>,
    engine: &str,
    text: &str,
    rate: i32,
) -> Result<Zeroizing<Vec<u8>>> {
    let style = select(engine)?;
    task.scope()?;
    let app = task.app;
    let _installed = app
        .installation
        .lane
        .try_lock()
        .map_err(|_| anyhow::anyhow!("Attendi la fine dell’installazione"))?;
    let _runtime = app
        .runtime
        .lane
        .try_lock()
        .map_err(|_| anyhow::anyhow!("Motore occupato"))?;
    ensure!(
        memory::has_room(LIMIT as u64 + memory::HEADROOM)?,
        "Memoria insufficiente per la voce"
    );
    let keep = || task.check().is_ok();
    let (root, _runtime_locks) = app.verified_voice_runtime(&keep).context(MISSING)?;
    let (style_file, _style_locks) = app
        .verified_voice_asset(style.asset, &keep)
        .context(MISSING)?;
    let (table, _table_locks) = app
        .verified_voice_asset("kokoro-lexicon", &keep)
        .context(MISSING)?;
    let (model, _model_locks) = app
        .verified_voice_asset("voice-kit", &keep)
        .context(MISSING)?;
    task.scope()?;
    let sys = crate::hardware::system_dir().context(ERROR)?;
    let mut cmd = command(&root, &sys, style, rate, [&model, &table, &style_file])?;
    let data = worker::exchange(
        task,
        &mut cmd,
        text.as_bytes(),
        worker::Limits {
            memory: LIMIT,
            seconds: TIMEOUT.as_secs(),
            output: 90 * 2 * HZ as usize,
            error: ERROR,
        },
    )?;
    ensure!(!data.is_empty() && data.len().is_multiple_of(2), ERROR);
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_a_complete_voice_is_advertised() {
        for absent in ["voice-kit", "kokoro-lexicon"] {
            assert!(entries(|key| key != absent).is_empty());
        }
        let menu = entries(|key| key != "kokoro-im-nicola");
        assert_eq!(menu.len(), 6);
        assert!(
            menu.iter().any(|e| e["id"] == "kokoro:if_sara"
                && e["lang"] == "it"
                && e["recommended"] == true)
        );
        assert!(
            menu.iter()
                .all(|e| e["id"] != "kokoro:im_nicola" && e["mode"] == "voice")
        );
        assert_eq!(menu.iter().filter(|e| e["recommended"] == true).count(), 4);
        for style in STYLES {
            let item = pin(style.asset).expect("voice style missing");
            assert_eq!(item["file"], format!("{}.bin", style.key));
            assert_eq!(item["bytes"], 522240);
        }
    }

    #[test]
    fn a_voice_id_cannot_be_a_path_or_an_option() -> Result<()> {
        for bad in [
            "",
            "kokoro:",
            "kokoro:..",
            "kokoro:if_sara.bin",
            "kokoro:--help",
            "kokoro:af_heart/../",
            "if_sara",
        ] {
            assert!(select(bad).is_err());
        }
        let base = Path::new(r"C:\runtime");
        let sys = Path::new(r"C:\Windows\System32");
        let row = select("kokoro:af_heart")?;
        assert!(command(base, sys, row, 5, [base; 3]).is_err());
        let cmd = command(base, sys, row, 0, [base; 3])?;
        assert_eq!(cmd.get_program(), base.join("python.exe").as_os_str());
        assert_eq!(cmd.get_current_dir(), Some(base));
        assert!(cmd.get_args().take(5).eq(["-I", "-S", "-B", "-X", "utf8"]));
        assert_eq!(cmd.get_args().count(), 11);
        Ok(())
    }
}
