use super::*;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{ErrorKind, Read, Write},
    os::windows::{
        ffi::OsStrExt,
        fs::{MetadataExt, OpenOptionsExt},
        io::AsRawHandle,
    },
    path::{Component, Path, Prefix},
};
use tempfile::NamedTempFile;
use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    FILE_READ_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE, GetDriveTypeW,
    GetFileInformationByHandle, MOVEFILE_WRITE_THROUGH, MoveFileExW,
};

pub(super) fn commit_cache(source: &Path, target: &Path) -> Result<()> {
    ensure!(
        source.parent() == target.parent()
            && source
                .extension()
                .is_some_and(|s| s.eq_ignore_ascii_case("part"))
            && target
                .extension()
                .is_some_and(|s| s.eq_ignore_ascii_case("safetensors")),
        BAD
    );
    crate::util::checked_file(source).context(STORAGE)?;
    let _folder = lock_folder(target.parent().context(STORAGE)?)?;
    let from: Vec<u16> = source.as_os_str().encode_wide().chain([0]).collect();
    let to: Vec<u16> = target.as_os_str().encode_wide().chain([0]).collect();
    // SAFETY: NUL-terminated UTF-16 paths remain alive for the call.
    // The same-directory move deliberately omits MOVEFILE_REPLACE_EXISTING.
    ensure!(
        unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), MOVEFILE_WRITE_THROUGH) } != 0,
        CONFLICT
    );
    Ok(())
}

pub(in crate::generation) fn absent(path: &Path) -> Result<bool> {
    match path.symlink_metadata() {
        Ok(_) => Ok(false),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(true),
        Err(e) => Err(e).context(STORAGE),
    }
}

pub(in crate::generation) fn partial_bytes(path: &Path, expected: u64) -> Result<u64> {
    if absent(path)? {
        return Ok(0);
    }
    let file = crate::media::generated::locked_model(path).context(STORAGE)?;
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the live file owns this handle and info is an initialized output buffer.
    ensure!(
        unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } != 0
            && info.nNumberOfLinks == 1,
        STORAGE
    );
    let n = file.metadata().context(STORAGE)?.len();
    ensure!(n <= expected, CONFLICT);
    Ok(n)
}

fn lock_folder(path: &Path) -> Result<File> {
    // Open the directory itself, never a junction's target. Keep the handle
    // without FILE_SHARE_DELETE until all temporary files have been published.
    let handle = File::options()
        .read(true)
        .access_mode(FILE_READ_ATTRIBUTES)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
        .context(FOLDER)?;
    let meta = handle.metadata().context(FOLDER)?;
    ensure!(meta.is_dir() && meta.file_attributes() & 0x400 == 0, FOLDER);
    Ok(handle)
}

fn lock_root(root: &Path) -> Result<Vec<File>> {
    ensure!(
        root.is_absolute()
            && root
                .file_name()
                .is_some_and(|s| s.eq_ignore_ascii_case("models")),
        FOLDER
    );
    lock_local(root)
}

pub(in crate::generation) fn lock_local(root: &Path) -> Result<Vec<File>> {
    ensure!(root.is_absolute(), FOLDER);
    let Some(Component::Prefix(prefix)) = root.components().next() else {
        bail!(FOLDER);
    };
    ensure!(
        matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)),
        FOLDER
    );
    for part in root.components().skip(1) {
        match part {
            Component::RootDir => (),
            Component::Normal(name) => {
                let part = name.to_str().context(FOLDER)?;
                ensure!(
                    !part.contains([':', '\0']) && !part.ends_with(['.', ' ']),
                    FOLDER
                );
            }
            _ => bail!(FOLDER),
        }
    }
    let chain: Vec<_> = root.ancestors().collect();
    let drive: Vec<u16> = chain
        .last()
        .context(FOLDER)?
        .as_os_str()
        .encode_wide()
        .chain([0])
        .collect();
    // SAFETY: a NUL-terminated drive root, live until the call returns.
    ensure!(
        matches!(unsafe { GetDriveTypeW(drive.as_ptr()) }, 2 | 3),
        FOLDER
    );
    chain.into_iter().rev().map(lock_folder).collect()
}

fn missing(root: &Path, weight: &Weight, guards: &mut Vec<File>) -> Result<bool> {
    let folder = root.join(weight.folder);
    if absent(&folder)? {
        return Ok(true);
    }
    guards.push(lock_folder(&folder)?);
    absent(&folder.join(weight.name))
}

pub(super) fn stream(
    input: &mut File,
    mut output: Option<&mut File>,
    weight: &Weight,
    mut progress: impl FnMut(u64) -> Result<()>,
) -> Result<bool> {
    if input.metadata().context(STORAGE)?.len() != weight.bytes || weight.bytes <= 10 {
        return Ok(false);
    }
    let mut digest = Sha256::new();
    let mut block = vec![0u8; 1024 * 1024];
    let mut done = 0u64;
    progress(done)?;
    while done < weight.bytes {
        let count = (weight.bytes - done).min(block.len() as u64) as usize;
        input.read_exact(&mut block[..count]).context(STORAGE)?;
        if done == 0 {
            let header = u64::from_le_bytes(block[..8].try_into().context(CACHE)?);
            if !(2..=16_777_216).contains(&header) || header + 8 > weight.bytes || block[8] != b'{'
            {
                return Ok(false);
            }
        }
        digest.update(&block[..count]);
        if let Some(out) = output.as_mut() {
            out.write_all(&block[..count]).context(STORAGE)?;
        }
        done += count as u64;
        progress(done)?;
    }
    Ok(format!("{:x}", digest.finalize()) == weight.sha256)
}

