//! Both the Windows archive and the recipe weights use the same local queue.
//! A recovery item carries its source in memory. It never falls back to HTTP.
use super::super::weightkit::files::{absent, lock_local, partial_bytes};
use super::*;
use std::os::windows::fs::MetadataExt;

const INCOMPLETE: &str =
    "La copia locale è incompleta. Usa Riprendi per scaricare i dati mancanti.";
const MIXED: &str = "Sono presenti sia il file finale sia quello parziale. Controlla la cartella prima di procedere.";
const CORRUPT: &str = "La copia parziale non supera la verifica. Annulla il download e ricomincia.";
const MODIFIED: &str = "Copia modificata. Spostala dalla cartella prima di riprovare";

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Intent {
    Fresh,
    Resume,
    Recheck,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum LocalCopy {
    Published,
    Partial,
}

pub(crate) fn managed(item: &Value) -> bool {
    item["component"] == "comfypack" || item["weightkit"] == true
}

pub(super) struct Asset {
    pub(super) id: &'static str,
    pub(super) name: &'static str,
    pub(super) bytes: u64,
}

impl Asset {
    pub(super) fn from_item(item: &Value) -> Result<Self> {
        if item["component"] == "comfypack" {
            let pin = Pin::from_item(item)?;
            Ok(Self {
                id: pin.id,
                name: pin.name,
                bytes: pin.bytes,
            })
        } else {
            let weight = weightkit::pinned(item)?;
            Ok(Self {
                id: weight.sha256,
                name: weight.name,
                bytes: weight.bytes,
            })
        }
    }

    pub(super) fn check_partial(&self, path: &Path) -> Result<()> {
        let expected = format!("{}.part", self.id);
        ensure!(
            path.file_name().and_then(|s| s.to_str()) == Some(expected.as_str()),
            PART
        );
        Ok(())
    }

    pub(super) fn lock_pair(&self, target: &Path, partial: &Path) -> Result<Vec<File>> {
        self.check_partial(partial)?;
        ensure!(
            target.file_name().and_then(|s| s.to_str()) == Some(self.name)
                && partial.parent() == target.parent(),
            PART
        );
        lock_local(target.parent().context(STORAGE)?).context(STORAGE)
    }

    // The caller holds lock_pair. Check both names before any disk reservation,
    // before contacting the network and again after waiting for a queue slot.
    fn inspect(
        &self,
        intent: Intent,
        target: &Path,
        partial: &Path,
    ) -> Result<(u64, Option<LocalCopy>)> {
        if !absent(target).context(STORAGE)? {
            ensure!(absent(partial).context(PART)?, MIXED);
            ensure!(intent != Intent::Fresh, CONFLICT);
            let len = partial_bytes(target, self.bytes).context(MODIFIED)?;
            ensure!(len == self.bytes, MODIFIED);
            return Ok((len, Some(LocalCopy::Published)));
        }
        let len = partial_bytes(partial, self.bytes).context(PART)?;
        if len == self.bytes {
            return Ok((len, Some(LocalCopy::Partial)));
        }
        ensure!(intent != Intent::Recheck, INCOMPLETE);
        Ok((len, None))
    }

    fn recover(
        &self,
        source: LocalCopy,
        target: &Path,
        partial: &Path,
        verify: impl FnOnce(&Path) -> Result<bool>,
        publish: impl FnOnce() -> Result<()>,
        record: impl FnOnce() -> Result<()>,
    ) -> Result<()> {
        let _guards = self.lock_pair(target, partial)?;
        let (_, actual) = self.inspect(Intent::Recheck, target, partial)?;
        ensure!(actual == Some(source), PART);
        match source {
            LocalCopy::Published => {
                // Hold the final name stable until the recovered database
                // record is committed. A final copy is never rewritten.
                let _hold = crate::media::generated::locked_model(target).context(STORAGE)?;
                ensure!(verify(target)?, MODIFIED);
                record()
            }
            LocalCopy::Partial => {
                ensure!(verify(partial)?, CORRUPT);
                publish()?;
                record()
            }
        }
    }
}

// Read-only reporting after a failure. Never follow a link to compute progress.
pub(crate) fn observed_bytes(path: &Path, size: u64) -> Option<u64> {
    let m = path.symlink_metadata().ok()?;
    (m.is_file() && m.file_attributes() & 0x400 == 0 && m.len() <= size).then_some(m.len())
}

impl Service {
    // The queue owns this digest from admission through the final DB update.
    // No disk hash or directory lock is taken while holding the transfers map.
    pub(crate) fn prepare_comfy_transfer(
        &self,
        item: &Value,
        intent: Intent,
        target: &Path,
        partial: &Path,
    ) -> Result<(u64, Option<LocalCopy>)> {
        let asset = Asset::from_item(item)?;
        if item["component"] == "comfypack" {
            ensure!(super::super::inspect::VERSION == VERSION, BAD);
        }
        ensure!(
            !self.emergency.load(SeqCst) && !self.closing.load(SeqCst) && !self.paused.load(SeqCst),
            STOPPED
        );
        let _guards = asset.lock_pair(target, partial)?;
        if intent != Intent::Fresh || !absent(partial).context(PART)? {
            ensure!(
                self.conn()?.has_row(
                    "SELECT 1 FROM transfers WHERE id=? AND state IN ('paused','error')",
                    [asset.id],
                )?,
                "Download già terminato"
            );
            ensure!(&self.saved_download(asset.id).context(PART)? == item, PART);
        }
        asset.inspect(intent, target, partial)
    }

    pub(crate) fn verify_comfy_file(
        &self,
        item: &Value,
        path: &Path,
        flag: &AtomicU8,
        local: bool,
    ) -> Result<bool> {
        let asset = Asset::from_item(item)?;
        let mut input = crate::media::generated::locked_model(path).context(STORAGE)?;
        ensure!(files::regular_single_file(&input)? == asset.bytes, PART);
        let progress = |_| -> Result<()> {
            ensure!(!self.transfer_stopped(flag, local), STOPPED);
            Ok(())
        };
        if item["weightkit"] == true {
            weightkit::verify_cached(item, &mut input, progress)
        } else {
            files::stream(&mut input, None, asset.bytes, asset.id, progress)
        }
    }

    pub(crate) fn recover_comfy_file(
        &self,
        item: &Value,
        source: LocalCopy,
        flag: &AtomicU8,
        target: &Path,
        partial: &Path,
    ) -> Result<()> {
        let asset = Asset::from_item(item)?;
        asset.recover(
            source,
            target,
            partial,
            |path| {
                ensure!(!self.transfer_stopped(flag, true), STOPPED);
                self.transfer_update(item, asset.bytes, "checking", "Verifica integrità", 0.)?;
                let valid = self.verify_comfy_file(item, path, flag, true)?;
                ensure!(!self.transfer_stopped(flag, true), STOPPED);
                Ok(valid)
            },
            || self.publish_comfy_file(item, partial, target, flag, true),
            || self.transfer_update(item, asset.bytes, "done", "Copia verificata", 0.),
        )
    }

    pub(crate) fn publish_comfy_file(
        &self,
        item: &Value,
        partial: &Path,
        target: &Path,
        flag: &AtomicU8,
        local: bool,
    ) -> Result<()> {
        let asset = Asset::from_item(item)?;
        let _guards = files::protect(item, target, partial)?;
        ensure!(
            partial_bytes(partial, asset.bytes).context(PART)? == asset.bytes,
            PART
        );
        ensure!(!self.transfer_stopped(flag, local), STOPPED);
        if item["weightkit"] == true {
            self.publish_weight_cache(partial, target)
        } else {
            files::move_new(partial, target)
        }
    }
}

#[cfg(test)]
mod tests;
