//! An explicit, fresh request for a removed vision asset uses the validated
//! receipt from this profile. It is neither a generic resume nor a new search.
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

pub(super) fn removed(db: &Connection, mid: &str) -> Result<(Value, i64)> {
    ensure!(supported(mid), STALE);
    let (raw, bytes, updated): (String, i64, i64) = db
        .query_row(
            "SELECT meta,size,updated FROM transfers
             WHERE id=?1 AND state='removed' AND done=0
               AND NOT EXISTS(SELECT 1 FROM models WHERE id=?1)",
            [mid],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .context(STALE)?;
    let item = parse(&raw);
    ensure!(
        item["id"] == mid
            && item["bytes"] == bytes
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
            // Never enumerate removed history or create a missing folder.
            // Release the database before checking the two destination names.
            let Ok((item, updated)) = removed(&*self.conn()?, mid) else {
                continue;
            };
            if self.package_slot(&item, false).is_ok() {
                offers.push(json!({
                    "id":mid, "kind":kind, "updated":updated, "repo":item["repo"],
                    "revision":item["revision"], "file":item["file"],
                    "bytes":item["bytes"], "license":item["license"]
                }));
            }
        }
        Ok(offers)
    }
}
