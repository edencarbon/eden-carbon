//! Resume a model after a process exit between writing the last byte,
//! publishing the file, registering a GGUF and recording completion.
//! A local queue item can fail validation but can never fall back to HTTP.
use super::*;
use crate::storage::relocate::pin_directories;
use std::os::windows::ffi::OsStrExt;
use windows_sys::Win32::Storage::FileSystem::{MOVEFILE_WRITE_THROUGH, MoveFileExW};

#[cfg(test)]
mod tests;

const MIXED: &str = "Sono presenti sia il file finale sia quello parziale. Controlla la cartella prima di procedere.";
const INCOMPLETE: &str =
    "La copia locale è incompleta. Usa Riprendi per scaricare i dati mancanti.";
const DAMAGED: &str = "La copia parziale non supera la verifica. Annulla il download e ricomincia.";
const OCCUPIED: &str =
    "Destinazione occupata o non accessibile. Controlla i file locali e riprova.";

fn absent(path: &Path) -> Result<bool> {
    match path.symlink_metadata() {
        Ok(meta) => {
            ensure!(
                meta.is_file()
                    && meta.file_attributes() & (0x400 | 0x1000 | 0x40000 | 0x400000) == 0,
                OCCUPIED
            );
            Ok(false)
        }
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(true),
        Err(e) => Err(e).context(OCCUPIED),
    }
}

// Both names are derived from the validated record, in the same pinned
// directory. Never replace a file that arrived after the last inspection.
pub(in crate::models) fn publish_model(source: &Path, target: &Path) -> Result<()> {
    ensure!(
        source.parent() == target.parent() && source.extension().is_some_and(|s| s == "part"),
        INVALID
    );
    checked_file(source)?;
    let from: Vec<u16> = source.as_os_str().encode_wide().chain([0]).collect();
    let to: Vec<u16> = target.as_os_str().encode_wide().chain([0]).collect();
    // SAFETY: NUL-terminated UTF-16 paths remain alive for the call.
    // MOVEFILE_REPLACE_EXISTING and MOVEFILE_COPY_ALLOWED are both absent.
    ensure!(
        unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), MOVEFILE_WRITE_THROUGH) } != 0,
        OCCUPIED
    );
    Ok(())
}

fn identity(file: &fs::File) -> Result<(u32, u32, u32)> {
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the live file owns this handle and info is an initialized output buffer.
    ensure!(
        unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } != 0
            && info.nNumberOfLinks == 1
            && (info.nFileIndexHigh != 0 || info.nFileIndexLow != 0),
        INVALID
    );
    Ok((
        info.dwVolumeSerialNumber,
        info.nFileIndexHigh,
        info.nFileIndexLow,
    ))
}

impl Service {
    // Cancelling a download removes its .part and preserves a final model
    // that may have appeared just before the process was interrupted. Only
    // that final name can qualify for recovery. Never open a partial here.
    pub(super) fn guard_cancelled_publication(&self, item: &Value) -> Result<Vec<fs::File>> {
        let mid = digest_id(string(item, "id"))?;
        ensure!(ordinary_model(item), INVALID);
        let (target, partial) = if item["external"] == true {
            let path = self.model_package_path(item)?;
            let part = path.with_file_name(format!("{mid}.part"));
            (path, part)
        } else {
            let path = self.root.join("Modelli").join(format!("{mid}.gguf"));
            let part = path.with_extension("part");
            (path, part)
        };
        let pins = pin_directories(target.parent().context(OCCUPIED)?)?;
        ensure!(!absent(&target)? && absent(&partial)?, STALE);
        Ok(pins)
    }

