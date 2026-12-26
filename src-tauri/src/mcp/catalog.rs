// Validate a bounded, inert subset of JSON Schema. $ref never causes retrieval.
use super::{invalid, safe_text};
use anyhow::{Result, ensure};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use reqwest::header::HeaderName;
use serde_json::{Value, json};
use std::collections::BTreeSet;

const INVALID_ARGUMENTS: &str = "Controlla i parametri e i tipi richiesti dallo strumento";
const SAFE_INT: f64 = 9_007_199_254_740_991.;
const HEADER_LIMIT: usize = 8192;

#[derive(Clone)]
struct Mirror {
    path: Vec<String>,
    name: String,
}
#[derive(Clone)]
pub(super) struct Tool {
    pub name: String,
    pub allowed: bool,
    display: Value,
    mirrors: Vec<Mirror>,
}
impl Tool {
    pub fn public(&self) -> Value {
        let mut display = self.display.clone();
        display["allowed"] = json!(self.allowed);
        display
    }
    fn parse(row: &Value, modern: bool) -> Result<Self> {
        let name = row["name"]
            .as_str()
            .filter(|s| safe_text(s, 128))
            .ok_or_else(invalid)?
            .to_owned();
        let description = row["description"].as_str().unwrap_or_default();
        let schema = &row["inputSchema"];
        ensure!(
            schema["type"] == "object"
                && schema.to_string().len() <= 32_768
                && description.len() <= 4096,
            invalid()
        );
        inspect_value(schema, 0)?;
        ensure!(
            schema.get("properties").is_none_or(Value::is_object),
            invalid()
        );
        if let Some(fields) = schema.get("required") {
            ensure!(
                fields
                    .as_array()
                    .is_some_and(|a| a.iter().all(Value::is_string)),
                invalid()
            );
        }
        let mut mirrors = Vec::new();
        if modern {
            read_headers(schema, Some(Vec::new()), &mut mirrors)?;
            let mut names = BTreeSet::new();
            ensure!(
                mirrors.len() <= 16
                    && mirrors
                        .iter()
                        .all(|m| names.insert(m.name.to_ascii_lowercase())),
                invalid()
            );
        }
        let display = json!({
         "name":name,"description":description,"inputSchema":schema,
         "destructive":row["annotations"]["destructiveHint"]==true,
         "mirrors":mirrors.iter().map(|m|&m.name).collect::<Vec<_>>(),
        });
        Ok(Self {
            name,
            allowed: false,
            display,
            mirrors,
        })
    }
    pub fn params(&self, raw: &str) -> Result<(Value, Vec<(String, String)>)> {
        ensure!(raw.len() <= 32_768, "Parametri MCP oltre 32 KB");
        let value: Value = serde_json::from_str(raw)
            .map_err(|_| anyhow::anyhow!("Inserisci un oggetto JSON valido"))?;
        ensure!(
            value.is_object() && value.to_string().len() <= 32_768,
            INVALID_ARGUMENTS
        );
        inspect_value(&value, 0)?;
        validate(&self.display["inputSchema"], &value)?;
        let mut headers = Vec::new();
        let mut size = 0;
        for mirror in &self.mirrors {
            let mut v = &value;
            for key in &mirror.path {
                v = &v[key]
            }
            if v.is_null() {
                continue;
            }
            let text = match v {
                Value::String(s) => s.clone(),
                Value::Number(n) => {
                    let x = n.as_f64().unwrap_or(f64::NAN);
                    ensure!(x.abs() <= SAFE_INT && x.fract() == 0., INVALID_ARGUMENTS);
                    (x as i64).to_string()
                }
                Value::Bool(b) => b.to_string(),
                _ => anyhow::bail!(INVALID_ARGUMENTS),
            };
            let encoded = header_value(&text);
            size += encoded.len() + mirror.name.len();
            ensure!(size <= HEADER_LIMIT, "Intestazioni MCP troppo lunghe");
            headers.push((mirror.name.clone(), encoded));
        }
        Ok((value, headers))
    }
}
pub(super) fn take_tools(
    rows: &[Value],
    modern: bool,
    out: &mut Vec<Tool>,
    skipped: &mut usize,
) -> Result<()> {
    for row in rows {
        ensure!(*skipped + out.len() < 128, "Catalogo MCP troppo grande");
        let Ok(tool) = Tool::parse(row, modern) else {
            *skipped += 1;
            continue;
        };
        ensure!(
            !out.iter().any(|t| t.name == tool.name),
            "Strumenti MCP con nomi duplicati"
        );
        out.push(tool);
    }
    Ok(())
}

pub(super) fn header_value(s: &str) -> String {
    if s.trim() != s
        || !s.bytes().all(|b| (32..=126).contains(&b))
        || (s.starts_with("=?base64?") && s.ends_with("?="))
    {
        format!("=?base64?{}?=", STANDARD.encode(s.as_bytes()))
    } else {
        s.to_owned()
    }
}

