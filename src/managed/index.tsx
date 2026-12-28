import { useId, useState } from 'react'
import { ArrowRight, Check, Cpu, Play, Plug, RefreshCw, SlidersHorizontal, Square, Unplug } from 'lucide-react'
import { formatBytes, getProject, go, kilo, useStateData } from '../client'
import { localTitle, regional, tr } from '../i18n'
import { Button, Select } from '../ui'
import { MemoryButton } from '../model-memory'
import { followBasalt } from '../noca/SetupReturn'
import { useProfileRoute } from '../model-library/useProfileRoute'
import { contexts, controls, defaults, levels, memory, type Options, type Reasoning, type Status } from './logic'
import type { Managed } from './useManaged'
import { homeStart } from './engineSwitch'
import { useEngineSwitch } from './useEngineSwitch'
import './style.css'

const labels = {
  absent: 'Non disponibile', idle: 'Da avviare', starting: 'Avvio di Basalt…', ready: 'Motore pronto',
  stopping: 'Arresto di Basalt…', error: 'Errore',
}
const reasoning = { none: 'Ragionamento disattivato', medium: 'Ragionamento medio', high: 'Ragionamento alto' }
const mib = (n?: number) => n === undefined ? '—' : n.toLocaleString(regional()) + ' MiB'
const profile = (options: Options) =>
  [kilo(options.context), tr('Richieste parallele · {count}', { count: options.parallel }), tr(reasoning[options.reasoning])].join(' · ')
const manage = () => go('connections', 'managed')
function modelName(status: Status) {
  if (status.ready && !status.selected && status.model) return status.model
  const choice = status.choices.find((model) => model.id === defaults(status).id)
  return choice?.name || status.name || status.model || tr('Scegli un modello')
}
export function managedLabel(status: Status) {
  return ['Basalt', modelName(status), status.context ? kilo(status.context) : '', tr(labels[status.state])]
    .filter(Boolean).join(' · ')
}
export function ManagedPicker({status}: {status: Status}) {
  return <Button className="managed-picker" data-managed="picker" onClick={manage}>
    <Cpu size={18} aria-hidden />
    <span><b>Basalt · {tr('Sul PC')}</b><small>{modelName(status)}</small>
      <small>{tr(labels[status.state])} · {profile(defaults(status))}</small></span>
    <ArrowRight size={17} aria-hidden />
  </Button>
}

