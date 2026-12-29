//! Profile discovery is opt-in. Test roots, restored archives, and unrelated
//! databases have no index entry. A profile switch opens an independent window.
use crate::{Service, startup::Launch, util::*};
use anyhow::{Context, Result, ensure};
use rusqlite::{Connection, OpenFlags};
use serde_json::{Value, json};
use std::os::windows::{fs::MetadataExt, process::CommandExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
use std::{fs, process::Command};
use tauri::Manager;
use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;

mod instance;
mod legacy;
mod preference;
pub(super) use instance::{activate, tag};

const UNAVAILABLE: &str = "Profilo non disponibile. Riapri la lista dei profili.";
const MARKER: &str = ".eden-personal";

// The ordinary double-click can create the first standard profile.
pub(super) fn startup_root(base: &Path) -> Result<Option<PathBuf>> {
    preference::selected(base, None).map_err(|_| anyhow::anyhow!(UNAVAILABLE))
}

// Never switch to a different profile or bring an existing session forward
// when the user explicitly requested a launch without automatic inference.
pub(super) fn light_root(base: &Path) -> Result<PathBuf> {
    let root = preference::verified_default(base).map_err(|_| {
        anyhow::anyhow!(
            "Profilo di avvio non disponibile. Apri EDEN normalmente e scegli «Cambia profilo»."
        )
    })?;
    ensure!(
        !session_in_use(&root.join("Dati")).map_err(|_| anyhow::anyhow!(UNAVAILABLE))?,
        "Il profilo è già aperto. Chiudi la sua finestra prima dell’avvio leggero."
    );
    Ok(root)
}

pub(super) fn pin_named(base: &Path, destination: &Path, create: bool) -> Result<Vec<fs::File>> {
    preference::pin_named(base, destination, create).map_err(|_| {
        if create {
            anyhow::anyhow!("Impossibile creare un profilo isolato nuovo.")
        } else {
            anyhow::anyhow!(
                "Il profilo del collegamento non è disponibile. Apri EDEN Carbon dal menu Start e scegli «Cambia profilo». Controlla che il disco sia collegato."
            )
        }
    })
}

pub(super) fn pin_light_target(
    base: &Path,
    destination: &Path,
    restored: bool,
) -> Result<Vec<fs::File>> {
    preference::pin_light_target(base, destination, restored)
        .map_err(|_| anyhow::anyhow!(UNAVAILABLE))
}

// Show a shortcut for a single registration or a chooser for several.
// Count markers only. This never opens someone else's database.
pub(super) fn personal_count(base: &Path) -> usize {
    registered_count(&choices(base))
}

fn registered_count(items: &[Choice]) -> usize {
    items.iter().filter(|row| row.id.is_some()).take(2).count()
}

// Reuse the registrations read for the list or startup choice before
// list_rows adds any current-window row. No scans on routine snapshots.
fn refreshed_rows(base: &Path, root: &Path, count: &AtomicUsize) -> Value {
    let items = choices(base);
    if root == base.join("Dati") {
        count.store(registered_count(&items), SeqCst);
    }
    list_rows(items, base, root)
}

fn plain_dir(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| m.is_dir() && m.file_attributes() & 0x400 == 0)
}
fn valid_id(id: &str) -> bool {
    id.len() == 32
        && id
            .bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}

fn eligible(base: &Path, root: &Path, db: &Connection) -> bool {
    if setting(db, "restored") == true || !plain_dir(base) || !plain_dir(root) {
        return false;
    }
    if root == base.join("Dati") {
        return true;
    }
    let owner = setting(db, "setupOwner");
    let Some(id) = owner.as_str().filter(|s| valid_id(s)) else {
        return false;
    };
    let folder = base.join("Profili");
    let dir = folder.join(id);
    root == dir.join("Dati") && plain_dir(&folder) && plain_dir(&dir)
}

