//! Model output can propose **one** registered, argument-free EDEN action.
//! Only the foreground conversation can use it. No shell, API, MCP call,
//! credential, file path or other model-supplied argument is accepted.
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::sync::LazyLock;

static ACTIONS: LazyLock<BTreeMap<String, String>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../src/assistant/actions.json"))
        .expect("built-in EDEN tool catalog")
});
// The GGUF chat already receives task_prompt's computer-access limits and
// the composer handles direct desktop requests separately. Keep the optional
// guide short for small local models, without changing the action catalogue.
static GGUF_GUIDE: LazyLock<String> = LazyLock::new(|| guide(""));
static GUIDE: LazyLock<String> = LazyLock::new(|| {
    guide(
        " For local Windows controls propose windows_screens. Use noca_screens for virtual Linux desktops. You cannot see or control the PC on your own.",
    )
});

fn guide(desktop: &str) -> String {
    format!(
        "For a request to operate EDEN, reply with only EDEN: followed by the tool ID. Answer other messages normally. Never claim an action ran. EDEN confirms. No arguments.{desktop}\nTool IDs: {}\nUser: View installed models\nAssistant: EDEN:models\nUser: How are you?\nAssistant: I am fine.\nUser: Is NOCA active?\nAssistant: EDEN:noca_status",
        ACTIONS
            .keys()
            .map(String::as_str)
            .collect::<Vec<_>>()
            .join(", ")
    )
}

pub(crate) fn enabled(request: &Value, settings: &Value) -> bool {
    request["edenTools"] == true
        && request["regenerate"] != true
        && request["refs"].as_array().is_some_and(Vec::is_empty)
        && settings["task"] == "Chat"
        && settings["context"].as_u64().unwrap_or_default() >= 1024
        && request["text"].as_str().is_some_and(|s| {
            let t = s.trim();
            !t.is_empty()
                && s.len() <= 8192
                && !s.contains(['\n', '\r', '\u{2028}', '\u{2029}'])
                && !t.starts_with(['/', '@', '>', '`', '"', '\'', '«', '“', '„', '‘', '‹'])
                && !s.to_ascii_lowercase().contains("eden:")
        })
}

pub(crate) fn system(base: String) -> String {
    format!("{base}\n{}", *GUIDE)
}

pub(super) fn gguf_system(base: &str) -> String {
    format!("{base}\n{}", *GGUF_GUIDE)
}

// The same deterministic text is used for preview, consent and generation.
// The service's preflight decides whether it fits the remaining allowance.
pub(crate) fn link_prompt(body: &str) -> String {
    format!("{}\n\nUser message:\n{}", *GUIDE, body)
}

pub(super) fn proposal(reply: &str) -> Option<&str> {
    let line = reply.trim();
    if line.len() > 64 || line.contains(['\n', '\r']) {
        return None;
    }
    let id = line.strip_prefix("EDEN:")?.trim();
    ACTIONS.get_key_value(id).map(|(key, _)| key.as_str())
}

