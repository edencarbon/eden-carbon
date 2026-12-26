//! Studio drafts are private to the current project. Exports never accept
//! a destination path or command from a document or from the webview.
use crate::{Service, util::*};
use anyhow::{Context, Result, bail, ensure};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use rusqlite::params;
use serde_json::{Value, json};
use std::io::{Cursor, Read, Write};
use std::path::Path;
use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};

const FILE_LIMIT: usize = 64 * 1024 * 1024;
const DRAFT_LIMIT: usize = 8_000_000;

// Rebuild the archive from a narrow list of PNGs. Nothing from its metadata,
// directory structure or comments is copied into the exported sequence.
fn frame_archive(bytes: &[u8]) -> Result<Vec<u8>> {
    ensure!(
        bytes.len() <= FILE_LIMIT && bytes.starts_with(b"PK\x03\x04"),
        "Sequenza PNG non valida"
    );
    let mut input = ZipArchive::new(Cursor::new(bytes))?;
    let mut output = ZipWriter::new(Cursor::new(Vec::new()));
    let opt = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    ensure!(
        (1..=600).contains(&input.len()),
        "Scegli da 1 a 600 fotogrammi"
    );
    let mut total = 0_usize;
    let mut seen = std::collections::BTreeSet::new();
    for i in 0..input.len() {
        let file = input.by_index(i)?;
        let name = file.name().to_owned();
        let Some(number) = name
            .strip_prefix("frame-")
            .and_then(|n| n.strip_suffix(".png"))
        else {
            bail!("Nome del fotogramma non valido")
        };
        ensure!(
            (1..=6).contains(&number.len())
                && number.bytes().all(|n| n.is_ascii_digit())
                && seen.insert(number.parse::<u32>()?),
            "Nome del fotogramma non valido"
        );
        ensure!(
            file.is_file()
                && file.compression() == CompressionMethod::Stored
                && file.compressed_size() == file.size()
                && file.size() <= (FILE_LIMIT - total) as u64,
            "Sequenza PNG non valida"
        );
        let size = file.size() as usize;
        let mut frame = Vec::with_capacity(size);
        file.take(size as u64 + 1).read_to_end(&mut frame)?;
        ensure!(
            frame.len() == size && frame.ends_with(b"IEND\xaeB\x60\x82"),
            "Fotogramma incompleto"
        );
        validate_export("png", &frame)?;
        total += size;
        output.start_file(name, opt)?;
        output.write_all(&frame)?;
    }
    let data = output.finish()?.into_inner();
    ensure!(
        data.len() <= FILE_LIMIT,
        "Esportazione oltre il limite di 64 MiB"
    );
    Ok(data)
}