type OperationProps = { owner: Managed; status: Status; options: Options; compact?: boolean; switching?: boolean }
function Actions({ owner, status, options, compact, switching }: OperationProps) {
  const {s, gguf, basalt, review} = useEngineSwitch(owner)
  const guidance = useId()
  const access = controls(s, status, options)
  const { action, run, reading, stale } = owner
  const blocked = !!action || reading || stale
  const alternate = useProfileRoute(s, owner, status)
  const offerLibrary = !!alternate && !s.profile.offline
  const showStart = access.idle && !s.connection && !access.mismatch
  const offerStart = compact ? homeStart(s, owner) : showStart && !!status.choices.length && !stale
  const checkNeeded = gguf.kind === 'check' || basalt.kind === 'check'
  const switchNeeded = gguf.kind !== 'clear' || basalt.kind !== 'clear'
  const explainSwitch = offerStart && switchNeeded && !action
  const canStop = access.stop || action === 'start' || stale
  const label = action === 'stop' ? 'Arresto di Basalt…' : action === 'start' ? 'Avvio di Basalt…' :
    action === 'attach' ? 'Collegamento alla chat…' : action === 'detach' ? 'Scollegamento dalla chat…' :
    access.attached ? 'Chat collegata' : labels[status.state]
  return <>
    <div className="managed-actions">
      <span role="status" data-managed="state" className="managed-state">
        {access.attached && !action && <Check size={16} aria-hidden />}{tr(stale ? 'Stato da verificare' : label)}
      </span>
      {offerStart && (
        <Button data-managed="start" primary disabled={blocked || !access.start || switchNeeded}
          aria-describedby={explainSwitch ? guidance : undefined}
          onClick={() => { void run('start', options) }}>
          <Play size={16} aria-hidden />{tr('Avvia e collega Basalt')}
        </Button>
      )}
      {!switching && access.ready && !s.connection && !access.mismatch && !stale &&
        <Button data-managed="attach" primary disabled={blocked || !access.attach}
          onClick={() => { void run('attach', options) }}>
          <Plug size={17} aria-hidden />{tr('Collega alla chat')}
        </Button>}
      {!switching && access.attached && !stale && (
        <>
          <Button data-managed="chat" primary onClick={() => go('chat')}>{tr('Apri chat')} <ArrowRight size={16} aria-hidden /></Button>
          <Button data-managed="team" onClick={()=>go('agents','parallel')}>{tr('Squadra parallela')}</Button>
          {!compact && <Button data-managed="detach" disabled={blocked} onClick={() => { void run('detach', options) }}>
            <Unplug size={17} aria-hidden />{tr('Scollega chat')}
          </Button>}
        </>
      )}
      <MemoryButton manager={owner} kind="basalt"/>
      {(!compact || canStop && (!status.live || stale) || action==='stop')&&<Button data-managed="stop" disabled={!canStop || action === 'stop'}
        hint={tr('Arresto forzato. Interrompe anche i lavori di Basalt.')}
        onClick={() => { void run('stop', options) }}>
        <Square size={15} aria-hidden />{tr('Ferma Basalt')}
      </Button>}
      {access.idle && !stale && !status.choices.length && <>
        {offerLibrary && <Button data-managed="library" primary onClick={()=>followBasalt('hub','installed')}>
          {tr('I miei modelli')} <ArrowRight size={17} aria-hidden/>
        </Button>}
        <Button data-managed="find" primary={!offerLibrary} onClick={()=>followBasalt('hub',s.profile.offline?'installed':'Basalt')}>
          <Cpu size={17} aria-hidden/>{tr(s.profile.offline?'I miei modelli':'Cerca modelli Basalt')}
        </Button>
      </>}
      {compact && <Button data-managed="manage" onClick={manage}
        primary={showStart && !stale && !access.valid && !!status.choices.length}>
        <SlidersHorizontal size={17} aria-hidden />{tr(showStart && !stale && !access.valid && status.choices.length?'Scegli modello Basalt':'Gestisci Basalt')}
      </Button>}
    </div>
    {explainSwitch && <div className="managed-note" data-engine-switch="gguf" style={{flexBasis:'100%'}}>
      {gguf.kind === 'release' ? <>
        <span id={guidance}><bdi>{gguf.model.name}</bdi> · {tr('Libera la memoria occupata da questo GGUF. Poi puoi avviare Basalt.')}</span>
        <MemoryButton manager={owner} kind="gguf" modelId={gguf.model.id}/>
      </> : checkNeeded && !reading && gguf.kind !== 'wait' ? <>
        <span id={guidance}>{tr('Stato dei modelli incompleto. Aggiorna e riprova.')}</span>
        <Button data-engine-refresh="" onClick={review}><RefreshCw size={16} aria-hidden/>{tr('Ricontrolla la memoria')}</Button>
      </> : <span id={guidance} role="status">{tr('Operazione in corso')}</span>}
    </div>}
    {!compact && !switching && !s.restored && (
      <div className="managed-boot">
        <label className="check">
          <input type="checkbox" data-managed="autostart" checked={!!status.autoStart}
            aria-describedby="managed-boot-detail"
            disabled={blocked || status.state==='starting' || status.state==='stopping' ||
              !status.autoStart && (!access.attached || s.paused || s.stopped)}
            onChange={()=>{void run('autostart',options)}}/>
          {tr(s.lightLaunch
            ? 'Carica il modello all’avvio normale di EDEN con questo progetto'
            : 'Carica il modello quando apri EDEN con questo progetto')}
        </label>
        <small id="managed-boot-detail">{tr(!status.autoStart && !access.attached
          ? 'Avvia Basalt e collegalo a questa chat per attivare il caricamento automatico.'
          : s.lightLaunch
            ? 'In questa finestra Basalt si avvia solo su richiesta. L’avvio automatico usa la GPU. Riattiva l’opzione se cambi modello o parametri.'
            : 'Usa la GPU appena apri EDEN. Se cambi modello o parametri di avvio, dovrai riattivare questa opzione.')}</small>
      </div>
    )}
    {owner.error && <p role="alert">{tr(owner.error)}</p>}
    {access.other && <div className="managed-note">
      <span>{tr('La chat usa già {service}. Scollega il servizio attuale prima di collegare Basalt.', {
        service: tr(s.connection!.engine),
      })}</span>
      {!compact && <Button data-managed="existing" onClick={() => go('connections', s.connection?.cloud ? 'api' : 'local')}>
        {tr('Gestisci connessione')} <ArrowRight size={16} aria-hidden />
      </Button>}
    </div>}
    {access.mismatch && !blocked && <p role="alert">{tr('La connessione è cambiata. Aggiorna lo stato di Basalt.')}</p>}
    {(s.stopped || s.paused) && <p>{tr('Riprendi la coda prima di avviare o collegare Basalt.')}</p>}
    {status.state === 'error' && !owner.error &&
      <p role="alert">{tr('Operazione Basalt non completata. Verifica lo stato e le risorse del PC.')}</p>}
  </>
}

