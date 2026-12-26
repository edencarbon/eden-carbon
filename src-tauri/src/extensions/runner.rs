use super::manifest::{INVALID, Kind, Manifest, Operation, safe};
use anyhow::{Result, ensure};
use serde_json::{Value, json};
use std::collections::HashSet;

// Pure text in, pure text out. Only these built-in operations exist.
// The manifest cannot supply a command, expression, import path or callback.
pub(super) fn run(m: &Manifest, input: &str, language: &str) -> Result<Value> {
    ensure!(
        input.len() <= 65_536
            && input
                .chars()
                .all(|c| safe(c) || matches!(c, '\n' | '\t' | '\r' | '\u{200c}' | '\u{200d}')),
        "Usa testo semplice fino a 64 KiB."
    );
    let text = input.replace("\r\n", "\n").replace('\r', "\n");
    if m.kind == Kind::Plugin {
        ensure!(!text.trim().is_empty(), "Inserisci del testo da elaborare.")
    }
    let trailing = text.ends_with('\n');
    let result = match (m.kind, m.operation) {
        (Kind::Plugin, Some(Operation::Statistics)) => {
            let names = match language {
                "it" => ["Parole", "Righe", "Caratteri", "Byte"],
                "es" => ["Palabras", "Líneas", "Caracteres", "Bytes"],
                "fr" => ["Mots", "Lignes", "Caractères", "Octets"],
                "de" => ["Wörter", "Zeilen", "Zeichen", "Bytes"],
                _ => ["Words", "Lines", "Characters", "Bytes"],
            };
            let counts = [
                text.split_whitespace().count(),
                text.lines().count(),
                text.chars().count(),
                text.len(),
            ];
            let summary = names
                .into_iter()
                .zip(counts)
                .map(|(name, n)| format!("{name} · {n}"))
                .collect::<Vec<_>>()
                .join("\n");
            return Ok(
                json!({"text":summary,"statistics":{"words":counts[0],"lines":counts[1],"characters":counts[2],"bytes":counts[3]}}),
            );
        }
        (Kind::Plugin, Some(Operation::Deduplicate)) => {
            let mut seen = HashSet::new();
            let mut out = text
                .lines()
                .filter(|line| seen.insert(*line))
                .collect::<Vec<_>>()
                .join("\n");
            if trailing {
                out.push('\n')
            }
            out
        }
        (Kind::Plugin, Some(Operation::Checklist)) => text
            .lines()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|item| {
                let line = item
                    .strip_prefix("- ")
                    .or_else(|| item.strip_prefix("* "))
                    .unwrap_or(item);
                let checked = line.starts_with("[x] ") || line.starts_with("[X] ");
                let body = if checked || line.starts_with("[ ] ") {
                    line[4..].trim_start()
                } else {
                    line
                };
                format!("- [{}] {body}", if checked { "x" } else { " " })
            })
            .collect::<Vec<_>>()
            .join("\n"),
        (Kind::Plugin, Some(Operation::Template)) | (Kind::Skill, None) => {
            let body = m
                .instructions
                .as_deref()
                .ok_or_else(|| anyhow::anyhow!(INVALID))?;
            if body.contains("{{input}}") {
                body.replacen("{{input}}", &text, 1).trim().to_owned()
            } else if text.is_empty() {
                body.to_owned()
            } else {
                format!("{body}\n\n{text}")
            }
        }
        _ => anyhow::bail!(INVALID),
    };
    ensure!(
        !result.is_empty() && result.len() <= 250_000,
        "Il risultato è vuoto o troppo lungo. Modifica il testo."
    );
    Ok(json!({"text":result}))
}
