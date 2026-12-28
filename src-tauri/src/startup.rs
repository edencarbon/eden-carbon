//! Keep normal launches on the primary display. During a profile switch,
//! prefer the monitor where the user opened the switcher.
mod launch;
mod passive;
pub(crate) use launch::Launch;

use anyhow::{Result, bail, ensure};
use tauri::WebviewWindow;
use windows_sys::Win32::{
    Foundation::RECT,
    UI::WindowsAndMessaging::{
        GetWindowRect, IsWindowVisible, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_NOZORDER,
        SetWindowPos,
    },
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Bounds {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
}

impl Bounds {
    fn separate(self, other: Self) -> bool {
        let (x, y) = (i64::from(self.x), i64::from(self.y));
        let (ox, oy) = (i64::from(other.x), i64::from(other.y));
        x + i64::from(self.w) <= ox
            || ox + i64::from(other.w) <= x
            || y + i64::from(self.h) <= oy
            || oy + i64::from(other.h) <= y
    }

    fn placement(self, scale: f64) -> Option<Bounds> {
        if !scale.is_finite() || !(0.5..=8.).contains(&scale) {
            return None;
        }
        let width = self.w.checked_sub(28)?;
        let height = self.h.checked_sub(44)?;
        if width < (360. * scale).ceil() as i32 || height < (380. * scale).ceil() as i32 {
            return None;
        }
        let w = width.min((1440. * scale).round() as i32);
        let h = height.min((1000. * scale).round() as i32);
        let x = self.x.checked_add((self.w - w) / 2)?;
        let y = self.y.checked_add((self.h - h) / 2)?;
        x.checked_add(w)?;
        y.checked_add(h)?;
        Some(Bounds { x, y, w, h })
    }

    fn contains(self, rect: RECT) -> bool {
        rect.right > rect.left
            && rect.bottom > rect.top
            && rect.left >= self.x
            && rect.top >= self.y
            && self
                .x
                .checked_add(self.w)
                .is_some_and(|right| rect.right <= right)
            && self
                .y
                .checked_add(self.h)
                .is_some_and(|bottom| rect.bottom <= bottom)
    }
}

fn requested_position(arg: &str) -> Option<(i32, i32)> {
    let (x, y) = arg.strip_prefix("--profile-screen=")?.split_once(',')?;
    Some((x.parse().ok()?, y.parse().ok()?))
}

fn positions(
    window: &WebviewWindow,
    secondary: bool,
    preferred: Option<(i32, i32)>,
) -> Result<Vec<(Bounds, Bounds)>> {
    let Some(primary) = window.primary_monitor()? else {
        bail!("No primary display")
    };
    ensure!(
        !window.is_visible()?,
        "The window must be hidden during positioning"
    );
    let main = Bounds {
        x: primary.position().x,
        y: primary.position().y,
        w: i32::try_from(primary.size().width)?,
        h: i32::try_from(primary.size().height)?,
    };
    let mut positions = Vec::new();
    for monitor in window.available_monitors()? {
        let pos = monitor.position();
        if (pos == primary.position()) == secondary
            || preferred.is_some_and(|origin| origin != (pos.x, pos.y))
        {
            continue;
        }
        let work = monitor.work_area();
        let bounds = Bounds {
            x: work.position.x,
            y: work.position.y,
            w: i32::try_from(work.size.width)?,
            h: i32::try_from(work.size.height)?,
        };
        let Some(p) = bounds.placement(monitor.scale_factor()) else {
            continue;
        };
        if secondary && !bounds.separate(main) {
            continue;
        }
        positions.push((bounds, p));
    }
    Ok(positions)
}

// Reject a missing, mirrored or undersized secondary display before opening
// the store. The actual show still rechecks the live layout and visible HWND.
pub(super) fn check_light_display(window: &WebviewWindow, launch: Launch) -> Result<()> {
    if launch.light && launch.secondary {
        ensure!(
            !positions(window, true, None)?.is_empty(),
            "No suitable secondary display"
        );
    }
    Ok(())
}

fn place(window: &WebviewWindow, secondary: bool, preferred: Option<(i32, i32)>) -> Result<()> {
    let hwnd = window.hwnd()?.0;
    let flags = SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_NOZORDER;
    for (bounds, p) in positions(window, secondary, preferred)? {
        let mut actual = RECT::default();
        // SAFETY: this live WebviewWindow owns hwnd throughout setup. Both calls run
        // synchronously on the window thread and write only to our local RECT.
        let positioned = unsafe {
            SetWindowPos(hwnd, std::ptr::null_mut(), p.x, p.y, p.w, p.h, flags) != 0
                && GetWindowRect(hwnd, &mut actual) != 0
        };
        if !positioned || !bounds.contains(actual) {
            continue;
        }
        // Showing only with SetWindowPos leaves Tao's VISIBLE flag unset.
        // The next maximize or minimize then applies the hidden window style.
        // Tao consumes focus=false when it creates the hidden window, before
        // this call. Keep its visibility state in sync for both kinds of show.
        if secondary && preferred.is_none() {
            passive::show(window, hwnd)?;
        } else {
            window.show()?;
        }
        // SAFETY: same handle as above. Check the first visible frame after
        // the framework has synchronised its own state with the native HWND.
        let shown = unsafe { IsWindowVisible(hwnd) != 0 && GetWindowRect(hwnd, &mut actual) != 0 };
        if !shown || !bounds.contains(actual) {
            let _ = window.hide();
            bail!("Window did not remain on the selected display");
        }
        return Ok(());
    }
    bail!("No suitable display")
}

pub(super) fn show(window: &WebviewWindow, isolated: bool, launch: Launch) -> Result<()> {
    ensure!(
        launch.accepts(isolated),
        "Invalid secondary profile request"
    );
    if launch.secondary {
        return place(window, true, None);
    }
    // A profile switch may request an existing secondary monitor by its
    // physical origin. Never accept arbitrary coordinates for the window.
    // Strict mode retains its independent fail-closed positioning.
    if launch.manual
        && let Some(origin) = std::env::args_os().find_map(|s| requested_position(s.to_str()?))
        && place(window, true, Some(origin)).is_ok()
    {
        return Ok(());
    }
    if isolated || launch.light {
        match place(window, false, None) {
            Ok(()) => {
                let _ = window.set_focus();
                return Ok(());
            }
            Err(_) => window.center()?,
        }
    }
    window.show()?;
    let _ = window.set_focus();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn profile_screen_only_accepts_a_pair_of_signed_physical_coordinates() {
        assert_eq!(
            requested_position("--profile-screen=-1080,-473"),
            Some((-1080, -473))
        );
        for arg in [
            "--profile-screen=1,2,3",
            "--profile-screen=99999999999,0",
            "--profile-screen=,1",
            "--require-secondary",
        ] {
            assert_eq!(requested_position(arg), None);
        }
    }
    #[test]
    fn portrait_negative_origin_and_mixed_dpi() {
        let main = Bounds {
            x: 0,
            y: 0,
            w: 2560,
            h: 1440,
        };
        assert!(main.separate(Bounds {
            x: -1080,
            y: -473,
            w: 1080,
            h: 1872
        }));
        assert!(main.separate(Bounds {
            x: 2560,
            y: 0,
            w: 1920,
            h: 1080
        }));
        assert!(!main.separate(Bounds {
            x: -1080,
            y: -473,
            w: 1081,
            h: 1872
        }));
        assert!(!main.separate(main));
        let area = Bounds {
            x: -1080,
            y: -473,
            w: 1080,
            h: 1872,
        };
        assert_eq!(
            area.placement(1.),
            Some(Bounds {
                x: -1066,
                y: -37,
                w: 1052,
                h: 1000
            })
        );
        let high = area.placement(1.5).unwrap();
        assert_eq!((high.w, high.h), (1052, 1500));
        assert!(area.contains(RECT {
            left: high.x,
            top: high.y,
            right: high.x + high.w,
            bottom: high.y + high.h
        }));
        assert!(!area.contains(RECT {
            left: high.x,
            top: high.y,
            right: 1,
            bottom: high.y + high.h
        }));
        assert!(!area.contains(RECT::default()));
    }
    #[test]
    fn reject_invalid_or_inadequate_areas() {
        let area = Bounds {
            x: 2000,
            y: 0,
            w: 640,
            h: 480,
        };
        assert!(area.placement(1.).is_some());
        assert!(area.placement(1.5).is_none());
        assert!(area.placement(f64::NAN).is_none());
        assert!(area.placement(0.).is_none());
        assert!(
            Bounds {
                x: i32::MAX - 60,
                ..area
            }
            .placement(1.)
            .is_none()
        );
        assert!(Bounds { w: 12, ..area }.placement(1.).is_none());
    }
}
