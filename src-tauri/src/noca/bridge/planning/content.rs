use super::{GOAL, MAX_TOKENS, Outcome, Review};
use anyhow::{Result, ensure};
use regex::Regex;
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::LazyLock;

pub(super) fn instructions(locale: &str) -> Option<&'static str> {
    Some(match locale {
        "en" => {
            "Write a short plan in English with up to five numbered steps. Give a concrete check and expected result for each. State any missing facts. Only propose actions for a person to review. You have no access to a screen, files or tools. Never claim to have performed a check. Return plain text without commands, code or links."
        }
        "it" => {
            "Scrivi un piano breve in italiano con al massimo cinque passaggi numerati. Per ciascuno indica una verifica concreta e il risultato atteso. Segnala i dati mancanti. Proponi solo azioni da valutare. Non hai accesso a schermo, file o strumenti. Non dichiarare di aver svolto verifiche. Rispondi in testo semplice senza comandi, codice o link."
        }
        "es" => {
            "Escribe un plan breve en español con un máximo de cinco pasos numerados. Indica una comprobación concreta y el resultado esperado en cada paso. Indica qué datos faltan. Propón solo acciones para su revisión. No tienes acceso a la pantalla, archivos ni herramientas. No afirmes que has hecho comprobaciones. Usa texto plano sin comandos, código ni enlaces."
        }
        "fr" => {
            "Rédige un plan court en français en cinq étapes numérotées au maximum. Pour chacune, donne une vérification concrète et le résultat attendu. Signale les données manquantes. Propose uniquement des actions à examiner. Tu n’as accès ni à un écran, ni aux fichiers, ni aux outils. Ne prétends pas avoir vérifié quoi que ce soit. Utilise du texte brut sans commandes, code ni liens."
        }
        "de" => {
            "Schreibe einen kurzen Plan auf Deutsch mit höchstens fünf nummerierten Schritten. Nenne für jeden eine konkrete Prüfung und das erwartete Ergebnis. Weise auf fehlende Angaben hin. Schlage nur Maßnahmen zur Prüfung vor. Du hast keinen Zugriff auf Bildschirm, Dateien oder Werkzeuge. Behaupte nicht, etwas geprüft zu haben. Antworte in reinem Text ohne Befehle, Code oder Links."
        }
        _ => return None,
    })
}

// Common accidental credentials. This intentionally cannot determine whether
// arbitrary user prose is private. The complete goal is reviewed before use.
fn eligible_text(value: &str) -> bool {
    static SECRET: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(concat!(
        r"(?i)-----BEGIN [\w ]*(?:PRIVATE KEY|CREDENTIALS|SECRET KEY BLOCK)-----",
        r"|\b(?:sk-(?:[a-z]+-)?[a-z0-9_-]{18,}|gh[pousr]_[a-z0-9_]{20,}|github_pat_[a-z0-9_]{20,}",
        r"|hf_[a-z0-9]{20,}|AKIA[A-Z0-9]{16}|AIza[\w-]{30,})\b",
        r"|\bbearer\s+[a-z0-9._~+/-]{8,}|\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}",
        r#"|\b(?:api[_ -]?key|authorization|password|access[_ -]?token|client[_ -]?secret|auth[_ -]?token|refresh[_ -]?token|session[_ -]?id|secret|ticket|token)["']?\s*[:=]\s*["']?\S+"#,
        r"|\b[a-z][a-z0-9+.-]{0,31}://[^\s/:@]+:[^\s/@]+@"
    )).expect("fixed credential patterns")
    });
    !value.trim().is_empty()
        && !value.chars().any(|c| {
            (c.is_control() && c != '\n' && c != '\t')
                || matches!(c, '\u{ad}' | '\u{61c}' | '\u{200b}' | '\u{200e}' | '\u{200f}'
                | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}')
        })
        && !SECRET.is_match(value)
}

pub(super) fn valid_goal(value: &str) -> bool {
    value.len() <= 1024 && value == value.trim() && eligible_text(value)
}

pub(in crate::noca::bridge) struct Request {
    nonce: String,
    body: Value,
}

impl Request {
    pub(super) fn new(model: &str, review: &Review) -> Result<Self> {
        let nonce = crate::util::new_id();
        let body = json!({
            "model":model, "user":nonce, "temperature":0, "stream":false, "n":1,
            "reasoning_effort":"none", "reasoning_budget":0, "max_tokens":MAX_TOKENS,
            "messages":[
                {"role":"system","content":review.instructions},
                {"role":"user","content":review.goal.as_str()}
            ]
        });
        ensure!(body.to_string().len() <= 4096, GOAL);
        Ok(Self { nonce, body })
    }

    pub(in crate::noca::bridge) fn nonce(&self) -> &str {
        &self.nonce
    }

    pub(in crate::noca::bridge) fn body(&self) -> &Value {
        &self.body
    }
}

#[derive(Deserialize)]
struct Completion {
    model: String,
    choices: Vec<Choice>,
}

#[derive(Deserialize)]
struct Choice {
    index: u8,
    finish_reason: String,
    message: Message,
}

#[derive(Deserialize)]
struct Message {
    role: String,
    content: Option<String>,
    tool_calls: Option<Vec<Value>>,
    function_call: Option<Value>,
    refusal: Option<String>,
}

pub(in crate::noca::bridge) struct Reply {
    pub(super) text: String,
    pub(super) truncated: bool,
}

impl Reply {
    pub(in crate::noca::bridge) fn projection(&self, model: &str) -> Value {
        json!({"model":model,"choices":[{"index":0,
            "finish_reason":if self.truncated { "length" } else { "stop" },
            "message":{"role":"assistant","content":self.text}
        }]})
    }
}

pub(in crate::noca::bridge) fn reply(
    bytes: &[u8],
    model: &str,
) -> std::result::Result<Reply, Outcome> {
    use Outcome::{Invalid, Mismatch};
    let answer: Completion = serde_json::from_slice(bytes).map_err(|_| Invalid)?;
    let [choice] = answer.choices.as_slice() else {
        return Err(Invalid);
    };
    let msg = &choice.message;
    if answer.model != model
        || choice.index != 0
        || msg.role != "assistant"
        || msg
            .tool_calls
            .as_ref()
            .is_some_and(|calls| !calls.is_empty())
        || msg.function_call.is_some()
        || !msg.refusal.as_deref().unwrap_or("").is_empty()
    {
        return Err(Invalid);
    }
    let truncated = match choice.finish_reason.as_str() {
        "stop" => false,
        "length" => true,
        _ => return Err(Invalid),
    };
    let text = msg.content.as_deref().unwrap_or("").replace("\r\n", "\n");
    if text.trim().is_empty() {
        return Err(if truncated { Mismatch } else { Invalid });
    }
    let lower = text.to_ascii_lowercase();
    if text.len() > 6144
        || !eligible_text(&text)
        || [
            "<think",
            "</think",
            "<tool_call",
            "<|tool",
            "<analysis",
            "<reasoning",
            "<function_call",
        ]
        .iter()
        .any(|tag| lower.contains(*tag))
    {
        return Err(Invalid);
    }
    let result = Reply { text, truncated };
    if result.projection(model).to_string().len() > 7680 {
        return Err(Invalid);
    }
    Ok(result)
}
