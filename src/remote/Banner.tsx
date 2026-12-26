import { useEffect, useState } from 'react'
import { Smartphone, Square } from 'lucide-react'
import { api, go, route, useStateData } from '../client'
import { tr } from '../i18n'
import { Button } from '../ui'
import type { Signal } from './protocol'
import './banner.css'

const changed = new EventTarget()
export function announceRemoteChange() {
  changed.dispatchEvent(new Event('change'))
}

// When the host view is closed, request only a flag, expiry and aggregate count.
// Never cache invitation codes, device addresses, prompts or answers in the shell.
export default function RemoteBanner() {
  const { project, paused, stopped, profile } = useStateData()
  const { view } = route.use()
  const [signal, update] = useState<Signal>()
  const [uncertain, warn] = useState(false)
  const onPage = view === 'remote' || paused || stopped || profile.offline
  useEffect(() => {
    if (onPage) return
    let disposed = false
    let reading = false
    let reload = false
    let timer: ReturnType<typeof setTimeout> | undefined
    async function read() {
      if (disposed) return
      clearTimeout(timer)
      if (reading) { reload = true; return }
      reading = true
      try {
        const status = await api<Signal>('remote.signal', { project })
        if (disposed) return
        update(status)
        warn(false)
        if (status.running) timer = setTimeout(read, 4000)
      } catch {
        if (!disposed) warn(true)
      } finally {
        reading = false
        if (reload && !disposed) { reload = false; void read() }
      }
    }
    void read()
    changed.addEventListener('change', read)
    return () => {
      disposed = true
      clearTimeout(timer)
      changed.removeEventListener('change', read)
    }
  }, [project, paused, stopped, profile.offline, onPage])
  if (onPage || (!signal?.running && !uncertain)) return null
  return <aside className="remote-banner" aria-label="EDEN Remote">
    <Smartphone size={18}/>
    <strong>EDEN Remote</strong>
    <span role="status">{tr(uncertain ? 'Verifica lo stato dell’host' :
      signal?.pending ? 'Da controllare · {count}' : 'Host attivo', { count: signal?.pending || 0 })}</span>
    <Button className="small" onClick={() => go('remote')}>{tr('Apri')}</Button>
    <Button className="small" onClick={async () => {
      await api('remote.stop', { project })
      announceRemoteChange()
    }}><Square size={14}/>{tr('Arresta host')}</Button>
  </aside>
}
