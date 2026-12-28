//! Synthetic headers and isolated temporary directories only. No engine,
//! live model, HTTP client, OS picker, credential store or external process.
use super::*;
use std::fs;

pub(crate) fn synthetic(seed: u8) -> Vec<u8> {
    fn text(dst: &mut Vec<u8>, value: &str) {
        dst.extend((value.len() as u64).to_le_bytes());
        dst.extend(value.as_bytes());
    }
    let mut blob = b"GGUF".to_vec();
    blob.extend(3_u32.to_le_bytes());
    blob.extend(1_u64.to_le_bytes());
    blob.extend(2_u64.to_le_bytes());
    text(&mut blob, "general.architecture");
    blob.extend(8_u32.to_le_bytes());
    text(&mut blob, "sample");
    text(&mut blob, "sample.context_length");
    blob.extend(4_u32.to_le_bytes());
    blob.extend(4096_u32.to_le_bytes());
    blob.resize(4096, seed);
    blob
}

// For Service-level backup tests. Replace ONLY the folder dialog. The
// actual move still checks admission, disk space, owner, project, journal,
// catalog, copy, readback and the commit through the public dispatch.
pub(crate) fn move_fixture(app: &std::sync::Arc<Service>, selected: &Path) -> Result<Value> {
    let epoch = app.relocate.begin_review()?;
    let paths = Locations::new(app)?;
    let (project, owner, weights) = {
        let db = app.conn()?;
        (
            setting(&db, "project"),
            journal::owner(&db)?,
            journal::catalog(&db)?,
        )
    };
    let record = disk::prepare(&paths, selected, owner, weights)?;
    let fits = disk::space(&record, Action::Move, &paths.home)?.2;
    let ticket = new_id();
    app.relocate.remember(Ticket {
        id: ticket.clone(),
        issued: Instant::now(),
        action: Action::Move,
        project: project.as_str().context(BAD)?.to_owned(),
        record,
        epoch,
        fits,
    })?;
    app.dispatch(
        "storage.moveStart",
        &json!({"project":project,"ticket":ticket,"consent":true}),
    )
}

struct Fixture {
    db: Connection,
    paths: Locations,
    selected: PathBuf,
    project: String,
    _tmp: tempfile::TempDir,
}

impl Fixture {
    fn new() -> Result<Self> {
        let tmp = tempfile::tempdir()?;
        let data = tmp.path().join("AppData");
        let paths = Locations {
            home: data.join("Dati/Modelli"),
            data,
            program: tmp.path().join("App"),
        };
        let selected = tmp.path().join("Caffè e tè Ω");
        fs::create_dir_all(&paths.home)?;
        fs::create_dir(&paths.program)?;
        fs::create_dir(&selected)?;
        let db = Connection::open_in_memory()?;
        db.execute_batch(include_str!("../../schema.sql"))?;
        db.pragma_update(None, "user_version", 1_i64)?;
        let project = new_id();
        let space = new_id();
        db.execute("INSERT INTO spaces VALUES(?,'A','box',0)", [&space])?;
        db.execute(
            "INSERT INTO projects(id,space,name,created,modified) VALUES(?,?,'P',1,1)",
            [&project, &space],
        )?;
        set(&db, "profile", &json!({"id":new_id()}))?;
        set(&db, "project", &json!(project))?;
        let fixture = Self {
            db,
            paths,
            selected,
            project,
            _tmp: tmp,
        };
        fixture.add(1)?;
        fixture.add(2)?;
        Ok(fixture)
    }

    fn add(&self, seed: u8) -> Result<String> {
        let content = synthetic(seed);
        let id = hash(&content);
        let path = self.paths.home.join(format!("{id}.gguf"));
        fs::write(&path, &content)?;
        gguf::inspect(&path)?;
        self.db.execute(
            "INSERT INTO models(id,name,bytes,source,installed) VALUES(?,'A',?,'fixture',1)",
            rusqlite::params![id, content.len() as i64],
        )?;
        Ok(id)
    }

    fn review(&self) -> Result<Group> {
        disk::prepare(
            &self.paths,
            &self.selected,
            journal::owner(&self.db)?,
            journal::catalog(&self.db)?,
        )
    }

    fn commit(&mut self, group: &Group, action: Action) -> Result<Group> {
        let held = disk::prepare_io(&self.paths, group, action, || Ok(()))?;
        journal::begin(&mut self.db, group, action, &self.project)?;
        let mut done = 0;
        let (next, _guards) = disk::transfer(group, action, held, |_, n| {
            assert!(n >= done);
            done = n;
            Ok(())
        })?;
        assert_eq!(
            done,
            group.bytes() * if action == Action::Move { 2 } else { 1 }
        );
        journal::publish(&mut self.db, group, &next, action, &self.project, || Ok(()))?;
        Ok(next)
    }
}

