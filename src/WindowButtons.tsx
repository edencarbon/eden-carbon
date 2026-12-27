import { useEffect, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { fail } from './client'
import { tr } from './i18n'
import { beforeMinimize } from './desktop/screens/minimize'

// Title bar operations stay available in the active HTML dialog's top layer.
// Only the unoccupied header surface has data-tauri-drag-region.
export function WindowButtons({ floating = false }: { floating?: boolean }) {
  const [maximized, setMaximized] = useState(false)
  useEffect(() => {
    let mounted = true,
      seq = 0
    const refresh = async () => {
      const id = ++seq
      const value = await getCurrentWindow().isMaximized()
      if (mounted && seq === id) setMaximized(value)
    }
    const check = () => void refresh().catch(fail)
    check()
    window.addEventListener('resize', check)
    window.addEventListener('focus', check)
    return () => {
      mounted = false
      window.removeEventListener('resize', check)
      window.removeEventListener('focus', check)
    }
  }, [])
  const label = maximized ? tr('Ripristina finestra') : tr('Ingrandisci finestra')
  return (
    <div
      data-tauri-drag-region
      className={floating ? 'win-caption win-overlay' : 'win-caption'}
      role="group"
      aria-label={tr('Finestra')}
    >
      <button
        type="button"
        className="win-min"
        aria-label={tr('Riduci a icona')}
        title={tr('Riduci a icona')}
        onClick={() => {
          beforeMinimize()
          void getCurrentWindow().minimize().catch(fail)
        }}
      >
        <svg viewBox="0 0 12 12" aria-hidden="true">
          <path d="M1 6.5h10" />
        </svg>
      </button>
      <button
        type="button"
        className="win-max"
        data-maximized={maximized}
        aria-label={label}
        title={label}
        onClick={() => void getCurrentWindow().toggleMaximize().catch(fail)}
      >
        <svg viewBox="0 0 12 12" aria-hidden="true">
          {maximized ? <path d="M3.5 3V1.5h7v7H9M1.5 3.5h7v7h-7z" /> : <path d="M1.5 1.5h9v9h-9z" />}
        </svg>
      </button>
      <button
        type="button"
        className="win-close"
        aria-label={tr('Chiudi EDEN Carbon')}
        title={tr('Chiudi EDEN Carbon')}
        onClick={() => void getCurrentWindow().close().catch(fail)}
      >
        <svg viewBox="0 0 12 12" aria-hidden="true">
          <path d="m1 1 10 10M1 11 11 1" />
        </svg>
      </button>
    </div>
  )
}
