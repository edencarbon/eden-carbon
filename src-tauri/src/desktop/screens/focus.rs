//! A human can give foreground focus to one of the visible desktop apps.
//! Window text, pixels, process arguments and input events are never accessed.
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::ptr::{from_mut, null_mut};
use windows_sys::Win32::{
    Foundation::{FILETIME, HANDLE, HWND, LPARAM, RECT, STILL_ACTIVE},
    Graphics::Dwm::{DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute},
    Security::{
        GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TOKEN_STATISTICS, TokenElevation,
        TokenSessionId, TokenStatistics, TokenUIAccess,
    },
    System::Threading::{
        GetCurrentProcess, GetExitCodeProcess, GetProcessTimes, OpenProcess, OpenProcessToken,
        PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
    },
    UI::WindowsAndMessaging::*,
};

const LIMIT: usize = 40;
const MAX_VISIBLE: usize = 512;

pub(super) mod managed;

// Only the label is exposed to the UI. Do not serialize or log the lease.
pub(super) struct Target {
    pub(super) name: String,
    source: usize,
    window: usize,
    identity: Identity,
    bounds: [i32; 4],
}

#[derive(PartialEq, Eq)]
struct Identity {
    pid: u32,
    thread: u32,
    class: u16,
    created: u64,
}

#[derive(PartialEq, Eq)]
struct Logon {
    session: u32,
    auth: (u32, i32),
}

fn logon(process: HANDLE, target: bool) -> Option<Logon> {
    let mut raw = null_mut();
    // SAFETY: the caller holds the process handle. OpenProcessToken creates
    // one query-only handle, transferred immediately to an RAII owner.
    let token = unsafe {
        if OpenProcessToken(process, TOKEN_QUERY, &mut raw) == 0 || raw.is_null() {
            return None;
        }
        OwnedHandle::from_raw_handle(raw)
    };
    macro_rules! read {
        ($kind:ident, $ty:ty) => {{
            let mut value = <$ty>::default();
            let bytes = size_of::<$ty>() as u32;
            let mut written = 0;
            // SAFETY: each call pairs its fixed-size Win32 information class
            // with its exact output type. Variable-size tokens are not read.
            let ok = unsafe {
                GetTokenInformation(
                    token.as_raw_handle(),
                    $kind,
                    from_mut(&mut value).cast(),
                    bytes,
                    &mut written,
                )
            };
            if ok == 0 || written != bytes {
                return None;
            }
            value
        }};
    }
    let session = read!(TokenSessionId, u32);
    if session == 0
        || target
            && (read!(TokenElevation, TOKEN_ELEVATION).TokenIsElevated != 0
                || read!(TokenUIAccess, u32) != 0)
    {
        return None;
    }
    let id = read!(TokenStatistics, TOKEN_STATISTICS).AuthenticationId;
    Some(Logon {
        session,
        auth: (id.LowPart, id.HighPart),
    })
}

pub(super) fn ordinary_session() -> bool {
    // SAFETY: this pseudo-handle refers to the current process only.
    logon(unsafe { GetCurrentProcess() }, true).is_some()
}

fn foreground() -> Option<usize> {
    let mut pid = 0;
    // SAFETY: read-only HWND observation and a valid PID output pointer.
    unsafe {
        let hwnd = GetForegroundWindow();
        (!hwnd.is_null()
            && GetWindowThreadProcessId(hwnd, &mut pid) != 0
            && pid == std::process::id())
        .then_some(hwnd as usize)
    }
}

// DWM reports physical coordinates, including negative secondary-display
// origins. Require a majority on this display, with no tie across displays.
fn on_screen(rect: [i32; 4], bounds: [i32; 4]) -> bool {
    let [x, y, w, h] = bounds;
    let [l, t, r, b] = rect;
    let (Some(right), Some(bottom)) = (x.checked_add(w), y.checked_add(h)) else {
        return false;
    };
    let width = i128::from(r) - i128::from(l);
    let height = i128::from(b) - i128::from(t);
    let dx = i128::from(r.min(right)) - i128::from(l.max(x));
    let dy = i128::from(b.min(bottom)) - i128::from(t.max(y));
    w > 0 && h > 0 && dx >= 80 && dy >= 48 && dx * dy * 2 > width * height
}