// A marker contains the validated directory identifier only. It never includes
// a username, conversation, project, secret, or file path.
pub(super) fn enroll(base: &Path, root: &Path, db: &Connection) -> Result<()> {
    if !eligible(base, root, db) || root == base.join("Dati") {
        return Ok(());
    }
    let dir = root.parent().context(UNAVAILABLE)?;
    let owner = setting(db, "setupOwner");
    write_marker(dir, owner.as_str().context(UNAVAILABLE)?)?;
    Ok(())
}

fn write_marker(dir: &Path, id: &str) -> Result<bool> {
    ensure!(
        valid_id(id) && dir.file_name().is_some_and(|name| name == id),
        UNAVAILABLE
    );
    let marker = dir.join(MARKER);
    if fs::symlink_metadata(&marker).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound) {
        let mut pending = tempfile::NamedTempFile::new_in(dir)?;
        use std::io::Write;
        pending.write_all(id.as_bytes())?;
        pending.persist_noclobber(marker).map_err(|e| e.error)?;
        return Ok(true);
    }
    Ok(false)
}

#[derive(Debug)]
struct Choice {
    id: Option<String>,
    root: PathBuf,
}
impl Choice {
    fn key(&self) -> String {
        hash(self.root.as_os_str().as_encoded_bytes())
    }
    fn checked(&self) -> bool {
        let file = self.root.join("carbon.sqlite");
        if !plain_dir(&self.root) || checked_file(&file).is_err() {
            return false;
        }
        for suffix in ["-wal", "-shm", "-journal"] {
            let sidecar = self.root.join(format!("carbon.sqlite{suffix}"));
            if !fs::symlink_metadata(&sidecar)
                .is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
                && checked_file(&sidecar).is_err()
            {
                return false;
            }
        }
        let Some(id) = &self.id else { return true };
        let Some(dir) = self.root.parent() else {
            return false;
        };
        let marker = dir.join(MARKER);
        valid_id(id)
            && plain_dir(dir)
            && checked_file(&marker).is_ok()
            && fs::metadata(&marker).is_ok_and(|s| s.len() == 32)
            && fs::read(&marker).is_ok_and(|registered| registered == id.as_bytes())
    }
    fn verify(&self, base: &Path) -> Result<()> {
        ensure!(self.checked(), UNAVAILABLE);
        let db = Connection::open_with_flags(
            self.root.join("carbon.sqlite"),
            OpenFlags::SQLITE_OPEN_READ_ONLY,
        )?;
        db.pragma_update(None, "trusted_schema", false)?;
        ensure!(
            eligible(base, &self.root, &db) && setting(&db, "profile").is_object(),
            UNAVAILABLE
        );
        Ok(())
    }
}

fn choices(base: &Path) -> Vec<Choice> {
    let mut found = Vec::new();
    if !plain_dir(base) {
        return found;
    }
    let standard = Choice {
        id: None,
        root: base.join("Dati"),
    };
    if standard.checked() {
        found.push(standard)
    }
    let profiles = base.join("Profili");
    if !plain_dir(&profiles) {
        return found;
    }
    if let Ok(entries) = fs::read_dir(&profiles) {
        for entry in entries.flatten() {
            let Some(id) = entry
                .file_name()
                .to_str()
                .filter(|id| valid_id(id))
                .map(String::from)
            else {
                continue;
            };
            if !plain_dir(&entry.path()) || checked_file(&entry.path().join(MARKER)).is_err() {
                continue;
            }
            let choice = Choice {
                id: Some(id),
                root: entry.path().join("Dati"),
            };
            if choice.checked() {
                found.push(choice)
            }
        }
    }
    found.sort_by(|a, b| a.id.cmp(&b.id));
    found
}

