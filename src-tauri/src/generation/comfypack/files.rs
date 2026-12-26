use super::super::weightkit::files::{absent, lock_local, partial_bytes};
use super::cache::Asset;
use super::*;
use sha2::{Digest, Sha256};
use std::{
    io::{ErrorKind, Read, Seek, SeekFrom, Write},
    os::windows::{
        ffi::OsStrExt,
        fs::{MetadataExt, OpenOptionsExt},
        io::AsRawHandle,
    },
};
use tempfile::NamedTempFile;
use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, FILE_DISPOSITION_INFO, FILE_FLAG_OPEN_REPARSE_POINT,
    FILE_READ_ATTRIBUTES, FileDispositionInfo, GetFileInformationByHandle, MOVEFILE_WRITE_THROUGH,
    MoveFileExW, SetFileInformationByHandle,
};

const MAGIC: &[u8] = b"7z\xbc\xaf\x27\x1c";
const CLEANUP: &str = "Copia parziale non rimossa. Chiudi i file in uso e controlla la cartella.";

pub(super) fn regular_single_file(file: &File) -> Result<u64> {
    let m = file.metadata().context(STORAGE)?;
    ensure!(m.is_file() && m.file_attributes() & 0x400 == 0, STORAGE);
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: file owns the live handle and info is an initialized output buffer.
    ensure!(
        unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } != 0
            && info.nNumberOfLinks == 1,
        STORAGE
    );
    Ok(m.len())
}

pub(super) fn stream(
    file: &mut File,
    mut out: Option<&mut File>,
    expected: u64,
    id: &str,
    mut progress: impl FnMut(u64) -> Result<()>,
) -> Result<bool> {
    progress(0)?;
    if expected < MAGIC.len() as u64 || regular_single_file(file)? != expected {
        return Ok(false);
    }
    file.rewind().context(STORAGE)?;
    let mut digest = Sha256::new();
    let mut block = vec![0u8; 1024 * 1024];
    let mut done = 0u64;
    while done < expected {
        let n = (expected - done).min(block.len() as u64) as usize;
        file.read_exact(&mut block[..n]).context(STORAGE)?;
        if done == 0 && !block[..n].starts_with(MAGIC) {
            return Ok(false);
        }
        digest.update(&block[..n]);
        if let Some(target) = out.as_mut() {
            target.write_all(&block[..n]).context(STORAGE)?;
        }
        done += n as u64;
        progress(done)?;
    }
    Ok(regular_single_file(file)? == expected && format!("{:x}", digest.finalize()) == id)
}

pub(crate) fn partial_len(item: &Value, path: &Path) -> Result<u64> {
    let asset = Asset::from_item(item)?;
    asset.check_partial(path)?;
    partial_bytes(path, asset.bytes).context(PART)
}

// Keep parents locked against replacement for the complete network/file
// operation. A different variant, forged metadata or a link fails closed.
pub(crate) fn protect(item: &Value, target: &Path, partial: &Path) -> Result<Vec<File>> {
    let asset = Asset::from_item(item)?;
    let locks = asset.lock_pair(target, partial)?;
    ensure!(absent(target).context(STORAGE)?, CONFLICT);
    partial_bytes(partial, asset.bytes).context(PART)?;
    Ok(locks)
}

