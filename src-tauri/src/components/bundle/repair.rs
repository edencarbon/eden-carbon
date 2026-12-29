//! Shared by repairs that accept only the complete, pinned local inventory.
use super::*;
use std::cell::Cell;
use std::sync::atomic::Ordering::SeqCst;

const SPECIAL: u32 = 0x400 | 0x1000 | 0x40000 | 0x400000;

// Check attributes before opening a file, including offline placeholders.
// Check them again on the handle and refuse aliases and hard links.
pub(super) fn ordinary(path: &Path) -> Result<File> {
    let meta = path.symlink_metadata()?;
    ensure!(
        meta.is_file() && meta.file_attributes() & SPECIAL == 0,
        INVALID
    );
    let file = locked_local_input(path)?;
    single_file(&file)?;
    Ok(file)
}

pub(super) fn verify_file(
    path: &Path,
    (size, expected): (u64, String),
    buffer: &mut [u8],
    check: &dyn Fn() -> Result<()>,
) -> Result<File> {
    let mut file = ordinary(path)?;
    ensure!(
        file.metadata()?.len() == size && size < MAX_ARCHIVE,
        INVALID
    );
    let mut remaining = size;
    let mut digest = Sha256::new();
    while remaining > 0 {
        check()?;
        let n = buffer.len().min(remaining as usize);
        file.read_exact(&mut buffer[..n])?;
        digest.update(&buffer[..n]);
        remaining -= n as u64;
    }
    ensure!(
        file.read(&mut buffer[..1])? == 0 && format!("{:x}", digest.finalize()) == expected,
        INVALID
    );
    Ok(file)
}

// The shared verifier polls a boolean between chunks. Remember an observed
// pause so a quick resume cannot turn cancellation into an integrity error.
pub(super) fn repair_guard<'a>(
    s: &'a Service,
    message: &'static str,
) -> impl Fn() -> Result<()> + 'a {
    let stopped = Cell::new(false);
    move || {
        if s.paused.load(SeqCst) || s.check_installer(false).is_err() {
            stopped.set(true);
        }
        ensure!(!stopped.get(), message);
        Ok(())
    }
}