fn version(db: &Connection) -> Result<i64> {
    Ok(db.pragma_query_value(None, "user_version", |r| r.get(0))?)
}

#[test]
fn secondary_group_survives_reopen_and_return_without_the_second_volume() -> Result<()> {
    let mut f = Fixture::new()?;
    fs::create_dir(f.paths.home.join("Pacchetti"))?;
    for name in ["unknown.gguf", "x.part", "Pacchetti/asset"] {
        fs::write(f.paths.home.join(name), b"untouched")?;
    }
    let group = f.review()?;
    assert!(!group.folder.exists());
    assert_eq!(group.bytes(), 8192);
    let options = format!("options:{}", f.project);
    set(&f.db, &options, &json!({"model":group.members[0].id}))?;
    let old = setting(&f.db, &options);
    let active = f.commit(&group, Action::Move)?;
    assert_eq!(version(&f.db)?, 2);
    assert_eq!(setting(&f.db, &options), old);
    assert_eq!(fs::read_dir(&active.folder)?.count(), 3);
    for m in &active.members {
        let item = disk::resolve(&f.paths.home, &active, m)?;
        assert!(item.existing());
        assert_eq!(item.path().parent(), Some(active.folder.as_path()));
        assert_eq!(item.reader(m.bytes)?.metadata()?.len(), m.bytes);
        assert_eq!(file_hash(item.path())?, m.id);
        assert!(uses_secondary(&f.db, &m.id)?);
    }
    assert!(journal::dismiss(&mut f.db, &f.project, &group.id).is_err());
    let future = f.add(3)?;
    assert!(active.active_file(&future).is_none());
    assert!(!uses_secondary(&f.db, &future)?);
    // A brand new connection to an isolated copy sees the durable mapping.
    let mut reopened = Connection::open_in_memory()?;
    rusqlite::backup::Backup::new(&f.db, &mut reopened)?.step(-1)?;
    f.db = reopened;
    let active = journal::load(&f.db)?.unwrap();
    assert_eq!(active.summary()["state"], "active");
    assert_eq!(check_store(&f.db)?, 2);
    let missing = f.selected.join("detached");
    fs::rename(&active.folder, &missing)?;
    assert_eq!(check_store(&f.db)?, 2);
    assert!(disk::resolve(&f.paths.home, &active, &active.members[0]).is_err());
    disk::review_originals(&f.paths.home, &active)?;
    let retained = f.commit(&active, Action::Return)?;
    assert_eq!(retained.summary()["state"], "retained");
    assert_eq!(version(&f.db)?, 1);
    assert_eq!(check_store(&f.db)?, 1);
    journal::dismiss(&mut f.db, &f.project, &retained.id)?;
    assert!(journal::load(&f.db)?.is_none());
    assert_eq!(setting(&f.db, &options), old);
    for m in &group.members {
        let filename = format!("{}.gguf", m.id);
        assert_eq!(file_hash(&missing.join(&filename))?, m.id);
        assert_eq!(file_hash(&f.paths.home.join(&filename))?, m.id);
        assert!(!uses_secondary(&f.db, &m.id)?);
    }
    for name in ["unknown.gguf", "x.part", "Pacchetti/asset"] {
        assert_eq!(fs::read(f.paths.home.join(name))?, b"untouched");
    }
    Ok(())
}

#[test]
fn changed_catalog_wrong_profile_and_replaced_parent_cannot_activate() -> Result<()> {
    let mut f = Fixture::new()?;
    let group = f.review()?;
    assert!(journal::check(&f.db, &group, Action::Move, &new_id(), false).is_err());
    let profile = setting(&f.db, "profile");
    set(&f.db, "profile", &json!({"id":new_id()}))?;
    assert!(journal::check(&f.db, &group, Action::Move, &f.project, false).is_err());
    set(&f.db, "profile", &profile)?;
    f.add(9)?;
    assert!(journal::begin(&mut f.db, &group, Action::Move, &f.project).is_err());
    assert!(journal::load(&f.db)?.is_none());
    let fresh = f.review()?;
    fs::rename(&f.selected, f.selected.with_file_name("original-selection"))?;
    fs::create_dir(&f.selected)?;
    assert!(disk::prepare_io(&f.paths, &fresh, Action::Move, || Ok(())).is_err());
    assert!(!fresh.folder.exists());
    Ok(())
}

