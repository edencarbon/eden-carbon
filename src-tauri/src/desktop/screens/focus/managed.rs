//! Only normal, signed application windows that passed the foreground
//! switcher's checks are considered here. No controls or pixels are read.
use super::super::{Display, control::Action};
use super::{Context, Target, foreground, same};
use windows_sys::Win32::{
    Foundation::{HWND, RECT},
    Graphics::Gdi::{GetMonitorInfoW, MONITOR_DEFAULTTONULL, MONITORINFO, MonitorFromWindow},
    UI::WindowsAndMessaging::*,
};

mod identity;
#[cfg(test)]
mod tests;
#[cfg(test)]
pub(in crate::desktop::screens) use tests::fixture;

type Rect = [i32; 4]; // left, top, right, bottom
fn rect(r: RECT) -> Rect {
    [r.left, r.top, r.right, r.bottom]
}
fn edges([x, y, w, h]: Rect) -> Option<Rect> {
    (w > 0 && h > 0).then_some([x, y, x.checked_add(w)?, y.checked_add(h)?])
}
fn fits([l, t, r, b]: Rect, [x, y, right, bottom]: Rect) -> bool {
    l >= x && t >= y && r <= right && b <= bottom && r > l && b > t
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
struct Geometry {
    // All placement rectangles use workspace coordinates, never a JS
    // coordinate, cursor location or a monitor selected by a model.
    area: Rect,
    normal: Rect,
    maximized: bool,
    zoom: bool,
    resizable: bool,
}
impl Geometry {
    fn half(&self, left: bool) -> Option<Rect> {
        let [l, t, r, b] = self.area;
        let width = r.checked_sub(l)?;
        if !self.resizable || width < 720 || b.checked_sub(t)? < 380 {
            return None;
        }
        let middle = l.checked_add(width / 2)?;
        Some(if left {
            [l, t, middle, b]
        } else {
            [middle, t, r, b]
        })
    }
    fn desired(&self, action: Action) -> Option<Rect> {
        match action {
            Action::Focus => Some(self.normal),
            Action::Maximize if self.zoom && !self.maximized => Some(self.normal),
            // Never restore into a stale normal rectangle on another screen.
            Action::Restore if self.maximized && fits(self.normal, self.area) => Some(self.normal),
            Action::Left => self
                .half(true)
                .filter(|r| self.maximized || *r != self.normal),
            Action::Right => self
                .half(false)
                .filter(|r| self.maximized || *r != self.normal),
            _ => None,
        }
    }
}

#[derive(PartialEq, Eq)]
pub(in crate::desktop::screens) struct Review {
    geometry: Geometry,
    rect: Rect,
    image: String,
    monitor: Rect,
    work: Rect,
}
impl Review {
    pub(in crate::desktop::screens) fn verbs(&self) -> Vec<Action> {
        [
            Action::Focus,
            Action::Maximize,
            Action::Restore,
            Action::Left,
            Action::Right,
        ]
        .into_iter()
        .filter(|a| self.geometry.desired(*a).is_some())
        .collect()
    }
}

// Keep the existing switcher's duplicate handling independent. For management
// reject ambiguous names and any truncated inventory, including at commit.
pub(in crate::desktop::screens) fn unique<'a>(
    target: &Target,
    list: impl Iterator<Item = &'a Target>,
) -> bool {
    let mut count = 0;
    let mut found = false;
    for item in list {
        count += 1;
        if count >= super::LIMIT {
            return false;
        }
        if item.name.eq_ignore_ascii_case(&target.name) {
            if found || !same(item, target) {
                return false;
            }
            found = true;
        }
    }
    found
}