fn normal(style: u32, extra: u32, class: &str) -> bool {
    let forbidden = WS_EX_TOOLWINDOW
        | WS_EX_NOACTIVATE
        | WS_EX_TRANSPARENT
        | WS_EX_DLGMODALFRAME
        | WS_EX_MDICHILD
        | WS_EX_TOPMOST;
    style & WS_VISIBLE != 0
        && style & (WS_DISABLED | WS_CHILD | WS_MINIMIZE) == 0
        && extra & forbidden == 0
        && (style & WS_CAPTION == WS_CAPTION || extra & WS_EX_APPWINDOW != 0)
        && !class.is_empty()
        && !class.starts_with('#')
        && !matches!(
            class.to_ascii_lowercase().as_str(),
            "progman"
                | "workerw"
                | "shell_traywnd"
                | "shell_secondarytraywnd"
                | "cabinetwclass"
                | "explorewclass"
                | "applicationframewindow"
                | "consolewindowclass"
                | "cascadia_hosting_window_class"
                | "credential dialog xaml host"
                | "taskmanagerwindow"
                | "tooltips_class32"
        )
}

// GetWindowDisplayAffinity requires a layered window. Do not query normal
// non-layered windows. For layered windows, reject both denial and protection.
fn affinity_allowed(extra: u32, read: impl FnOnce() -> Option<u32>) -> bool {
    extra & WS_EX_LAYERED == 0 || read() == Some(WDA_NONE)
}

