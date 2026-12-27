//! Explicit migration of personal profiles created before the marker existed.
//! Only a closed database in the exact EDEN profile layout is eligible.
use super::{MARKER, UNAVAILABLE, valid_id, write_marker};
use anyhow::{Result, ensure};
use rusqlite::{Connection, OpenFlags};
use serde_json::Value;
use std::fs::{self, File};
use std::io::ErrorKind;
use std::os::windows::{
    fs::{MetadataExt, OpenOptionsExt},
    io::AsRawHandle,
};
use std::path::{Component, Path, Prefix};
use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    FILE_READ_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE, GetDriveTypeW,
    GetFileInformationByHandle,
};

// Do not follow reparse points or hydrate offline/cloud-backed files.
const SPECIAL: u32 = 0x400 | 0x1000 | 0x40000 | 0x400000;

fn absent(path: &Path) -> bool {
    path.symlink_metadata()
        .is_err_and(|e| e.kind() == ErrorKind::NotFound)
}

fn pin_dir(path: &Path) -> Result<File> {
    let dir = File::options()
        .read(true)
        .access_mode(FILE_READ_ATTRIBUTES)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    let meta = dir.metadata()?;
    ensure!(
        meta.is_dir() && meta.file_attributes() & SPECIAL == 0,
        UNAVAILABLE
    );
    Ok(dir)
}

fn local_root(base: &Path) -> Result<Vec<File>> {
    let Some(Component::Prefix(prefix)) = base.components().next() else {
        anyhow::bail!(UNAVAILABLE)
    };
    let (Prefix::Disk(letter) | Prefix::VerbatimDisk(letter)) = prefix.kind() else {
        anyhow::bail!(UNAVAILABLE)
    };
    let drive = [letter as u16, b':' as u16, b'\\' as u16, 0];
    // SAFETY: drive is a NUL-terminated drive root, live throughout this call.
    ensure!(
        base.is_absolute() && matches!(unsafe { GetDriveTypeW(drive.as_ptr()) }, 2 | 3),
        UNAVAILABLE
    );
    // Hold each parent without delete sharing until registration finishes.
    base.ancestors()
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .map(pin_dir)
        .collect()
}

fn pin_db(path: &Path) -> Result<File> {
    let meta = path.symlink_metadata()?;
    ensure!(
        meta.is_file() && meta.file_attributes() & SPECIAL == 0,
        UNAVAILABLE
    );
    // Fails if another instance has a writer open. This also prevents a
    // writer from racing SQLite's immutable view or replacing the database.
    let f = File::options()
        .read(true)
        .share_mode(FILE_SHARE_READ)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    let meta = f.metadata()?;
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the live file owns this handle; info is an initialized output buffer.
    ensure!(
        meta.is_file()
            && meta.file_attributes() & SPECIAL == 0
            && unsafe { GetFileInformationByHandle(f.as_raw_handle(), &mut info) } != 0
            && info.nNumberOfLinks == 1,
        UNAVAILABLE
    );
    Ok(f)
}

fn registered_owner(path: &Path, id: &str) -> Result<bool> {
    // A plain read-only connection can still create SQLite WAL sidecars.
    // immutable=1 is safe here because the file is pinned and there are no
    // pending journals. The file URL also handles spaces and '#' in a name.
    let mut uri = reqwest::Url::from_file_path(path).map_err(|_| anyhow::anyhow!(UNAVAILABLE))?;
    uri.set_query(Some("mode=ro&immutable=1"));
    let db = Connection::open_with_flags(
        uri.as_str(),
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_URI,
    )?;
    db.pragma_update(None, "trusted_schema", false)?;
    let version: i64 = db.pragma_query_value(None, "user_version", |r| r.get(0))?;
    ensure!((0..=2).contains(&version), UNAVAILABLE);
    // Never query a view, virtual table or unexpected settings layout.
    let schema: String = db.query_row(
        "SELECT sql FROM sqlite_schema WHERE name='settings' AND type='table'",
        [],
        |row| row.get(0),
    )?;
    let schema = schema
        .split_whitespace()
        .collect::<String>()
        .to_ascii_lowercase();
    ensure!(
        schema == "createtablesettings(keytextprimarykey,valuetextnotnull)",
        UNAVAILABLE
    );
    // No project, model, profile name, token or chat content is requested.
    // A restore key disqualifies a copy without reading the key's value.
    let owner: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM settings
             WHERE key='setupOwner' AND value=?1)
         AND NOT EXISTS(SELECT 1 FROM settings WHERE key='restored')",
        [serde_json::to_string(id)?],
        |r| r.get(0),
    )?;
    Ok(owner)
}

fn visit(profiles: &Path, id: &str) -> Result<bool> {
    ensure!(valid_id(id), UNAVAILABLE);
    let dir = profiles.join(id);
    let _profile = pin_dir(&dir)?;
    if !absent(&dir.join(MARKER)) || !absent(&dir.join("eden-restored.json")) {
        return Ok(false);
    }
    let root = dir.join("Dati");
    let _root = pin_dir(&root)?;
    let path = root.join("carbon.sqlite");
    let _db = pin_db(&path)?;
    if ["-wal", "-shm", "-journal"]
        .iter()
        .any(|suffix| !absent(&root.join(format!("carbon.sqlite{suffix}"))))
        || !registered_owner(&path, id)?
    {
        return Ok(false);
    }
    write_marker(&dir, id)
}

