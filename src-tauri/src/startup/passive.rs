//! Show the secondary preview through Tao without activating it. Only our
//! window, on its own UI thread, for the duration of the first synchronous
//! show. No changes to the foreground application or to later window actions.
use anyhow::{Result, ensure};
use std::{cell::Cell, ptr::null_mut};
use tauri::WebviewWindow;
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    System::Threading::GetCurrentThreadId,
    UI::WindowsAndMessaging::{
        CallNextHookEx, GetForegroundWindow, GetWindowThreadProcessId, HCBT_ACTIVATE, HHOOK,
        SetWindowsHookExW, UnhookWindowsHookEx, WH_CBT,
    },
};

thread_local! {
    static SHOWING: Cell<HWND> = const { Cell::new(null_mut()) };
}

fn suppress(code: i32, target: WPARAM, showing: HWND) -> bool {
    code == HCBT_ACTIVATE as i32 && !showing.is_null() && target == showing as usize
}

unsafe extern "system" fn on_activation(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
    if code == HCBT_ACTIVATE as i32
        && SHOWING
            .try_with(|h| suppress(code, w, h.get()))
            .unwrap_or(false)
    {
        return 1;
    }
    // SAFETY: pass all other events, including negative codes, unmodified.
    unsafe { CallNextHookEx(null_mut(), code, w, l) }
}

struct PendingShow(HHOOK);

impl Drop for PendingShow {
    fn drop(&mut self) {
        SHOWING.set(null_mut());
        // SAFETY: the handle only exists for this thread inside show().
        unsafe { UnhookWindowsHookEx(self.0) };
    }
}

pub(super) fn show(window: &WebviewWindow, hwnd: HWND) -> Result<()> {
    // SAFETY: the webview is alive. Never install on a foreign thread or on
    // thread 0 (global). Tao sets its flags and calls ShowWindow inline here.
    let thread = unsafe { GetCurrentThreadId() };
    ensure!(
        thread != 0
            && !hwnd.is_null()
            && unsafe { GetWindowThreadProcessId(hwnd, null_mut()) } == thread
            && SHOWING.get().is_null(),
        "Secondary window must be shown on its own thread"
    );
    // SAFETY: this function is in-process and restricted to this UI thread.
    let hook = unsafe { SetWindowsHookExW(WH_CBT, Some(on_activation), null_mut(), thread) };
    ensure!(!hook.is_null(), "Could not prevent window activation");
    let guard = PendingShow(hook);
    SHOWING.set(hwnd);
    window.show()?;
    drop(guard);
    // SAFETY: compare handles only. We never activate a different window.
    ensure!(
        unsafe { GetForegroundWindow() } != hwnd,
        "Secondary preview unexpectedly active"
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_our_initial_activation_can_be_suppressed() {
        let own = std::ptr::dangling_mut::<u8>().cast();
        let code = HCBT_ACTIVATE as i32;
        assert!(suppress(code, own as usize, own));
        assert!(!suppress(code, 0, null_mut()));
        assert!(!suppress(code, (own as usize) + 1, own));
        assert!(!suppress(-1, own as usize, own));
        assert!(!suppress(code + 1, own as usize, own));
    }
}
