use super::*;
use std::fs;

const DATA: &[u8] = b"7z\xbc\xaf\x27\x1csynthetic";

fn tiny() -> Asset {
    Asset {
        id: "fixture",
        name: "test.7z",
        bytes: DATA.len() as u64,
    }
}

fn verify(path: &Path) -> Result<bool> {
    let mut file = crate::media::generated::locked_model(path)?;
    files::stream(
        &mut file,
        None,
        DATA.len() as u64,
        &crate::util::hash(DATA),
        |_| Ok(()),
    )
}

#[test]
fn interrupted_publication_restores_the_final_record_without_a_second_move() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let item = tiny();
    let target = dir.path().join(item.name);
    let partial = dir.path().join("fixture.part");
    fs::write(&partial, DATA)?;
    assert_eq!(
        item.inspect(Intent::Resume, &target, &partial)?,
        (item.bytes, Some(LocalCopy::Partial))
    );
    let err = item
        .recover(
            LocalCopy::Partial,
            &target,
            &partial,
            verify,
            || files::move_new(&partial, &target),
            || bail!("interrupted after move"),
        )
        .unwrap_err();
    assert_eq!(err.to_string(), "interrupted after move");
    assert!(!partial.exists());
    assert_eq!(fs::read(&target)?, DATA);
    assert_eq!(
        item.inspect(Intent::Resume, &target, &partial)?,
        (item.bytes, Some(LocalCopy::Published))
    );
    assert!(item.inspect(Intent::Fresh, &target, &partial).is_err());
    let mut recorded = false;
    item.recover(
        LocalCopy::Published,
        &target,
        &partial,
        verify,
        || panic!("duplicate move"),
        || {
            recorded = true;
            Ok(())
        },
    )?;
    assert!(recorded);
    assert_eq!(fs::read(&target)?, DATA);
    Ok(())
}

#[test]
fn incomplete_or_changed_source_cannot_downgrade_to_network() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let item = tiny();
    let target = dir.path().join(item.name);
    let partial = dir.path().join("fixture.part");
    assert!(item.inspect(Intent::Recheck, &target, &partial).is_err());
    fs::write(&partial, &DATA[..3])?;
    assert_eq!(item.inspect(Intent::Resume, &target, &partial)?, (3, None));
    assert!(item.inspect(Intent::Recheck, &target, &partial).is_err());
    fs::write(&partial, DATA)?;
    let source = item.inspect(Intent::Recheck, &target, &partial)?.1.unwrap();
    fs::rename(&partial, &target)?;
    let result = item.recover(
        source,
        &target,
        &partial,
        |_| panic!("different source"),
        || panic!("unexpected write"),
        || panic!("unexpected success"),
    );
    assert!(result.is_err());
    fs::write(&partial, DATA)?;
    assert_eq!(
        item.inspect(Intent::Recheck, &target, &partial)
            .unwrap_err()
            .to_string(),
        MIXED
    );
    assert_eq!(fs::read(&partial)?, DATA);
    assert_eq!(fs::read(&target)?, DATA);
    Ok(())
}

#[test]
fn cancellation_and_digest_mismatch_preserve_both_kinds_of_input() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let item = tiny();
    let target = dir.path().join(item.name);
    let partial = dir.path().join("fixture.part");
    let mut invalid = DATA.to_vec();
    *invalid.last_mut().unwrap() ^= 1;
    for (source, path) in [
        (LocalCopy::Published, &target),
        (LocalCopy::Partial, &partial),
    ] {
        fs::write(path, &invalid)?;
        let result = item.recover(
            source,
            &target,
            &partial,
            verify,
            || panic!("invalid bytes published"),
            || panic!("invalid bytes recorded"),
        );
        assert!(result.is_err());
        assert_eq!(fs::read(path)?, invalid);
        fs::write(path, DATA)?;
        let result = item.recover(
            source,
            &target,
            &partial,
            |p| {
                let mut f = File::open(p)?;
                files::stream(&mut f, None, item.bytes, &crate::util::hash(DATA), |n| {
                    ensure!(n == 0, "cancelled");
                    Ok(())
                })
            },
            || panic!("cancelled publication"),
            || panic!("cancelled update"),
        );
        assert_eq!(result.unwrap_err().to_string(), "cancelled");
        assert_eq!(fs::read(path)?, DATA);
        fs::remove_file(path)?;
    }
    Ok(())
}

#[test]
fn offline_local_queue_obeys_stop_and_can_release_a_cancelled_slot() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let s = Service::open(
        temp.path().join("test"),
        PathBuf::new(),
        false,
        Box::new(|_| {}),
    )?;
    s.offline.store(true, SeqCst);
    let flag = AtomicU8::new(0);
    s.downloads.enqueue("local");
    let permit = s.reserve_download("local", &flag, true)?;
    assert!(!s.transfer_stopped(&flag, true));
    assert!(s.transfer_stopped(&AtomicU8::new(0), false));
    s.emergency.store(true, SeqCst);
    assert!(s.transfer_stopped(&flag, true));
    drop(permit);
    s.downloads.enqueue("cancelled");
    assert!(
        s.reserve_download("cancelled", &AtomicU8::new(2), true)
            .is_err()
    );
    assert_eq!(s.downloads.view()["waiting"], json!([]));
    assert_eq!(s.downloads.view()["active"], json!([]));
    s.close();
    Ok(())
}