// Only static properties paths may mirror arguments. Reject hidden annotations
// behind array items, composition keywords, conditions and references.
fn read_headers(value: &Value, path: Option<Vec<String>>, out: &mut Vec<Mirror>) -> Result<()> {
    if let Some(obj) = value.as_object() {
        if let Some(header) = obj.get("x-mcp-header") {
            let Some(ref path) = path else {
                anyhow::bail!(invalid())
            };
            let label = header.as_str().ok_or_else(invalid)?;
            ensure!(
                !path.is_empty()
                    && !label.is_empty()
                    && label.len() <= 96
                    && label
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"!#$%&'*+-.^_|~\x60".contains(&b)),
                invalid()
            );
            let name = format!("Mcp-Param-{label}");
            ensure!(HeaderName::from_bytes(name.as_bytes()).is_ok(), invalid());
            ensure!(
                matches!(
                    value["type"].as_str(),
                    Some("integer" | "string" | "boolean")
                ),
                invalid()
            );
            out.push(Mirror {
                path: path.clone(),
                name,
            });
        }
        for (key, child) in obj {
            if key == "properties" && child.is_object() {
                for (property, sub) in child.as_object().unwrap() {
                    let next = path.clone().map(|mut p| {
                        p.push(property.to_string());
                        p
                    });
                    read_headers(sub, next, out)?;
                }
            } else {
                read_headers(child, None, out)?
            }
        }
    }
    if let Some(a) = value.as_array() {
        for sub in a {
            read_headers(sub, None, out)?
        }
    }
    Ok(())
}
fn inspect_value(value: &Value, depth: usize) -> Result<()> {
    ensure!(depth <= 20, INVALID_ARGUMENTS);
    match value {
        Value::Object(o) => {
            ensure!(o.len() <= 256, INVALID_ARGUMENTS);
            for (k, v) in o {
                ensure!(
                    safe_text(k, 256)
                        && !matches!(k.as_str(), "constructor" | "prototype" | "__proto__"),
                    INVALID_ARGUMENTS
                );
                inspect_value(v, depth + 1)?;
            }
        }
        Value::Array(a) => {
            ensure!(a.len() <= 1024, INVALID_ARGUMENTS);
            for v in a {
                inspect_value(v, depth + 1)?
            }
        }
        Value::Number(n) => ensure!(
            n.as_f64()
                .is_some_and(|v| v.is_finite() && (v.fract() != 0. || v.abs() <= SAFE_INT)),
            INVALID_ARGUMENTS
        ),
        _ => {}
    }
    Ok(())
}
fn matches_type(kind: &str, value: &Value) -> bool {
    match kind {
        "object" => value.is_object(),
        "array" => value.is_array(),
        "string" => value.is_string(),
        "boolean" => value.is_boolean(),
        "number" => value.is_number(),
        "integer" => value
            .as_f64()
            .is_some_and(|n| n.fract() == 0. && n.abs() <= SAFE_INT),
        "null" => value.is_null(),
        _ => false,
    }
}
fn validate(schema: &Value, value: &Value) -> Result<()> {
    ensure!(schema != false, INVALID_ARGUMENTS);
    let valid = match schema.get("type") {
        None => true,
        Some(Value::String(kind)) => matches_type(kind, value),
        Some(Value::Array(types)) => types
            .iter()
            .any(|v| matches_type(v.as_str().unwrap_or_default(), value)),
        _ => false,
    };
    ensure!(valid, INVALID_ARGUMENTS);
    if let Some(options) = schema["enum"].as_array() {
        ensure!(options.contains(value), INVALID_ARGUMENTS)
    }
    if let Some(expected) = schema.get("const") {
        ensure!(value == expected, INVALID_ARGUMENTS)
    }
    if let Some(obj) = value.as_object() {
        if let Some(req) = schema["required"].as_array() {
            for key in req {
                ensure!(
                    key.as_str().is_some_and(|s| obj.contains_key(s)),
                    INVALID_ARGUMENTS
                )
            }
        }
        for (k, v) in obj {
            if let Some(sub) = schema["properties"].get(k) {
                validate(sub, v)?
            } else if let Some(other) = schema.get("additionalProperties") {
                validate(other, v)?
            }
        }
    }
    if let Some(items) = value.as_array() {
        check_len(schema, items.len(), "minItems", "maxItems")?;
        if let Some(row) = schema.get("items") {
            for item in items {
                validate(row, item)?
            }
        }
    }
    if let Some(s) = value.as_str() {
        check_len(schema, s.chars().count(), "minLength", "maxLength")?
    }
    if let Some(n) = value.as_f64() {
        ensure!(
            schema["minimum"].as_f64().is_none_or(|v| n >= v)
                && schema["maximum"].as_f64().is_none_or(|v| n <= v),
            INVALID_ARGUMENTS
        );
    }
    Ok(())
}
fn check_len(schema: &Value, n: usize, min: &str, max: &str) -> Result<()> {
    ensure!(
        schema[min].as_u64().is_none_or(|v| n as u64 >= v)
            && schema[max].as_u64().is_none_or(|v| n as u64 <= v),
        INVALID_ARGUMENTS
    );
    Ok(())
}