fn app_name(image: &str, windows: &str) -> Option<String> {
    let path = image.strip_prefix(r"\\?\").unwrap_or(image);
    let bytes = path.as_bytes();
    if !matches!(bytes, [drive, b':', b'\\', ..] if drive.is_ascii_alphabetic())
        || path[3..].contains([':', '/', '\0'])
        || path[3..]
            .split('\\')
            .any(|p| p.is_empty() || p.ends_with(['.', ' ']))
        || windows.is_empty()
        || path
            .get(..windows.len())
            .is_some_and(|p| p.eq_ignore_ascii_case(windows))
            && path.as_bytes().get(windows.len()) == Some(&b'\\')
    {
        return None;
    }
    let file = path.rsplit('\\').next()?;
    let (stem, ext) = file.rsplit_once('.')?;
    if !ext.eq_ignore_ascii_case("exe")
        || stem.len() > 80
        || stem.trim() != stem
        || !stem
            .chars()
            .all(|c| c.is_alphanumeric() || " ._-()".contains(c))
    {
        return None;
    }
    // Only the basename of the process image is a display label. No attempt
    // is made to inspect the document, browser tab or other window content.
    let key = stem
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect::<String>()
        .to_lowercase();
    if key.is_empty()
        || key.starts_with("eden")
        || key.ends_with("service")
        || matches!(
            key.as_str(),
            "system"
                | "explorer"
                | "cmd"
                | "pwsh"
                | "powershell"
                | "powershellise"
                | "bash"
                | "wsl"
                | "wt"
                | "mintty"
                | "conhost"
                | "windowsterminal"
                | "mmc"
                | "regedit"
                | "taskmgr"
                | "msiexec"
                | "rundll32"
                | "setup"
                | "control"
                | "systemsettings"
                | "applicationframehost"
                | "shellexperiencehost"
                | "svchost"
                | "services"
                | "winlogon"
                | "logonui"
                | "consent"
                | "lsass"
                | "dwm"
                | "mstsc"
                | "msrdc"
                | "teamviewer"
                | "anydesk"
                | "quickassist"
                | "authy"
                | "keeper"
                | "enpass"
                | "procexp"
                | "procexp64"
                | "procmon"
        )
        || [
            "password",
            "passwd",
            "keepass",
            "bitwarden",
            "dashlane",
            "lastpass",
            "nordpass",
            "protonpass",
            "authenticator",
            "credential",
            "credui",
            "vault",
            "wallet",
            "defender",
            "securityhealth",
            "securedesktop",
            "remotedesktop",
        ]
        .iter()
        .any(|name| key.contains(*name))
    {
        return None;
    }
    Some(stem.to_owned())
}

fn info(hwnd: HWND, bounds: [i32; 4]) -> Option<(u32, u32, u16)> {
    let mut pid = 0;
    let mut wi = WINDOWINFO {
        cbSize: size_of::<WINDOWINFO>() as u32,
        ..Default::default()
    };
    let mut frame = RECT::default();
    let mut cloaked = 0u32;
    let mut affinity = 0;
    let mut class = [0u16; 257];
    // SAFETY: these are read-only queries. All fixed-size buffers live
    // through the calls, and an invalidated HWND is treated as unavailable.
    unsafe {
        let tid = GetWindowThreadProcessId(hwnd, &mut pid);
        if tid == 0
            || pid == 0
            || pid == std::process::id()
            || hwnd == GetDesktopWindow()
            || hwnd == GetShellWindow()
            || IsWindowVisible(hwnd) == 0
            || IsIconic(hwnd) != 0
            || GetAncestor(hwnd, GA_ROOTOWNER) != hwnd
            || !GetWindow(hwnd, GW_OWNER).is_null()
            || GetWindowInfo(hwnd, &mut wi) == 0
            || wi.atomWindowType == 0
        {
            return None;
        }
        let n = GetClassNameW(hwnd, class.as_mut_ptr(), class.len() as i32);
        if n <= 0
            || n as usize >= class.len() - 1
            || !normal(
                wi.dwStyle,
                wi.dwExStyle,
                &String::from_utf16(&class[..n as usize]).ok()?,
            )
        {
            return None;
        }
        if DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED as u32,
            from_mut(&mut cloaked).cast(),
            size_of::<u32>() as u32,
        ) != 0
            || cloaked != 0
            || DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS as u32,
                from_mut(&mut frame).cast(),
                size_of::<RECT>() as u32,
            ) != 0
            || !on_screen([frame.left, frame.top, frame.right, frame.bottom], bounds)
            || !affinity_allowed(wi.dwExStyle, || {
                (GetWindowDisplayAffinity(hwnd, &mut affinity) != 0).then_some(affinity)
            })
        {
            return None;
        }
        Some((pid, tid, wi.atomWindowType))
    }
}

struct Context {
    source: usize,
    account: Logon,
    windows: String,
    bounds: [i32; 4],
}

impl Context {
    fn new(bounds: [i32; 4]) -> Option<Self> {
        let source = foreground()?;
        // SAFETY: the process pseudo-handle is borrowed, never closed.
        let account = logon(unsafe { GetCurrentProcess() }, false)?;
        let windows = crate::hardware::system_dir()?
            .parent()?
            .to_str()?
            .to_owned();
        Some(Self {
            source,
            account,
            windows,
            bounds,
        })
    }

    fn read(&self, hwnd: HWND) -> Option<Target> {
        let (pid, thread, class) = info(hwnd, self.bounds)?;
        // SAFETY: query-only access to this one visible window's process.
        // The acquired handle has one owner and closes on every return path.
        let handle = unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return None;
            }
            OwnedHandle::from_raw_handle(h)
        };
        let process = handle.as_raw_handle();
        if logon(process, true)? != self.account {
            return None;
        }
        let mut path = vec![0u16; 32768];
        let mut n = path.len() as u32;
        let mut code = 0;
        let [mut start, mut end, mut kernel, mut user] = [FILETIME::default(); 4];
        // SAFETY: all outputs are correctly sized for the requested values.
        unsafe {
            if QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut n) == 0
                || n as usize >= path.len()
                || GetProcessTimes(process, &mut start, &mut end, &mut kernel, &mut user) == 0
                || GetExitCodeProcess(process, &mut code) == 0
                || code != STILL_ACTIVE as u32
            {
                return None;
            }
        }
        let name = app_name(
            &String::from_utf16(&path[..n as usize]).ok()?,
            &self.windows,
        )?;
        let created = u64::from(start.dwHighDateTime) << 32 | u64::from(start.dwLowDateTime);
        if created == 0 || info(hwnd, self.bounds)? != (pid, thread, class) {
            return None;
        }
        Some(Target {
            name,
            source: self.source,
            window: hwnd as usize,
            bounds: self.bounds,
            identity: Identity {
                pid,
                thread,
                class,
                created,
            },
        })
    }
}

