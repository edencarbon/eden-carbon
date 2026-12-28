//! Exercise the duplicate-launch path without opening an app window.
use super::{File, ProfileInUse, duplicate_launch, lock_profile};

#[test]
fn contention_is_scoped_to_the_profile_and_ends_on_close() -> anyhow::Result<()> {
    let dir = tempfile::tempdir()?;
    let session = dir.path().join(".session");
    let first = File::options()
        .create_new(true)
        .read(true)
        .write(true)
        .open(&session)?;
    let second = File::options().read(true).write(true).open(&session)?;
    lock_profile(&first)?;
    let busy = lock_profile(&second).unwrap_err();
    assert!(busy.is::<ProfileInUse>());
    let other = tempfile::tempfile_in(dir.path())?;
    lock_profile(&other)?;
    drop(first);
    lock_profile(&second)?;
    Ok(())
}

#[test]
fn duplicate_from_normal_shortcut_only_warns_on_startup_fallback() {
    fn no_delay() {
        panic!("a visible window is ready")
    }
    assert_eq!(duplicate_launch(false, false, || true, no_delay), (0, None));
    let (code, warning) = duplicate_launch(false, true, || true, no_delay);
    assert_eq!(code, 0);
    assert!(warning.unwrap().contains("profilo standard"));
}

#[test]
fn double_click_during_positioning_retries_until_the_window_is_ready() {
    let mut calls = 0;
    let mut waits = 0;
    let result = duplicate_launch(
        false,
        false,
        || {
            calls += 1;
            calls == 3
        },
        || waits += 1,
    );
    assert_eq!(result, (0, None));
    assert_eq!((calls, waits), (3, 2));
}

#[test]
fn a_different_installation_cannot_be_activated_or_silently_superseded() {
    for fallback in [false, true] {
        let mut waits = 0;
        let (code, warning) = duplicate_launch(false, fallback, || false, || waits += 1);
        assert_eq!(code, 1);
        assert_eq!(waits, 5);
        let message = warning.unwrap();
        assert!(message.contains("in uso"));
        assert_eq!(message.contains("profilo standard"), fallback);
    }
}

#[test]
fn strict_secondary_launch_never_restores_or_interrupts_a_running_window() {
    let (code, warning) = duplicate_launch(
        true,
        false,
        || panic!("activation must not be attempted"),
        || panic!("waiting must not be necessary"),
    );
    assert_eq!(code, 1);
    assert!(warning.is_none());
}