    fn published_copy(&self, item: &Value, target: &Path) -> Result<Option<Local>> {
        ensure!(ordinary_model(item), INVALID);
        if item["external"] == true {
            ensure!(self.model_package_path(item)? == target, INVALID);
            return if absent(target)? {
                Ok(None)
            } else {
                self.local_model(item).context(OCCUPIED).map(Some)
            };
        }
        // The journal must be consulted even if a stale primary still exists.
        // An unavailable active secondary drive is never treated as absence.
        let mid = string(item, "id");
        let primary_or_active = self.import_location(mid)?;
        if primary_or_active.existing() {
            return Ok(Some(Local::Text(primary_or_active)));
        }
        ensure!(
            !self
                .conn()?
                .has_row("SELECT 1 FROM models WHERE id=?", [mid])?,
            OCCUPIED
        );
        Ok(None)
    }

    pub(in crate::models) fn ensure_unpublished(&self, item: &Value, target: &Path) -> Result<()> {
        ensure!(self.published_copy(item, target)?.is_none(), OCCUPIED);
        Ok(())
    }

    pub(in crate::models) fn prepare_model_transfer(
        &self,
        item: &Value,
        intent: Intent,
        target: &Path,
        partial: &Path,
    ) -> Result<(u64, Option<LocalCopy>)> {
        let _pins = pin_directories(target.parent().context(OCCUPIED)?)?;
        let bytes = item["bytes"].as_u64().context(INVALID)?;
        let no_partial = absent(partial)?;
        if let Some(file) = self.published_copy(item, target)? {
            ensure!(no_partial, MIXED);
            file.reader(bytes).context(INVALID)?;
            return Ok((bytes, Some(LocalCopy::Published)));
        }
        let count = if no_partial {
            0
        } else {
            partial_length(partial)?
        };
        ensure!(count <= bytes, DAMAGED);
        if count == bytes {
            let file = Local::Package(locked_local_input(partial).context(OCCUPIED)?);
            file.reader(bytes)?;
            return Ok((count, Some(LocalCopy::Partial)));
        }
        ensure!(intent != Intent::Recheck, INCOMPLETE);
        Ok((count, None))
    }

    pub(in crate::models) fn recheck_model_transfer(
        &self,
        item: &Value,
        source: LocalCopy,
        flag: &AtomicU8,
        target: &Path,
        partial: &Path,
    ) -> Result<()> {
        let _pins = pin_directories(target.parent().context(OCCUPIED)?)?;
        let (bytes, current) =
            self.prepare_model_transfer(item, Intent::Recheck, target, partial)?;
        ensure!(current == Some(source), STALE);
        let mid = string(item, "id");
        let stopped = || self.transfer_stopped(flag, true);
        ensure!(!stopped(), STOPPED);
        self.transfer_update(item, bytes, "checking", "Verifica integrità", 0.)?;
        let mut file = match source {
            LocalCopy::Published => self.local_model(item)?,
            LocalCopy::Partial => Local::Package(locked_local_input(partial).context(OCCUPIED)?),
        };
        let reader = file.reader(bytes)?;
        let reason = if source == LocalCopy::Partial {
            DAMAGED
        } else {
            INVALID
        };
        ensure!(
            self.hash_model_until(reader, bytes, stopped)? == mid,
            reason
        );
        let info = if item["external"] == true {
            None
        } else {
            let path = match &file {
                Local::Text(t) => t.path(),
                Local::Package(_) => partial,
            };
            Some(gguf::inspect(path)?)
        };
        ensure!(!stopped(), STOPPED);
        if source == LocalCopy::Partial {
            let before = identity(reader)?;
            self.ensure_unpublished(item, target)?;
            drop(file);
            publish_model(partial, target)?;
            file = self.local_model(item)?;
            ensure!(identity(file.reader(bytes)?)? == before, INVALID);
        }
        // Keep the validated file locked through both DB updates. An exit at
        // either line leaves a verifiable published file for the next resume.
        ensure!(!stopped(), STOPPED);
        if let Some(info) = info {
            self.register(mid, string(item, "name"), string(item, "repo"), &info)?;
        }
        self.transfer_update(item, bytes, "done", "Copia verificata", 0.)?;
        drop(file);
        Ok(())
    }
}
