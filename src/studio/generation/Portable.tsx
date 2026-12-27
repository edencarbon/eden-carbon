import { useEffect, useRef, useState } from 'react'
import { Cpu, FolderOpen, Monitor, Play, Square } from 'lucide-react'
import { api } from '../../client'
import { tr } from '../../i18n'
import { Button, Dialog } from '../../ui'
import { launchPreview } from '../comfypack/archive'
import { generating } from './handoff'
import { portNumber } from './recipe'
import { errorText } from './session'
import { Port } from './Starter'

type Grant = { ticket: string; folder: string; port: number; cpu: boolean; expiresIn: number }
export type Managed = {
  state: 'starting' | 'ready' | 'exited' | 'timeout'
  session: string
  port: number
  cpu: boolean
}
type Status = Managed | { state: 'idle' | 'other' }
const expired = 'La conferma è scaduta o è già stata usata. Scegli di nuovo la cartella'
const unexpected = 'La sessione ComfyUI non corrisponde. Controlla lo stato e ripeti la verifica'
const call = <T,>(project: string, method: string, args: Record<string,unknown> = {}) =>
  api<T>('generation.portable.' + method, { project, ...args })
const discard = (project: string, ticket: string) => {
  void call(project, 'discard', {ticket}).catch(() => {})
}
const active = (value: Status): value is Managed => 'session' in value
function validStatus(value: Status) {
  return value && (value.state === 'idle' || value.state === 'other' ||
    active(value) && ['starting','ready','exited','timeout'].includes(value.state) &&
    typeof value.session === 'string' && value.session.length > 0 &&
    Number.isInteger(value.port) && portNumber(String(value.port)) !== null && typeof value.cpu === 'boolean')
}