unsafe extern "system" fn collect(hwnd: HWND, arg: LPARAM) -> i32 {
    // SAFETY: EnumWindows runs synchronously. Its caller owns this preallocated
    // vector for the entire call, and no reference escapes the callback.
    let list = unsafe { &mut *(arg as *mut Vec<usize>) };
    if unsafe { IsWindowVisible(hwnd) != 0 && IsIconic(hwnd) == 0 } {
        list.push(hwnd as usize);
    }
    i32::from(list.len() < MAX_VISIBLE)
}

pub(super) fn candidates(bounds: [i32; 4]) -> Vec<Target> {
    enumerate(bounds, false)
}

pub(super) fn manageable(bounds: [i32; 4]) -> Vec<Target> {
    enumerate(bounds, true)
}

fn enumerate(bounds: [i32; 4], require_complete: bool) -> Vec<Target> {
    let Some(ctx) = Context::new(bounds) else {
        return Vec::new();
    };
    let mut windows: Vec<usize> = Vec::with_capacity(MAX_VISIBLE);
    // SAFETY: the callback borrows only this live stack value, synchronously.
    let ok = unsafe { EnumWindows(Some(collect), from_mut(&mut windows) as LPARAM) };
    if ok == 0 && (require_complete || windows.len() < MAX_VISIBLE) {
        return Vec::new();
    }
    let targets: Vec<_> = windows
        .into_iter()
        .take_while(|_| foreground() == Some(ctx.source))
        .filter_map(|window| ctx.read(window as HWND))
        .take(LIMIT)
        .collect();
    if require_complete && (targets.len() >= LIMIT || foreground() != Some(ctx.source)) {
        return Vec::new();
    }
    targets
}

fn same(a: &Target, b: &Target) -> bool {
    a.window == b.window
        && a.source == b.source
        && a.identity == b.identity
        && a.bounds == b.bounds
        && a.name == b.name
}

pub(super) fn activate(target: &Target, bounds: [i32; 4]) -> bool {
    if target.bounds != bounds || foreground() != Some(target.source) {
        return false;
    }
    let hwnd = target.window as HWND;
    let Some(now) = Context::new(bounds).and_then(|ctx| ctx.read(hwnd)) else {
        return false;
    };
    if !same(target, &now) || foreground() != Some(target.source) {
        return false;
    }
    // SAFETY: the reviewed HWND still belongs to the same visible application
    // on the selected monitor. Windows may deny this single foreground request.
    unsafe { SetForegroundWindow(hwnd) != 0 }
}

