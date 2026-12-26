//! Only machine-installed offline Microsoft Windows SAPI voices and recognizers.
//! Never resolve a caller-provided moniker, registry path, executable or URL.
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use winreg::{
    RegKey,
    enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY},
};

#[derive(Clone, Debug)]
pub(super) struct Engine {
    pub(super) id: String,
    pub(super) token: String,
    pub(super) lang: &'static str,
    pub(super) name: String,
    pub(super) mode: &'static str,
}

fn language(lcid: u16) -> &'static str {
    match lcid & 1023 {
        16 => "it",
        9 => "en",
        10 => "es",
        12 => "fr",
        7 => "de",
        _ => "und",
    }
}
impl Engine {
    pub(super) fn public(&self) -> Value {
        json!({"id":self.id,"name":self.name,"lang":self.lang,"mode":self.mode})
    }
}
fn load(root: &RegKey, category: &str, name: &str, mode: &'static str) -> Option<Engine> {
    if !name
        .bytes()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.'))
        || name.len() > 100
    {
        return None;
    }
    let valid = match mode {
        "voice" => name.starts_with("TTS_MS_") || name.starts_with("MSTTS_V"),
        "dictation" => name.starts_with("MS-") && name.contains("-DESK"),
        _ => false,
    };
    if !valid || name.to_uppercase().contains("ONLINE") {
        return None;
    }
    let installed = root
        .open_subkey_with_flags(name, KEY_READ | KEY_WOW64_64KEY)
        .ok()?;
    let attributes = installed
        .open_subkey_with_flags("Attributes", KEY_READ | KEY_WOW64_64KEY)
        .ok()?;
    if attributes.get_value::<String, _>("Vendor").ok()?.trim() != "Microsoft" {
        return None;
    }
    let info = attributes.get_value::<String, _>("Language").ok()?;
    let lcid = u16::from_str_radix(info.split(';').next()?.trim(), 16).ok()?;
    let lang = language(lcid);
    let title: String = attributes.get_value("Name").ok()?;
    if title.is_empty() || title.len() > 160 || title.chars().any(|c| c.is_control()) {
        return None;
    }
    let path = format!(r"HKEY_LOCAL_MACHINE\{category}\{name}");
    let key = format!("{:x}", Sha256::digest(path.as_bytes()));
    Some(Engine {
        id: key,
        token: path,
        lang,
        name: title,
        mode,
    })
}
pub(super) fn list() -> Vec<Engine> {
    let root = RegKey::predef(HKEY_LOCAL_MACHINE);
    let mut result = Vec::new();
    for (category, mode) in [
        (r"SOFTWARE\Microsoft\Speech\Voices\Tokens", "voice"),
        (r"SOFTWARE\Microsoft\Speech_OneCore\Voices\Tokens", "voice"),
        (r"SOFTWARE\Microsoft\Speech\Recognizers\Tokens", "dictation"),
    ] {
        let Ok(key) = root.open_subkey_with_flags(category, KEY_READ | KEY_WOW64_64KEY) else {
            continue;
        };
        for name in key.enum_keys().take(128).flatten() {
            if let Some(engine) = load(&key, category, &name, mode) {
                result.push(engine)
            }
        }
    }
    result
}
