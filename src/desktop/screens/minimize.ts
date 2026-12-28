import { getCurrentWindow } from '@tauri-apps/api/window'

export const minimizing = 'eden:before-minimize'

// Stop and detach live tracks synchronously, before the window IPC call.
export function beforeMinimize() {
  window.dispatchEvent(new Event(minimizing))
}

// A minimized WebView2 host may never change document.hidden. The native
// resize and blur events are hints only. A picker can take focus too.
export function watchMinimize(signal: AbortSignal, end: () => void) {
  const host = getCurrentWindow()
  let pending = false, again = false, timer: number | undefined
  const stop = () => { if (!signal.aborted) end() }
  const check = () => {
    if (signal.aborted) return
    if (pending) { again = true; return }
    pending = true
    clearTimeout(timer)
    void host.isMinimized().then(minimized => {
      pending = false
      if (signal.aborted) return
      if (minimized !== false) { stop(); return }
      if (again) { again = false; check(); return }
      // Fallback for missed system events, only for this picker or stream.
      timer = window.setTimeout(check, 500)
    }).catch(stop)
  }
  window.addEventListener(minimizing, stop, { signal })
  window.addEventListener('blur', check, { signal })
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
  void host.onResized(check).then(unlisten => {
    if (signal.aborted) unlisten()
    else signal.addEventListener('abort', unlisten, { once: true })
  }).catch(() => { /* isMinimized still checks the host directly. */ })
  check()
}