export function ManagedHome({ owner }: { owner: Managed }) {
  const { status } = owner
  if (!status) return owner.stale ? <section className="panel managed-home" data-managed="unavailable">
    <div className="managed-summary">
      <p role="status">{tr('Impossibile verificare lo stato di Basalt. Aggiorna prima di riprovare.')}</p>
      <Button disabled={owner.reading} onClick={owner.read}><RefreshCw size={17}/>{tr('Riprova')}</Button>
    </div>
  </section> : null
  const options = defaults(status)
  const estimate = memory(status, options)
  return <section className="panel managed-home" data-managed="home" aria-label={tr('Basalt sul PC')}>
    <div className="managed-summary">
      <div>
        <h2>Basalt{(options.id || status.ready) && <> · <bdi>{modelName(status)}</bdi></>}</h2>
        {(options.id || status.ready) ? <details className="managed-summary-details">
          <summary>{tr('Dettagli del modello')}</summary>
          <small>{profile(options)}</small>
          {estimate.requiredMiB !== undefined && !estimate.changed && (
            <small>{tr('VRAM stimata · {amount}', { amount: mib(estimate.requiredMiB) })}
              {estimate.reserveMiB !== undefined && <> · {tr('Riserva inclusa · {amount}', { amount: mib(estimate.reserveMiB) })}</>}
            </small>
          )}
        </details> : <small>{tr(status.choices.length?'Scegli il modello e avvia Basalt da EDEN.':'Nessun modello Basalt verificato in questo profilo.')}</small>}
      </div>
      <Actions owner={owner} status={status} options={options} compact />
    </div>
    {estimate.low && <p className="managed-note">{tr('La VRAM libera è inferiore alla stima. Chiudi altre app o riduci il contesto.')}</p>}
  </section>
}

function Monitor({ status, options }: { status: Status; options: Options }) {
  const { requiredMiB, reserveMiB, changed, low } = memory(status, options)
  const chosen = status.choices.find((item) => item.id === options.id)
  return <aside className="panel managed-monitor">
    <h2>{tr('Memoria video')}</h2>
    <dl data-managed="memory">
      <div><dt>{tr('VRAM libera')}</dt><dd>{mib(status.freeMiB)}</dd></div>
      <div><dt>{tr(changed ? 'Stima precedente' : 'VRAM stimata')}</dt><dd>{mib(requiredMiB)}</dd></div>
      <div><dt>{tr('Riserva inclusa')}</dt><dd>{mib(reserveMiB)}</dd></div>
    </dl>
    <p role="status" data-managed="estimate">
      {requiredMiB === undefined ? tr('Stima non disponibile. EDEN verifica la memoria all’avvio.') :
        changed ? tr('La stima si riferisce ai parametri precedenti. EDEN controlla i nuovi valori all’avvio.') :
        low ? tr('La VRAM libera è inferiore alla stima. Chiudi altre app o riduci il contesto.') :
        tr('La stima include la riserva. La memoria disponibile può cambiare fino all’avvio.')}
    </p>
    <dl>
      {chosen && <div><dt>{tr('File del modello')}</dt><dd>{formatBytes(chosen.bytes)}</dd></div>}
      {status.ready && status.port && <div><dt>{tr('Destinazione')}</dt><dd>127.0.0.1 · {status.port}</dd></div>}
      {status.kv && <div><dt>{tr('Cache KV')}</dt><dd><bdi>{status.kv}</bdi></dd></div>}
      {status.spec !== undefined && <div><dt>{tr('Decodifica speculativa')}</dt><dd>{status.spec}</dd></div>}
    </dl>
    <small>{tr('Il peso dei file su disco non misura la VRAM usata.')}</small>
  </aside>
}

