//! Host memory admission for a managed GGUF process. A snapshot is an
//! estimate, not an allocation limit or a claim that the GPU has space.
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use windows_sys::Win32::System::ProcessStatus::{GetPerformanceInfo, PERFORMANCE_INFORMATION};

const UNKNOWN: &str = "Impossibile verificare la memoria disponibile su Windows";
pub(crate) const HEADROOM: u64 = 384 * 1024 * 1024;
const LOW_RAM: &str = "RAM libera inferiore alla stima. Riduci il contesto, scegli un modello più piccolo o libera memoria in Sistema.";
const LOW_COMMIT: &str =
    "Margine di commit di Windows inferiore alla stima. Chiudi altre app o riduci il contesto.";

#[derive(Clone, Copy)]
struct Available {
    ram: u64,
    commit: u64,
}

#[derive(Clone, Copy)]
struct Snapshot {
    free: Available,
    physical: u64,
    limit: u64,
}

// Every estimate includes HEADROOM. Keep an additional reserve on larger
// machines for the desktop and other applications. No allocation is made.
fn extra_reserve(physical: u64) -> u64 {
    (physical / 32)
        .min(2 * 1024 * 1024 * 1024)
        .saturating_sub(HEADROOM)
}

impl Available {
    fn from_pages(ram: u64, limit: u64, used: u64, page_size: u64) -> Result<Self> {
        ensure!(page_size > 0 && limit > 0, UNKNOWN);
        Ok(Self {
            ram: ram.checked_mul(page_size).context(UNKNOWN)?,
            commit: limit
                .saturating_sub(used)
                .checked_mul(page_size)
                .context(UNKNOWN)?,
        })
    }

    fn admit(self, estimate: u64) -> Result<()> {
        ensure!(self.ram > estimate, LOW_RAM);
        ensure!(self.commit > estimate, LOW_COMMIT);
        Ok(())
    }
}

impl Snapshot {
    fn read() -> Result<Self> {
        let mut info = PERFORMANCE_INFORMATION::default();
        let bytes = std::mem::size_of::<PERFORMANCE_INFORMATION>() as u32;
        // SAFETY: the initialized Windows output struct remains valid throughout
        // this call. All counters are read only after the call succeeds.
        ensure!(
            unsafe { GetPerformanceInfo(&mut info, bytes) } != 0,
            UNKNOWN
        );
        let free = Available::from_pages(
            info.PhysicalAvailable as u64,
            info.CommitLimit as u64,
            info.CommitTotal as u64,
            info.PageSize as u64,
        )?;
        let physical = (info.PhysicalTotal as u64)
            .checked_mul(info.PageSize as u64)
            .context(UNKNOWN)?;
        let limit = (info.CommitLimit as u64)
            .checked_mul(info.PageSize as u64)
            .context(UNKNOWN)?;
        ensure!(physical > 0 && free.ram <= physical, UNKNOWN);
        Ok(Self {
            free,
            physical,
            limit,
        })
    }

    fn required(self, estimate: u64) -> u64 {
        estimate.saturating_add(extra_reserve(self.physical))
    }

    fn admit(self, estimate: u64) -> Result<()> {
        self.free.admit(self.required(estimate))
    }

    // Informational only. Launch independently checks the registered file
    // length under the runtime lock. Never trust display metadata for admission.
    fn preview(self, a: &Value) -> Option<Value> {
        let model = crate::models::digest_id(a.get("memoryModel")?.as_str()?).ok()?;
        let context = a.get("memoryContext")?.as_u64()?;
        let bytes = a.get("memoryBytes")?.as_u64()?;
        if !(512..=crate::store::MAX_CONTEXT).contains(&context) || bytes == 0 {
            return None;
        }
        let required = self.required(load_estimate(bytes, context));
        if required > (1u64 << 53) - 1 {
            return None;
        }
        let state = match (self.free.ram <= required, self.free.commit <= required) {
            (true, true) => "both",
            (true, false) => "ram",
            (false, true) => "commit",
            (false, false) => "ok",
        };
        Some(json!({"model":model,"context":context,"required":required,"state":state}))
    }
}

pub(crate) fn describe(status: &mut Value, args: &Value) {
    if let Ok(sample) = Snapshot::read() {
        // All figures in this panel share a single sample. The UI can keep
        // showing basic system information if Windows omits these counters.
        status["available"] = json!(sample.free.ram);
        status["total"] = json!(sample.physical);
        status["used"] = json!(sample.physical - sample.free.ram);
        status["commitAvailable"] = json!(sample.free.commit);
        status["commitLimit"] = json!(sample.limit);
        status["memoryReserve4k"] = json!(sample.required(load_estimate(0, 4096)));
        if let Some(preview) = sample.preview(args) {
            status["memoryCheck"] = preview;
        }
    }
}

// Match the host guard in the launcher. Allocation still requires a fresh
// check because the Windows commit budget can change independently of RAM.
pub(crate) fn usable_mib() -> Option<u64> {
    let s = Snapshot::read().ok()?;
    Some(
        s.free
            .ram
            .min(s.free.commit)
            .saturating_sub(extra_reserve(s.physical))
            / (1024 * 1024),
    )
}

pub(crate) fn has_room(estimate: u64) -> Result<bool> {
    Ok(Snapshot::read()?.admit(estimate).is_ok())
}

fn load_estimate(bytes: u64, context: u64) -> u64 {
    // Keep EDEN's 32 KiB/token planning allowance. Actual KV and workspace
    // sizes depend on the architecture. CUDA/Vulkan may offload to host RAM.
    // Credit neither unverified VRAM nor the old process before it exits.
    bytes
        .saturating_add(context.saturating_mul(32 * 1024))
        .saturating_add(HEADROOM)
}