fn native(hwnd: HWND, monitor: Rect, work: Rect) -> Option<(WINDOWPLACEMENT, Geometry, Rect)> {
    let mut info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    let mut position = WINDOWPLACEMENT {
        length: size_of::<WINDOWPLACEMENT>() as u32,
        ..Default::default()
    };
    let mut frame = RECT::default();
    // SAFETY: all handles are borrowed, all output buffers are local and
    // correctly sized. Errors and mismatches make a window ineligible.
    let (style, maximized) = unsafe {
        let screen = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONULL);
        let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        if screen.is_null()
            || GetMonitorInfoW(screen, &mut info) == 0
            || rect(info.rcMonitor) != monitor
            || rect(info.rcWork) != work
            || IsHungAppWindow(hwnd) != 0
            || IsWindowVisible(hwnd) == 0
            || IsIconic(hwnd) != 0
            || GetLastActivePopup(hwnd) != hwnd
            || GetWindow(hwnd, GW_ENABLEDPOPUP) != hwnd
            || style & WS_CAPTION != WS_CAPTION
            || style & (WS_DISABLED | WS_POPUP | WS_CHILD) != 0
            || ex & (WS_EX_LAYERED | WS_EX_NOREDIRECTIONBITMAP | WS_EX_TOOLWINDOW) != 0
            || GetWindowPlacement(hwnd, &mut position) == 0
            || GetWindowRect(hwnd, &mut frame) == 0
        {
            return None;
        }
        (style, IsZoomed(hwnd) != 0)
    };
    let cmd = if maximized {
        SW_SHOWMAXIMIZED
    } else {
        SW_SHOWNORMAL
    };
    if position.showCmd != cmd as u32 || !fits(work, monitor) {
        return None;
    }
    // GetWindowPlacement uses workspace coordinates for non-tool windows.
    // Work-area insets on the top or left must not be added a second time.
    let area = edges([
        monitor[0],
        monitor[1],
        work[2].checked_sub(work[0])?,
        work[3].checked_sub(work[1])?,
    ])?;
    let geometry = Geometry {
        area,
        normal: rect(position.rcNormalPosition),
        maximized,
        zoom: style & WS_MAXIMIZEBOX != 0,
        resizable: style & WS_THICKFRAME != 0,
    };
    Some((position, geometry, rect(frame)))
}

pub(in crate::desktop::screens) fn inspect(target: &Target, screen: &Display) -> Option<Review> {
    if target.bounds != screen.bounds || !identity::ordinary(&target.name) {
        return None;
    }
    let monitor = edges(screen.bounds)?;
    let work = edges(screen.work)?;
    let (_, geometry, rect) = native(target.window as HWND, monitor, work)?;
    let image = identity::checked(target)?;
    Some(Review {
        geometry,
        rect,
        image: image.digest,
        monitor,
        work,
    })
}

pub(in crate::desktop::screens) fn current(
    target: &Target,
    screen: &Display,
    reviewed: &Review,
) -> bool {
    unique(target, super::manageable(screen.bounds).iter())
        && inspect(target, screen).is_some_and(|r| r == *reviewed)
}

// This function never queues keyboard, mouse, shell or asynchronous window
// requests. The sole external effect is one focus or one placement call.
pub(in crate::desktop::screens) fn apply(
    target: &Target,
    reviewed: &Review,
    action: Action,
    commit: impl FnOnce() -> bool,
) -> bool {
    let hwnd = target.window as HWND;
    let Some(owner) = identity::checked(target) else {
        return false;
    };
    if owner.digest != reviewed.image {
        return false;
    }
    let Some(ctx) = Context::new(target.bounds) else {
        return false;
    };
    let Some(latest) = ctx.read(hwnd) else {
        return false;
    };
    if !same(target, &latest) {
        return false;
    }
    let Some((mut position, shape, frame)) = native(hwnd, reviewed.monitor, reviewed.work) else {
        return false;
    };
    if frame != reviewed.rect || shape != reviewed.geometry {
        return false;
    }
    let Some([left, top, right, bottom]) = shape.desired(action) else {
        return false;
    };
    position.flags = 0;
    position.showCmd = (if action == Action::Maximize {
        SW_SHOWMAXIMIZED
    } else {
        SW_SHOWNORMAL
    }) as u32;
    position.rcNormalPosition = RECT {
        left,
        top,
        right,
        bottom,
    };
    // Keep cancellation possible through every native read. Commit is a
    // nonblocking final scope check and atomic transition, immediately
    // followed by exactly one call. There is no retry or rollback.
    if !owner.still_owns(target)
        || !native(hwnd, reviewed.monitor, reviewed.work)
            .is_some_and(|(_, fresh, bounds)| fresh == shape && bounds == frame)
        || foreground() != Some(target.source)
        || !commit()
    {
        return false;
    }
    // SAFETY: only the verified top-level window is targeted. The placement
    // is an owned, initialized copy with no asynchronous dispatch flag.
    let requested = unsafe {
        match action {
            Action::Focus => SetForegroundWindow(hwnd) != 0,
            _ => SetWindowPlacement(hwnd, &position) != 0,
        }
    };
    if !requested || !owner.still_owns(target) {
        return false;
    }
    let Some((_, after, _)) = native(hwnd, reviewed.monitor, reviewed.work) else {
        return false;
    };
    match action {
        // SAFETY: foreground is a read-only comparison with the same HWND.
        Action::Focus => unsafe { GetForegroundWindow() == hwnd },
        Action::Maximize => after.maximized,
        _ => !after.maximized && after.normal == [left, top, right, bottom],
    }
}
