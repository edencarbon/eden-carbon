import { useEffect, useRef, useSyncExternalStore } from 'react'
import { RefreshCw } from 'lucide-react'
import { api, confirmAction, current, route, stopping, useStateData } from '../client'
import { tr } from '../i18n'
import type { NocaStatus } from '../noca-state'
import { changed, sameScope } from '../setup/plan'
import { useSetup } from '../setup/service'
import { Button } from '../ui'

const prompts = {
  platform: 'Attiva Piattaforma macchina virtuale per tutto il PC. Windows chiederà il permesso di amministratore. Riavvia quando vuoi.',
  wsl: 'Installa WSL da Microsoft per tutto il PC. La distribuzione Linux verrà creata separatamente.',
  features: 'Apri le funzionalità di Windows per controllare i prerequisiti.',
}
type Feature = keyof typeof prompts
type Host = NocaStatus['host']
type Request = { feature: Feature; start: string; phase: 'asking' | 'waiting' | 'check'; until: number }
const statusKey = (h: Host) => [h.file, h.wsl, h.compute, h.hypervisor, h.pending, h.ready].join('/')
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
// A Windows feature is machine-wide. Keep the pending request across
// the two pages, never its authorisation, project or profile.
let waiting: Request | undefined
const get = () => waiting
function publish(next?: Request) {
  waiting = next
  for (const fn of listeners) fn()
}

type Props = { state: NocaStatus; disabled: boolean; refresh: () => void }
export function WindowsStep({ state, disabled, refresh }: Props) {
  const app = useStateData(), task = useSetup()
  const request = useSyncExternalStore(subscribe, get, get)
  const h = state.host, key = statusKey(h)
  const locked = disabled || app.stopped || app.paused || app.profile.offline || !!(task && !task.finished) ||
    state.owned || !!state.live?.basalt || !!state.live?.testing
  const actions = useRef({ refresh, locked })
  actions.current = { refresh, locked }
  const scope = { profile: app.profile.id, project: app.project, chat: app.chat }

  useEffect(() => {
    if (!request || request.phase === 'asking') return
    if (key !== request.start || h.pending || h.ready) {
      if (request === get()) publish()
      return
    }
    if (request.phase !== 'waiting') return
    const until = request.until
    let cancelled = false, reading = false, count = 0, timer = 0
    const active = () => !cancelled && request === get()
    const expire = () => {
      if (active()) publish({ ...request, phase: 'check' })
    }
    const schedule = () => {
      if (!active()) return
      const left = until - performance.now()
      if (left <= 0) return expire()
      window.clearTimeout(timer)
      timer = window.setTimeout(verify, Math.min(left, [1200, 2500, 5000, 10000][Math.min(3, count++)]))
    }
    async function verify() {
      if (!active() || reading) return
      window.clearTimeout(timer)
      if (performance.now() >= until) return expire()
      if (document.hidden) return schedule()
      reading = true
      try {
        const next = await api<NocaStatus>('noca.status')
        if (active() && statusKey(next.host) !== key) {
          publish()
          actions.current.refresh()
          return
        }
      } catch {
        // The Windows prompt may still be open. Never repeat the action.
      } finally { reading = false }
      schedule()
    }
    const wake = () => { if (!document.hidden) void verify() }
    const end = window.setTimeout(expire, Math.max(0, until - performance.now()))
    window.addEventListener('focus', wake)
    document.addEventListener('visibilitychange', wake)
    schedule()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      window.clearTimeout(end)
      window.removeEventListener('focus', wake)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [request, key, h.pending, h.ready])

  const ask = (feature: Feature) => {
    if (locked || get() || h.ready || h.pending) return
    const page = route.get()
    const valid = () => {
      const now = current()
      return !actions.current.locked && route.get() === page && !stopping.get() &&
        sameScope(now, scope) && !now.stopped && !now.paused && !now.profile.offline
    }
    confirmAction(tr('Prerequisiti Windows'), tr(prompts[feature]), tr('Continua'), async () => {
      if (get() || !valid()) throw Error(changed)
      const pending: Request = { feature, start: key, phase: 'asking', until: 0 }
      publish(pending)
      try {
        const next = await api<NocaStatus>('noca.status')
        if (get() !== pending || !valid() || next.owned || next.live?.basalt || next.live?.testing ||
            statusKey(next.host) !== key) {
          actions.current.refresh()
          throw Error(changed)
        }
        const result = await api<{requested: boolean}>('noca.windows', { feature, consent: true })
        if (result?.requested !== true) throw Error('Richiesta a Windows annullata o rifiutata')
        // A successful ShellExecute means the prompt opened, not that WSL
        // is installed. Only a later local status read can advance setup.
        publish({ ...pending, phase: 'waiting', until: performance.now() + 120000 })
      } catch (error) {
        if (get() === pending) publish()
        throw error
      }
    })
  }
  if (h.pending) return <p className="noca-warning" role="status" data-pending="true">
    {tr('Windows ha un riavvio in sospeso. Salva il lavoro, riavvia quando vuoi e riapri questa pagina. I file scaricati verranno conservati.')}
  </p>
  if (h.ready) return null
  return <div className="column" data-windows-step={request?.phase || 'ready'}>
    {!h.file && <small>{tr('WSL non è disponibile. In Funzionalità Windows cerca Sottosistema Windows per Linux e Piattaforma macchina virtuale.')}</small>}
    {h.compute && !h.hypervisor && <small>{tr('Verifica che la virtualizzazione sia attiva nel firmware del PC.')}</small>}
    {request ? <>
      <p role="status">{tr(request.phase === 'check' ?
        'Windows non ha ancora confermato la modifica. Quando la procedura è terminata, verifica i prerequisiti.' :
        request.phase === 'asking' ? 'Verifica in corso' :
        'Completa la procedura in Windows. EDEN ricontrolla i prerequisiti per due minuti senza riavviare il PC.')}</p>
      {request.phase !== 'asking' && <div className="inline wrap">
        <Button data-check-host="" onClick={() => {
          if (request.phase === 'check' && get() === request) publish()
          actions.current.refresh()
        }}><RefreshCw size={16} aria-hidden/>{tr('Verifica Windows')}</Button>
      </div>}
    </> : <div className="inline wrap">
      {!h.compute && <Button disabled={locked} onClick={() => ask('platform')}>{tr('Abilita virtualizzazione')}</Button>}
      {!h.wsl && h.file && <Button disabled={locked} onClick={() => ask('wsl')}>{tr('Installa WSL')}</Button>}
      <Button disabled={locked} onClick={() => ask('features')}>{tr('Funzionalità Windows')}</Button>
    </div>}
  </div>
}
