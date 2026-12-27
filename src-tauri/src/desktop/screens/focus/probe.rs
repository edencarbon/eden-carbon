//! Win32 message-only windows and an isolated store. Never enumerate, show,
//! activate or capture a window, or ask Windows which application is active.
use super::super::Lease;
use super::{Identity, Target, info};
use crate::{
    Service,
    util::{id, new_id, set, setting},
};
use anyhow::{Context, Result, ensure};
use serde_json::json;
use std::{
    path::Path,
    ptr::{null, null_mut},
    sync::{Arc, atomic::Ordering::SeqCst},
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::HWND,
    UI::WindowsAndMessaging::{
        CreateWindowExW, DestroyWindow, GetWindowThreadProcessId, HWND_MESSAGE, IsWindowVisible,
    },
};

const DISPLAY: &str = "synthetic";
const BOUNDS: [i32; 4] = [0, 0, 800, 600];

struct MessageWindow(HWND);
impl MessageWindow {
    fn new() -> Result<Self> {
        let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
        // SAFETY: STATIC is a system class. HWND_MESSAGE keeps this window
        // outside the visible desktop. The class buffer lives through creation.
        let hwnd = unsafe {
            CreateWindowExW(
                0,
                class.as_ptr(),
                null(),
                0,
                0,
                0,
                0,
                0,
                HWND_MESSAGE,
                null_mut(),
                null_mut(),
                null(),
            )
        };
        if hwnd.is_null() {
            return Err(std::io::Error::last_os_error().into());
        }
        let window = Self(hwnd);
        // SAFETY: only this thread owns the live message window.
        assert_eq!(unsafe { IsWindowVisible(hwnd) }, 0);
        assert!(info(hwnd, BOUNDS).is_none());
        Ok(window)
    }

    fn target(&self) -> Target {
        let mut pid = 0;
        // SAFETY: the owner and the output pointer live through this call.
        let thread = unsafe { GetWindowThreadProcessId(self.0, &mut pid) };
        assert!(thread != 0 && pid == std::process::id());
        // Self-owned windows cannot pass real enumeration. Seed only the
        // lease, with a deliberately unusable source and synthetic identity.
        Target {
            name: "Fixture".into(),
            source: 0,
            window: self.0 as usize,
            bounds: BOUNDS,
            identity: Identity {
                pid,
                thread,
                class: 1,
                created: 1,
            },
        }
    }
}
impl Drop for MessageWindow {
    fn drop(&mut self) {
        // SAFETY: this non-Send owner destroys its own HWND exactly once.
        unsafe { DestroyWindow(self.0) };
    }
}

struct TestApp(Arc<Service>);
impl TestApp {
    fn open(root: &Path) -> Result<Self> {
        let app = Self(Service::open(
            root.to_owned(),
            root.join("NoEngine"),
            true,
            Box::new(|_| {}),
        )?);
        ensure!(app.0.offline.load(SeqCst) && !app.0.gpu_monitor.load(SeqCst));
        Ok(app)
    }
}
impl Drop for TestApp {
    fn drop(&mut self) {
        self.0.close();
        self.0.wait_for_worker_exit(Duration::from_secs(2));
    }
}

// From src-tauri in PowerShell: $env:EDEN_TEST_SCREEN_LEASE=1; cargo test --offline --locked --bin eden-carbon synthetic_window_leases_revoke_across_switch_and_reopen -- --ignored
#[test]
#[ignore = "Explicit EDEN_TEST_SCREEN_LEASE=1 for two private Win32 message windows"]
fn synthetic_window_leases_revoke_across_switch_and_reopen() -> Result<()> {
    ensure!(std::env::var("EDEN_TEST_SCREEN_LEASE").as_deref() == Ok("1"));
    let temp = tempfile::tempdir()?;
    let scope = {
        let db = crate::store::init(temp.path())?;
        let mut profile = setting(&db, "profile");
        profile["offline"] = true.into();
        profile["gpuMonitor"] = false.into();
        set(&db, "profile", &profile)?;
        let project = setting(&db, "project");
        let p = project.as_str().context("Missing synthetic project")?;
        json!({"project":p, "chat":setting(&db, &format!("chat:{p}"))})
    };
    let (p, ch) = (id(&scope, "project")?, id(&scope, "chat")?);
    let first = MessageWindow::new()?;
    let second = MessageWindow::new()?;
    assert!(first.0 != second.0);
    let issue = |app: &Service| {
        let (session, a, b) = (new_id(), new_id(), new_id());
        *app.desktop.windows.lock().unwrap() = Some(Lease {
            owner: p.into(),
            chat: ch.into(),
            display: DISPLAY.into(),
            session: session.clone(),
            created: Instant::now(),
            windows: vec![(a.clone(), first.target()), (b.clone(), second.target())],
        });
        (session, a, b)
    };
    let take = |app: &Service, session: &str, key: &str| {
        app.desktop.take_target(p, ch, DISPLAY, session, key)
    };
    let guard = TestApp::open(temp.path())?;
    let app = &guard.0;
    let release = |session: &str| {
        app.dispatch(
            "desktop.screens.release",
            &json!({"project":p,"chat":ch,"session":session}),
        )
    };

    // Both targets have the same label. The reviewed key selects exactly
    // one HWND and consumes the entire list, even on an invalid selection.
    let (old, a, b) = issue(app);
    assert!(take(app, &old, &a)?.window == first.0 as usize);
    assert!(take(app, &old, &b).is_err());
    let (fresh, _, target) = issue(app);
    assert!(take(app, &old, &a).is_err());
    release(&old)?;
    assert!(take(app, &fresh, &target)?.window == second.0 as usize);
    let (session, key, _) = issue(app);
    assert!(take(app, &session, &target).is_err());
    assert!(take(app, &session, &key).is_err());
    let (session, key, _) = issue(app);
    release(&session)?;
    assert!(take(app, &session, &key).is_err());

    let (session, key, _) = issue(app);
    app.dispatch("chat.new", &json!({"project":p}))?;
    app.dispatch("chat.select", &scope)?;
    assert!(take(app, &session, &key).is_err());
    for action in ["pause", "stop"] {
        let (session, key, _) = issue(app);
        app.dispatch("global", &json!({"action":action}))?;
        app.dispatch("global", &json!({"action":"resume"}))?;
        assert!(take(app, &session, &key).is_err());
    }

    // Keep both HWNDs alive across reopening the same database. Only a
    // freshly issued list may resolve either of them after the restart.
    let (session, key, _) = issue(app);
    drop(guard);
    let reopened = TestApp::open(temp.path())?;
    assert!(take(&reopened.0, &session, &key).is_err());
    let (fresh, a, _) = issue(&reopened.0);
    assert!(take(&reopened.0, &fresh, &a)?.window == first.0 as usize);
    drop(reopened);
    temp.close()?;
    Ok(())
}