#[cfg(test)]
mod probe;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn physical_display_requires_a_majority() {
        let primary = [0, 0, 1920, 1080];
        let secondary = [-1080, -420, 1080, 1920];
        assert!(on_screen([-1080, -420, 0, 1500], secondary));
        assert!(on_screen([-300, 30, 200, 400], secondary));
        assert!(!on_screen([-300, 30, 200, 400], primary));
        for rect in [
            [-200, 0, 200, 400],
            [0, 0, 1920, 1080],
            [8, 24, 6, 14],
            [-100, 50, -98, 51],
            [i32::MIN, i32::MIN, i32::MAX, i32::MAX],
        ] {
            assert!(!on_screen(rect, secondary));
        }
        assert!(!on_screen([0, 0, 200, 200], [i32::MAX, 0, 500, 300]));
    }

    #[test]
    fn only_a_safe_app_label_can_leave_the_process_check() {
        let name = |path| app_name(path, r"C:\Windows");
        assert_eq!(
            name(r"C:\Apps\Example Editor.exe").as_deref(),
            Some("Example Editor")
        );
        assert_eq!(
            name(r"\\?\D:\Apps\Ordinary.EXE").as_deref(),
            Some("Ordinary")
        );
        for path in [
            r"relative.exe",
            r"\\server\share\Example.exe",
            r"C:\Apps\..\Spy.exe",
            r"C:\Apps\Example.exe:secret",
            r"C:\Apps\Example.exe.exe:alt.exe",
            r"C:\WiNdOwS\System32\Example.exe",
            r"C:\Apps\EDEN Carbon QA.exe",
            r"C:\Apps\Explorer.EXE",
            r"C:\Apps\1Password.exe",
            r"C:\Apps\KeePassXC.exe",
            r"C:\Apps\CredentialUIBroker.exe",
            r"C:\Apps\PowerShell.exe",
            "C:\\Apps\\s\u{202e}ensitive.exe",
        ] {
            assert!(name(path).is_none());
        }
    }

    #[test]
    fn shell_disabled_dialog_and_overlay_surfaces_are_not_targets() {
        let base = WS_VISIBLE | WS_CAPTION;
        assert!(normal(base, 0, "Example"));
        assert!(!normal(WS_CAPTION, 0, "Example"));
        for style in [WS_CHILD, WS_MINIMIZE, WS_DISABLED] {
            assert!(!normal(base | style, 0, "Example"));
        }
        for style in [
            WS_EX_TOOLWINDOW,
            WS_EX_TRANSPARENT,
            WS_EX_TOPMOST,
            WS_EX_NOACTIVATE,
        ] {
            assert!(!normal(base, style, "Example"));
        }
        for class in [
            "#32770",
            "Progman",
            "WorkerW",
            "Shell_TrayWnd",
            "ConsoleWindowClass",
        ] {
            assert!(!normal(base, 0, class));
        }
    }

    #[test]
    fn normal_windows_do_not_require_layered_affinity() {
        let style = WS_VISIBLE | WS_CAPTION;
        assert!(normal(style, 0, "Example"));
        assert!(affinity_allowed(0, || panic!("ordinary window was probed")));
        assert!(normal(style, WS_EX_LAYERED, "Example"));
        assert!(affinity_allowed(WS_EX_LAYERED, || Some(WDA_NONE)));
        assert!(!affinity_allowed(WS_EX_LAYERED, || None));
        assert!(!affinity_allowed(WS_EX_LAYERED, || Some(WDA_MONITOR)));
        assert!(!affinity_allowed(WS_EX_LAYERED, || Some(
            WDA_EXCLUDEFROMCAPTURE
        )));
        assert!(!normal(style, WS_EX_LAYERED | WS_EX_TOOLWINDOW, "Example"));
    }

    #[test]
    fn reject_reused_handles_and_changed_ownership() {
        let sample = || Target {
            name: "Example".into(),
            source: 11,
            window: 12,
            bounds: [0, 0, 800, 600],
            identity: Identity {
                pid: 13,
                thread: 14,
                class: 15,
                created: 16,
            },
        };
        let first = sample();
        assert!(same(&first, &sample()));
        let changes: [fn(&mut Target); 8] = [
            |t| t.source += 1,
            |t| t.window += 1,
            |t| t.identity.pid += 1,
            |t| t.identity.thread += 1,
            |t| t.identity.class += 1,
            |t| t.identity.created += 1,
            |t| t.bounds[0] += 1,
            |t| t.name.push('x'),
        ];
        for change in changes {
            let mut current = sample();
            change(&mut current);
            assert!(!same(&first, &current));
        }
    }
}
