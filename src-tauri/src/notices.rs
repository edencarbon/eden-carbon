//! Load only the two attribution files bundled beside the installed executable.
use crate::util::*;
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use std::fs;
use std::path::Path;

fn verified_inventory(base: &Path, version: &str) -> Result<Value> {
    let read = |name: &str| -> Result<String> {
        let file = base.join(name);
        checked_file(&file)?;
        ensure!(
            file.metadata()?.len() < 16 * 1024 * 1024,
            "Documento troppo grande"
        );
        Ok(fs::read_to_string(file)?)
    };
    let inventory: Value = serde_json::from_str(&read("inventory.json")?)?;
    ensure!(
        inventory["product"] == "EDEN Carbon" && inventory["version"] == version,
        "Inventario di un’altra versione"
    );
    let entries = inventory["components"]
        .as_array()
        .context("Inventario non disponibile")?;
    ensure!(
        !entries.is_empty() && entries.len() < 5000,
        "Inventario non disponibile"
    );
    let text = read("licenses.txt")?.replace("\r\n", "\n");
    let divider = format!("\n{}\n[", "=".repeat(72));
    let mut bodies = json!({});
    for part in text.split(&divider).skip(1) {
        let Some((id, body)) = part.split_once("]\n") else {
            continue;
        };
        let body = body.trim_end_matches('\n');
        ensure!(
            id.len() == 64 && hash(body.as_bytes()) == id,
            "Testo di licenza non verificato"
        );
        bodies[id] = json!(body);
    }
    for entry in entries {
        for field in ["ecosystem", "name", "version", "license", "source"] {
            required(entry, field, 4096)?;
        }
        let refs = entry["notices"].as_array().context("Licenza assente")?;
        ensure!(
            !refs.is_empty()
                && refs
                    .iter()
                    .all(|item| bodies[string(item, "textSha256")].is_string()),
            "Testo di licenza non verificato"
        );
    }
    Ok(json!({"components":entries,"bodies":bodies}))
}
pub fn installed() -> Result<Value> {
    let exe = std::env::current_exe()?;
    let base = exe.parent().context("Cartella non disponibile")?;
    if !base.join("inventory.json").is_file() && !base.join("licenses.txt").is_file() {
        return Ok(Value::Null);
    }
    verified_inventory(base, env!("CARGO_PKG_VERSION"))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn license_inventory_checks_version_and_each_notice() -> Result<()> {
        let d = tempfile::tempdir()?;
        let body = "Sample\nnotice";
        let key = hash(body.as_bytes());
        let inventory = json!({"product":"EDEN Carbon","version":"1.0","components":[{"ecosystem":"test","name":"Demo","license":"Demo","source":"Local","version":"2","notices":[{"file":"sample","textSha256":key}]}]});
        fs::write(d.path().join("inventory.json"), inventory.to_string())?;
        let file = d.path().join("licenses.txt");
        fs::write(
            &file,
            format!("Index\n{}\n[{key}]\n{body}\n\n", "=".repeat(72)),
        )?;
        assert_eq!(verified_inventory(d.path(), "1.0")?["bodies"][&key], body);
        assert!(verified_inventory(d.path(), "2.0").is_err());
        fs::write(
            &file,
            format!("Index\n{}\n[{key}]\nEdited\n", "=".repeat(72)),
        )?;
        assert!(verified_inventory(d.path(), "1.0").is_err());
        Ok(())
    }
    #[test]
    #[ignore = "Uses package inventory from a previously verified local release"]
    fn actual_bundled_inventory() -> Result<()> {
        let path = std::env::var_os("EDEN_TEST_NOTICES").context("Select a local test build")?;
        let result = verified_inventory(Path::new(&path), env!("CARGO_PKG_VERSION"))?;
        let count = result["components"].as_array().unwrap().len();
        let texts = result["bodies"].as_object().unwrap().len();
        eprintln!("{count} packages, {texts} unique license texts verified");
        assert!(count > 100 && texts > 50);
        Ok(())
    }
}