type Selection = {owner: Managed; status: Status; initialId?: string}
function Launch({ owner, status, initialId, choose }: Selection & {choose?: (id: string) => void}) {
  const s = useStateData()
  const [options, set] = useState(() => {
    const prefs = defaults(status)
    if (!initialId || status.ready || !['idle', 'error'].includes(status.state)) return prefs
    // Never substitute another model if the selected file disappeared.
    return {...prefs, id: status.choices.find(choice => choice.id === initialId)?.id ?? ''}
  })
  const access = controls(s, status, options)
  const edit = access.idle && !owner.action && !owner.stale && !access.mismatch
  const numberValid = Number.isInteger(options.parallel) && options.parallel >= 1 && options.parallel <= 64
  const selected = status.choices.find((choice) => choice.id === options.id)
  const requested = status.choices.find(choice => choice.id === initialId)
  const switching = !!initialId && access.ready && initialId !== status.selected
  return <div data-managed="panel" className="managed-layout">
    <section className="panel managed-main">
      <header>
        <div>
          <h2>{tr('Basalt sul PC')}</h2>
          <p>{tr('Chat del progetto · {name}', { name: localTitle(getProject(s).name) })}</p>
        </div>
        <Button data-managed="refresh" label={tr('Aggiorna stato di Basalt')} className="icon"
          disabled={owner.reading || !!owner.action} onClick={owner.read}>
          <RefreshCw size={17} />
        </Button>
      </header>
      {!switching && <p>{tr('EDEN gestisce un solo modello Basalt su questo PC. Per ogni messaggio puoi controllare il testo prima di confermare.')}</p>}
      {initialId && !requested &&
        <p role="status">{tr('Questo modello non è più disponibile. Controlla i file locali in Model Hub.')}</p>}
      {access.idle && !owner.action ? <>
        {status.choices.length ? <div className="managed-fields">
          <div className="managed-model">
            <label>{tr('Modello')}</label>
            <Select label={tr('Modello Basalt')} disabled={!edit} value={selected?.id || ''}
              items={[...(!selected ? [['', tr('Scegli un modello')] as [string,string]] : []),
                ...status.choices.map((choice) => [choice.id, choice.name + ' · ' + formatBytes(choice.bytes)] as [string,string])]}
              onChange={(id) => {set({ ...options, id }); choose?.(id)}} />
          </div>
          <div>
            <label>{tr('Contesto')}</label>
            <Select label={tr('Contesto Basalt')} disabled={!edit} value={String(options.context)}
              items={contexts.map((n) => [String(n), tr('{count} token', { count: kilo(n) })] as [string, string])}
              onChange={(value) => set({ ...options, context: Number(value) })} />
          </div>
          <label>
            {tr('Richieste parallele')}
            <input data-managed="parallel" type="number" step={1} min={1} max={64} disabled={!edit} inputMode="numeric"
              value={options.parallel || ''} aria-invalid={!numberValid}
              onChange={(e) => set({ ...options, parallel: Number(e.currentTarget.value) })} />
          </label>
          <div className="managed-thinking">
            <label>{tr('Ragionamento')}</label>
            <Select label={tr('Ragionamento')} disabled={!edit} value={options.reasoning}
              items={levels.map((item) => [item, tr(reasoning[item])] as [string, string])}
              onChange={(value) => set({ ...options, reasoning: value as Reasoning })} />
          </div>
          {!numberValid && <p role="alert">{tr('Scegli un numero intero da 1 a 64.')}</p>}
          <small>{tr('Più richieste simultanee o un contesto più ampio possono richiedere più VRAM. Il limite effettivo dipende dal motore.')}</small>
        </div> : <p className="managed-note">{tr('Nessun modello Basalt verificato in questo profilo.')}</p>}
      </> : (
        <div className="managed-summary">
          {switching && <small>{tr('Modello caricato')}</small>}
          <h3><bdi>{access.ready ? modelName(status) : selected?.name || modelName(status)}</bdi></h3>
          <small>{profile(options)}</small>
          {!switching && <small>{tr('Per cambiare modello o parametri, ferma Basalt e avvialo di nuovo.')}</small>}
        </div>
      )}
      {switching && <div className="managed-note" data-managed="switch" role="status">
        <span>
          {requested && <strong>{tr('Hai scelto {name}.', {name: requested.name})}</strong>}
          <small>{tr('Per cambiare modello, ferma Basalt e controlla la nuova selezione prima di avviarlo.')}</small>
        </span>
        <Button data-managed="keep" disabled={!!owner.action} onClick={manage}>{tr('Mantieni il modello attuale')}</Button>
      </div>}
      <Actions owner={owner} status={status} options={options} switching={switching} />
      <small>{tr('Scollegando la chat, il modello resta caricato. Fermando Basalt interrompi le sue richieste.')}</small>
    </section>
    <Monitor status={status} options={options} />
  </div>
}

// Keep a deep link through a manual stop. A later choice in the same form
// replaces that request and must survive the transition to the ready state.
function SelectionPanel({owner, status, initialId}: Selection) {
  const [requested, choose] = useState(initialId)
  const key = JSON.stringify([status.selected, status.context, status.parallel, status.reasoning,
    status.state === 'idle' || status.state === 'error'])
  return <Launch key={key} owner={owner} status={status} initialId={requested} choose={initialId ? choose : undefined}/>
}

export function ManagedPanel({ owner, initialId }: { owner: Managed; initialId?: string }) {
  const { status } = owner
  if (!status) return <div className="panel managed-note">
    {owner.reading ? <p role="status">{tr('Verifica in corso…')}</p> : <>
      <p role="status">{tr(owner.error || 'Basalt non è disponibile in questo profilo.')}</p>
      {owner.scope && <Button onClick={owner.read}>{tr('Riprova')}</Button>}
    </>}
  </div>
  return <SelectionPanel key={JSON.stringify([owner.scope, initialId])} owner={owner} status={status} initialId={initialId} />
}