pub(super) fn discover(base: &Path, args: &Value) -> Result<usize> {
    ensure!(
        args["consent"] == true
            && args.as_object().is_some_and(|obj| obj
                .keys()
                .all(|key| matches!(key.as_str(), "project" | "chat" | "consent"))),
        UNAVAILABLE
    );
    let _chain = local_root(base)?;
    let profiles = base.join("Profili");
    if absent(&profiles) {
        return Ok(0);
    }
    let _profiles = pin_dir(&profiles)?;
    let mut added = 0;
    for entry in fs::read_dir(&profiles)?.flatten() {
        let name = entry.file_name();
        let Some(id) = name.to_str().filter(|s| valid_id(s)) else {
            continue;
        };
        // One busy, damaged or unrelated candidate never blocks the others.
        if visit(&profiles, id).unwrap_or(false) {
            added += 1;
        }
    }
    Ok(added)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::{new_id, set};
    use serde_json::json;
    use std::path::PathBuf;

    fn seed(base: &Path) -> Result<(PathBuf, String)> {
        let id = new_id();
        let root = base.join("Profili").join(&id).join("Dati");
        fs::create_dir_all(&root)?;
        let db = Connection::open(root.join("carbon.sqlite"))?;
        db.execute_batch(include_str!("../schema.sql"))?;
        set(&db, "setupOwner", &json!(id))?;
        Ok((root, id))
    }

    fn marker(root: &Path) -> PathBuf {
        root.parent().unwrap().join(MARKER)
    }

    #[test]
    fn only_a_reviewed_scan_adds_an_anonymous_marker_without_sidecars() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let base = temp.path().join("QA è # 10%");
        fs::create_dir(&base)?;
        let args = json!({"consent":true, "project":new_id(), "chat":new_id()});
        assert_eq!(discover(&base, &args)?, 0);
        assert!(absent(&base.join("Profili")));
        let (root, id) = seed(&base)?;
        let db = root.join("carbon.sqlite");
        let bytes = fs::read(&db)?;
        assert!(super::super::choices(&base).is_empty());
        for a in [
            json!({}),
            json!({"consent":false}),
            json!({"consent":true,"path":"x"}),
        ] {
            assert!(discover(&base, &a).is_err());
            assert!(absent(&marker(&root)));
        }
        assert_eq!(discover(&base, &args)?, 1);
        assert_eq!(fs::read_to_string(marker(&root))?, id);
        assert_eq!(discover(&base, &args)?, 0);
        assert_eq!(fs::read(&db)?, bytes);
        assert_eq!(fs::read_dir(&root)?.count(), 1);
        let listed = super::super::choices(&base);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].root, root);
        Ok(())
    }

    #[test]
    fn skip_ambiguous_busy_or_foreign_data_and_never_replace_a_marker() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let base = temp.path();
        let (wrong, _) = seed(base)?;
        let (copy, _) = seed(base)?;
        let (archive, _) = seed(base)?;
        let (invalid, _) = seed(base)?;
        let (busy, _) = seed(base)?;
        let (log, _) = seed(base)?;
        let (linked, _) = seed(base)?;
        let (bad, _) = seed(base)?;
        let (registered, _) = seed(base)?;
        let (good, _) = seed(base)?;
        let path = |root: &Path| root.join("carbon.sqlite");
        set(
            &Connection::open(path(&wrong))?,
            "setupOwner",
            &json!(new_id()),
        )?;
        set(&Connection::open(path(&copy))?, "restored", &json!(true))?;
        fs::write(archive.parent().unwrap().join("eden-restored.json"), b"{}")?;
        fs::write(path(&invalid), b"unrelated file")?;
        let _busy = File::options().write(true).open(path(&busy))?;
        fs::write(log.join("carbon.sqlite-wal"), b"pending")?;
        fs::hard_link(path(&linked), base.join("other.sqlite"))?;
        let invalid_folder = base.join("Profili").join("not-an-id");
        fs::rename(bad.parent().unwrap(), &invalid_folder)?;
        fs::write(marker(&registered), b"unexpected marker")?;
        assert_eq!(discover(base, &json!({"consent":true}))?, 1);
        assert!(marker(&good).is_file());
        assert_eq!(fs::read(marker(&registered))?, b"unexpected marker");
        assert!(absent(&invalid_folder.join(MARKER)));
        for ignored in [wrong, copy, archive, invalid, busy, log, linked] {
            assert!(absent(&marker(&ignored)));
        }
        Ok(())
    }

    #[test]
    fn a_settings_view_or_a_redirected_directory_is_not_an_owner_record() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let base = temp.path();
        let (fake, id) = seed(base)?;
        let db = Connection::open(fake.join("carbon.sqlite"))?;
        db.execute_batch(&format!(
            "DROP TABLE settings;
             CREATE VIEW settings AS SELECT 'setupOwner' AS key, '\"{id}\"' AS value;"
        ))?;
        drop(db);
        let (target, _) = seed(base)?;
        let dir = target.parent().unwrap();
        let outside = base.join("other");
        fs::rename(dir, &outside)?;
        // Windows only permits the link on hosts with the required privilege.
        // The view rejection is exercised even if that privilege is absent.
        if let Err(e) = std::os::windows::fs::symlink_dir(&outside, dir) {
            assert!(matches!(e.raw_os_error(), Some(1314) | Some(5)));
        }
        assert_eq!(discover(base, &json!({"consent":true}))?, 0);
        assert!(absent(&outside.join(MARKER)));
        assert!(absent(&marker(&fake)));
        Ok(())
    }
}