pub(super) fn admit_load(bytes: u64, context: u64) -> Result<()> {
    Snapshot::read()?.admit(load_estimate(bytes, context))
}

pub(super) fn admit_reuse() -> Result<()> {
    // Already resident weights and context have been charged to the host.
    Snapshot::read()?.admit(HEADROOM)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn display_uses_the_same_reserve_and_decision_as_the_native_check() {
        let payload =
            json!({"memoryModel":"c".repeat(64),"memoryContext":4096,"memoryBytes":512_000_000});
        let extra = load_estimate(512_000_000, 4096);
        let physical = 64u64 << 30;
        let required = extra + extra_reserve(physical);
        for (ram, commit, expected) in [
            (required + 1, required + 1, "ok"),
            (required, required + 1, "ram"),
            (required + 1, required, "commit"),
            (required, required, "both"),
        ] {
            let sample = Snapshot {
                free: Available { ram, commit },
                physical,
                limit: physical,
            };
            let check = sample.preview(&payload).unwrap();
            assert_eq!(check["state"], expected);
            assert_eq!(check["required"], required);
            assert_eq!(sample.admit(extra).is_ok(), expected == "ok");
            let mut wide = payload.clone();
            wide["memoryContext"] = json!(1_048_576);
            assert_eq!(sample.preview(&wide).unwrap()["state"], "both");
            for (field, bad) in [
                ("memoryModel", json!("unregistered")),
                ("memoryContext", json!(0)),
                ("memoryContext", json!(i32::MAX as u64 + 1)),
                ("memoryBytes", json!(0)),
                ("memoryBytes", json!(u64::MAX)),
            ] {
                let mut invalid = payload.clone();
                invalid[field] = bad;
                assert!(sample.preview(&invalid).is_none());
            }
        }
    }

    #[test]
    fn windows_report_keeps_raw_values_and_omits_an_unrequested_estimate() {
        let mut status = json!({});
        describe(&mut status, &json!({}));
        assert!(
            status["commitLimit"].as_u64().unwrap() >= status["commitAvailable"].as_u64().unwrap()
        );
        assert_eq!(
            status["used"].as_u64().unwrap() + status["available"].as_u64().unwrap(),
            status["total"].as_u64().unwrap()
        );
        assert_eq!(
            status["memoryReserve4k"].as_u64().unwrap(),
            load_estimate(0, 4096) + extra_reserve(status["total"].as_u64().unwrap())
        );
        assert!(status.get("memoryCheck").is_none());
    }

    #[test]
    fn host_reserve_scales_without_double_counting_the_base() {
        let gib = 1024 * 1024 * 1024;
        assert_eq!(extra_reserve(8 * gib), 0);
        assert_eq!(extra_reserve(32 * gib) + HEADROOM, gib);
        assert_eq!(extra_reserve(64 * gib) + HEADROOM, 2 * gib);
        assert_eq!(extra_reserve(256 * gib) + HEADROOM, 2 * gib);
    }

    #[test]
    fn windows_page_counts_handle_exhaustion_and_invalid_counters() -> Result<()> {
        let counts = Available::from_pages(11, 17, 7, 4096)?;
        assert_eq!(counts.ram, 11 * 4096);
        assert_eq!(counts.commit, 10 * 4096);
        assert_eq!(Available::from_pages(11, 7, 17, 4096)?.commit, 0);
        assert!(Available::from_pages(11, 17, 7, 0).is_err());
        assert!(Available::from_pages(11, 0, 0, 4096).is_err());
        assert!(Available::from_pages(u64::MAX, 17, 7, 4096).is_err());
        assert!(Available::from_pages(11, u64::MAX, 7, 4096).is_err());
        Ok(())
    }

    #[test]
    fn a_successful_early_check_does_not_authorize_a_later_load() {
        let need = load_estimate(500_000_000, 4096);
        let early = Available {
            ram: need + 1,
            commit: need + 1,
        };
        assert!(early.admit(need).is_ok());
        let low_ram = Available { ram: need, ..early };
        let low_commit = Available {
            commit: need,
            ..early
        };
        assert_eq!(low_ram.admit(need).unwrap_err().to_string(), LOW_RAM);
        assert_eq!(low_commit.admit(need).unwrap_err().to_string(), LOW_COMMIT);
    }

    #[test]
    fn replacement_and_larger_context_are_not_free() {
        let bytes = 512 * 1024 * 1024;
        let small = load_estimate(bytes, 4096);
        let large = load_estimate(bytes, 8192);
        assert_eq!(small, bytes + 4096 * 32768 + HEADROOM);
        assert_eq!(large - small, 4096 * 32768);
        assert_eq!(load_estimate(u64::MAX, 8192), u64::MAX);
        assert_eq!(load_estimate(bytes, u64::MAX), u64::MAX);
        let host = Available {
            ram: small + 1,
            commit: small + 1,
        };
        assert!(host.admit(small).is_ok());
        assert!(host.admit(large).is_err());
        assert!(host.admit(load_estimate(bytes * 2, 4096)).is_err());
        let tight = Available {
            ram: HEADROOM + 1,
            commit: HEADROOM + 1,
        };
        assert!(tight.admit(HEADROOM).is_ok());
        assert!(tight.admit(small).is_err());
        assert!(Available { commit: 0, ..tight }.admit(HEADROOM).is_err());
    }
}