fn validate_export(format: &str, bytes: &[u8]) -> Result<()> {
    ensure!(
        !bytes.is_empty() && bytes.len() <= FILE_LIMIT,
        "Esportazione oltre il limite di 64 MiB"
    );
    let valid = match format {
        "png" => {
            bytes.starts_with(b"\x89PNG\r\n\x1a\n")
                && bytes.len() >= 33
                && &bytes[12..16] == b"IHDR"
        }
        "jpg" => bytes.starts_with(b"\xff\xd8\xff") && bytes.ends_with(b"\xff\xd9"),
        "webp" => bytes.starts_with(b"RIFF") && bytes.len() > 16 && &bytes[8..12] == b"WEBP",
        "webm" => {
            bytes.starts_with(&[0x1a, 0x45, 0xdf, 0xa3])
                && bytes.windows(4).take(128).any(|s| s == b"webm")
        }
        "glb" => {
            bytes.starts_with(b"glTF\x02\0\0\0")
                && bytes.len() >= 20
                && u32::from_le_bytes(bytes[8..12].try_into()?) as usize == bytes.len()
                && &bytes[16..20] == b"JSON"
        }
        "stl" => {
            let binary = bytes.len() >= 84
                && 84 + 50 * u32::from_le_bytes(bytes[80..84].try_into()?) as usize == bytes.len();
            binary
                || std::str::from_utf8(bytes).is_ok_and(|s| {
                    s.trim().starts_with("solid") && s.contains("endsolid") && !s.contains('\0')
                })
        }
        "obj" => std::str::from_utf8(bytes).is_ok_and(|s| {
            !s.contains('\0')
                && s.lines().any(|l| l.starts_with("v "))
                && s.lines().all(|l| {
                    let token = l.split_whitespace().next().unwrap_or("");
                    matches!(
                        token,
                        "" | "v"
                            | "vn"
                            | "vt"
                            | "vp"
                            | "g"
                            | "o"
                            | "l"
                            | "f"
                            | "p"
                            | "s"
                            | "usemtl"
                    ) || token.starts_with('#')
                })
        }),
        _ => bail!("Formato non disponibile"),
    };
    ensure!(valid, "Il contenuto non corrisponde al formato scelto");
    Ok(())
}
fn copy_out(path: &Path, format: &str, bytes: &[u8]) -> Result<()> {
    let frames;
    let bytes = if format == "zip" {
        frames = frame_archive(bytes)?;
        frames.as_slice()
    } else {
        validate_export(format, bytes)?;
        bytes
    };
    ensure!(
        path.extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case(format)),
        "Estensione non valida"
    );
    ensure!(
        path.file_name()
            .and_then(|s| s.to_str())
            .is_some_and(|s| !s.contains(':') && !s.starts_with('.')),
        "Nome file non valido"
    );
    ensure!(
        !path.try_exists()?,
        "Il file esiste già. Scegli un altro nome"
    );
    let parent = path.parent().context("Cartella non disponibile")?;
    space_ok(parent, bytes.len() as u64)?;
    let mut temp = tempfile::NamedTempFile::new_in(parent)?;
    temp.write_all(bytes)?;
    temp.as_file_mut().sync_all()?;
    temp.persist_noclobber(path)
        .context("Salvataggio non riuscito. Scegli un altro nome")?;
    Ok(())
}
impl Service {
    pub fn studio(&self, method: &str, a: &Value) -> Result<Value> {
        let p = id(a, "project")?;
        if method == "studio.save" {
            ensure_project(&*self.conn()?, p)?;
            let input = string(a, "data");
            ensure!(
                input.len() <= FILE_LIMIT.div_ceil(3) * 4,
                "Esportazione oltre il limite di 64 MiB"
            );
            let bytes = STANDARD.decode(input).context("Esportazione non valida")?;
            let format = string(a, "format");
            if format != "zip" {
                validate_export(format, &bytes)?;
            } else {
                ensure!(
                    bytes.len() <= FILE_LIMIT && bytes.starts_with(b"PK\x03\x04"),
                    "Sequenza PNG non valida"
                );
            }
            let Some(dest) = self
                .file_dialog()
                .set_title("Esporta una copia")
                .add_filter("EDEN Carbon", &[format])
                .set_file_name(format!("EDEN-{}.{}", now(), format))
                .save_file()
            else {
                return Ok(json!(false));
            };
            ensure_project(&*self.conn()?, p)?;
            copy_out(&dest, format, &bytes)?;
            return Ok(json!(true));
        }
        let kind = string(a, "type");
        ensure!(
            matches!(kind, "image" | "three" | "media"),
            "Tipo di bozza non valido"
        );
        let db = self.conn()?;
        ensure_project(&db, p)?;
        match method{
            "studio.recover"=>Ok(rows(&db,"SELECT modified AS at,data AS data_json FROM studio_drafts WHERE project=? AND kind=?",[p,kind])?.pop().unwrap_or(Value::Null)),
            "studio.draft"=>{
                let body=a.get("data").context("Bozza non valida")?;
                if body.is_null(){db.execute("DELETE FROM studio_drafts WHERE project=? AND kind=?",[p,kind])?;return Ok(Value::Null)}
                ensure!(body.is_object(),"Bozza non valida");
                let encoded=serde_json::to_string(body)?;
                ensure!(encoded.len()<DRAFT_LIMIT,"Documento troppo grande");
                let at=now();
                db.execute("INSERT INTO studio_drafts(project,kind,modified,data) VALUES(?,?,?,?) ON CONFLICT(project,kind) DO UPDATE SET data=excluded.data,modified=excluded.modified",params![p,kind,at,encoded])?;
                Ok(json!({"at":at}))
            }
            _=>bail!("Operazione non disponibile")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn zip_only_contains_numbered_png_frames() -> Result<()> {
        let make_zip = |names: &[&str], data: &[u8]| -> Result<Vec<u8>> {
            let mut z = ZipWriter::new(Cursor::new(Vec::<u8>::new()));
            let opt = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
            for name in names {
                z.start_file(*name, opt)?;
                z.write_all(data)?;
            }
            Ok(z.finish()?.into_inner())
        };
        let png=STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=")?;
        let names = ["frame-0001.png", "frame-0002.png"];
        assert!(frame_archive(&make_zip(&names, b"PK")?).is_err());
        for bad in [
            "../frame-2.png",
            "frame-0.bat",
            "frame-2.png.exe",
            "frame-000001.png",
        ] {
            assert!(frame_archive(&make_zip(&["frame-1.png", bad], &png)?).is_err());
        }
        let tmp = tempfile::tempdir()?;
        let path = tmp.path().join("sequence.zip");
        assert!(copy_out(&path, "zip", b"PK\x03\x04").is_err());
        assert!(!path.exists());
        let data = make_zip(&names, &png)?;
        copy_out(&path, "zip", &data)?;
        assert!(copy_out(&path, "zip", &data).is_err());
        assert_eq!(ZipArchive::new(std::fs::File::open(path)?)?.len(), 2);
        Ok(())
    }
    #[test]
    fn scoped_drafts_and_lightweight_snapshot() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let s = Service::open(
            temp.path().join("Dati"),
            temp.path().join("engine"),
            false,
            Box::new(|_| {}),
        )?;
        let state = s.snapshot()?;
        let p = string(&state, "project");
        let other = state["projects"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["id"] != p)
            .unwrap();
        let data = json!({"version":1,"type":"image","source":"metadataOnlyOnDemand"});
        let req = json!({"project":p,"type":"image","data":data});
        s.dispatch("studio.draft", &req)?;
        assert_eq!(s.dispatch("studio.recover", &req)?["data"], data);
        assert_eq!(
            s.dispatch("studio.recover", &json!({"project":p,"type":"three"}))?,
            Value::Null
        );
        assert_eq!(
            s.dispatch(
                "studio.recover",
                &json!({"project":other["id"],"type":"image"})
            )?,
            Value::Null
        );
        assert!(
            s.dispatch(
                "studio.draft",
                &json!({"project":p,"type":"unknown","data":{}})
            )
            .is_err()
        );
        let saved = s.store(
            "object.save",
            &json!({"project":p,"kind":"studio","name":"Board","data":data}),
        )?;
        assert_eq!(
            s.snapshot()?["objects"][0]["data"],
            json!({"type":"image","version":1})
        );
        assert_eq!(
            s.store("object.read", &json!({"project":p,"id":saved["id"]}))?["data"],
            data
        );
        s.dispatch(
            "studio.draft",
            &json!({"project":p,"type":"image","data":null}),
        )?;
        assert!(s.dispatch("studio.recover", &req)?.is_null());
        s.close();
        Ok(())
    }
    #[test]
    fn permitted_formats_and_no_overwrite() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let path = tmp.path().join("mesh.obj");
        let content = b"v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n";
        assert!(validate_export("png", content).is_err());
        assert!(validate_export("obj", b"mtllib foo\nv 0 0 1").is_err());
        assert!(validate_export("exe", b"xyz").is_err());
        assert!(copy_out(&tmp.path().join("test.bat"), "obj", content).is_err());
        copy_out(&path, "obj", content)?;
        assert!(copy_out(&path, "obj", b"v 9 9 9\n").is_err());
        assert_eq!(std::fs::read(path)?, content);
        Ok(())
    }
}
