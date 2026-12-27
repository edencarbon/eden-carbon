//! Recover only a pinned vision file with a matching receipt in this profile.
//! A completed download may have subsequently disappeared from disk.
use super::*;
use crate::{
    qwenvision::{PROJECTOR_ID, TEXT_ID, check_projector_receipt},
    vision::{DETECTOR_ID, check_detector_receipt},
};

#[cfg(test)]
mod tests;

pub(super) fn supported(mid: &str) -> bool {
    matches!(mid, PROJECTOR_ID | DETECTOR_ID)
}

// Bind the reviewed state to the request even if two transitions have the
// same timestamp. A completed receipt alone is never evidence of absence.
pub(super) fn receipt(db: &Connection, mid: &str, missing: bool) -> Result<(Value, i64)> {
    ensure!(supported(mid), STALE);
    let (raw, bytes, updated): (String, i64, i64) = db
        .query_row(
            "SELECT meta,size,updated FROM transfers
             WHERE id=?1 AND ((?2 AND state='done' AND done=size)
                               OR (NOT ?2 AND state='removed' AND done=0))
               AND NOT EXISTS(SELECT 1 FROM models WHERE id=?1)",
            params![mid, missing],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .context(STALE)?;
    let item = parse(&raw);
    ensure!(
        item["id"] == mid
            && item["bytes"] == bytes
            && item["component"].is_null()
            && item["weightkit"].is_null()
            && item["ticket"].is_null()
            && updated > 0,
        STALE
    );
    match mid {
        PROJECTOR_ID => check_projector_receipt(db, &item),
        DETECTOR_ID => check_detector_receipt(&item),
        _ => bail!(STALE),
    }
    .context(STALE)?;
    Ok((item, updated))
}

impl Service {
    pub(in crate::models::library) fn vision_restores(
        &self,
        missing: &[String],
    ) -> Result<Vec<Value>> {
        let mut offers = Vec::new();
        for (mid, kind) in [(PROJECTOR_ID, "qwen"), (DETECTOR_ID, "omni")] {
            if (mid == PROJECTOR_ID && missing.iter().any(|id| id == TEXT_ID))
                || self.transfers.lock().unwrap().contains_key(mid)
            {
                continue;
            }
            // The inventory can also mark incomplete or inaccessible files as
            // missing. Only an absent target AND absent partial permit a retry.
            // Release the database before inspecting the destination.
            let missing_file = missing.iter().any(|id| id == mid);
            let Ok((item, updated)) = receipt(&*self.conn()?, mid, missing_file) else {
                continue;
            };
            if self.package_slot(&item, false).is_ok() {
                let mut offer = json!({
                    "id":mid, "kind":kind, "updated":updated, "repo":item["repo"],
                    "revision":item["revision"], "file":item["file"],
                    "bytes":item["bytes"], "license":item["license"]
                });
                if missing_file {
                    offer["missing"] = json!(true);
                }
                offers.push(offer);
            }
        }
        Ok(offers)
    }
}
