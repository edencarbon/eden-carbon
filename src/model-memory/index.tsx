import { useState, useSyncExternalStore } from 'react'
import { Cpu, MemoryStick, RefreshCw } from 'lucide-react'
import { api, current, measure, notify, open, refresh, telemetry, useStateData } from '../client'
import { tr } from '../i18n'
import { useManaged, type Managed } from '../managed/useManaged'
import { useFreshReading } from '../pressure/fresh'
import type { State } from '../types'
import { Button, Dialog } from '../ui'
import { isChatModel, releaseCall, residents, type Resident } from './logic'
import './style.css'

const changed = 'Il modello caricato è cambiato. Aggiorna e riprova.'
const failed = 'Impossibile confermare l’arresto del modello. Riprova.'
const label = (row: Resident) => tr(row.backend === 'CPU' ? 'Libera RAM' : 'Libera VRAM')

// Show known blockers immediately. Native checks still cover activity in
// other projects, process changes and work started after this snapshot.
function busyReason(s:State, row:Resident) {
  if(row.kind==='gguf')return s.jobs.some(j=>j.status==='running') ?
    'Attendi la fine del lavoro' : ''
  const c=s.connection
  return c?.managed && c.id && s.jobs.some(j=>
    j.spec?.connection===c.id && ['queued','starting','running','paused'].includes(j.status))
    ? 'Attendi la fine delle richieste a Basalt, comprese quelle in pausa o in coda.' : ''
}

// Buttons on the current page and in nested dialogs operate on the same pair
// of processes. A completed release retires only that generation. Never edit
// earlier measurements or target a replacement instance by its filename.
const listeners = new Set<() => void>()
const lastReleased: Partial<Record<Resident['kind'], string>> = {}
let releasing = false
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
function busy(value: boolean) {
  releasing = value
  listeners.forEach(fn => fn())
}
const lock = () => releasing

export function useResidents(manager?: Managed) {
  const s = useStateData()
  const reading = telemetry.use().at(-1)
  const fresh = useFreshReading(reading?.at)
  const pending = useSyncExternalStore(subscribe, lock, lock)
  const status = manager?.stale ? undefined : manager?.status
  const detected = residents(s, fresh ? reading?.engine : null, status)
  const ggufKnown = fresh && (!reading?.engine || detected.some(row => row.kind === 'gguf'))
  const rows = detected.filter(row => lastReleased[row.kind] !== row.generation)
  return {s, rows, status, pending, ggufKnown}
}

async function release(row: Resident, scope: State, manager?: Managed) {
  const active = () => current().profile.id === scope.profile.id &&
    current().project === scope.project && current().chat === scope.chat
  if (releasing || !active() || row.generation === lastReleased[row.kind]) throw Error(changed)
  const conflict=busyReason(current(),row)
  if(conflict)throw Error(conflict)
  if (row.kind === 'basalt' && (manager?.stale || manager?.reading || manager?.action ||
      manager?.status?.live?.generation !== row.generation)) throw Error(changed)
  busy(true)
  try {
    try {
      const request = releaseCall(row, scope)
      const result = await api<{unloaded?: boolean} | null>(request.method, request.args)
      if (row.kind === 'basalt' ? result?.unloaded !== true : result !== null) throw Error(failed)
      lastReleased[row.kind] = row.generation
    } finally {
      // A stale or refused command must refresh state, never retry the action.
      if (row.kind === 'basalt') await refresh().catch(() => {})
      await Promise.allSettled([measure(), row.kind === 'basalt' ? manager?.read() : undefined])
    }
    if (active()) notify(row.autoStart
      ? 'Modello rimosso dalla memoria. L’avvio automatico resta attivo.'
      : 'Modello rimosso dalla memoria. Il file resta sul PC.')
  } finally { busy(false) }
}

type Props = {
  manager?: Managed
  kind?: Resident['kind']
  modelId?: string
  className?: string
  reportError?: (error: string) => void
}

function WithManager(props: Props) {
  const manager = useManaged()
  return <MemoryButton {...props} manager={manager}/>
}

