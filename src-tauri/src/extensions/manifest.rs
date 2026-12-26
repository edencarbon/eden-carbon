use crate::util::{hash, new_id, string};
use anyhow::{Context, Result, bail, ensure};
use semver::Version;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub(super) const INVALID: &str = "Manifest non valido o formato non supportato.";
pub(super) const INTEGRITY: &str = "Controllo SHA-256 fallito. Verifica il file originale.";
pub(super) const PERMISSIONS: &str = "Permessi o dipendenze non supportati.";
pub(super) const BAD_VERSION: &str =
    "Formato versione non valido. Usa tre numeri separati da punti.";
pub(super) const FILE_LIMIT: usize = 96 * 1024;
const BAD_SKILL: &str = "Il file SKILL.md richiede solo name e description semplici tra righe --- e istruzioni in testo.";
pub(super) const CATALOG: [&str; 6] = [
    include_str!("../../../docs/extensions/text-statistics.json"),
    include_str!("../../../docs/extensions/unique-lines.json"),
    include_str!("../../../docs/extensions/markdown-checklist.json"),
    include_str!("../../../docs/extensions/review-template.json"),
    include_str!("../../../docs/extensions/brief-summary.json"),
    include_str!("../../../docs/extensions/code-review.json"),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Kind {
    Plugin,
    Skill,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Operation {
    Statistics,
    Deduplicate,
    Checklist,
    Template,
}

/// The declaration order defines the canonical UTF-8 bytes for SHA-256.
/// Unknown keys, duplicate keys and null optional fields are rejected on import.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Manifest {
    pub schema: u8,
    pub kind: Kind,
    pub id: String,
    pub name: String,
    pub version: String,
    pub min_version: String,
    pub description: String,
    pub license: String,
    pub origin: String,
    pub permissions: Vec<String>,
    pub dependencies: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub operation: Option<Operation>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instructions: Option<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub sha256: String,
}
pub(super) fn version(text: &str) -> Result<Version> {
    let v = Version::parse(text).context(BAD_VERSION)?;
    ensure!(
        text.len() <= 48 && v.pre.is_empty() && v.build.is_empty(),
        BAD_VERSION
    );
    Ok(v)
}
pub(super) fn safe(c: char) -> bool {
    !c.is_control()
        && !matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'|'\u{200b}'..='\u{200f}'|'\u{feff}')
}
fn heading(s: &str, limit: usize) -> bool {
    !s.is_empty() && s.trim() == s && s.chars().count() <= limit && s.chars().all(safe)
}
fn package_id(id: &str) -> bool {
    (3..=88).contains(&id.len())
        && id.contains('.')
        && id.split('.').all(|segment| {
            segment
                .as_bytes()
                .first()
                .is_some_and(u8::is_ascii_lowercase)
                && segment
                    .as_bytes()
                    .last()
                    .is_some_and(u8::is_ascii_alphanumeric)
                && segment
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
        })
}
impl Manifest {
    fn signature(&self) -> Result<String> {
        let mut data = self.clone();
        data.sha256.clear();
        Ok(hash(&serde_json::to_vec(&data)?))
    }
    pub fn verify(&self) -> Result<()> {
        ensure!(self.schema == 1 && package_id(&self.id), INVALID);
        ensure!(
            heading(&self.name, 96)
                && heading(&self.description, 500)
                && heading(&self.origin, 156)
                && heading(&self.license, 96),
            "Controlla nome, descrizione, origine e licenza."
        );
        version(&self.version)?;
        let current = Version::parse(env!("CARGO_PKG_VERSION"))?;
        ensure!(
            version(&self.min_version)? <= current,
            "Questa estensione richiede una versione più recente di EDEN."
        );
        ensure!(
            self.dependencies.is_empty() && self.permissions.len() == 1,
            PERMISSIONS
        );
        let needs_body = match self.kind {
            Kind::Plugin => {
                ensure!(self.permissions[0] == "text.transform", PERMISSIONS);
                self.operation.context(INVALID)? == Operation::Template
            }
            Kind::Skill => {
                ensure!(
                    self.permissions[0] == "chat.draft" && self.operation.is_none(),
                    PERMISSIONS
                );
                true
            }
        };
        ensure!(needs_body == self.instructions.is_some(), INVALID);
        if let Some(text) = &self.instructions {
            ensure!(
                !text.trim().is_empty()
                    && text.len() <= 32768
                    && text
                        .chars()
                        .all(|c| safe(c) || matches!(c, '\n' | '\t' | '\u{200c}' | '\u{200d}')),
                "Inserisci istruzioni leggibili fino a 32 KiB."
            );
            let slots = text.matches("{{input}}").count();
            ensure!(
                slots <= 1 && (self.kind != Kind::Plugin || slots == 1),
                "Usa una sola volta il segnaposto {{input}}."
            );
        }
        ensure!(
            self.sha256.len() == 64 && self.sha256 == self.signature()?,
            INTEGRITY
        );
        Ok(())
    }
    pub fn parse(raw: &str) -> Result<Self> {
        ensure!(
            raw.len() <= FILE_LIMIT,
            "Il file supera il limite di 96 KiB."
        );
        let text = raw.strip_prefix('\u{feff}').unwrap_or(raw);
        let value: Self = serde_json::from_str(text).context(INVALID)?;
        value.verify()?;
        // Serde Option accepts null on input. Canonical manifests omit empty fields.
        ensure!(
            serde_json::from_str::<Value>(text)? == serde_json::to_value(&value)?,
            INVALID
        );
        Ok(value)
    }
    pub fn local(a: &Value, old: Option<&Self>) -> Result<Self> {
        let (id, number) = if let Some(prev) = old {
            ensure!(
                prev.kind == Kind::Skill && prev.id.starts_with("local."),
                "Modifica una copia personale della skill."
            );
            let mut next = version(&prev.version)?;
            next.patch = next.patch.checked_add(1).context(BAD_VERSION)?;
            (prev.id.clone(), next.to_string())
        } else {
            (format!("local.s{}", new_id()), "1.0.0".to_owned())
        };
        let mut value = Self {
            schema: 1,
            kind: Kind::Skill,
            id,
            name: string(a, "name").trim().to_owned(),
            version: number,
            min_version: "0.3.1".into(),
            description: string(a, "description").trim().to_owned(),
            origin: "Local".into(),
            license: "Not declared".into(),
            permissions: vec!["chat.draft".into()],
            dependencies: vec![],
            operation: None,
            instructions: Some(string(a, "instructions").trim().replace("\r\n", "\n")),
            sha256: String::new(),
        };
        value.sha256 = value.signature()?;
        value.verify()?;
        Ok(value)
    }
    pub fn markdown(raw: &str) -> Result<Self> {
        ensure!(
            raw.len() <= FILE_LIMIT,
            "Il file supera il limite di 96 KiB."
        );
        let raw = raw
            .strip_prefix('\u{feff}')
            .unwrap_or(raw)
            .replace("\r\n", "\n");
        let (head, body) = raw
            .strip_prefix("---\n")
            .and_then(|s| s.split_once("\n---\n"))
            .context(BAD_SKILL)?;
        let mut name = None;
        let mut description = None;
        for line in head.lines().filter(|s| !s.trim().is_empty()) {
            ensure!(!line.starts_with(char::is_whitespace), BAD_SKILL);
            let (key, value) = line.split_once(':').context(BAD_SKILL)?;
            let raw = value.trim();
            let data = if raw.starts_with(['\'', '"']) {
                ensure!(
                    raw.len() > 1 && raw.as_bytes().first() == raw.as_bytes().last(),
                    BAD_SKILL
                );
                &raw[1..raw.len() - 1]
            } else {
                ensure!(
                    !raw.starts_with(['|', '>', '[', '{', '&', '*', '!', '#', '%', '@']),
                    BAD_SKILL
                );
                raw
            };
            ensure!(!data.is_empty(), BAD_SKILL);
            match key {
                "name" if name.is_none() => name = Some(data),
                "description" if description.is_none() => description = Some(data),
                _ => bail!(BAD_SKILL),
            }
        }
        let name = name.context(BAD_SKILL)?;
        let description = description.context(BAD_SKILL)?;
        let mut value = Self::local(
            &serde_json::json!({"name":name,"description":description,"instructions":body}),
            None,
        )?;
        value.origin = "SKILL.md".into();
        value.sha256 = value.signature()?;
        value.verify()?;
        Ok(value)
    }
}
pub(super) fn catalog(kind: Kind) -> Result<Vec<Manifest>> {
    Ok(CATALOG
        .iter()
        .map(|s| Manifest::parse(s))
        .collect::<Result<Vec<_>>>()?
        .into_iter()
        .filter(|m| m.kind == kind)
        .collect())
}
