//! Locate only our own tagged main window. The filesystem lock remains
//! authoritative even if Windows declines foreground activation.
use std::{
    ffi::OsString,
    os::windows::ffi::OsStringExt,
    path::{Path, PathBuf},
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, HWND, LPARAM},
    System::Threading::{
        OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
    },
    UI::WindowsAndMessaging::{
        EnumWindows, GetPropW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, SW_RESTORE,
        SW_SHOW, SetForegroundWindow, SetPropW, ShowWindowAsync,
    },
};

fn property(root: &Path) -> Vec<u16> {
    let id = crate::util::hash(root.as_os_str().as_encoded_bytes());
    format!("EDEN.Carbon.{id}\0").encode_utf16().collect()
}

pub(in crate::profiles) fn mark(hwnd: HWND, root: &Path) {
    let name = property(root);
    // SAFETY: name is a live NUL-terminated UTF-16 string. No pointer is
    // transferred; the non-null value is just a flag owned by the window.
    unsafe {
        SetPropW(hwnd, name.as_ptr(), std::ptr::without_provenance_mut(1));
    }
}

pub(crate) fn tag(window: &tauri::WebviewWindow, root: &Path) {
    if let Ok(handle) = window.hwnd() {
        mark(handle.0, root)
    }
}

fn matches_image(window: HWND, exe: &Path) -> bool {
    let mut pid = 0u32;
    // SAFETY: Windows fills a process identifier and a bounded UTF-16 buffer.
    // The query-only handle is closed exactly once before we compare paths.
    unsafe {
        if GetWindowThreadProcessId(window, &mut pid) == 0 || pid == 0 || pid == std::process::id()
        {
            return false;
        }
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return false;
        }
        let mut path = vec![0u16; 32768];
        let mut size = path.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, 0, path.as_mut_ptr(), &mut size);
        CloseHandle(handle);
        ok != 0
            && size as usize <= path.len()
            && PathBuf::from(OsString::from_wide(&path[..size as usize])) == exe
    }
}

struct Search {
    name: Vec<u16>,
    exe: PathBuf,
    found: bool,
}

unsafe extern "system" fn visit(hwnd: HWND, opaque: LPARAM) -> i32 {
    // SAFETY: EnumWindows runs synchronously. Its sole caller below supplies
    // a valid mutable Search for the lifetime of each callback.
    let state = unsafe { &mut *(opaque as *mut Search) };
    if unsafe { GetPropW(hwnd, state.name.as_ptr()) }.is_null() || !matches_image(hwnd, &state.exe)
    {
        return 1;
    }
    // SAFETY: the tagged window belongs to the selected instance. Do not
    // restore an already visible maximized window or change its placement.
    unsafe {
        if IsIconic(hwnd) != 0 {
            ShowWindowAsync(hwnd, SW_RESTORE);
        } else if IsWindowVisible(hwnd) == 0 {
            ShowWindowAsync(hwnd, SW_SHOW);
        }
        SetForegroundWindow(hwnd);
    }
    state.found = true;
    0
}

pub(crate) fn activate(root: &Path) -> bool {
    let Ok(exe) = std::env::current_exe() else {
        return false;
    };
    let mut search = Search {
        name: property(root),
        exe,
        found: false,
    };
    // SAFETY: callback does not outlive this mutable stack value.
    unsafe {
        EnumWindows(Some(visit), std::ptr::from_mut(&mut search) as LPARAM);
    }
    search.found
}

#[cfg(test)]
mod tests {
    #[test]
    fn different_profiles_do_not_share_a_window() {
        let a = super::property(std::path::Path::new("Example/Dati"));
        let b = super::property(std::path::Path::new("Example/Profili/a/Dati"));
        assert_ne!(a, b);
        assert!(a.len() < 255 && a.last() == Some(&0));
    }
}