// Open the path itself, deny sharing while writing, then inspect the handle
// before any truncation. The manager only calls this for a managed .part.
pub(crate) fn writer(item: &Value, partial: &Path, requested: u64, offset: u64) -> Result<File> {
    let asset = Asset::from_item(item)?;
    asset.check_partial(partial)?;
    ensure!(
        requested < asset.bytes && (offset == 0 || offset == requested),
        PART
    );
    let create = absent(partial).context(PART)?;
    ensure!(!create || requested == 0, PART);
    let mut file = File::options()
        .read(true)
        .write(true)
        .create_new(create)
        .share_mode(0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(partial)
        .context(PART)?;
    let n = regular_single_file(&file).context(PART)?;
    ensure!(n == requested, PART);
    if offset == 0 && n > 0 {
        // The server explicitly declined the range and returned HTTP 200.
        file.set_len(0).context(STORAGE)?;
    }
    file.seek(SeekFrom::Start(offset)).context(STORAGE)?;
    Ok(file)
}

pub(crate) fn discard(item: &Value, partial: &Path) -> Result<()> {
    let asset = Asset::from_item(item)?;
    asset.check_partial(partial)?;
    let _locks = lock_local(partial.parent().context(PART)?).context(PART)?;
    ensure!(
        absent(&partial.with_file_name(asset.name)).context(PART)?,
        "Il file finale esiste già. Verifica la copia locale."
    );
    if !absent(partial).context(PART)? {
        // Request DELETE access without deleting on open. Only mark the
        // exact, inspected handle for removal after all checks have passed.
        const DELETE_ACCESS: u32 = 0x0001_0000;
        let file = File::options()
            .read(true)
            .access_mode(FILE_READ_ATTRIBUTES | DELETE_ACCESS)
            .share_mode(0)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(partial)
            .context(CLEANUP)?;
        ensure!(
            regular_single_file(&file).context(PART)? <= asset.bytes,
            PART
        );
        let disposition = FILE_DISPOSITION_INFO {
            DeleteFile: true.into(),
        };
        // SAFETY: the live exclusive file handle and the initialized
        // disposition with its exact byte size remain valid for this call.
        ensure!(
            unsafe {
                SetFileInformationByHandle(
                    file.as_raw_handle(),
                    FileDispositionInfo,
                    std::ptr::from_ref(&disposition).cast(),
                    std::mem::size_of::<FILE_DISPOSITION_INFO>() as u32,
                )
            } != 0,
            CLEANUP
        );
        drop(file);
        ensure!(absent(partial).context(CLEANUP)?, CLEANUP);
    }
    Ok(())
}

pub(super) fn move_new(source: &Path, target: &Path) -> Result<()> {
    ensure!(source.parent() == target.parent(), STORAGE);
    let from: Vec<u16> = source.as_os_str().encode_wide().chain([0]).collect();
    let to: Vec<u16> = target.as_os_str().encode_wide().chain([0]).collect();
    // SAFETY: both UTF-16 buffers are terminated and live across the call.
    // Deliberately omit MOVEFILE_REPLACE_EXISTING and cross-volume copy.
    if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), MOVEFILE_WRITE_THROUGH) } == 0 {
        let error = std::io::Error::last_os_error();
        bail!(if error.kind() == ErrorKind::AlreadyExists {
            CONFLICT
        } else {
            STORAGE
        });
    }
    Ok(())
}

impl Service {
    pub(crate) fn archive_path(&self, item: &Value) -> Result<PathBuf> {
        let pin = Pin::from_item(item)?;
        let _locks = lock_local(&self.root).context(STORAGE)?;
        let dir = directory(&self.packages()?, "ComfyUI/0.50.0").context(STORAGE)?;
        Ok(dir.join(pin.name))
    }