pub(super) fn process(
    service: &Service,
    job: &Job,
    root: &Path,
    selected: &[&Weight],
    copy: bool,
) -> Result<Value> {
    let mut guards = lock_root(root)?;
    let mut present = Vec::new();
    let mut conflict = Vec::new();
    let mut pending = Vec::new();
    let mut existing = Vec::new();
    for &w in selected {
        job.alive()?;
        if missing(root, w, &mut guards)? {
            pending.push(w);
        } else {
            existing.push(w);
        }
    }
    let verify_bytes = existing.iter().map(|w| w.bytes).sum::<u64>();
    let mut checked = 0;
    for w in existing {
        job.alive()?;
        let path = root.join(w.folder).join(w.name);
        let mut file = crate::media::generated::locked_model(&path).context(FOLDER)?;
        if stream(&mut file, None, w, |n| {
            job.alive()?;
            job.progress("hash", checked + n, verify_bytes);
            Ok(())
        })? {
            present.push(w.sha256);
            guards.push(file);
        } else {
            conflict.push(w.sha256);
        }
        checked += w.bytes;
    }
    let missing: Vec<_> = pending.iter().map(|w| w.sha256).collect();
    service.weightkit_current(&job.project, false)?;
    job.alive()?;
    if !copy {
        return Ok(json!({"present":present,"missing":missing,"conflict":conflict}));
    }
    ensure!(conflict.is_empty(), CONFLICT);
    let total = pending.iter().map(|w| w.bytes).sum::<u64>();
    if total > 0 {
        space_ok(root, total).context(STORAGE)?;
    }
    let mut sources = Vec::new();
    for w in pending {
        job.alive()?;
        sources.push((w, service.cached_weight(w)?));
    }
    let mut staged = Vec::new();
    let mut copied = 0;
    for (w, mut input) in sources {
        job.alive()?;
        let folder = root.join(w.folder);
        if absent(&folder)? {
            fs::create_dir(&folder).context(STORAGE)?;
        }
        guards.push(lock_folder(&folder)?);
        let target = folder.join(w.name);
        ensure!(absent(&target)?, CONFLICT);
        let mut temp = NamedTempFile::new_in(&folder).context(STORAGE)?;
        let verified = stream(&mut input, Some(temp.as_file_mut()), w, |n| {
            job.alive()?;
            job.progress("copy", copied + n, total);
            Ok(())
        })?;
        ensure!(verified, CACHE);
        temp.as_file().sync_all().context(STORAGE)?;
        job.alive()?;
        copied += w.bytes;
        staged.push((temp, target));
    }
    // No target appears before every selected source has been verified.
    // Each publication is non-replacing. Never roll back by deleting a path
    // that may now belong to someone else. A second check can see partial work.
    let count = staged.len() as u64;
    for (i, (temp, target)) in staged.into_iter().enumerate() {
        service.weightkit_current(&job.project, false)?;
        job.alive()?;
        job.progress("publish", i as u64, count);
        temp.persist_noclobber(target).map_err(|e| {
            anyhow::anyhow!(if e.error.kind() == ErrorKind::AlreadyExists {
                CONFLICT
            } else {
                STORAGE
            })
        })?;
    }
    Ok(json!({"copied":missing,"present":present}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picker_is_local_and_no_folder_is_created_by_inspection() -> Result<()> {
        // All invalid forms are rejected syntactically before any filesystem call.
        for invalid in [
            r"models",
            r"\\example.invalid\data\models",
            r"C:\x\..\models",
            r"C:\models:other",
            r"C:\other",
        ] {
            assert!(lock_root(Path::new(invalid)).is_err());
        }
        let base = tempfile::tempdir()?;
        let root = base.path().join("models");
        fs::create_dir(&root)?;
        let mut guards = lock_root(&root)?;
        let w = &Recipe::Image.weights()[0];
        assert!(missing(&root, w, &mut guards)?);
        assert!(absent(&root.join(w.folder))?);
        Ok(())
    }

    #[test]
    fn bounded_stream_detects_corruption_and_checks_stop() -> Result<()> {
        use std::{io::Seek, sync::OnceLock};
        static ID: OnceLock<String> = OnceLock::new();
        let data = b"\x02\0\0\0\0\0\0\0{}x";
        let w = Weight {
            folder: "checkpoints",
            name: "synthetic.safetensors",
            bytes: data.len() as u64,
            sha256: ID.get_or_init(|| crate::util::hash(data)).as_str(),
        };
        let mut input = tempfile::tempfile()?;
        input.write_all(data)?;
        input.rewind()?;
        let mut output = tempfile::tempfile()?;
        let mut positions = Vec::new();
        assert!(stream(&mut input, Some(&mut output), &w, |n| {
            positions.push(n);
            Ok(())
        })?);
        assert_eq!(positions, vec![0, w.bytes]);
        output.rewind()?;
        let mut copied = Vec::new();
        output.read_to_end(&mut copied)?;
        assert_eq!(copied, data);
        input.rewind()?;
        assert!(stream(&mut input, None, &w, |_| bail!(STOPPED)).is_err());
        input.rewind()?;
        input.write_all(b"\x02\0\0\0\0\0\0\0{}y")?;
        input.rewind()?;
        assert!(!stream(&mut input, None, &w, |_| Ok(()))?);
        input.set_len(5)?;
        assert!(!stream(&mut input, None, &w, |_| Ok(()))?);
        Ok(())
    }
}
