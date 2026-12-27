//! Windows file identities, bounded copy, readback and original checks.
//! Every destination is new. No tree removal, rename or replacement.
use super::*;
use journal::Member;
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{ErrorKind, Read, Write};
use std::os::windows::{
    fs::{MetadataExt, OpenOptionsExt},
    io::AsRawHandle,
};
use std::path::{Component, Prefix};
use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    FILE_READ_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE, GetDriveTypeW,
    GetFileInformationByHandle,
};

const MARKER: &str = ".eden-carbon-gguf";
// Reparse point, offline, recall on open, recall on data access.
const UNAVAILABLE: u32 = 0x400 | 0x1000 | 0x40000 | 0x400000;
const BLOCK: usize = 1024 * 1024;
const MARGIN: u64 = 32 * 1024 * 1024;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Stamp {
    volume: u32,
    high: u32,
    low: u32,
}

pub(super) struct Locations {
    pub home: PathBuf,
    pub data: PathBuf,
    pub program: PathBuf,
}

impl Locations {
    pub(super) fn new(service: &Service) -> Result<Self> {
        // Protect the complete app-data family, including sibling profiles
        // and restored copies, even when opened via --profile-id.
        let mut data = service.root.parent().context(LOCATION)?;
        for name in ["Ripristini", "Profili"] {
            if let Some(parent) = data.parent()
                && parent
                    .file_name()
                    .is_some_and(|s| s.eq_ignore_ascii_case(name))
            {
                data = parent.parent().context(LOCATION)?;
            }
        }
        Ok(Self {
            home: service.root.join("Modelli"),
            data: data.to_owned(),
            program: service.engine_dir.parent().context(LOCATION)?.to_owned(),
        })
    }
}

