//! Bound the active working set for Basalt v2 Mistral 5 Nano packs. The
//! launcher owns the limits. Neither a filename nor a webview flag can opt a
//! dense model into offload. Recheck the layout on the SHA-256 locked handle.
use super::{Plan, RESERVE};
use anyhow::{Result, ensure};
use serde::Deserialize;
use std::io::{Read, Seek, SeekFrom};

// Advertising the architecture's full window must not enlarge the
// suggested manual start or an existing project grant.
pub(super) const DEFAULT_CONTEXT: u64 = 100_000;
pub(super) const MODEL_CONTEXT: u64 = 1_048_576;
pub(super) const CONTEXT: u64 = MODEL_CONTEXT;
pub(super) const PARALLEL: u64 = 1;
pub(super) const HOST_START_MIB: u64 = 34 * 1024;
pub(super) const HOST_RESERVE_MIB: u64 = 12 * 1024;
pub(super) const WATCHDOG_MIB: u64 = 9 * 1024;
pub(super) const CHECKPOINT_MIB: u64 = 1024;
const EXPERTS: u64 = 49_627_004_928;
const GIB: u64 = 1 << 30;

pub(super) fn check(plan: &Plan) -> Result<()> {
    // The pinned 0.12 engine includes the Mistral 5 long-prefix fix (#4180).
    // Only the checked architecture can use this single-slot memory plan.
    ensure!(
        super::CONTEXTS.contains(&plan.context)
            && plan.context <= CONTEXT
            && plan.parallel == PARALLEL
            && matches!(plan.reasoning.as_str(), "none" | "high"),
        "Per Mistral 5 Nano scegli una finestra fino a 1.048.576 token, una richiesta e ragionamento basso o alto"
    );
    Ok(())
}

// The Windows job includes the Python host, the CUDA worker and private
// buffers. Take the smaller of RAM and commit after EDEN's own reserve.
// Leave the tier placement to Basalt, including its Windows page-lock cap.
pub(super) fn host_limit_mib(usable: u64) -> Result<u64> {
    ensure!(
        usable >= HOST_START_MIB,
        "Memoria di sistema insufficiente per avviare o mantenere il motore"
    );
    Ok((usable - HOST_RESERVE_MIB).min(56 * 1024))
}

// Basalt's Mistral 5 int8 cache uses about 6.4 KB per position. Budget
// 8 KiB for growth above the original 8K single-slot startup estimate.
// This is an admission floor. The adaptive expert cache uses spare VRAM.
pub(super) fn required(context: u64) -> u64 {
    16 * 1024 + RESERVE + (context.saturating_sub(8192) * 8).div_ceil(1024)
}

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
    fn hybrid_windows_have_a_bounded_kv_cost_and_one_slot() {
        let mut plan = Plan {
            id: "a".repeat(64),
            parallel: 1,
            context: 8192,
            reasoning: "high".into(),
        };
        for context in [
            8192, 16384, 32768, 65536, 100000, 131072, 262144, 524288, 1048576,
        ] {
            plan.context = context;
            assert!(Plan::read(&plan.save()).is_ok());
            assert!(check(&plan).is_ok());
        }
        assert_eq!(required(8192), 16 * 1024 + RESERVE);
        assert_eq!(required(100000) - required(8192), 718);
        assert_eq!(required(1048576) - required(8192), 8128);
        plan.parallel = 6;
        assert!(check(&plan).is_err());
        plan.parallel = 1;
        for context in [0, 16385, 100001, 1048575, 1048577] {
            plan.context = context;
            assert!(Plan::read(&plan.save()).is_err());
            assert!(check(&plan).is_err());
        }
        plan.context = 1048576;
        plan.reasoning = "medium".into();
        assert!(check(&plan).is_err());
    }

    #[test]
    fn resident_budget_keeps_windows_headroom_and_grows_with_available_ram_and_commit() {
        assert!(host_limit_mib(HOST_START_MIB - 1).is_err());
        for free in [34, 40, 46, 64, 128] {
            let usable = free * 1024;
            let ceiling = host_limit_mib(usable).unwrap();
            assert!(ceiling + HOST_RESERVE_MIB <= usable);
            assert!(ceiling <= 56 * 1024);
        }
        assert_eq!(host_limit_mib(46 * 1024).unwrap(), 34 * 1024);
    }
}
