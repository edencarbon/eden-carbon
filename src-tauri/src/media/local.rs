use super::*;
use sha2::{Digest, Sha256};
use std::os::windows::{
    ffi::OsStrExt,
    fs::{MetadataExt, OpenOptionsExt},
};
use std::path::{Component, Prefix};
use windows_sys::Win32::Storage::FileSystem::{
    FILE_FLAG_OPEN_REPARSE_POINT, GetDriveTypeW, MOVEFILE_WRITE_THROUGH, MoveFileExW,
};

const BAD: &str = "Scegli un file su un disco locale senza collegamenti";
fn wide(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain([0]).collect()
}
fn local_parent(path: &Path) -> Result<&Path> {
    let Some(Component::Prefix(prefix)) = path.components().next() else {
        bail!(BAD)
    };
    ensure!(
        matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)) && path.is_absolute(),
        BAD
    );
    let parent = path.parent().context(BAD)?;
    let drive = wide(parent.ancestors().last().context(BAD)?);
    // SAFETY: drive points to a NUL-terminated UTF-16 buffer for this call.
    // Accept Windows DRIVE_REMOVABLE and DRIVE_FIXED only.
    ensure!(
        matches!(unsafe { GetDriveTypeW(drive.as_ptr()) }, 2 | 3),
        BAD
    );
    for c in path.components() {
        if let Component::Normal(name) = c {
            let part = name.to_string_lossy();
            ensure!(
                !part.contains([':', '\0']) && !part.ends_with(['.', ' ']),
                BAD
            )
        } else {
            ensure!(matches!(c, Component::Prefix(_) | Component::RootDir), BAD)
        }
    }
    for folder in parent.ancestors() {
        let m = folder.symlink_metadata().context(BAD)?;
        ensure!(m.is_dir() && m.file_attributes() & 0x400 == 0, BAD)
    }
    Ok(parent)
}
pub(super) fn destination<'a>(dest: &'a Path, ext: &str) -> Result<&'a Path> {
    let parent = local_parent(dest)?;
    ensure!(
        dest.extension()
            .is_some_and(|x| x.eq_ignore_ascii_case(ext)),
        "Estensione non valida"
    );
    ensure!(
        dest.symlink_metadata()
            .is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound),
        "Scegli un nome di file nuovo"
    );
    Ok(parent)
}
pub(super) fn commit(output: &Path, dest: &Path) -> Result<()> {
    local_parent(dest)?;
    let src = wide(output);
    let dst = wide(dest);
    // SAFETY: both path buffers remain valid for the duration of this call.
    // Staging is on the destination volume. Never use MOVEFILE_REPLACE_EXISTING.
    ensure!(
        unsafe { MoveFileExW(src.as_ptr(), dst.as_ptr(), MOVEFILE_WRITE_THROUGH) } != 0,
        "Scegli un nome di file nuovo"
    );
    Ok(())
}
pub(super) fn locked(path: &Path) -> Result<File> {
    local_parent(path)?;
    checked_file(path)?;
    let f = File::options()
        .read(true)
        .share_mode(1)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    let meta = f.metadata()?;
    ensure!(meta.is_file() && meta.file_attributes() & 0x400 == 0, BAD);
    Ok(f)
}
pub(super) fn open_source(path: &Path) -> Result<(File, &'static str)> {
    let ext = path
        .extension()
        .and_then(|v| v.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    ensure!(
        INPUTS.contains(&ext.as_str()),
        "Formato del file non supportato"
    );
    let format = match ext.as_str() {
        "mp4" | "m4v" | "mov" | "m4a" => "mov",
        "webm" | "mkv" => "matroska",
        "wav" => "wav",
        "mp3" => "mp3",
        "flac" => "flac",
        "opus" | "ogg" => "ogg",
        _ => bail!("Formato del file non supportato"),
    };
    Ok((locked(path)?, format))
}
pub(super) fn fingerprint(task: &Task<'_>, file: &mut File) -> Result<String> {
    let mut digest = Sha256::new();
    let mut buf = vec![0; 1024 * 1024];
    file.rewind()?;
    loop {
        task.check()?;
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        digest.update(&buf[..n])
    }
    file.rewind()?;
    Ok(format!("{:x}", digest.finalize()))
}