#[test]
fn cancellation_and_database_failure_never_publish_or_remove_files() -> Result<()> {
    for cancel_during_copy in [true, false] {
        let mut f = Fixture::new()?;
        let group = f.review()?;
        let held = disk::prepare_io(&f.paths, &group, Action::Move, || Ok(()))?;
        journal::begin(&mut f.db, &group, Action::Move, &f.project)?;
        let transfer = disk::transfer(&group, Action::Move, held, |phase, done| {
            ensure!(!cancel_during_copy || phase != "verify" || done == 0, STOP);
            Ok(())
        });
        if cancel_during_copy {
            assert!(transfer.is_err());
        } else {
            let (next, _pins) = transfer?;
            let result =
                journal::publish(&mut f.db, &group, &next, Action::Move, &f.project, || {
                    bail!("synthetic transaction failure")
                });
            assert!(result.is_err());
        }
        let interrupted = journal::load(&f.db)?.unwrap();
        assert_eq!(interrupted.summary()["state"], "copying");
        assert_eq!(version(&f.db)?, 1);
        assert!(interrupted.active_file(&group.members[0].id).is_none());
        let target = group.folder.join(format!("{}.gguf", group.members[0].id));
        assert!(target.exists());
        journal::dismiss(&mut f.db, &f.project, &interrupted.id)?;
        assert!(target.exists());
        for m in &group.members {
            assert_eq!(
                file_hash(&f.paths.home.join(format!("{}.gguf", m.id)))?,
                m.id
            );
        }
    }
    Ok(())
}

#[test]
fn corrupt_original_prevents_a_return_and_a_missing_pointer_fails_closed() -> Result<()> {
    let mut f = Fixture::new()?;
    let group = f.review()?;
    let active = f.commit(&group, Action::Move)?;
    let m = &active.members[0];
    fs::write(f.paths.home.join(format!("{}.gguf", m.id)), synthetic(99))?;
    assert!(f.commit(&active, Action::Return).is_err());
    assert_eq!(version(&f.db)?, 2);
    let stored = journal::load(&f.db)?.unwrap();
    assert_eq!(stored.summary()["state"], "active");
    assert_eq!(
        file_hash(disk::resolve(&f.paths.home, &stored, m)?.path())?,
        m.id
    );
    f.db.execute("DELETE FROM model_relocation", [])?;
    assert!(journal::load(&f.db).is_err());
    Ok(())
}

#[test]
fn only_fresh_folders_and_unlinked_files_are_eligible() -> Result<()> {
    let f = Fixture::new()?;
    for dir in [&f.paths.home, &f.paths.data, &f.paths.program] {
        assert!(
            disk::prepare(
                &f.paths,
                dir,
                journal::owner(&f.db)?,
                journal::catalog(&f.db)?
            )
            .is_err()
        );
    }
    let g = f.review()?;
    fs::create_dir(&g.folder)?;
    let collision = g.folder.join(format!("{}.gguf", g.members[0].id));
    fs::write(&collision, b"not ours")?;
    assert!(disk::prepare_io(&f.paths, &g, Action::Move, || Ok(())).is_err());
    assert_eq!(fs::read(&collision)?, b"not ours");
    let path = f.paths.home.join(format!("{}.gguf", g.members[0].id));
    fs::hard_link(&path, f.selected.join("another-name"))?;
    assert!(f.review().is_err());
    assert!(check_removal(&path).is_err());
    assert!(disk::primary(path.clone(), false).is_err());
    assert_eq!(file_hash(&path)?, g.members[0].id);
    Ok(())
}

#[test]
fn legacy_store_and_damaged_location_guards() -> Result<()> {
    let db = Connection::open_in_memory()?;
    assert_eq!(check_store(&db)?, 0);
    db.pragma_update(None, "user_version", 1_i64)?;
    assert_eq!(check_store(&db)?, 1);
    db.pragma_update(None, "user_version", 2_i64)?;
    assert!(check_store(&db).is_err());
    db.execute_batch(include_str!("../../schema.sql"))?;
    assert!(check_store(&db).is_err());
    db.pragma_update(None, "user_version", 3_i64)?;
    assert!(check_store(&db).is_err());
    let mut f = Fixture::new()?;
    let pending = f.review()?;
    let mut invalid = pending.clone();
    invalid.folder =
        PathBuf::from(r"\\example.invalid\test").join(pending.folder.file_name().unwrap());
    assert!(invalid.validate().is_err()); // purely lexical, no network probe
    invalid.folder = f
        .selected
        .join("..")
        .join(pending.folder.file_name().unwrap());
    assert!(invalid.validate().is_err());
    let active = f.commit(&pending, Action::Move)?;
    assert_eq!(check_store(&f.db)?, 2);
    f.db.pragma_update(None, "user_version", 1_i64)?;
    assert!(check_store(&f.db).is_err());
    f.db.pragma_update(None, "user_version", 2_i64)?;
    f.db.execute(
        "UPDATE models SET bytes=bytes+1 WHERE id=?",
        [&active.members[0].id],
    )?;
    assert!(check_store(&f.db).is_err());
    Ok(())
}

