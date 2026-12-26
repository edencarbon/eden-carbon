use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};

pub(super) fn suffix(kind: &str) -> Result<&str> {
    match kind {
        "text" => Ok("txt"),
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "pdf" => Ok(kind),
        _ => bail!("Formato allegato non ammesso"),
    }
}
pub(super) fn valid(kind: &str, data: &[u8]) -> bool {
    if data.is_empty() || data.len() > MAX_ASSET {
        return false;
    }
    match kind {
        "text" => {
            data.len() <= 1_000_000 && !data.contains(&0) && std::str::from_utf8(data).is_ok()
        }
        "png" => data.starts_with(b"\x89PNG\r\n\x1a\n"),
        "jpg" | "jpeg" => data.starts_with(b"\xff\xd8\xff"),
        "gif" => data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a"),
        "webp" => data.starts_with(b"RIFF") && data.get(8..12) == Some(b"WEBP"),
        "pdf" => data.starts_with(b"%PDF-"),
        _ => false,
    }
}
pub(crate) fn asset_name(record: &Value) -> Result<String> {
    Ok(format!(
        "{}.{}",
        id(record, "id")?,
        suffix(string(record, "kind"))?
    ))
}
pub(super) fn attachment_bytes(dir: &Path, a: &Value) -> Result<Vec<u8>> {
    let path = dir.join(asset_name(a)?);
    checked_file(&path)?;
    ensure!(
        path.metadata()?.len() <= MAX_ASSET as u64,
        "Allegato troppo grande"
    );
    let bytes = fs::read(path)?;
    ensure!(
        valid(string(a, "kind"), &bytes) && hash(&bytes) == a["hash"],
        "Allegato modificato"
    );
    Ok(bytes)
}
pub(crate) fn encode_attachment(dir: &Path, a: &mut Value) -> Result<()> {
    let bytes = attachment_bytes(dir, a)?;
    if a["kind"] == "text" {
        a["text"] = json!(String::from_utf8(bytes)?);
    } else {
        a["base64"] = json!(STANDARD.encode(bytes));
    }
    Ok(())
}
pub(crate) fn decode_attachment(f: &Value) -> Result<Vec<u8>> {
    let kind = string(f, "kind");
    let bytes = if kind == "text" {
        string(f, "text").as_bytes().to_vec()
    } else {
        suffix(kind)?;
        let text = required(f, "base64", MAX_ASSET.div_ceil(3) * 4)?;
        STANDARD.decode(text).context("Allegato non valido")?
    };
    ensure!(valid(kind, &bytes), "Allegato non valido");
    Ok(bytes)
}