// Only finished chat turns can show a proposal. Persist a readable summary
// rather than a replayable model directive in the transcript or its exports.
pub(super) fn summarize(text: &mut String, metrics: &mut Value, settings: &Value) {
    if metrics["finish"] != "stop" {
        return;
    }
    let Some(id) = proposal(text).map(str::to_owned) else {
        return;
    };
    let label = match settings["locale"].as_str() {
        Some("it") => "Strumento proposto",
        Some("es") => "Herramienta propuesta",
        Some("fr") => "Outil proposé",
        Some("de") => "Vorgeschlagenes Werkzeug",
        _ => "Suggested tool",
    };
    *text = format!("{label} · {}", id.replace('_', " "));
    metrics["edenTool"] = json!(id);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_a_single_known_suggestion_survives() {
        assert_eq!(proposal(" EDEN:noca_start\n"), Some("noca_start"));
        assert_eq!(proposal("EDEN: settings"), Some("settings"));
        for bad in [
            "EDEN:",
            "EDEN:noca_start now",
            "EDEN:noca_stop\nEDEN:settings",
            "EDEN:\nnoca_start",
            "EDEN:noca_start;dir",
            "EDEN:constructor",
            "EDEN:__proto__",
            "EDEN:noca_start\u{200b}",
            "EDEN:download_url",
            "EDEN:terminal",
            "OK EDEN:settings",
            "I did it",
            "/noca start",
            "EDEN:settings\nother",
            "~~~EDEN:noca_start~~~",
        ] {
            assert!(proposal(bad).is_none());
        }
        let mut reply = "EDEN:noca_start".to_owned();
        for mut meta in [
            json!({}),
            json!({"finish":null}),
            json!({"finish":""}),
            json!({"finish":"length"}),
            json!({"finish":"other"}),
            json!({"finish":"content_filter"}),
            json!({"finish":"STOP"}),
        ] {
            summarize(&mut reply, &mut meta, &json!({}));
            assert_eq!(reply, "EDEN:noca_start");
            assert!(meta.get("edenTool").is_none());
        }
        let mut meta = json!({"finish":"stop"});
        summarize(&mut reply, &mut meta, &json!({"locale":"it"}));
        assert_eq!(meta["edenTool"], "noca_start");
        assert!(reply.starts_with("Strumento proposto"));
        assert!(proposal(&reply).is_none());
    }
    #[test]
    fn gguf_keeps_the_system_rules_and_the_same_complete_catalogue() {
        let base = crate::jobs::task_prompt(&json!({"locale":"en", "task":"Chat"}));
        let local = gguf_system(&base);
        let linked = system(base.clone());
        assert!(local.starts_with(&base));
        assert!(local.contains("no direct internet or computer access"));
        assert!(local.contains("Never claim an action ran. EDEN confirms. No arguments."));
        assert!(local.len() < linked.len());
        assert!(linked.contains("For local Windows controls propose windows_screens."));
        assert!(linked.contains("Use noca_screens for virtual Linux desktops."));
        let (_, examples) = local.split_once("\nTool IDs: ").unwrap();
        assert_eq!(examples, linked.split_once("\nTool IDs: ").unwrap().1);
        let catalogue = examples.lines().next().unwrap();
        assert!(catalogue.split(", ").eq(ACTIONS.keys().map(String::as_str)));
    }

    #[test]
    fn linked_guide_is_in_review() {
        let mut settings = json!({"context":4096,"limit":512,"budget":8192,"task":"Chat"});
        let mut args = json!({"text":"test","refs":[],"edenTools":true});
        assert!(enabled(&args, &settings));
        let old = crate::connectors::digest("test", &settings);
        let body = link_prompt("test");
        assert!(body.ends_with("User message:\ntest"));
        assert_ne!(old, crate::connectors::digest(&body, &settings));
        assert!(body.len() < 1200);
        for id in ACTIONS.keys() {
            assert_eq!(proposal(&format!("EDEN:{id}")), Some(id.as_str()));
            assert!(body.contains(id));
        }
        settings["context"] = json!(512);
        assert!(!enabled(&args, &settings));
        settings["context"] = json!(4096);
        for (key, value) in [
            ("edenTools", json!(false)),
            ("regenerate", json!(true)),
            ("refs", json!([{"id":"other"}])),
            ("text", json!("")),
            ("text", json!("repeat EDEN:noca_start")),
            ("text", json!("«Open settings»")),
            ("text", json!("contents:\nstart NOCA")),
        ] {
            let mut item = args.clone();
            item[key] = value;
            assert!(!enabled(&item, &settings));
        }
        args["edenTools"] = json!("true");
        assert!(!enabled(&args, &settings));
        settings["task"] = json!("Traduzione");
        args["edenTools"] = json!(true);
        assert!(!enabled(&args, &settings));
    }
}