#[test]
fn held_writers_linked_copies_and_invalid_pins_are_rejected() -> Result<()> {
    let mut f = Fixture::new()?;
    let group = f.review()?;
    let first = &group.members[0];
    let filename = format!("{}.gguf", first.id);
    let home = f.paths.home.join(&filename);
    let held = File::options().write(true).open(&home)?;
    assert!(f.review().is_err());
    assert!(disk::primary(home.clone(), false).is_err());
    assert!(f.commit(&group, Action::Move).is_err());
    assert!(journal::load(&f.db)?.is_none());
    assert!(!group.folder.exists());
    drop(held);
    let pin = disk::primary(home.clone(), false)?;
    assert!(pin.existing());
    assert!(f.review().is_err());
    assert!(pin.reader(first.bytes + 1).is_err());
    assert!(File::options().write(true).open(&home).is_err());
    assert!(check_removal(&home).is_err());
    drop(pin);
    check_removal(&home)?;
    let missing = f.paths.home.join("not-present.gguf");
    assert!(disk::primary(missing.clone(), false).is_err());
    assert!(!disk::primary(missing, true)?.existing());
    let active = f.commit(&group, Action::Move)?;
    let member = &active.members[0];
    let second = active.folder.join(&filename);
    fs::hard_link(&second, f.selected.join("alias"))?;
    assert!(disk::resolve(&f.paths.home, &active, member).is_err());
    assert_eq!(file_hash(&second)?, member.id);
    f.commit(&active, Action::Return)?;
    assert_eq!(check_store(&f.db)?, 1);
    Ok(())
}

#[test]
fn tickets_consent_cancellation_and_worker_admission_are_scoped() -> Result<()> {
    let f = Fixture::new()?;
    let group = f.review()?;
    let w = Workspace::default();
    let issue = || -> Result<String> {
        let epoch = w.begin_review()?;
        let token = new_id();
        w.remember(Ticket {
            id: token.clone(),
            action: Action::Move,
            epoch,
            record: group.clone(),
            project: f.project.clone(),
            issued: Instant::now(),
            fits: true,
        })?;
        Ok(token)
    };
    assert!(arguments("storage.moveStart", &json!({"ticket":new_id()})).is_err());
    assert!(arguments("storage.movePreview", &json!({"path":"arbitrary"})).is_err());
    assert!(
        arguments(
            "storage.moveReturn",
            &json!({"consent":true,"ticket":new_id(),"ids":[]})
        )
        .is_err()
    );
    let token = issue()?;
    assert!(!w.discard(&new_id(), &token)?);
    assert!(!w.discard(&f.project, &new_id())?);
    assert!(w.discard(&f.project, &token)?);
    assert!(!w.discard(&f.project, &token)?);
    assert!(w.start(Action::Move, &f.project, &token).is_err());
    let stale = issue()?;
    let token = issue()?;
    assert!(!w.discard(&f.project, &stale)?);
    assert!(w.start(Action::Move, &f.project, &stale).is_err());
    assert!(w.discard(&f.project, &token)?);
    let token = issue()?;
    assert!(w.start(Action::Return, &f.project, &token).is_err());
    assert!(w.start(Action::Move, &f.project, &token).is_err());
    let token = issue()?;
    w.revoke();
    assert!(w.start(Action::Move, &f.project, &token).is_err());
    let token = issue()?;
    w.start(Action::Move, &f.project, &token)?;
    assert!(!w.discard(&f.project, &token)?);
    assert!(!w.cancel(&new_id())?);
    w.step("copy", 4096)?;
    assert!(w.cancel(&group.id)?);
    assert!(w.step("commit", group.bytes() * 2).is_err());
    let held = w.admit()?;
    assert!(w.gate.try_write().is_err());
    drop(held);
    let pending = w.gate.try_write().unwrap();
    assert!(w.try_worker()?.is_none());
    assert!(w.admit().is_err());
    drop(pending);
    assert!(w.try_worker()?.is_some());
    Ok(())
}