function Release({ row, s, manager, pending, className = '', reportError }: {
  row: Resident; s: State; manager?: Managed; pending: boolean; className?: string; reportError?: Props['reportError']
}) {
  const conflict=busyReason(s,row)
  const hint = conflict ? tr(conflict) : tr('Libera la memoria di {name} e conserva il file sul PC.', {name: row.name})
  const disabled = !!conflict || pending || (row.kind === 'basalt' && !!(manager?.reading || manager?.action || manager?.stale))
  async function unload() {
    reportError?.('')
    try { await release(row, s, manager) }
    catch (error) {
      // The global toast sits behind native dialogs. Keep refusals readable.
      if (!reportError) throw error
      reportError(error instanceof Error ? error.message : String(error))
    }
  }
  return <Button className={'small model-memory-button ' + className} data-model-release={row.kind}
    disabled={disabled} hint={hint} aria-description={conflict?hint:undefined} onClick={unload}>
    <MemoryStick size={16} aria-hidden/>{label(row)}
  </Button>
}

export function MemoryButton(props: Props) {
  if (!props.manager && props.kind !== 'gguf') return <WithManager {...props}/>
  return <Available {...props}/>
}

function Available({ manager, modelId, kind, className = '', reportError }: Props) {
  const {s, status, rows, pending} = useResidents(manager)
  const choices = rows.filter(row => (!kind || row.kind === kind) && (!modelId || row.id === modelId))
  const row = choices[0]
  if (!row) return null
  if (choices.length === 1 && (kind || modelId || isChatModel(s, status, row)))
    return <Release row={row} s={s} manager={manager} pending={pending} className={className} reportError={reportError}/>
  return <Button className={'small model-memory-button ' + className} data-model-release="choose"
    disabled={pending} onClick={() => open('modelMemory')} hint={tr('Modelli in memoria')}>
    <MemoryStick size={16} aria-hidden/>{choices.length === 1 ? label(row) : tr('Libera memoria')}
  </Button>
}

export function MemoryDialog() {
  const manager = useManaged()
  const {s, rows, status, pending, ggufKnown} = useResidents(manager)
  const [problem, setProblem] = useState('')
  const waiting = manager.reading || status?.state === 'starting' || status?.state === 'stopping'
  const uncertain = !ggufKnown || manager.stale || (status?.ready && !status.live)
  async function reload() {
    setProblem('')
    try { await Promise.all([measure(), manager.read()]) }
    catch { setProblem('Stato dei modelli incompleto. Aggiorna e riprova.') }
  }
  return <Dialog title={tr('Modelli in memoria')}>
    <section className="model-memory" data-memory-dialog="">
      <p>{tr('Scegli quale modello chiudere. I file e le chat restano sul PC.')}</p>
      {rows.map(row => <div className="model-memory-row" key={row.kind + ':' + row.generation}>
        <Cpu size={20} aria-hidden/>
        <div>
          <strong><bdi>{row.name}</bdi></strong>
          <small>{row.backend}{isChatModel(s, status, row) && ' · ' + tr('Chat collegata')}</small>
          {row.autoStart && <small>{tr('Al prossimo avvio EDEN può ricaricare il modello.')}</small>}
          {busyReason(s,row) && <small>{tr(busyReason(s,row))}</small>}
        </div>
        <Release row={row} s={s} manager={manager} pending={pending} reportError={setProblem}/>
      </div>)}
      {problem && <p role="alert">{tr(problem)}</p>}
      <div className="inline spread wrap">
        <small role="status">{waiting ? tr('Verifica in corso…') : uncertain ?
          tr('Stato dei modelli incompleto. Aggiorna e riprova.') :
          rows.length ? tr('EDEN può chiudere solo i modelli che ha avviato.') : tr('Nessun modello di EDEN in memoria.')}</small>
        <Button className="small" disabled={pending || manager.reading} onClick={reload}>
          <RefreshCw size={15} aria-hidden/>{tr('Aggiorna')}
        </Button>
      </div>
    </section>
  </Dialog>
}