// A damaged registration must never be accepted as a destination. The current
// service is already open and has verified its owner, so keep its read-only
// "In use here" row even if its marker is missing. This also lets its owner
// reach another registered profile without repairing the marker first.
fn list_rows(mut items: Vec<Choice>, base: &Path, root: &Path) -> Value {
    // Never use the read-only fallback row below as a startup destination.
    let startup = preference::selected(base, Some(&items));
    if !items.iter().any(|item| item.root == root) {
        let id = (root != base.join("Dati"))
            .then(|| root.parent()?.file_name()?.to_str().map(String::from))
            .flatten();
        items.push(Choice {
            id,
            root: root.to_owned(),
        });
        items.sort_by(|a, b| a.id.cmp(&b.id));
    }
    Value::Array(
        items
            .iter()
            .map(|item| {
                let selected = match &startup {
                    Ok(Some(dir)) => item.root.parent() == Some(dir.as_path()),
                    Ok(None) => item.id.is_none(),
                    Err(_) => false,
                };
                let mut row = json!({
                    "key":item.key(),"personal":item.id.is_some(),"current":item.root==root,
                    "startup":selected
                });
                if startup.is_err() {
                    row["startupInvalid"] = json!(true);
                }
                row
            })
            .collect(),
    )
}

// Probe without creating a session and without accepting a link. A second
// installation can own the profile but cannot be activated by this copy.
// The child still acquires its own exclusive lock on startup.
pub(super) fn session_in_use(root: &Path) -> Result<bool> {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT;
    let path = root.join(".session");
    match fs::symlink_metadata(&path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Ok(meta)
            if meta.is_file()
                && meta.file_attributes() & (0x400 | 0x1000 | 0x40000 | 0x400000) == 0 => {}
        _ => anyhow::bail!(UNAVAILABLE),
    }
    let file = fs::File::options()
        .read(true)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    let meta = file.metadata()?;
    ensure!(
        meta.is_file() && meta.file_attributes() & (0x400 | 0x1000 | 0x40000 | 0x400000) == 0,
        UNAVAILABLE
    );
    match fs2::FileExt::try_lock_shared(&file) {
        Ok(()) => {
            fs2::FileExt::unlock(&file)?;
            Ok(false)
        }
        Err(e) if e.raw_os_error() == fs2::lock_contended_error().raw_os_error() => Ok(true),
        Err(e) => Err(e.into()),
    }
}

// Unlike the default first launch, the explicit secondary standard-profile
// switch can only reopen an existing, verified installation. Recheck in the
// child before Service::open could create any files in the standard root.
pub(super) fn verify_standard(base: &Path) -> Result<()> {
    ensure!(plain_dir(base), UNAVAILABLE);
    let standard = Choice {
        id: None,
        root: base.join("Dati"),
    };
    standard.verify(base)?;
    ensure!(!session_in_use(&standard.root)?, UNAVAILABLE);
    Ok(())
}

fn existing_session(
    launch: Launch,
    activate_existing: impl FnOnce() -> bool,
    in_use: impl FnOnce() -> Result<bool>,
) -> Result<Option<Value>> {
    // A strict session must never restore or foreground a pre-existing window.
    // Its position and launch policy belong to the other instance.
    if !launch.secondary && !launch.light && activate_existing() {
        return Ok(Some(json!({"activated":true})));
    }
    if in_use()? {
        return Ok(Some(if launch.secondary {
            json!({"busy":true, "secondaryOnly":true})
        } else {
            json!({"busy":true})
        }));
    }
    Ok(None)
}

