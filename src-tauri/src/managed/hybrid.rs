//! Bound the active working set for Basalt v2 Mistral 5 Nano packs. The
//! launcher owns the limits. Neither a filename nor a webview flag can opt a
//! dense model into offload. Recheck the layout on the SHA-256 locked handle.
use super::{Plan, RESERVE};
use anyhow::{Result, ensure};
use serde::Deserialize;
use std::io::{Read, Seek, SeekFrom};

pub(super) const CONTEXT: u64 = 8192;
pub(super) const PARALLEL: u64 = 1;
pub(super) const HOST_START_MIB: u64 = 34 * 1024;
pub(super) const HOST_RESERVE_MIB: u64 = 18 * 1024;
const EXPERTS: u64 = 49_627_004_928;
const GIB: u64 = 1 << 30;

pub(super) fn check(plan: &Plan) -> Result<()> {
    // Basalt 0.11.0 predates upstream #4180. Stay below the sampled-key
    // path at 16,384 positions, including any reused prefix. Do not silently
    // downsize a prior grant, a restoration or a stale UI request.
    ensure!(
        plan.context == CONTEXT && plan.parallel == PARALLEL,
        "Per Mistral 5 Nano usa 8K di contesto e una richiesta alla volta"
    );
    Ok(())
}

// Minimum available VRAM, not an upper bound on the adaptive expert cache.
// 16 GiB covers the non-expert pack, workspace, prompt staging and one
// 8K session. Basalt can spend additional free VRAM above the same reserve.
pub(super) const GPU_START_MIB: u64 = 16 * 1024 + RESERVE;

fn number(bytes: &[u8]) -> Option<u64> {
    Some(u64::from_le_bytes(bytes.try_into().ok()?))
}

// The converter puts format, version, name and arch first. Stop there. A
// normal meta section is several MiB long and status is polled repeatedly.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Metadata<'a> {
    format: &'a str,
    version: u64,
    #[serde(rename = "name")]
    _name: String,
    arch: &'a str,
}

fn mistral_prefix(buf: &[u8]) -> bool {
    // Parse only a complete object prefix with these four fields. Don't
    // require serde to consume the (many MiB of) trailing tensor entries.
    for (index, _) in buf
        .iter()
        .enumerate()
        .filter(|(_, b)| **b == b',' || **b == b'}')
        .take(8)
    {
        let mut prefix = buf[..index].to_vec();
        prefix.push(b'}');
        if let Ok(meta) = serde_json::from_slice::<Metadata<'_>>(&prefix) {
            return meta.format == "basalt" && meta.version == 2 && meta.arch == "mistral5";
        }
    }
    false
}

pub(super) fn nano(input: &mut (impl Read + Seek), bytes: u64) -> bool {
    if !(EXPERTS + 7 * GIB..=EXPERTS + 10 * GIB).contains(&bytes) {
        return false;
    }
    inspect(input, bytes).unwrap_or(false)
}

fn inspect(input: &mut (impl Read + Seek), bytes: u64) -> Option<bool> {
    let mut header = [0; 64];
    input.seek(SeekFrom::Start(0)).ok()?;
    input.read_exact(&mut header).ok()?;
    if &header[..12] != b"BASALTMF\x02\0\0\0" || number(&header[16..24])? != bytes {
        return None;
    }
    let count = u32::from_le_bytes(header[12..16].try_into().ok()?) as u64;
    if !(3..=32).contains(&count) {
        return None;
    }
    let mut experts = false;
    let mut dense = false;
    let mut meta = None;
    let mut end = 64 + count * 128;
    for _ in 0..count {
        let mut block = [0; 128];
        input.read_exact(&mut block).ok()?;
        let name = block[..64].split(|b| *b == 0).next()?;
        let offset = number(&block[64..72])?;
        let length = number(&block[72..80])?;
        if offset < end || length == 0 {
            return None;
        }
        end = offset.checked_add(length)?;
        if end > bytes {
            return None;
        }
        match name {
            b"experts" if !experts && length == EXPERTS => experts = true,
            b"gguf" if !dense && (7 * GIB..=10 * GIB).contains(&length) => dense = true,
            b"meta" if meta.is_none() => meta = Some((offset, length)),
            b"experts" | b"gguf" | b"meta" => return None,
            _ => {}
        }
    }
    let (offset, length) = meta?;
    if !experts || !dense || end != bytes {
        return None;
    }
    let mut buf = [0; 1024];
    let size = length.min(buf.len() as u64) as usize;
    input.seek(SeekFrom::Start(offset)).ok()?;
    input.read_exact(&mut buf[..size]).ok()?;
    Some(mistral_prefix(&buf[..size]))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;
    fn fixture(arch: &str) -> (Vec<u8>, u64) {
        // Put metadata first so no multi-GB allocation or sparse file is needed.
        let mut pack = vec![0u8; 1024];
        let bytes = 1024 + EXPERTS + 8 * GIB;
        pack[..12].copy_from_slice(b"BASALTMF\x02\0\0\0");
        pack[12..16].copy_from_slice(&3u32.to_le_bytes());
        pack[16..24].copy_from_slice(&bytes.to_le_bytes());
        for (i, (tag, offset, length)) in [
            ("meta", 512, 512),
            ("experts", 1024, EXPERTS),
            ("gguf", 1024 + EXPERTS, 8 * GIB),
        ]
        .into_iter()
        .enumerate()
        {
            let at = 64 + 128 * i;
            pack[at..at + tag.len()].copy_from_slice(tag.as_bytes());
            pack[at + 64..at + 72].copy_from_slice(&offset.to_le_bytes());
            pack[at + 72..at + 80].copy_from_slice(&length.to_le_bytes());
        }
        let doc = format!(
            r#"{{"format":"basalt","version":2,"name":"fixture","arch":"{arch}","tensors":["#
        );
        pack[512..512 + doc.len()].copy_from_slice(doc.as_bytes());
        (pack, bytes)
    }

    #[test]
    fn only_a_bounded_mistral_pack_uses_the_expert_tier() {
        let (valid, bytes) = fixture("mistral5");
        assert!(nano(&mut Cursor::new(&valid), bytes));
        assert!(!nano(&mut Cursor::new(&valid), bytes - 1));
        assert!(!nano(&mut Cursor::new(&valid[..514]), bytes));
        assert!(!nano(&mut Cursor::new(fixture("museglimmer").0), bytes));
        for offset in [0, 8, 12, 16, 64, 128, 192, 256, 264, 390, 392, 523] {
            let mut bad = valid.clone();
            bad[offset] ^= 0xff;
            assert!(!nano(&mut Cursor::new(bad), bytes), "offset {offset}");
        }
    }
    #[test]
    fn stale_multi_slot_or_long_plans_cannot_reach_the_worker() {
        let mut plan = Plan {
            id: "a".repeat(64),
            parallel: 1,
            context: CONTEXT,
            reasoning: "high".into(),
        };
        assert!(check(&plan).is_ok());
        plan.parallel = 6;
        assert!(check(&plan).is_err());
        plan.parallel = 1;
        plan.context = 16384;
        assert!(check(&plan).is_err());
    }
}