// Pure lexical checks for data from SQLite. Opening a profile and returning
// to verified originals must not probe or wake a detached volume.
pub(super) fn syntax(path: &Path) -> Result<u8> {
    let mut parts = path.components();
    let Some(Component::Prefix(prefix)) = parts.next() else {
        bail!(CHOOSE)
    };
    let letter = match prefix.kind() {
        Prefix::Disk(letter) | Prefix::VerbatimDisk(letter) => letter,
        _ => bail!(CHOOSE),
    };
    ensure!(
        letter.is_ascii_alphabetic()
            && matches!(parts.next(), Some(Component::RootDir))
            && path.to_str().is_some_and(|s| s.len() <= 16_384),
        CHOOSE
    );
    for (i, part) in parts.enumerate() {
        let Component::Normal(name) = part else {
            bail!(CHOOSE)
        };
        let name = name.to_str().context(CHOOSE)?;
        let device = name
            .split('.')
            .next()
            .unwrap_or("")
            .trim_end()
            .to_ascii_uppercase();
        let numbered = device
            .strip_prefix("COM")
            .or_else(|| device.strip_prefix("LPT"));
        ensure!(
            i < 128
                && !name.ends_with(['.', ' '])
                && !name.contains([':', '\0', '/', '\\', '?', '*', '"', '<', '>', '|'])
                && !name.chars().any(char::is_control)
                && !matches!(
                    device.as_str(),
                    "AUX" | "CON" | "NUL" | "PRN" | "CONIN$" | "CONOUT$"
                )
                && !numbered.is_some_and(|n| matches!(
                    n,
                    "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                )),
            CHOOSE
        );
    }
    Ok(letter)
}

fn local(path: &Path) -> Result<()> {
    let letter = syntax(path)?;
    let drive = [letter as u16, b':' as u16, b'\\' as u16, 0];
    // SAFETY: the four UTF-16 units form a terminated drive root.
    ensure!(
        matches!(unsafe { GetDriveTypeW(drive.as_ptr()) }, 2 | 3),
        CHOOSE
    );
    Ok(())
}

fn identity(handle: &File, dir: bool) -> Result<Stamp> {
    let m = handle.metadata().context(VERIFY)?;
    ensure!(
        (if dir { m.is_dir() } else { m.is_file() }) && m.file_attributes() & UNAVAILABLE == 0,
        VERIFY
    );
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the open File owns this handle and info is an initialized output buffer.
    ensure!(
        unsafe { GetFileInformationByHandle(handle.as_raw_handle(), &mut info) } != 0
            && (dir || info.nNumberOfLinks == 1)
            && (info.nFileIndexHigh != 0 || info.nFileIndexLow != 0),
        VERIFY
    );
    Ok(Stamp {
        volume: info.dwVolumeSerialNumber,
        high: info.nFileIndexHigh,
        low: info.nFileIndexLow,
    })
}

pub(crate) fn directory_handle(path: &Path) -> Result<File> {
    let handle = File::options()
        .read(true)
        .access_mode(FILE_READ_ATTRIBUTES)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
        .context(CHOOSE)?;
    identity(&handle, true).context(CHOOSE)?;
    Ok(handle)
}

pub(crate) fn chain(path: &Path) -> Result<Vec<File>> {
    local(path)?;
    let names = path.ancestors().collect::<Vec<_>>();
    names.into_iter().rev().map(directory_handle).collect()
}

fn leaf(pins: &[File]) -> Result<Stamp> {
    identity(pins.last().context(CHOOSE)?, true)
}

fn guarded_chain(path: &Path, destination: bool) -> Result<Vec<File>> {
    // Keep both the selected and the final chain pinned. A drive alias
    // must not hide a protected ancestor or another relocation's folder.
    let mut pins = chain(path)?;
    let final_path = path.canonicalize().context(CHOOSE)?;
    if destination {
        candidate(path)?;
        candidate(&final_path)?;
    }
    if final_path != path {
        let resolved = chain(&final_path)?;
        ensure!(leaf(&pins)? == leaf(&resolved)?, CHOOSE);
        pins.extend(resolved);
    }
    Ok(pins)
}

fn candidate(parent: &Path) -> Result<()> {
    ensure!(parent.file_name().is_some(), CHOOSE);
    // A folder already belonging to a different relocation is not a
    // general-purpose parent, even when it came from another profile.
    ensure!(
        !parent.ancestors().any(|dir| dir
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.to_ascii_lowercase().starts_with("eden-gguf-"))),
        CHOOSE
    );
    Ok(())
}

fn parent_guards(locations: &Locations, parent: &Path) -> Result<Vec<File>> {
    let selected = guarded_chain(parent, true)?;
    let last = leaf(&selected)?;
    for reserved in [&locations.data, &locations.program] {
        let protected = guarded_chain(reserved, false).context(CHOOSE)?;
        let base = leaf(&protected)?;
        for dir in &selected {
            ensure!(identity(dir, true)? != base, CHOOSE);
        }
        for dir in &protected {
            ensure!(identity(dir, true)? != last, CHOOSE);
        }
    }
    Ok(selected)
}

fn absent(path: &Path) -> Result<()> {
    match path.symlink_metadata() {
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(()),
        _ => bail!(CHOOSE),
    }
}

fn reader(path: &Path, share: u32) -> Result<(File, Stamp)> {
    let handle = File::options()
        .read(true)
        .share_mode(share)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
        .context(VERIFY)?;
    let stamp = identity(&handle, false)?;
    Ok((handle, stamp))
}

fn sized(path: &Path, bytes: u64, share: u32) -> Result<(File, Stamp)> {
    let (handle, stamp) = reader(path, share)?;
    ensure!(handle.metadata().context(VERIFY)?.len() == bytes, VERIFY);
    Ok((handle, stamp))
}

fn source(path: &Path, bytes: u64) -> Result<(File, Stamp)> {
    sized(path, bytes, FILE_SHARE_READ)
}

fn original(path: &Path, bytes: u64) -> Result<(File, Stamp)> {
    // At review and commit require the original to be unused, including
    // by a different reader outside EDEN.
    sized(path, bytes, 0)
}

pub(super) fn primary(path: PathBuf, import: bool) -> Result<Target> {
    let pins = chain(path.parent().context(VERIFY)?).context(VERIFY)?;
    let file =
        if import && matches!(path.symlink_metadata(),Err(e) if e.kind()==ErrorKind::NotFound) {
            None
        } else {
            Some(reader(&path, FILE_SHARE_READ)?.0)
        };
    Ok(Target {
        path,
        _pins: pins,
        file,
    })
}

pub(super) fn removable(path: &Path) -> Result<()> {
    let _pins = chain(path.parent().context(VERIFY)?).context(VERIFY)?;
    let _exclusive = reader(path, 0)?;
    Ok(())
}

fn create(path: &Path) -> Result<File> {
    let f = File::options()
        .read(true)
        .write(true)
        .create_new(true)
        .share_mode(0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
        .context(WRITE)?;
    identity(&f, false).context(WRITE)?;
    Ok(f)
}

fn marker(group: &Group) -> Result<File> {
    let (mut f, _) = source(&group.folder.join(MARKER), 64)?;
    let mut expected = [0u8; 64];
    f.read_exact(&mut expected).context(VERIFY)?;
    ensure!(group.marker().as_bytes() == expected.as_slice(), LOCATION);
    Ok(f)
}

fn name(member: &Member) -> String {
    format!("{}.gguf", member.id)
}

pub(super) fn resolve(home: &Path, group: &Group, member: &Member) -> Result<Target> {
    // Refuse to follow a copied database from another data root. A drive
    // letter alone is never sufficient proof of either location.
    let mut pins = chain(home)?;
    ensure!(leaf(&pins)? == group.home, LOCATION);
    let dirs = chain(&group.folder)?;
    ensure!(
        dirs.len() >= 3
            && leaf(&dirs)? == group.directory.context(LOCATION)?
            && leaf(&dirs[..dirs.len() - 1])? == group.parent,
        LOCATION
    );
    pins.extend(dirs);
    pins.push(marker(group)?);
    let path = group.folder.join(name(member));
    let (file, id) = source(&path, member.bytes)?;
    ensure!(Some(id) == member.copy, LOCATION);
    Ok(Target {
        path,
        _pins: pins,
        file: Some(file),
    })
}

pub(super) fn prepare(
    locations: &Locations,
    selected: &Path,
    owner: String,
    catalog: Vec<(String, u64)>,
) -> Result<Group> {
    let home = chain(&locations.home).context(VERIFY)?;
    let parent = parent_guards(locations, selected)?;
    let id = new_id();
    let folder = selected.join(format!("EDEN-GGUF-{id}"));
    local(&folder)?;
    absent(&folder)?;
    let mut members = Vec::new();
    for (mid, bytes) in catalog {
        crate::models::digest_id(&mid).context(VERIFY)?;
        let (_, stamp) = original(&locations.home.join(format!("{mid}.gguf")), bytes)?;
        members.push(Member {
            id: mid,
            bytes,
            source: stamp,
            copy: None,
        });
    }
    let group = Group {
        id,
        owner,
        state: Phase::Copying,
        home: leaf(&home)?,
        parent: leaf(&parent)?,
        folder,
        directory: None,
        members,
    };
    group.validate()?;
    Ok(group)
}

pub(super) fn review_originals(home: &Path, group: &Group) -> Result<()> {
    let pins = chain(home).context(VERIFY)?;
    ensure!(leaf(&pins)? == group.home, VERIFY);
    for m in &group.members {
        ensure!(
            original(&home.join(name(m)), m.bytes)?.1 == m.source,
            VERIFY
        );
    }
    Ok(())
}

fn budget(action: Action, size: u64, free: Option<u64>) -> Result<(u64, Option<u64>, bool)> {
    let required = if action == Action::Move {
        size.checked_add(MARGIN).context(WRITE)?
    } else {
        0
    };
    Ok((
        required,
        free,
        required == 0 || free.is_some_and(|n| n >= required),
    ))
}

pub(super) fn space(
    group: &Group,
    action: Action,
    home: &Path,
) -> Result<(u64, Option<u64>, bool)> {
    let dir = match action {
        Action::Move => group.folder.parent().context(CHOOSE)?,
        Action::Return => home,
    };
    let pins = chain(dir)?;
    ensure!(
        leaf(&pins)?
            == if action == Action::Move {
                group.parent
            } else {
                group.home
            },
        BAD
    );
    budget(action, group.bytes(), fs2::available_space(dir).ok())
}

pub(super) struct Prepared {
    pins: Vec<File>,
    inputs: Vec<File>,
}

pub(super) fn prepare_io(
    locations: &Locations,
    group: &Group,
    action: Action,
    mut check: impl FnMut() -> Result<()>,
) -> Result<Prepared> {
    group.validate()?;
    let mut pins = chain(&locations.home).context(VERIFY)?;
    ensure!(leaf(&pins)? == group.home, VERIFY);
    if action == Action::Move {
        let parent = parent_guards(locations, group.folder.parent().context(CHOOSE)?)?;
        ensure!(leaf(&parent)? == group.parent, CHOOSE);
        pins.extend(parent);
        absent(&group.folder)?;
        ensure!(
            fs2::available_space(&locations.home).is_ok_and(|n| n >= 4 * BLOCK as u64),
            WRITE
        );
    }
    // Secure the *whole* group before writing a journal row or creating the
    // second folder. A busy last file must not cause a long partial copy.
    let mut inputs = Vec::with_capacity(group.members.len());
    for member in &group.members {
        check()?;
        let src = locations.home.join(name(member));
        if action == Action::Return {
            // Header inspection reopens by path. Keep a read-only pin while
            // doing that, then recheck identity under an exclusive handle.
            let (_header, stamp) = source(&src, member.bytes)?;
            ensure!(stamp == member.source, VERIFY);
            gguf::inspect(&src).context(VERIFY)?;
        }
        let (file, stamp) = original(&src, member.bytes)?;
        ensure!(stamp == member.source, VERIFY);
        inputs.push(file);
    }
    check()?;
    Ok(Prepared { pins, inputs })
}

fn stream(
    file: &mut File,
    mut out: Option<&mut dyn Write>,
    member: &Member,
    mut progress: impl FnMut(u64) -> Result<()>,
) -> Result<()> {
    let mut digest = Sha256::new();
    let mut buffer = vec![0u8; BLOCK];
    let mut done = 0;
    progress(0)?;
    while done < member.bytes {
        let n = (member.bytes - done).min(BLOCK as u64) as usize;
        file.read_exact(&mut buffer[..n]).context(VERIFY)?;
        digest.update(&buffer[..n]);
        if let Some(dest) = out.as_mut() {
            dest.write_all(&buffer[..n]).context(WRITE)?;
        }
        done += n as u64;
        progress(done)?;
    }
    ensure!(
        file.read(&mut buffer[..1]).context(VERIFY)? == 0
            && format!("{:x}", digest.finalize()) == member.id,
        VERIFY
    );
    Ok(())
}

pub(super) fn transfer(
    original: &Group,
    action: Action,
    held: Prepared,
    mut tick: impl FnMut(&'static str, u64) -> Result<()>,
) -> Result<(Group, Vec<File>)> {
    let Prepared { mut pins, inputs } = held;
    ensure!(inputs.len() == original.members.len(), VERIFY);
    let mut next = original.clone();
    let moving = action == Action::Move;
    if moving {
        tick("copy", 0)?;
        fs::create_dir(&original.folder).context(WRITE)?;
        let new_dir = directory_handle(&original.folder)?;
        next.directory = Some(identity(&new_dir, true)?);
        pins.push(new_dir);
        let mut tag = create(&original.folder.join(MARKER))?;
        tag.write_all(original.marker().as_bytes()).context(WRITE)?;
        tag.sync_all().context(WRITE)?;
        drop(tag);
        pins.push(marker(original)?);
    }
    let mut total = 0u64;
    for (member, mut input) in next.members.iter_mut().zip(inputs) {
        let step = if moving { "copy" } else { "verify" };
        tick(step, total)?;
        let filename = name(member);
        ensure!(identity(&input, false)? == member.source, VERIFY);
        if moving {
            // The private directory remains uncommitted until ALL members
            // pass. An interruption leaves identifiable files for review.
            // No existing file, even one with the same digest, is adopted.
            let dst = original.folder.join(filename);
            let mut out = create(&dst)?;
            let created = identity(&out, false)?;
            stream(&mut input, Some(&mut out), member, |n| {
                tick("copy", total + n)
            })?;
            out.sync_all().context(WRITE)?;
            drop(out);
            total += member.bytes;
            tick("verify", total)?;
            let (mut readback, stamp) = source(&dst, member.bytes)?;
            ensure!(stamp == created, VERIFY);
            stream(&mut readback, None, member, |n| tick("verify", total + n))?;
            gguf::inspect(&dst).context(VERIFY)?;
            ensure!(identity(&readback, false)? == stamp, VERIFY);
            member.copy = Some(stamp);
            pins.push(readback);
        } else {
            stream(&mut input, None, member, |n| tick("verify", total + n))?;
        }
        ensure!(identity(&input, false)? == member.source, VERIFY);
        pins.push(input);
        total += member.bytes;
    }
    next.state = if moving {
        Phase::Active
    } else {
        Phase::Retained
    };
    next.validate()?;
    Ok((next, pins))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct ShortDisk(usize);
    impl Write for ShortDisk {
        fn write(&mut self, data: &[u8]) -> std::io::Result<usize> {
            if self.0 == 0 {
                return Err(std::io::Error::from(ErrorKind::StorageFull));
            }
            let n = self.0.min(data.len());
            self.0 -= n;
            Ok(n)
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn full_disk_before_and_during_copy_preserves_source() -> Result<()> {
        assert!(!budget(Action::Move, 2048, None)?.2);
        assert!(!budget(Action::Move, 2048, Some(2047 + MARGIN))?.2);
        assert!(budget(Action::Move, 2048, Some(2048 + MARGIN))?.2);
        assert!(budget(Action::Move, u64::MAX, None).is_err());
        assert!(budget(Action::Return, 2048, None)?.2);
        let root = tempfile::tempdir()?;
        let file = root.path().join("source");
        let bytes = vec![47; BLOCK + 1024];
        fs::write(&file, &bytes)?;
        let (mut input, stamp) = source(&file, bytes.len() as u64)?;
        let item = Member {
            id: hash(&bytes),
            bytes: bytes.len() as u64,
            source: stamp,
            copy: None,
        };
        let mut disk = ShortDisk(BLOCK + 13);
        let mut last = 0;
        assert!(
            stream(&mut input, Some(&mut disk), &item, |n| {
                last = n;
                Ok(())
            })
            .is_err()
        );
        assert_eq!(last, BLOCK as u64);
        assert_eq!(disk.0, 0);
        assert_eq!(fs::read(&file)?, bytes);
        Ok(())
    }
}