impl Service {
    pub(super) fn profiles_action(&self, method: &str, a: &Value) -> Result<Value> {
        let window = self
            .parent_window
            .lock()
            .unwrap()
            .clone()
            .context(UNAVAILABLE)?;
        let base = window.app_handle().path().app_local_data_dir()?;
        ensure!(eligible(&base, &self.root, &*self.conn()?), UNAVAILABLE);
        if method == "profiles.discover" {
            let added = legacy::discover(&base, a).map_err(|_| anyhow::anyhow!(UNAVAILABLE))?;
            if self.root == base.join("Dati") {
                self.personal_count.store(personal_count(&base), SeqCst);
            }
            return Ok(json!({"added":added}));
        }
        if method == "profiles.startup" {
            preference::save(&base, a).map_err(|_| anyhow::anyhow!(UNAVAILABLE))?;
        }
        if matches!(method, "profiles.list" | "profiles.startup") {
            return Ok(refreshed_rows(&base, &self.root, &self.personal_count));
        }
        ensure!(
            method == "profiles.open" && a["consent"] == true,
            UNAVAILABLE
        );
        let choices = choices(&base);
        let choice = choices
            .iter()
            .find(|item| item.root != self.root && item.key() == string(a, "key"))
            .context(UNAVAILABLE)?;
        choice
            .verify(&base)
            .map_err(|_| anyhow::anyhow!(UNAVAILABLE))?;
        let launch = Launch::current()?;
        if let Some(result) = existing_session(
            launch,
            || activate(&choice.root),
            || session_in_use(&choice.root),
        )
        .map_err(|_| anyhow::anyhow!(UNAVAILABLE))?
        {
            return Ok(result);
        }
        let preferred = if !launch.secondary
            && let (Ok(Some(current)), Ok(Some(primary))) =
                (window.current_monitor(), window.primary_monitor())
            && current.position() != primary.position()
        {
            let pos = current.position();
            Some((pos.x, pos.y))
        } else {
            None
        };
        Command::new(std::env::current_exe()?)
            .args(launch.child_args(choice.id.as_deref(), None, preferred)?)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .context(UNAVAILABLE)?;
        Ok(json!({"activated":false}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn secondary_switch_never_activates_existing_windows() -> Result<()> {
        let launch = Launch {
            secondary: true,
            manual: true,
            suspend_gpu: true,
            standard: false,
            light: false,
            inherited_light: false,
        };
        let forbidden =
            || -> bool { panic!("a secondary window must not activate another instance") };
        assert_eq!(
            existing_session(launch, forbidden, || Ok(true))?,
            Some(json!({"busy":true, "secondaryOnly":true}))
        );
        assert_eq!(existing_session(launch, forbidden, || Ok(false))?, None);
        assert!(
            existing_session(launch, forbidden, || anyhow::bail!("busy probe failed")).is_err()
        );
        Ok(())
    }

    #[test]
    fn ordinary_switch_still_activates_its_window_before_probing_the_lock() -> Result<()> {
        assert_eq!(
            existing_session(Launch::default(), || true, || panic!("already active"))?,
            Some(json!({"activated":true}))
        );
        assert_eq!(
            existing_session(Launch::default(), || false, || Ok(true))?,
            Some(json!({"busy":true}))
        );
        Ok(())
    }

    fn seed(root: &Path, owner: Option<&str>) -> Connection {
        fs::create_dir_all(root).unwrap();
        let db = Connection::open(root.join("carbon.sqlite")).unwrap();
        db.execute_batch("CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);")
            .unwrap();
        set(&db, "profile", &json!({"name":"Synthetic"})).unwrap();
        if let Some(id) = owner {
            set(&db, "setupOwner", &json!(id)).unwrap()
        }
        db
    }

    #[test]
    fn an_existing_profile_shortcut_never_initializes_an_empty_database() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let base = temp.path();
        let id = new_id();
        let dir = base.join("Profili").join(&id);
        let root = dir.join("Dati");
        let file = root.join("carbon.sqlite");
        assert!(pin_named(base, &dir, false).is_err());
        assert!(!dir.exists());
        drop(pin_named(base, &dir, true)?);
        assert!(dir.is_dir() && !root.exists());
        assert!(pin_named(base, &dir, true).is_err());
        assert!(pin_named(base, &dir, false).is_err());
        assert!(!file.exists());
        fs::create_dir(&root)?;
        fs::write(&file, [])?;
        assert!(pin_named(base, &dir, false).is_err());
        assert_eq!(fs::metadata(&file)?.len(), 0);
        let db = seed(&root, None);
        drop(pin_named(base, &dir, false)?);
        set(&db, "setupOwner", &json!(new_id()))?;
        assert!(pin_named(base, &dir, false).is_err());
        set(&db, "setupOwner", &json!(id))?;
        drop(pin_named(base, &dir, false)?);
        assert!(!dir.join(MARKER).exists());
        Ok(())
    }

    #[test]
    fn light_launch_only_reopens_a_verified_default_without_rewriting_the_choice() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let base = temp.path();
        let standard = base.join("Dati");
        let marker = base.join(preference::FILE);
        assert!(light_root(base).is_err());
        assert!(!standard.exists() && !marker.exists());
        let _standard = seed(&standard, None);
        assert_eq!(light_root(base)?, base);
        assert!(!marker.exists());
        let owner = new_id();
        let personal = base.join("Profili").join(&owner);
        let root = personal.join("Dati");
        let db = seed(&root, Some(&owner));
        enroll(base, &root, &db)?;
        let rows = choices(base);
        assert_eq!(light_root(base)?, base);
        preference::save(base, &json!({"key":rows[1].key(),"consent":true}))?;
        assert_eq!(light_root(base)?, personal);
        assert_eq!(fs::read(&marker)?, rows[1].key().as_bytes());
        // A broken personal profile must not silently open the standard one.
        set(&db, "restored", &json!(true))?;
        assert!(light_root(base).is_err());
        set(&db, "restored", &json!(false))?;
        set(&db, "setupOwner", &json!(new_id()))?;
        assert!(light_root(base).is_err());
        assert_eq!(fs::read(&marker)?, rows[1].key().as_bytes());
        preference::save(base, &json!({"key":rows[0].key(),"consent":true}))?;
        assert_eq!(light_root(base)?, base);
        assert_eq!(fs::read(&marker)?, rows[0].key().as_bytes());
        fs::write(&marker, "broken")?;
        assert!(light_root(base).is_err());
        assert_eq!(fs::read(&marker)?, b"broken");
        Ok(())
    }

    #[test]
    fn light_child_requires_the_exact_registered_destination_without_fallback() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let base = temp.path();
        let marker = base.join(preference::FILE);
        fs::write(&marker, "broken")?;
        let standard = base.join("Dati");
        assert!(pin_light_target(base, base, false).is_err());
        assert!(!standard.exists());
        let _standard = seed(&standard, None);
        drop(pin_light_target(base, base, false)?);
        let owner = new_id();
        let personal = base.join("Profili").join(&owner);
        let root = personal.join("Dati");
        assert!(pin_light_target(base, &personal, false).is_err());
        assert!(!personal.exists());
        let db = seed(&root, Some(&owner));
        assert!(pin_light_target(base, &personal, false).is_err());
        assert!(!personal.join(MARKER).exists());
        enroll(base, &root, &db)?;
        drop(pin_light_target(base, &personal, false)?);
        assert!(!root.join(".session").exists());
        let path = root.join(".session");
        fs::write(&path, "existing")?;
        let lock = fs::File::options().read(true).write(true).open(&path)?;
        fs2::FileExt::try_lock_exclusive(&lock)?;
        assert!(pin_light_target(base, &personal, false).is_err());
        drop(lock);
        drop(pin_light_target(base, &personal, false)?);
        set(&db, "setupOwner", &json!(new_id()))?;
        assert!(pin_light_target(base, &personal, false).is_err());
        assert_eq!(fs::read(path)?, b"existing");
        assert_eq!(fs::read(marker)?, b"broken");
        Ok(())
    }

