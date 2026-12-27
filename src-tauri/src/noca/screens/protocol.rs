//! Exact wire schema. Forward only a validated slot or one bounded input event.
use super::{INVALID, safe_id};
use anyhow::{Result, bail, ensure};
use serde::Deserialize;
use serde_json::Value;

#[derive(Debug, Deserialize)]
#[serde(tag = "type", deny_unknown_fields, rename_all = "camelCase")]
enum Input<'a> {
    Click {
        x: u16,
        y: u16,
        button: u8,
    },
    Drag {
        x: u16,
        y: u16,
        #[serde(rename = "toX")]
        to_x: u16,
        #[serde(rename = "toY")]
        to_y: u16,
    },
    Scroll {
        x: u16,
        y: u16,
        direction: i8,
    },
    Key {
        key: &'a str,
    },
    Text {
        text: &'a str,
    },
}

pub(super) fn input(raw: &Value) -> Result<()> {
    let point = |x: u16, y: u16| x < 1024 && y < 640;
    let valid = match Input::deserialize(raw).map_err(|_| anyhow::anyhow!(INVALID))? {
        Input::Click { x, y, button } => point(x, y) && matches!(button, 1 | 3),
        Input::Drag { x, y, to_x, to_y } => point(x, y) && point(to_x, to_y),
        Input::Scroll { x, y, direction } => point(x, y) && matches!(direction, 1 | -1),
        Input::Key { key } => matches!(
            key,
            "Enter"
                | "Tab"
                | "ArrowLeft"
                | "ArrowRight"
                | "ArrowUp"
                | "ArrowDown"
                | "Backspace"
                | "Delete"
                | "Home"
                | "End"
                | "PageUp"
                | "PageDown"
                | "F1"
                | "F2"
                | "F3"
                | "F4"
                | "F5"
                | "F6"
                | "F7"
                | "F8"
                | "F9"
                | "F10"
                | "F11"
                | "F12"
        ),
        Input::Text { text } => {
            !text.is_empty()
                && text.len() <= 512
                && text.chars().count() <= 128
                && !text
                    .chars()
                    .any(|c| c.is_control() || matches!(c, '\u{2028}' | '\u{2029}'))
        }
    };
    ensure!(valid, INVALID);
    Ok(())
}

pub(super) fn parse(op: &str, a: &Value) -> Result<()> {
    let extra: &[&str] = match op {
        "status" => &[],
        "prepare" | "stopAll" => &["consent"],
        "start" | "stop" | "open" => &["slot", "consent"],
        "close" => &["ticket"],
        "frame" => &["ticket", "small"],
        "arm" => &["ticket", "consent"],
        "disarm" => &["ticket", "control"],
        "input" => &["ticket", "control", "event"],
        _ => bail!(INVALID),
    };
    let args = a.as_object().ok_or_else(|| anyhow::anyhow!(INVALID))?;
    ensure!(
        args.len() == extra.len() + 2
            && args.contains_key("project")
            && args.contains_key("chat")
            && extra.iter().all(|key| args.contains_key(*key)),
        INVALID
    );
    for key in ["project", "chat", "ticket", "control"] {
        if let Some(id) = args.get(key) {
            ensure!(id.as_str().is_some_and(safe_id), INVALID);
        }
    }
    if extra.contains(&"slot") {
        ensure!(matches!(a["slot"].as_u64(), Some(1..=8)), INVALID)
    }
    if extra.contains(&"consent") {
        ensure!(a["consent"] == true, INVALID)
    }
    if op == "frame" {
        ensure!(a["small"].is_boolean(), INVALID)
    }
    if op == "input" {
        input(&a["event"])?;
    }
    Ok(())
}