// Status reads only the native supervisor. It must not probe a service, scan
// folders or start a process. Ignore any poll overtaken by a user action.
export function usePortable(project: string, blocked: boolean) {
  const [status, setStatus] = useState<Status>({ state: 'idle' })
  const [refresh, update] = useState(0)
  const [failure, fail] = useState('')
  const generation = useRef(0)
  function sync(value?: Status) {
    generation.current++
    if (value) { setStatus(value); fail('') }
    update(n => n + 1)
  }
  useEffect(() => {
    const turn = ++generation.current
    if (blocked) {
      setStatus({ state: 'idle' })
      fail('')
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async () => {
      if (turn !== generation.current) return
      try {
        const value = await call<Status>(project, 'status')
        if (turn !== generation.current) return
        if (!validStatus(value)) throw Error(unexpected)
        setStatus(value)
        fail('')
        if (value.state === 'starting' || value.state === 'ready') {
          timer = setTimeout(read, value.state === 'starting' ? 850 : 4000)
        }
      } catch (e) {
        if (turn === generation.current) fail(errorText(e))
      }
    }
    void read()
    return () => { ++generation.current; clearTimeout(timer) }
  }, [project, blocked, refresh])
  return {
    managed: active(status) ? status : undefined, other: status.state === 'other',
    failure, sync,
    stop: async (service: Managed) => {
      const result = await call<Status>(project, 'stop', { session: service.session })
      if (result?.state !== 'idle') throw Error(unexpected)
      sync(result)
    },
  }
}

export function PortableLaunch({project, port, setPort, version, started, close}: {
  project: string; port: string; setPort: (value: string) => void; version: string
  started: (value: Managed) => void; close: () => void
}) {
  const [cpu, selectCpu] = useState(false)
  const [trusted, trust] = useState(false)
  const [pass, review] = useState<Grant>()
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const current = useRef<Grant | undefined>(undefined)
  const mounted = useRef(false)
  const pending = useRef(false)
  const valid = portNumber(port)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (current.current) discard(project, current.current.ticket)
      current.current = undefined
    }
  }, [project])
  useEffect(() => {
    if (!pass) return
    const timer = setTimeout(() => {
      if (current.current !== pass || pending.current) return
      discard(project, pass.ticket)
      current.current = undefined
      review(undefined)
      trust(false)
      fail(expired)
    }, pass.expiresIn * 1000)
    return () => clearTimeout(timer)
  }, [pass, project])

  const reset = () => {
    if (current.current) discard(project, current.current.ticket)
    current.current = undefined
    trust(false)
    review(undefined)
    fail('')
  }
  const action = async () => {
    if (!valid || pending.current || !generating(project) || !mounted.current) return
    if (pass && (!trusted || pass !== current.current || pass.cpu !== cpu || pass.port !== valid)) return
    pending.current = true
    setBusy(true)
    fail('')
    try {
      if (!pass) {
        const next = await call<Grant | null>(project, 'pick', { port: valid, cpu, consent: true })
        if (!next) return
        if (!mounted.current || !generating(project)) { discard(project, next.ticket); return }
        if (!next.ticket || !next.folder || next.port !== valid || next.cpu !== cpu ||
          !Number.isInteger(next.expiresIn) || next.expiresIn < 1 || next.expiresIn > 120) {
          if (next.ticket) discard(project, next.ticket)
          throw Error(unexpected)
        }
        current.current = next
        review(next)
        return
      }
      // Consume the ticket once, even if the native operation fails.
      current.current = undefined
      const result = await call<Managed>(project, 'start', {
        port: pass.port, cpu: pass.cpu, ticket: pass.ticket, consent: true, reviewed: true,
      })
      if (!validStatus(result) || !active(result) || result.port !== pass.port || result.cpu !== pass.cpu)
        throw Error(unexpected)
      if (!mounted.current || !generating(project)) {
        await call(project, 'stop', { session: result.session })
        return
      }
      started(result)
    } catch (error) {
      if (mounted.current) { reset(); fail(errorText(error)) }
    } finally {
      pending.current = false
      if (mounted.current) setBusy(false)
    }
  }

  return <Dialog wide title={tr('Avvia ComfyUI')} onClose={() => { if (!pending.current) close() }} footer={<>
    <Button disabled={busy} onClick={close}>{tr('Annulla')}</Button>
    {pass && <Button disabled={busy} onClick={reset}>{tr('Cambia cartella')}</Button>}
    <Button primary disabled={busy || !valid || (!!pass && !trusted)} onClick={action}>
      {pass ? <Play size={16}/> : <FolderOpen size={16}/>}
      {tr(pass ? 'Avvia ComfyUI' : 'Scegli cartella')}
    </Button>
  </>}>
    <div className="gen-dialog gen-launch">
      <section>
        <h3>ComfyUI {version} · Windows Portable</h3>
        {!pass ? <>
          <p>{tr('Scegli la cartella estratta che contiene python_embeded e ComfyUI. Potrai controllare il comando prima di avviare.')}</p>
          <div className="gen-switch" role="group" aria-label={tr('Motore di inferenza')}>
            <Button className="plain" aria-pressed={!cpu} disabled={busy} onClick={() => selectCpu(false)}><Monitor size={17}/>GPU</Button>
            <Button className="plain" aria-pressed={cpu} disabled={busy} onClick={() => selectCpu(true)}><Cpu size={17}/>CPU</Button>
          </div>
          <small>{tr(cpu ? 'Per la CPU usa il pacchetto NVIDIA con supporto CPU. La generazione può essere lenta.' : 'Usa il pacchetto adatto alla tua scheda video.')}</small>
          <fieldset disabled={busy}><Port port={port} setPort={setPort}/></fieldset>
        </> : <>
          <p>{tr('Cartella selezionata')}</p>
          <code dir="auto">{pass.folder}</code>
          <code dir="ltr">{pass.cpu ? 'CPU' : 'GPU'} · 127.0.0.1:{pass.port}</code>
        </>}
        <details>
          <summary>{tr('Comando di avvio')}</summary>
          <code className="gen-command" dir="ltr" tabIndex={0}>{launchPreview(port, cpu) || tr('Inserisci una porta da 1024 a 65535.')}</code>
        </details>
      </section>
      <section>
        <p>{tr('EDEN eseguirà il Python della cartella scelta con i tuoi permessi. Usa solo copie affidabili. Il processo può accedere ai file e alla rete.')}</p>
        <small>{tr('Il servizio si fermerà quando cambi progetto o chiudi EDEN. La verifica del modello e l’invio del prompt richiedono due conferme separate.')}</small>
        {pass && <label className="gen-consent">
          <input type="checkbox" checked={trusted} disabled={busy} onChange={e => trust(e.currentTarget.checked)}/>
          <span>{tr('Riconosco questa copia di ComfyUI e autorizzo l’avvio sul mio PC.')}</span>
        </label>}
      </section>
      {error && <p role="alert" className="gen-warning">{tr(error)}</p>}
    </div>
  </Dialog>
}

export function PortableStatus({service, stop}: {service: Managed; stop: () => Promise<void>}) {
  const [confirm, ask] = useState(false)
  const ended = service.state === 'exited' || service.state === 'timeout'
  const state = {
    starting: 'Avvio di ComfyUI in corso…',
    ready: 'ComfyUI avviato da EDEN',
    exited: 'ComfyUI si è chiuso. Controlla il pacchetto e le dipendenze.',
    timeout: 'Tempo di avvio scaduto. Verifica la cartella e la memoria disponibile.',
  }
  return <div className="gen-owned">
    <div role="status">
      <strong>{tr(state[service.state])}</strong>
      <small dir="ltr">{service.cpu ? 'CPU' : 'GPU'} · 127.0.0.1:{service.port}</small>
    </div>
    <Button className="small" onClick={ended ? stop : () => ask(true)}>
      {!ended && <Square size={14}/>}{tr(ended ? 'Ripristina' : 'Ferma ComfyUI')}
    </Button>
    {confirm && !ended && <Dialog title={tr('Ferma ComfyUI')} onClose={() => ask(false)} footer={<>
      <Button onClick={() => ask(false)}>{tr('Annulla')}</Button>
      <Button primary onClick={async () => { await stop(); ask(false) }}>{tr('Ferma ComfyUI')}</Button>
    </>}>
      <p>{tr('Verrà fermata solo la copia avviata da EDEN. Le generazioni in corso su questa copia saranno interrotte.')}</p>
    </Dialog>}
  </div>
}