    #[test]
    fn inherited_light_checks_the_restored_copy_lock_instead_of_the_parent() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let base = temp.path();
        let owner = base.join("Dati");
        let _owner = seed(&owner, None);
        let lock = |root: &Path| -> Result<fs::File> {
            let file = fs::File::options()
                .read(true)
                .write(true)
                .create_new(true)
                .open(root.join(".session"))?;
            fs2::FileExt::try_lock_exclusive(&file)?;
            Ok(file)
        };
        let _active = lock(&owner)?;
        let id = new_id();
        let copy = base.join("Ripristini").join(&id);
        let data = copy.join("Dati");
        let db = seed(&data, None);
        set(&db, "restored", &json!(true))?;
        fs::write(
            copy.join("eden-restored.json"),
            json!({"schema":1,"id":id}).to_string(),
        )?;
        let verified = crate::backup::verified_copy(base, &id)?;
        drop(pin_light_target(base, &verified, true)?);
        assert!(pin_light_target(base, &verified, false).is_err());
        let _busy = lock(&data)?;
        assert!(pin_light_target(base, &verified, true).is_err());
        assert!(!base.join(preference::FILE).exists());
        Ok(())
    }

    #[test]
    fn light_refuses_a_locked_default_without_touching_its_session() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let base = temp.path();
        let standard = base.join("Dati");
        let _standard = seed(&standard, None);
        let session = standard.join(".session");
        fs::write(&session, b"existing")?;
        let locked = fs::File::options().read(true).write(true).open(&session)?;
        fs2::FileExt::try_lock_exclusive(&locked)?;
        assert!(light_root(base).is_err());
        drop(locked);
        assert_eq!(light_root(base)?, base);
        assert_eq!(fs::read(&session)?, b"existing");
        assert!(!base.join(preference::FILE).exists());
        Ok(())
    }

    #[test]
    fn light_does_not_activate_a_window_with_a_different_startup_policy() -> Result<()> {
        let light = Launch {
            light: true,
            manual: true,
            suspend_gpu: true,
            ..Launch::default()
        };
        for inherited_light in [false, true] {
            let launch = Launch {
                inherited_light,
                ..light
            };
            assert_eq!(
                existing_session(launch, || panic!("foreground"), || Ok(true))?,
                Some(json!({"busy":true}))
            );
            assert_eq!(
                existing_session(launch, || panic!("foreground"), || Ok(false))?,
                None
            );
        }
        Ok(())
    }

    #[test]
    fn startup_is_explicit_and_independent_of_the_current_window() -> Result<()> {
        let t = tempfile::tempdir()?;
        let base = t.path();
        let standard = base.join("Dati");
        let marker = base.join(preference::FILE);
        assert_eq!(startup_root(base)?, None);
        assert_eq!(personal_count(base), 0);
        assert!(!standard.exists() && !marker.exists());
        let _standard = seed(&standard, None);
        let owner = new_id();
        let personal = base.join("Profili").join(&owner);
        let root = personal.join("Dati");
        let db = seed(&root, Some(&owner));
        enroll(base, &root, &db)?;
        assert_eq!(personal_count(base), 1);
        let rows = list_rows(choices(base), base, &root);
        assert_eq!(rows[0]["startup"], true);
        assert_eq!(rows[1]["startup"], false);
        assert_eq!(rows[1]["current"], true);
        assert!(!marker.exists());
        let key = rows[1]["key"].as_str().unwrap();
        preference::save(
            base,
            &json!({"key":key,"consent":true,"project":new_id(),"chat":new_id()}),
        )?;
        assert_eq!(fs::read(&marker)?, key.as_bytes());
        assert_eq!(key.len(), 64);
        assert_eq!(startup_root(base)?, Some(personal));
        let other = list_rows(choices(base), base, &standard);
        assert_eq!(other[0]["current"], true);
        assert_eq!(other[0]["startup"], false);
        assert_eq!(other[1]["startup"], true);
        assert!(other[1].get("startupInvalid").is_none());
        preference::save(base, &json!({"key":rows[0]["key"],"consent":true}))?;
        assert_eq!(startup_root(base)?, None);
        assert_eq!(
            fs::read_to_string(marker)?,
            rows[0]["key"].as_str().unwrap()
        );
        Ok(())
    }

    #[test]
    fn startup_revalidates_ownership_and_allows_explicit_recovery() -> Result<()> {
        let t = tempfile::tempdir()?;
        let base = t.path();
        let standard = base.join("Dati");
        let _standard = seed(&standard, None);
        let owner = new_id();
        let root = base.join("Profili").join(&owner).join("Dati");
        let db = seed(&root, Some(&owner));
        enroll(base, &root, &db)?;
        let entries = choices(base);
        let key = entries[1].key();
        let selection = json!({"key":key,"consent":true});
        for invalid in [
            json!({"key":key}),
            json!({"key":key,"consent":false}),
            json!({"key":owner,"consent":true}),
            json!({"key":key,"consent":true,"path":"other"}),
            json!({"key":key,"consent":true,"project":"../Dati"}),
            json!({"key":"0".repeat(64),"consent":true}),
        ] {
            assert!(preference::save(base, &invalid).is_err());
        }
        let marker = base.join(preference::FILE);
        assert!(!marker.exists());
        preference::save(base, &selection)?;
        set(&db, "restored", &json!(true))?;
        assert!(startup_root(base).is_err());
        assert!(preference::save(base, &selection).is_err());
        set(&db, "restored", &json!(false))?;
        set(&db, "setupOwner", &json!(new_id()))?;
        assert!(startup_root(base).is_err());
        set(&db, "setupOwner", &json!(owner))?;
        fs::write(root.parent().unwrap().join(MARKER), new_id())?;
        assert!(startup_root(base).is_err());
        assert!(preference::save(base, &selection).is_err());
        let rows = list_rows(choices(base), base, &root);
        assert_eq!(rows.as_array().unwrap().len(), 2);
        for row in rows.as_array().unwrap() {
            assert_eq!(row["startup"], false);
            assert_eq!(row["startupInvalid"], true);
        }
        assert_eq!(fs::read_to_string(&marker)?, key);
        fs::write(&marker, "broken")?;
        assert!(startup_root(base).is_err());
        preference::save(base, &json!({"key":entries[0].key(),"consent":true}))?;
        assert_eq!(startup_root(base)?, None);
        Ok(())
    }

    #[test]
    fn startup_rejects_aliases_and_counts_only_registered_personal_profiles() -> Result<()> {
        let t = tempfile::tempdir()?;
        let base = t.path();
        let _standard = seed(&base.join("Dati"), None);
        let key = choices(base)[0].key();
        let other = base.join("other");
        fs::write(&other, &key)?;
        fs::hard_link(&other, base.join(preference::FILE))?;
        assert!(startup_root(base).is_err());
        assert!(preference::save(base, &json!({"key":key,"consent":true})).is_err());
        assert_eq!(fs::read_to_string(&other)?, key);
        for n in 0..3 {
            let id = new_id();
            let root = base.join("Profili").join(&id).join("Dati");
            let db = seed(&root, Some(&id));
            assert_eq!(personal_count(base), n);
            enroll(base, &root, &db)?;
        }
        assert_eq!(personal_count(base), 2);
        Ok(())
    }

    #[test]
    fn open_standard_window_follows_registration_and_removal_on_list() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let base = temp.path();
        let standard = base.join("Dati");
        let _standard = seed(&standard, None);
        let count = AtomicUsize::new(personal_count(base));
        assert_eq!(count.load(SeqCst), 0);
        let id = new_id();
        let dir = base.join("Profili").join(&id);
        let root = dir.join("Dati");
        let db = seed(&root, Some(&id));
        enroll(base, &root, &db)?;
        assert_eq!(count.load(SeqCst), 0);
        let rows = refreshed_rows(base, &standard, &count);
        assert_eq!(rows.as_array().unwrap().len(), 2);
        assert_eq!(rows[1]["personal"], true);
        assert_eq!(count.load(SeqCst), 1);
        let separate = AtomicUsize::new(0);
        refreshed_rows(base, &root, &separate);
        assert_eq!(separate.load(SeqCst), 0);
        fs::remove_file(dir.join(MARKER))?;
        let rows = refreshed_rows(base, &standard, &count);
        assert_eq!(rows.as_array().unwrap().len(), 1);
        assert_eq!(rows[0]["current"], true);
        assert_eq!(count.load(SeqCst), 0);
        assert!(root.join("carbon.sqlite").is_file());
        assert!(!base.join(preference::FILE).exists());
        Ok(())
    }

    #[test]
    fn list_only_registered_profiles_and_revalidate_before_open() {
        let t = tempfile::tempdir().unwrap();
        let base = t.path();
        let id = new_id();
        let root = base.join("Profili").join(&id).join("Dati");
        let db = seed(&root, Some(&id));
        let other = base.join("Profili").join(new_id()).join("Dati");
        let sandbox = seed(&other, None);
        enroll(base, &other, &sandbox).unwrap();
        assert!(choices(base).is_empty());
        let _std = seed(&base.join("Dati"), None);
        enroll(base, &root, &db).unwrap();
        enroll(base, &root, &db).unwrap();
        let rows = choices(base);
        assert_eq!(rows.len(), 2);
        assert!(rows[0].id.is_none() && rows[1].id.as_ref() == Some(&id));
        assert_ne!(rows[0].key(), rows[1].key());
        assert!(!rows[1].key().contains(&id));
        rows[1].verify(base).unwrap();
        set(&db, "restored", &json!(true)).unwrap();
        assert!(rows[1].verify(base).is_err());
        set(&db, "restored", &json!(false)).unwrap();
        set(&db, "setupOwner", &json!(new_id())).unwrap();
        assert!(rows[1].verify(base).is_err());
        fs::write(root.parent().unwrap().join(MARKER), "../other").unwrap();
        assert!(rows[1].verify(base).is_err());
        assert_eq!(choices(base).len(), 1);
    }
    #[test]
    fn broken_marker_only_keeps_the_current_row_for_its_verified_owner() -> Result<()> {
        let t = tempfile::tempdir()?;
        let base = t.path();
        let id = new_id();
        let root = base.join("Profili").join(&id).join("Dati");
        let db = seed(&root, Some(&id));
        let _standard = seed(&base.join("Dati"), None);
        assert!(eligible(base, &root, &db));
        let marker = root.parent().unwrap().join(MARKER);
        fs::write(&marker, b"")?;
        let initial = choices(base);
        assert_eq!(initial.len(), 1);
        let rows = list_rows(initial, base, &root);
        assert_eq!(rows.as_array().unwrap().len(), 2);
        assert_eq!(rows[0]["current"], false);
        assert_eq!(rows[1]["current"], true);
        assert_eq!(rows[1]["personal"], true);
        assert!(!rows.to_string().contains(&id));
        let other = list_rows(choices(base), base, &base.join("Dati"));
        assert_eq!(other.as_array().unwrap().len(), 1);
        assert!(fs::read(&marker)?.is_empty());
        Ok(())
    }
    #[test]
    fn detect_busy_session_without_starting_or_changing_a_profile() -> Result<()> {
        let t = tempfile::tempdir()?;
        let path = t.path().join(".session");
        assert!(!session_in_use(t.path())?);
        assert!(!path.exists());
        fs::write(&path, b"existing")?;
        let locked = fs::File::options().read(true).write(true).open(&path)?;
        fs2::FileExt::try_lock_exclusive(&locked)?;
        assert!(session_in_use(t.path())?);
        drop(locked);
        assert!(!session_in_use(t.path())?);
        assert_eq!(fs::read(&path)?, b"existing");
        let wrong = tempfile::tempdir()?;
        fs::create_dir(wrong.path().join(".session"))?;
        assert!(session_in_use(wrong.path()).is_err());
        Ok(())
    }
    #[test]
    fn invalid_directory_names_and_restored_copies_are_ignored() {
        assert!(!valid_id("../Dati"));
        assert!(!valid_id(&"X".repeat(32)));
        let t = tempfile::tempdir().unwrap();
        let id = new_id();
        let root = t.path().join("Restore").join(&id).join("Dati");
        let db = seed(&root, Some(&id));
        assert!(!eligible(t.path(), &root, &db));
        enroll(t.path(), &root, &db).unwrap();
        assert!(!root.parent().unwrap().join(MARKER).exists());
    }
}
