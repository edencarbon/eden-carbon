//! Only declarative, unprivileged steps can be shared or restored.
//! A template is never an executable job or a reviewed plan.
use super::*;

const TEMPLATE: &str = "Il modello di automazione non è valido.";
const SENSITIVE: &str = "Rimuovi le credenziali prima di salvare il modello.";

fn validate_text(value: &str, max: usize) -> Result<()> {
    ensure!(value.len() <= max && !value.chars().any(|c| {
        (c.is_control() && !matches!(c, '\t' | '\n' | '\r')) ||
        matches!(c, '\u{200b}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}')
    }), TEMPLATE);
    let lowered = value.to_ascii_lowercase();
    // This is a conservative warning for obvious pasted credentials, not a
    // classifier. Free-text content still requires review by the author.
    ensure!(
        ![
            "authorization: bearer ",
            "-----begin private key-----",
            "-----begin rsa private key-----",
            "api_key=",
            "api-key:",
            "password=",
            "access_token=",
            "x-api-key:",
        ]
        .iter()
        .any(|needle| lowered.contains(needle)),
        SENSITIVE
    );
    for term in lowered.split(|ch: char| !ch.is_ascii_alphanumeric() && !matches!(ch, '-' | '_')) {
        ensure!(
            term.len() < 18
                || !["sk-", "ghp_", "github_pat_", "hf_", "xoxb-"]
                    .iter()
                    .any(|prefix| term.starts_with(prefix)),
            SENSITIVE
        );
    }
    Ok(())
}

pub(crate) fn validate_template(name: &str, data: &Value) -> Result<()> {
    ensure!(
        !name.trim().is_empty() && !name.chars().any(char::is_control),
        TEMPLATE
    );
    validate_text(name, 200)?;
    ensure!(
        data.as_object().is_some_and(|o| o.len() == 3)
            && data["schema"] == 1
            && data["goal"].is_string(),
        TEMPLATE
    );
    validate_text(string(data, "goal"), 8_000)?;
    let steps = data["steps"].as_array().context(TEMPLATE)?;
    ensure!((1..=8).contains(&steps.len()), TEMPLATE);
    for step in steps {
        ensure!(step.as_object().is_some_and(|o| o.len() == 2), TEMPLATE);
        let role = string(step, "agent");
        ensure!(
            matches!(role, "A01" | "A02" | "A03" | "A04" | "A05" | "A06")
                || (role.len() == 32 && role.bytes().all(|c| c.is_ascii_hexdigit())),
            TEMPLATE
        );
        let task = string(step, "task");
        ensure!(!task.trim().is_empty(), TEMPLATE);
        validate_text(task, 4_000)?;
    }
    // A user-defined role may have been removed. Keep the plan readable so
    // it can be repaired, and resolve the role only at fresh preview time.
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn templates_never_store_tickets_notes_or_model_settings() -> Result<()> {
        let valid = json!({"schema":1,"goal":"","steps":[{"agent":"A06","task":"Write"}]});
        validate_template("Draft", &valid)?;
        for extra in [
            "saveNote", "url", "note", "model", "shared", "ticket", "digest", "project", "consent",
            "schedule",
        ] {
            let mut dirty = valid.clone();
            dirty[extra] = Value::Null;
            assert!(validate_template("Draft", &dirty).is_err());
            let mut nested = valid.clone();
            nested["steps"][0][extra] = json!("value");
            assert!(validate_template("Draft", &nested).is_err());
        }
        let mut custom = valid;
        custom["steps"][0]["agent"] = json!(new_id());
        validate_template("Team", &custom)?;
        custom["steps"][0]["task"] = json!("api_key=synthetic");
        assert!(validate_template("Team", &custom).is_err());
        custom["steps"][0]["task"] = json!("zz".repeat(2001));
        assert!(validate_template("Team", &custom).is_err());
        Ok(())
    }
}