    pub(super) fn export_pack(&self, job: &Job, pin: &Pin, folder: &Path) -> Result<Value> {
        let _destination = lock_local(folder).context(STORAGE)?;
        let target = folder.join(pin.name);
        ensure!(absent(&target).context(STORAGE)?, CONFLICT);
        ensure!(
            !self.transfers.lock().unwrap().contains_key(pin.id)
                && self.conn()?.has_row(
                    "SELECT 1 FROM transfers WHERE id=? AND state='done' AND done=size",
                    [pin.id],
                )?,
            CACHE
        );
        let item = self.saved_download(pin.id).context(CACHE)?;
        ensure!(item == pin.item(), CACHE);
        let cache = self.archive_path(&item)?;
        let _source = lock_local(cache.parent().context(CACHE)?).context(CACHE)?;
        let mut file = crate::media::generated::locked_model(&cache).context(CACHE)?;
        space_ok(folder, pin.bytes).context(STORAGE)?;
        job.alive()?;
        let mut work = NamedTempFile::new_in(folder).context(STORAGE)?;
        let copied = stream(
            &mut file,
            Some(work.as_file_mut()),
            pin.bytes,
            pin.id,
            |n| {
                job.alive()?;
                job.progress("copy", n, pin.bytes);
                Ok(())
            },
        )?;
        ensure!(copied, CACHE);
        work.as_file().sync_all().context(STORAGE)?;
        // Verify bytes actually written to the selected volume before the
        // .7z name becomes visible. Cancellation drops only our temp file.
        let verified = stream(work.as_file_mut(), None, pin.bytes, pin.id, |n| {
            job.alive()?;
            job.progress("hash", n, pin.bytes);
            Ok(())
        })?;
        ensure!(verified, STORAGE);
        self.pack_current(&job.project, false)?;
        job.alive()?;
        work.persist_noclobber(&target).map_err(|e| {
            anyhow::anyhow!(if e.error.kind() == ErrorKind::AlreadyExists {
                CONFLICT
            } else {
                STORAGE
            })
        })?;
        Ok(json!({"exported":1,"name":pin.name}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn synthetic_bytes_require_magic_length_digest_and_cancellable_progress() -> Result<()> {
        let original = [MAGIC, b"example"].concat();
        let digest = crate::util::hash(&original);
        let mut named = NamedTempFile::new()?;
        let file = named.as_file_mut();
        file.write_all(&original)?;
        let mut copied = NamedTempFile::new()?;
        let out = copied.as_file_mut();
        let size = original.len() as u64;
        assert!(stream(file, Some(&mut *out), size, &digest, |_| Ok(()))?);
        assert!(stream(out, None, size, &digest, |_| Ok(()))?);
        assert!(!stream(file, None, size, "wrong", |_| Ok(()))?);
        assert!(!stream(file, None, size + 1, &digest, |_| Ok(()))?);
        assert!(stream(file, None, size, &digest, |_| bail!("cancel")).is_err());
        let other = b"invalid archive";
        file.rewind()?;
        file.set_len(0)?;
        file.write_all(other)?;
        assert!(!stream(
            file,
            None,
            other.len() as u64,
            &crate::util::hash(other),
            |_| Ok(())
        )?);
        Ok(())
    }

    #[test]
    fn managed_partial_only_resumes_at_the_confirmed_offset_and_rejects_hard_links() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let pin = &PINS[0];
        let item = pin.item();
        let partial = dir.path().join(format!("{}.part", pin.id));
        assert!(writer(&item, &dir.path().join("wrong.part"), 0, 0).is_err());
        assert!(writer(&item, &partial, 3, 3).is_err());
        writer(&item, &partial, 0, 0)?.write_all(b"one")?;
        assert!(writer(&item, &partial, 2, 2).is_err());
        writer(&item, &partial, 3, 3)?.write_all(b"two")?;
        assert_eq!(std::fs::read(&partial)?, b"onetwo");
        let extra = dir.path().join("other.bin");
        if std::fs::hard_link(&partial, &extra).is_ok() {
            assert!(writer(&item, &partial, 6, 0).is_err());
            assert!(discard(&item, &partial).is_err());
            assert_eq!(std::fs::read(extra)?, b"onetwo");
        }
        Ok(())
    }

    #[test]
    fn same_directory_publication_preserves_a_competing_file() -> Result<()> {
        let folder = tempfile::tempdir()?;
        let partial = folder.path().join("example.part");
        let target = folder.path().join("example.7z");
        std::fs::write(&partial, b"new")?;
        std::fs::write(&target, b"prior")?;
        assert!(move_new(&partial, &target).is_err());
        assert_eq!(std::fs::read(&target)?, b"prior");
        assert_eq!(std::fs::read(&partial)?, b"new");
        let empty = folder.path().join("new.7z");
        move_new(&partial, &empty)?;
        assert!(!partial.exists());
        Ok(())
    }
}
