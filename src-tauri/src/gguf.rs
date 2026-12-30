//! Bounded metadata reader. Model acceptance still requires the managed engine to load it.
use crate::util::checked_file;
use anyhow::{Context, Result, bail, ensure};
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::{fs::File, path::Path};

fn word<const N: usize>(r: &mut impl Read) -> Result<[u8; N]> {
    let mut b = [0; N];
    r.read_exact(&mut b)
        .context("Intestazione GGUF incompleta")?;
    Ok(b)
}
fn u32le(r: &mut impl Read) -> Result<u32> {
    Ok(u32::from_le_bytes(word(r)?))
}
fn u64le(r: &mut impl Read) -> Result<u64> {
    Ok(u64::from_le_bytes(word(r)?))
}
fn text(r: &mut impl Read, max: u64) -> Result<String> {
    let n = u64le(r)?;
    ensure!(n <= max, "Stringa GGUF troppo lunga");
    let mut b = vec![0; n as usize];
    r.read_exact(&mut b)?;
    Ok(String::from_utf8(b).context("Metadati GGUF non UTF-8")?)
}
fn advance(r: &mut (impl Read + Seek), kind: u32, count: u64) -> Result<()> {
    ensure!(count <= 10_000_000, "Troppi elementi nei metadati");
    if kind == 8 {
        for _ in 0..count {
            let n = u64le(r)?;
            ensure!(n <= 16_000_000, "Metadati non validi");
            r.seek_relative(n as i64)?;
        }
    } else {
        let width = match kind {
            0 | 1 | 7 => 1,
            2 | 3 => 2,
            4..=6 => 4,
            10..=12 => 8,
            _ => bail!("Tipo GGUF non supportato"),
        };
        r.seek_relative((width * count) as i64)?;
    }
    Ok(())
}
pub struct Info {
    pub arch: String,
    pub context: u64,
    pub bytes: u64,
    pub quant: Option<String>,
}
pub fn inspect(p: &Path) -> Result<Info> {
    checked_file(p)?;
    let bytes = p.metadata()?.len();
    ensure!(
        (1024..=256 * 1024 * 1024 * 1024).contains(&bytes),
        "Dimensione GGUF non valida"
    );
    let mut r = BufReader::new(File::open(p)?);
    ensure!(
        &word::<4>(&mut r)? == b"GGUF" && matches!(u32le(&mut r)?, 2 | 3),
        "Seleziona un file GGUF v2 o v3"
    );
    let tensors = u64le(&mut r)?;
    let entries = u64le(&mut r)?;
    ensure!(
        (1..=1_000_000).contains(&tensors) && (1..=65536).contains(&entries),
        "Conteggi GGUF non validi"
    );
    let mut arch = String::new();
    let mut ctx = 0;
    let mut quant = None;
    for _ in 0..entries {
        let pos = r.stream_position()?;
        ensure!(
            pos < bytes && pos < 256 * 1024 * 1024,
            "Metadati GGUF fuori limite"
        );
        let key = text(&mut r, 1024)?;
        let ty = u32le(&mut r)?;
        if key == "general.architecture" && ty == 8 {
            arch = text(&mut r, 128)?;
        } else if key == "general.file_type" && ty == 4 {
            // llama.cpp b13665 include/llama.h enum llama_ftype. This is the
            // declared predominant type. A file can contain mixed tensors.
            let k = u32le(&mut r)? as usize;
            const TYPES: &[&str] = &[
                "F32",
                "F16",
                "Q4_0",
                "Q4_1",
                "",
                "",
                "",
                "Q8_0",
                "Q5_0",
                "Q5_1",
                "Q2_K",
                "Q3_K_S",
                "Q3_K_M",
                "Q3_K_L",
                "Q4_K_S",
                "Q4_K_M",
                "Q5_K_S",
                "Q5_K_M",
                "Q6_K",
                "IQ2_XXS",
                "IQ2_XS",
                "Q2_K_S",
                "IQ3_XS",
                "IQ3_XXS",
                "IQ1_S",
                "IQ4_NL",
                "IQ3_S",
                "IQ3_M",
                "IQ2_S",
                "IQ2_M",
                "IQ4_XS",
                "IQ1_M",
                "BF16",
                "",
                "",
                "",
                "TQ1_0",
                "TQ2_0",
                "MXFP4_MOE",
                "NVFP4",
                "Q1_0",
                "Q2_0",
                "F8_E4M3",
            ];
            quant = TYPES
                .get(k)
                .filter(|name| !name.is_empty())
                .map(|name| name.to_string());
        } else if key.ends_with(".context_length") && ty == 4 {
            ctx = u32le(&mut r)? as u64;
        } else if key == "split.count" && ty == 2 {
            ensure!(
                u16::from_le_bytes(word(&mut r)?) <= 1,
                "Unisci gli shard GGUF prima di importarli"
            );
        } else if ty == 9 {
            let inner = u32le(&mut r)?;
            let count = u64le(&mut r)?;
            advance(&mut r, inner, count)?;
        } else {
            advance(&mut r, ty, 1)?;
        }
    }
    ensure!(
        !arch.is_empty()
            && arch.len() < 64
            && arch
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
            && arch != "clip",
        "Architettura di testo assente"
    );
    ensure!(ctx >= 512, "Contesto dichiarato assente o insufficiente");
    let end = r.seek(SeekFrom::Current(0))?;
    ensure!(end + tensors * 20 < bytes, "File GGUF troncato");
    Ok(Info {
        arch,
        context: ctx.min(crate::store::MAX_CONTEXT),
        quant,
        bytes,
    })
}
