//! Restore, move and re-maximize on the window thread, in that order.
//! Only the IPC worker waits. A queued move has no authority after revocation.
use super::*;
use std::sync::{Arc, mpsc};
use tauri::Manager;
use windows_sys::Win32::{
    Foundation::RECT,
    UI::WindowsAndMessaging::{
        GetWindowRect, IsIconic, IsWindowVisible, IsZoomed, SWP_NOACTIVATE, SWP_NOOWNERZORDER,
        SWP_NOZORDER, SetWindowPos,
    },
};

const VALID_FOR: Duration = Duration::from_secs(2);
type Rect = [i32; 4]; // x, y, width, height in physical pixels

#[derive(Clone, Copy)]
struct Snapshot {
    rect: Rect,
    work: Rect,
    scale: f64,
    destination_scale: f64,
    maximized: bool,
    current: bool,
}

impl Snapshot {
    fn fit(&self) -> Result<Rect> {
        ensure!((0.5..=8.).contains(&self.scale), CHANGED);
        let resize = |n| (f64::from(n) * self.destination_scale / self.scale).round() as u32;
        let wanted = [resize(self.rect[2]), resize(self.rect[3])];
        placement(self.work, self.destination_scale, wanted).context(NO_ROOM)
    }

    fn inside(&self) -> bool {
        let [x, y, w, h] = self.rect.map(i64::from);
        let [l, t, aw, ah] = self.work.map(i64::from);
        self.current
            && !self.maximized
            && w > 0
            && h > 0
            && x >= l
            && y >= t
            && x + w <= l + aw
            && y + h <= t + ah
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Change {
    Restore,
    Position(Rect),
    Maximize,
}

fn arrange(
    mut inspect: impl FnMut() -> Result<Snapshot>,
    mut apply: impl FnMut(Change) -> Result<()>,
) -> Result<()> {
    let before = inspect()?;
    ensure!(!before.current, CHANGED);
    // Check that the destination can fit EDEN before changing window state.
    let mut desired = before.fit()?;
    if before.maximized {
        apply(Change::Restore)?;
        let normal = inspect()?;
        ensure!(!normal.maximized, CHANGED);
        desired = normal.fit()?;
    }
    let mut moved = apply(Change::Position(desired));
    let mut actual = inspect()?;
    // WM_DPICHANGED may itself issue SetWindowPos. Allow one correction
    // after Tao has handled it and the destination has been revalidated.
    if moved.is_ok() && !actual.maximized && (!actual.current || actual.rect != desired) {
        moved = apply(Change::Position(desired));
        actual = inspect()?;
    }
    if before.maximized && !actual.maximized {
        // Even a refused move should leave a maximized window maximized,
        // provided this request and the original destination are still valid.
        apply(Change::Maximize)?;
        let end = inspect()?;
        ensure!(end.maximized && (moved.is_err() || end.current), CHANGED);
    }
    moved?;
    ensure!(actual.inside(), CHANGED);
    Ok(())
}

fn inspect(window: &WebviewWindow, key: &str) -> Result<Snapshot> {
    ensure!(!window.is_fullscreen()?, FIRST);
    // The fingerprint includes the work area, DPI, position and primary flag.
    let target = displays(window)?
        .into_iter()
        .find(|m| m.key == key && !m.move_restricted())
        .context(CHANGED)?;
    let hwnd = window.hwnd()?.0;
    let maximized = window.is_maximized()?;
    let mut r = RECT::default();
    // SAFETY: the live EDEN window supplies the handle. Only our RECT is
    // written. Require native and framework state to agree after a restore.
    ensure!(
        unsafe {
            IsWindowVisible(hwnd) != 0
                && IsIconic(hwnd) == 0
                && (IsZoomed(hwnd) != 0) == maximized
                && GetWindowRect(hwnd, &mut r) != 0
        },
        CHANGED
    );
    let w = r.right.checked_sub(r.left).context(CHANGED)?;
    let h = r.bottom.checked_sub(r.top).context(CHANGED)?;
    ensure!(w > 0 && h > 0, CHANGED);
    Ok(Snapshot {
        rect: [r.left, r.top, w, h],
        work: target.work,
        scale: window.scale_factor()?,
        destination_scale: target.scale,
        current: target.current,
        maximized,
    })
}

fn apply(window: &WebviewWindow, change: Change) -> Result<()> {
    match change {
        Change::Restore => window.unmaximize()?,
        Change::Maximize => window.maximize()?,
        Change::Position([x, y, w, h]) => {
            let hwnd = window.hwnd()?.0;
            let flags = SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_NOZORDER;
            // SAFETY: same UI thread and EDEN-owned HWND. All coordinates
            // come from the verified monitor, never from renderer input.
            let ok = unsafe { SetWindowPos(hwnd, std::ptr::null_mut(), x, y, w, h, flags) };
            ensure!(ok != 0, CHANGED);
        }
    }
    Ok(())
}

fn valid(desktop: &Workspace, session: &str, key: &str) -> Result<()> {
    let slot = desktop
        .windows
        .try_lock()
        .map_err(|_| anyhow::anyhow!(BLOCKED))?;
    ensure!(
        slot.as_ref().is_some_and(|s| {
            s.session == session
                && s.display == key
                && s.windows.is_empty()
                && s.created.elapsed() < VALID_FOR
        }),
        BLOCKED
    );
    Ok(())
}

pub(super) fn run(
    service: &Service,
    window: &WebviewWindow,
    display: &Display,
    p: &str,
    ch: &str,
) -> Result<()> {
    ensure!(!display.current && !display.move_restricted(), CHANGED);
    let owner = window
        .try_state::<Arc<Service>>()
        .context(BLOCKED)?
        .inner()
        .clone();
    ensure!(std::ptr::eq(service, owner.as_ref()), BLOCKED);
    let session = new_id();
    let key = display.key.clone();
    {
        let db = service.conn()?;
        scope(&db, p, ch)?;
        let mut slot = service.desktop.windows.lock().unwrap();
        service.desktop_live()?;
        // Private, never returned to the renderer. Reuse the window-list
        // revocation path on a chat change, global stop or another request.
        *slot = Some(Lease {
            owner: p.into(),
            chat: ch.into(),
            display: key.clone(),
            session: session.clone(),
            created: Instant::now(),
            windows: vec![],
        });
    }
    let ticket = session.clone();
    let ui = window.clone();
    let (send, receive) = mpsc::channel();
    let queued = window.run_on_main_thread(move || {
        let check = || -> Result<()> {
            owner.desktop_live()?;
            valid(&owner.desktop, &ticket, &key)?;
            foreground(&ui)
        };
        let result = arrange(
            || {
                check()?;
                inspect(&ui, &key)
            },
            |change| {
                check()?;
                apply(&ui, change)
            },
        );
        let _ = send.send(result);
    });
    // No DB or workspace lock crosses the UI dispatch. The permit expires
    // before this wait times out, even if Windows never processes the event.
    let result = queued.map_err(anyhow::Error::from).and_then(|_| {
        receive
            .recv_timeout(VALID_FOR + Duration::from_secs(1))
            .context(BLOCKED)?
    });
    service.desktop.drop_list(p, ch, &session);
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use Change::*;

    fn normal() -> Snapshot {
        Snapshot {
            rect: [30, 30, 900, 640],
            work: [-1080, -420, 1080, 1872],
            scale: 1.,
            destination_scale: 1.5,
            maximized: false,
            current: false,
        }
    }

    #[test]
    fn restore_before_measuring_then_correct_a_dpi_resize_once() -> Result<()> {
        let first = Snapshot {
            rect: [0, 0, 2560, 1400],
            maximized: true,
            ..normal()
        };
        let adjusted = Snapshot {
            rect: [-1068, 36, 1350, 960],
            current: true,
            scale: 1.5,
            ..normal()
        };
        let desired = [-1068, 36, 1056, 960];
        let corrected = Snapshot {
            rect: desired,
            ..adjusted
        };
        let end = Snapshot {
            maximized: true,
            ..corrected
        };
        let mut states = [first, normal(), adjusted, corrected, end].into_iter();
        let mut actions = vec![];
        arrange(
            || states.next().context(CHANGED),
            |change| {
                actions.push(change);
                Ok(())
            },
        )?;
        assert_eq!(
            actions,
            [Restore, Position(desired), Position(desired), Maximize]
        );
        assert!(states.next().is_none());
        Ok(())
    }

    #[test]
    fn stale_target_or_restore_is_never_followed_by_a_move() {
        let first = Snapshot {
            maximized: true,
            ..normal()
        };
        let small = Snapshot {
            work: [0, 0, 500, 300],
            ..first
        };
        for stale in [
            None,
            Some(small),
            Some(Snapshot {
                current: true,
                ..first
            }),
        ] {
            assert!(
                arrange(|| stale.context(CHANGED), |_| panic!("invalid destination"),).is_err()
            );
        }
        for next in [None, Some(first)] {
            let mut states = [Some(first), next].into_iter();
            let mut actions = vec![];
            let result = arrange(
                || states.next().flatten().context(CHANGED),
                |change| {
                    actions.push(change);
                    Ok(())
                },
            );
            assert!(result.is_err());
            assert_eq!(actions, [Restore]);
        }
    }

    #[test]
    fn refuse_persistent_overflow_and_restore_after_a_refused_position() {
        let overflow = Snapshot {
            current: true,
            rect: [-1020, -480, 1240, 800],
            ..normal()
        };
        let mut states = [normal(), overflow, overflow].into_iter();
        let mut actions = vec![];
        let result = arrange(
            || states.next().context(CHANGED),
            |change| {
                actions.push(change);
                Ok(())
            },
        );
        assert!(result.is_err());
        assert!(matches!(actions.as_slice(), [Position(_), Position(_)]));
        let first = Snapshot {
            maximized: true,
            ..normal()
        };
        let mut states = [first, normal(), normal(), first].into_iter();
        actions.clear();
        let result = arrange(
            || states.next().context(CHANGED),
            |change| {
                let denied = matches!(change, Position(_));
                actions.push(change);
                ensure!(!denied, CHANGED);
                Ok(())
            },
        );
        assert!(result.is_err());
        assert!(matches!(
            actions.as_slice(),
            [Restore, Position(_), Maximize]
        ));
    }

    #[test]
    fn queued_movement_cannot_outlive_its_chat_or_deadline() {
        let desktop = Workspace::default();
        let lease = || Lease {
            owner: "p".into(),
            chat: "c".into(),
            display: "screen".into(),
            session: "ticket".into(),
            created: Instant::now(),
            windows: vec![],
        };
        let check = || valid(&desktop, "ticket", "screen");
        *desktop.windows.lock().unwrap() = Some(lease());
        assert!(check().is_ok());
        assert!(valid(&desktop, "old", "screen").is_err());
        assert!(valid(&desktop, "ticket", "other").is_err());
        desktop.select_chat("p", "different");
        assert!(check().is_err());
        *desktop.windows.lock().unwrap() = Some(lease());
        desktop.revoke_all();
        assert!(check().is_err());
        *desktop.windows.lock().unwrap() = Some(Lease {
            created: Instant::now() - VALID_FOR,
            ..lease()
        });
        assert!(check().is_err());
    }
}
