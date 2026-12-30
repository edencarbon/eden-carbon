import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Check, Cpu, Plug, RefreshCw, ShieldCheck, SlidersHorizontal, Square, Unplug } from 'lucide-react'
import { formatBytes, getModel, getProject, go, kilo, useStateData } from '../client'
import { localTitle, regional, tr } from '../i18n'
import { Button, Select } from '../ui'
import { MemoryButton } from '../model-memory'
import { CurrentService } from '../connection-guide'
import { followBasalt } from '../noca/SetupReturn'
import { useProfileRoute } from '../model-library/useProfileRoute'
import { contextsFor, controls, defaults, levels, memory, type Options, type Reasoning, type Status } from './logic'
import { reviewRuntime, statusFailure } from './failure'
import type { Managed } from './useManaged'
import { homeStart } from './engineSwitch'
import { useEngineSwitch } from './useEngineSwitch'
import { useWindowSuggestion } from './windowRequest'
import { LaunchSplit } from './LaunchSplit'
import { StartupProgress } from './StartupProgress'
import './style.css'

const labels = {
  absent: 'Non disponibile', idle: 'Da avviare', starting: 'Avvio di Basalt…', ready: 'Motore pronto',
  stopping: 'Arresto di Basalt…', error: 'Ultimo errore di Basalt',
}
const reasoning = { none: 'Ragionamento basso', medium: 'Ragionamento medio', high: 'Ragionamento alto' }
const mib = (n?: number) => n === undefined ? '—' : n.toLocaleString(regional()) + ' MiB'
const effort = (value: Reasoning) => tr(reasoning[value])
function profile(status: Status, options: Options) {
  const hybrid = status.choices.find(item => item.id === options.id)?.hybrid
  return [hybrid && 'GPU + RAM', kilo(options.context), tr('Richieste parallele · {count}', { count: options.parallel }),
    tr('{level} all’avvio', {level: effort(options.reasoning)})].filter(Boolean).join(' · ')
}
function memoryWarning(hybrid: boolean | undefined, low: boolean, hostLow: boolean) {
  if (!hybrid) return low ? tr('La VRAM libera è inferiore alla stima. Chiudi altre app o riduci il contesto.') : ''
  if (!low && !hostLow) return ''
  const resource = low && hostLow ? 'VRAM + RAM' : low ? 'VRAM' : 'RAM'
  return tr('{resource} sotto la soglia di avvio. Chiudi altre app e aggiorna lo stato di Basalt.', {resource})
}
const manage = () => go('connections', 'managed')
function selection(status: Status, requested?: string) {
  // A running model can disappear from the catalog. A sole remaining file
  // is a convenient idle default, never evidence of what occupies VRAM.
  const id = status.ready ? status.live?.id ?? status.selected ?? '' : requested
  return defaults(status, id)
}
function modelName(status: Status) {
  const {id} = selection(status)
  const choice = status.choices.find((model) => model.id === id)
  return choice?.name || status.name || status.model || tr('Scegli un modello')
}
function stateLabel(status: Status, id?: string, attached = false) {
  if (status.state === 'error' && status.ready) return 'Stato da verificare'
  if (status.state === 'ready') {
    if (!status.ready) return 'Stato da verificare'
    return attached ? 'Chat collegata' : 'Caricato in memoria'
  }
  if (status.state === 'idle') {
    if (status.ready) return 'Stato da verificare'
    return id && status.choices.some(item => item.id === id) ? 'Selezionato · da caricare' : 'Basalt installato'
  }
  return labels[status.state]
}
export function managedLabel(status: Status) {
  const failure = statusFailure(status)
  const label = tr(stateLabel(status, selection(status).id, status.attached))
  return ['Basalt', modelName(status), label, ...(failure ? [tr(failure)] : [])].join(' · ')
}
export function ManagedPicker({status}: {status: Status}) {
  const s = useStateData()
  const options = selection(status)
  const {attached, mismatch} = controls(s, status, options)
  const failure = statusFailure(status)
  // A saved startup choice belongs to Basalt. It is not a second selection
  // when this chat already targets a GGUF or another service.
  const alternative = status.state === 'idle' && !status.ready && options.id &&
    (s.settings.model || s.connection?.active)
  const label = alternative ? labels.idle : stateLabel(status, options.id, attached)
  return <Button className="managed-picker" data-managed="picker" onClick={manage}>
    <Cpu size={18} aria-hidden />
    <span><b>Basalt · {tr('Gestito da EDEN')}</b><small>{modelName(status)}</small>
      <small>{tr(mismatch ? 'Stato da verificare' : failure ?? label)}</small></span>
    <ArrowRight size={17} aria-hidden />
  </Button>
}

type OperationProps = { owner: Managed; status: Status; options: Options; onChange?: (options: Options) => void; compact?: boolean; switching?: boolean }
function Actions({ owner, status, options, onChange, compact, switching }: OperationProps) {
  const {s, sys, gguf, basalt, review: reviewMemory} = useEngineSwitch(owner)
  const guidance = useId(), bootDescription = useId(), failureId = useId()
  const access = controls(s, status, options)
  const { action, run, reading, stale } = owner
  const blocked = !!action || reading || stale
  const failure = !action && (owner.error ?? statusFailure(status))
  const review = !!failure && !stale && !access.mismatch && reviewRuntime(status, owner.reason)
  const alert = failure && <p role="alert" data-managed="failure" id={failureId}>{tr(failure)}</p>
  const alternate = useProfileRoute(s, owner, status)
  const offerLibrary = !!alternate && !s.profile.offline
  const showStart = access.idle && !s.connection && !access.mismatch
  const offerStart = compact ? homeStart(s, owner) : showStart && !!status.choices.length && !stale
  const checkNeeded = gguf.kind === 'check' || basalt.kind === 'check'
  const switchNeeded = gguf.kind !== 'clear' || basalt.kind !== 'clear'
  const explainSwitch = offerStart && switchNeeded && !action
  const canStop = access.stop || action === 'start' || stale
  const starting = action === 'start' || !action && status.state === 'starting'
  const actions = useRef<HTMLDivElement>(null)
  // A launch button can be the last visible row on a short screen. Make
  // room once on click, never move the user's scroll on telemetry updates.
  useLayoutEffect(() => {
    if (action === 'start') actions.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  }, [action])
  const label = action === 'stop' ? 'Arresto di Basalt…' : action === 'start' ? 'Avvio di Basalt…' :
    action === 'attach' ? 'Collegamento alla chat…' : action === 'detach' ? 'Scollegamento dalla chat…' :
    access.mismatch ? 'Stato da verificare' : stateLabel(status, options.id, access.attached)
  // Releasing memory is the normal path. Force-stop is separate and stays
  // immediately available during startup, recovery and model changes.
  const immediateStop = !!switching || !status.live || stale || action === 'stop' || access.mismatch
  const showImpact = switching && !!status.live
  const stopHint = tr('Arresto forzato. Interrompe anche i lavori di Basalt.')
  const stop = canStop && <Button data-managed="stop" disabled={!canStop || action === 'stop'}
      className={showImpact ? 'plain small managed-stop-tasks' : undefined}
      hint={stopHint} aria-description={showImpact ? stopHint : undefined}
      onClick={() => { void run('stop', options) }}>
      <Square size={15} aria-hidden />{tr(showImpact ? 'Ferma anche i lavori' : 'Ferma Basalt')}
    </Button>
  const boot = !s.restored && (!!status.autoStart || access.attached)
  // A failed manual start does not replace the last approved launch plan.
  const bootDiffers = status.autoStart && (status.autoStartDifferent || options.id !== status.selected ||
    options.context !== status.context || options.parallel !== status.parallel || options.reasoning !== status.reasoning)
  return <>
    <div ref={actions} className="managed-actions" data-starting={starting || undefined}>
      {review && alert}
      {!review && <span role="status" data-managed="state" className="managed-state">
        {access.attached && !stale && !action && <Check size={16} aria-hidden />}{tr(stale ? 'Stato da verificare' : label)}
      </span>}
      {review && <Button data-managed="components" primary aria-describedby={failureId}
        onClick={() => followBasalt('components', 'basalt')}>
        <ShieldCheck size={17} aria-hidden />{tr('Apri Componenti')}
      </Button>}
      {offerStart && !starting && action !== 'stop' && !(compact && review) && (
        <LaunchSplit status={status} options={options} primary={!review} compact={compact}
          disabled={!!blocked || !access.start || switchNeeded}
          describedBy={[explainSwitch && guidance, failure && failureId].filter(Boolean).join(' ') || undefined}
          onChange={onChange} onStart={next => { void run('start', next) }} />
      )}
      {!switching && access.ready && !s.connection && !access.mismatch && !stale &&
        <Button data-managed="attach" primary disabled={blocked || !access.attach}
          onClick={() => { void run('attach', options) }}>
          <Plug size={17} aria-hidden />{tr('Collega alla chat')}
        </Button>}
      {!switching && access.attached && !stale && (
        <>
          <Button data-managed="chat" primary disabled={!!action} onClick={() => go('chat')}>{tr('Apri chat')} <ArrowRight size={16} aria-hidden /></Button>
          <Button data-managed="noca" disabled={!!action} label={compact ? tr('Apri NOCA') : undefined}
            onClick={()=>followBasalt('noca')}>
            {compact ? 'NOCA' : tr('Apri NOCA')} <ArrowRight size={16} aria-hidden />
          </Button>
          {!compact && <Button data-managed="detach" disabled={blocked} onClick={() => { void run('detach', options) }}>
            <Unplug size={17} aria-hidden />{tr('Scollega chat')}
          </Button>}
        </>
      )}
      <MemoryButton manager={owner} kind="basalt"/>
      {immediateStop && stop}
      {compact && failure && <Button data-managed="refresh" label={tr('Aggiorna stato di Basalt')} className="icon"
          disabled={reading} onClick={owner.read}><RefreshCw size={17} aria-hidden /></Button>}
      {access.idle && !stale && !status.choices.length && <>
        {offerLibrary && <Button data-managed="library" primary={!review} onClick={()=>followBasalt('hub','installed')}>
          {tr('I miei modelli')} <ArrowRight size={17} aria-hidden/>
        </Button>}
        <Button data-managed="find" primary={!review && !offerLibrary} onClick={()=>followBasalt('hub',s.profile.offline?'installed':'Basalt')}>
          <Cpu size={17} aria-hidden/>{tr(s.profile.offline?'I miei modelli':'Cerca modelli Basalt')}
        </Button>
      </>}
      {compact && <Button data-managed="manage" onClick={manage}
        label={tr(showStart && !stale && !access.valid && status.choices.length?'Scegli modello Basalt':'Gestisci Basalt')}
        primary={!review && showStart && !stale && !access.valid && !!status.choices.length}>
        <SlidersHorizontal size={17} aria-hidden /><span>{tr(showStart && !stale && !access.valid && status.choices.length?'Scegli modello Basalt':'Gestisci Basalt')}</span>
      </Button>}
    </div>
    {starting && !s.stopped && !s.paused && <StartupProgress sample={sys} owner={owner} />}
    {!compact && !switching && access.attached && !stale &&
      <small>{status.live
        ? tr('{detach} lascia il modello in memoria. {release} lo chiude e conserva i file sul PC.', {
            detach: tr('Scollega chat'), release: tr('Libera VRAM'),
          })
        : tr('Scollegando la chat, il modello resta caricato. Fermando Basalt interrompi le sue richieste.')}</small>}
    {explainSwitch && <div className="managed-note" data-engine-switch="gguf" style={{flexBasis:'100%'}}>
      {gguf.kind === 'release' ? <>
        <span id={guidance}><bdi>{gguf.model.name}</bdi> · {tr('Libera la memoria occupata da questo GGUF. Poi puoi avviare Basalt.')}</span>
        <MemoryButton manager={owner} kind="gguf" modelId={gguf.model.id}/>
      </> : checkNeeded && !reading && gguf.kind !== 'wait' ? <>
        <span id={guidance}>{tr('Stato dei modelli incompleto. Aggiorna e riprova.')}</span>
        <Button data-engine-refresh="" onClick={reviewMemory}><RefreshCw size={16} aria-hidden/>{tr('Ricontrolla la memoria')}</Button>
      </> : <span id={guidance} role="status">{tr('Operazione in corso')}</span>}
    </div>}
    {!compact && !switching && (boot || access.attached || !immediateStop && canStop) && (
      <details className="managed-controls">
        <summary>{tr(boot ? 'Avvio automatico e altre azioni' : 'Gestisci Basalt')}
          {status.autoStart && <span>{tr(bootDiffers ? 'Avvio automatico con la configurazione precedente' : 'Avvio automatico attivo')}</span>}
        </summary>
        {boot && <div className="managed-boot">
          <label className="check">
            <input type="checkbox" data-managed="autostart" checked={!!status.autoStart}
              aria-describedby={bootDescription}
              disabled={blocked || status.state==='starting' || status.state==='stopping' ||
                !status.autoStart && (!access.attached || s.paused || s.stopped)}
              onChange={()=>{void run('autostart',options)}}/>
            {tr(bootDiffers ? 'Usa la configurazione precedente all’avvio di EDEN' : s.lightLaunch
              ? 'Carica il modello all’avvio normale di EDEN con questo progetto'
              : 'Carica il modello quando apri EDEN con questo progetto')}
          </label>
          <small id={bootDescription}>{tr(bootDiffers
            ? 'Per cambiare la configurazione di avvio, carica il modello con le opzioni desiderate e riattiva l’avvio automatico.'
            : s.lightLaunch
            ? 'In questa finestra Basalt si avvia solo su richiesta. L’avvio automatico usa la GPU. Riattiva l’opzione se cambi modello o parametri.'
            : 'Usa la GPU appena apri EDEN. Se cambi modello o parametri di avvio, dovrai riattivare questa opzione.')}</small>
        </div>}
        <div className="managed-secondary">
          {access.attached && !stale && <Button data-managed="team" onClick={()=>go('agents','parallel')}>{tr('Squadra parallela')}</Button>}
          {!immediateStop && stop}
        </div>
      </details>
    )}
    {!review && alert}
    {access.other && !compact && <CurrentService destination="managed"
      canContinue={!switching && !access.mismatch && !blocked && s.managedInstalled === true &&
        (access.ready || access.idle && access.valid)}/>}
    {access.mismatch && !blocked && <p role="alert">{tr('La connessione è cambiata. Aggiorna lo stato di Basalt.')}</p>}
    {(s.stopped || s.paused) && <p>{tr('Riprendi la coda prima di avviare o collegare Basalt.')}</p>}
  </>
}

export function ManagedHome({ owner, condensed = false }: { owner: Managed; condensed?: boolean }) {
  const { status } = owner
  const s = useStateData()
  // A working API or manual server already has its own picker. Do not
  // suggest disconnecting it on Home just because Basalt is installed.
  if (!s.connection?.managed && !s.managedBusy && status?.state === 'idle' && !status.ready &&
      (!status.choices.length || s.connection) && !owner.action && !owner.error && !owner.stale &&
      !status.attached && !status.autoStart) return null
  if (!status) return owner.stale ? <section className="panel managed-home" data-managed="unavailable">
    <div className="managed-summary">
      <p role="status">{tr('Impossibile verificare lo stato di Basalt. Aggiorna prima di riprovare.')}</p>
      <Button disabled={owner.reading} onClick={owner.read}><RefreshCw size={17}/>{tr('Riprova')}</Button>
    </div>
  </section> : null
  const options = selection(status)
  const estimate = memory(status, options)
  const choice = status.choices.find(item => item.id === options.id)
  const warning = memoryWarning(choice?.hybrid, estimate.low, estimate.hostLow)
  const planned = !condensed && !owner.action && !s.managedBusy && getModel(s) && homeStart(s, owner)
  return <section className="managed-home" data-managed="home" data-condensed={condensed||undefined} aria-label={tr('Basalt sul PC')}>
    <div className="managed-summary">
      <div>
        {planned && <small className="managed-plan">{tr('Modello da avviare')}</small>}
        {(options.id || status.ready) ? <details className="managed-summary-details">
          <summary title={tr('Dettagli del modello')}><h2>Basalt{!condensed&&<> · <bdi>{modelName(status)}</bdi></>}</h2></summary>
          {condensed&&<small><bdi>{modelName(status)}</bdi></small>}
          <small>{profile(status, options)}</small>
          {estimate.requiredMiB !== undefined && !estimate.changed && (
            choice?.hybrid ? <small>{tr('Soglie di avvio con riserva · VRAM {vram} · RAM {ram}', {
              vram: mib(estimate.requiredMiB), ram: mib(choice.hostRequiredMiB),
            })}</small> : <small>{tr('VRAM stimata · {amount}', { amount: mib(estimate.requiredMiB) })}
              {estimate.reserveMiB !== undefined && <> · {tr('Riserva inclusa · {amount}', { amount: mib(estimate.reserveMiB) })}</>}
            </small>
          )}
        </details> : <>
          <h2>Basalt</h2>
          {!status.choices.length && <small>{tr('Nessun modello Basalt verificato in questo profilo.')}</small>}
        </>}
      </div>
      <Actions owner={owner} status={status} options={options} compact />
    </div>
    {!owner.stale && warning && <p className="managed-note" role="status">{warning}</p>}
  </section>
}

function Monitor({ status, options, estimate }: {
  status: Status; options: Options; estimate: ReturnType<typeof memory>
}) {
  const { requiredMiB, reserveMiB, changed, low, hostLow } = estimate
  const chosen = status.choices.find((item) => item.id === options.id)
  const spec = chosen?.hybrid ? chosen.spec : status.choices.some(item => item.hybrid && item.id === status.selected)
    ? undefined : status.spec
  return <details className="managed-diagnostics">
    <summary>{tr('Memoria e dettagli del modello')}</summary>
    <div className="managed-monitor">
      <small>{chosen?.hybrid ? 'GPU + RAM' : tr('Memoria video')}</small>
      <dl data-managed="memory">
        <div><dt>{tr('VRAM libera')}</dt><dd>{mib(status.freeMiB)}</dd></div>
        <div><dt>{tr(changed ? 'Stima precedente' : chosen?.hybrid ? 'VRAM per l’avvio' : 'VRAM stimata')}</dt><dd>{mib(requiredMiB)}</dd></div>
        <div><dt>{tr(chosen?.hybrid ? 'Riserva VRAM inclusa' : 'Riserva inclusa')}</dt><dd>{mib(reserveMiB)}</dd></div>
        {chosen?.hybrid && <>
          <div><dt>{tr('RAM utilizzabile')}</dt><dd>{mib(status.hostFreeMiB)}</dd></div>
          <div><dt>{tr('RAM per l’avvio')}</dt><dd>{mib(chosen.hostRequiredMiB)}</dd></div>
        </>}
      </dl>
      {!low && !hostLow && <p role="status" data-managed="estimate">
        {requiredMiB === undefined ? tr('Stima non disponibile. EDEN verifica la memoria all’avvio.') :
          changed ? tr('La stima si riferisce ai parametri precedenti. EDEN controlla i nuovi valori all’avvio.') :
          chosen?.hybrid ? tr('Le soglie includono le riserve. EDEN ricontrolla entrambe le memorie all’avvio.') :
          tr('La stima include la riserva. La memoria disponibile può cambiare fino all’avvio.')}
      </p>}
      <dl>
        {chosen && <div><dt>{tr('File del modello')}</dt><dd>{formatBytes(chosen.bytes)}</dd></div>}
        {status.ready && status.port && <div><dt>{tr('Destinazione')}</dt><dd>127.0.0.1 · {status.port}</dd></div>}
        {status.kv && <div><dt>{tr('Cache KV')}</dt><dd><bdi>{status.kv}</bdi></dd></div>}
        {spec !== undefined && <div><dt>{tr('Decodifica speculativa')}</dt><dd>{spec}</dd></div>}
      </dl>
      <small>{tr(chosen?.hybrid ? 'Basalt distribuisce il modello tra GPU e RAM. Un SSD può velocizzare la lettura del file.' :
        'Il peso dei file su disco non misura la VRAM usata.')}</small>
    </div>
  </details>
}

type Selection = {owner: Managed; status: Status; initialId?: string; startWindow?: number}
function Launch({ owner, status, initialId, startWindow, choose }: Selection & {choose?: (id: string) => void}) {
  const s = useStateData()
  const [options, set] = useState(() => {
    // Never substitute another model if the selected file disappeared.
    const idle = ['idle', 'error'].includes(status.state)
    const plan = selection(status, idle ? initialId : undefined)
    return idle && startWindow && plan.id === initialId ? { ...plan, context:startWindow } : plan
  })
  const drafts = useRef(new Map<string, Options>())
  const access = controls(s, status, options)
  const edit = access.idle && !owner.action && !owner.stale && !access.mismatch
  const selected = status.choices.find((choice) => choice.id === options.id)
  const requested = status.choices.find(choice => choice.id === initialId)
  const switching = !!initialId && access.ready && initialId !== (status.live?.id ?? status.selected)
  const newWindow = access.ready && requested && !switching && startWindow && status.context && startWindow !== status.context
  const hybrid = selected?.hybrid ? selected : undefined
  const estimate = memory(status, options)
  const warning = memoryWarning(selected?.hybrid, estimate.low, estimate.hostLow)
  const maxParallel = hybrid?.parallelLimit ?? 64
  const numberValid = Number.isInteger(options.parallel) && options.parallel >= 1 && options.parallel <= maxParallel
  function changeModel(id: string) {
    if (options.id) drafts.current.set(options.id, options)
    set(drafts.current.get(id) ?? defaults(status, id))
    choose?.(id)
  }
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
      {initialId && !requested &&
        <p role="status">{tr('Questo modello non è più disponibile. Controlla i file locali in Model Hub.')}</p>}
      {access.idle && !owner.action ? <>
        {status.choices.length ? <>
          <div className="managed-model">
            <label>{tr('Modello')}</label>
            <Select label={tr('Modello Basalt')} disabled={!edit} value={selected?.id || ''}
              items={[...(!selected ? [['', tr('Scegli un modello')] as [string,string]] : []),
                ...status.choices.map((choice) => [choice.id, choice.name + ' · ' + formatBytes(choice.bytes)] as [string,string])]}
              onChange={changeModel} />
          </div>
          {selected && <details className="managed-tuning" open={!!startWindow || undefined}>
            <summary>{tr('Ragionamento e impostazioni di avvio')}
              <span>{[hybrid && 'GPU + RAM', kilo(options.context), effort(options.reasoning)].filter(Boolean).join(' · ')}</span>
            </summary>
            <div className="managed-fields">
              <div>
                <label>{tr('Contesto')}</label>
                <Select label={tr('Contesto Basalt')} disabled={!edit} value={String(options.context)}
                  items={contextsFor(selected).map((n) => [String(n), tr('{count} token', { count: kilo(n) })] as [string, string])}
                  onChange={(value) => set({ ...options, context: Number(value) })} />
              </div>
              <label>
                {tr('Richieste parallele')}
                <input data-managed="parallel" type="number" step={1} min={1} max={maxParallel} disabled={!edit || !!hybrid} inputMode="numeric"
                  value={options.parallel || ''} aria-invalid={!numberValid}
                  onChange={(e) => set({ ...options, parallel: Number(e.currentTarget.value) })} />
              </label>
              <div className="managed-thinking">
                <label>{tr('Ragionamento all’avvio')}</label>
                <Select label={tr('Ragionamento all’avvio')} disabled={!edit} value={options.reasoning}
                  items={levels.filter(item => !hybrid || item !== 'medium').map((item) => [item, effort(item)] as [string, string])}
                  onChange={(value) => set({ ...options, reasoning: value as Reasoning })} />
              </div>
              {hybrid ? <small data-managed="hybrid" role="status">
                {tr('GPU + RAM · Una richiesta alla volta. Il modello supporta fino a {model} token. Puoi collegare NOCA dopo l’avvio.', {model:hybrid.modelContext.toLocaleString(regional())})}
              </small> : <small>{tr('Più richieste simultanee o un contesto più ampio possono richiedere più VRAM. Il limite effettivo dipende dal motore.')}</small>}
            </div>
          </details>}
          {selected && !hybrid && !numberValid && <p role="alert">{tr('Scegli un numero intero da 1 a 64.')}</p>}
        </> : <p className="managed-note">{tr('Nessun modello Basalt verificato in questo profilo.')}</p>}
      </> : (
        <div className="managed-summary">
          {access.ready && !owner.stale && <small>{tr('Modello caricato')}</small>}
          <h3><bdi>{access.ready ? modelName(status) : selected?.name || modelName(status)}</bdi></h3>
          {access.ready && !owner.stale && <small>{profile(status, options)}</small>}
        </div>
      )}
      {newWindow && status.live && !owner.stale && <div className="managed-note" data-managed="window" role="status">
        <span>
          <strong>{tr('Finestra attuale {from} · Prossimo avvio {to} token', {
            from:(status.context ?? 0).toLocaleString(regional()),to:startWindow.toLocaleString(regional()),
          })}</strong>
          <small>{tr('Quando hai finito, premi {release}. Controlla la nuova finestra e avvia Basalt.', {release:tr('Libera VRAM')})}</small>
        </span>
        <Button data-managed="keep" disabled={!!owner.action} onClick={manage}>{tr('Mantieni il modello attuale')}</Button>
      </div>}
      {switching && <div className="managed-note" data-managed="switch" role="status">
        <span>
          {requested && <strong>{tr('Hai scelto {name}.', {name: requested.name})}</strong>}
          <small>{status.live && !owner.stale
            ? tr('Per cambiare modello, premi {release} e controlla la nuova selezione prima di avviarlo.', {release: tr('Libera VRAM')})
            : tr('Per cambiare modello, ferma Basalt e controlla la nuova selezione prima di avviarlo.')}</small>
        </span>
        <Button data-managed="keep" disabled={!!owner.action} onClick={manage}>{tr('Mantieni il modello attuale')}</Button>
      </div>}
      {!owner.stale && warning && <p className="managed-note" data-managed="estimate" role="status">{warning}</p>}
      <Actions owner={owner} status={status} options={options} switching={switching} onChange={set} />
      {!switching && access.idle && selected && <small>{tr('I messaggi vanno direttamente al modello locale. EDEN lo tiene in memoria tra una risposta e l’altra.')}</small>}
      {(access.ready || selected) && !owner.stale && <Monitor status={status} options={options} estimate={estimate} />}
    </section>
  </div>
}

// Keep a deep link through a manual stop. A later choice in the same form
// replaces that request and must survive the transition to the ready state.
function SelectionPanel({owner, status, initialId, startWindow}: Selection) {
  const [requested, choose] = useState(initialId)
  // Keep the requested window through an explicit unload. Consume the
  // suggestion once a launch begins or a different model is chosen.
  const [windowSize, setWindow] = useState(startWindow)
  useLayoutEffect(() => {
    if (owner.action === 'start' || status.state === 'starting' || requested !== initialId) setWindow(undefined)
  }, [owner.action, status.state, requested, initialId])
  const key = JSON.stringify([status.live?.id, status.selected, status.context, status.parallel, status.reasoning,
    status.state === 'idle' || status.state === 'error'])
  return <Launch key={key} owner={owner} status={status} initialId={requested} startWindow={windowSize} choose={initialId ? choose : undefined}/>
}

export function ManagedPanel({ owner, initialId }: { owner: Managed; initialId?: string }) {
  const { status } = owner
  const suggestion = useWindowSuggestion(owner.scope, initialId)
  if (!status) return <div className="panel managed-note">
    {owner.reading ? <p role="status">{tr('Verifica in corso…')}</p> : <>
      <p role="status">{tr(owner.error || 'Basalt non è disponibile in questo profilo.')}</p>
      {owner.scope ? <Button onClick={owner.read}>{tr('Riprova')}</Button> :
        <Button primary data-connection-install="basalt" onClick={()=>followBasalt('components','basalt')}>
          {tr('Installa Basalt')} <ArrowRight size={16} aria-hidden />
        </Button>}
    </>}
  </div>
  const target = status.choices.find(item => item.id === initialId)
  const requested = suggestion && target && contextsFor(target).includes(suggestion.context) &&
    (!status.live || status.live.generation === suggestion.generation)
    ? suggestion.context : undefined
  return <SelectionPanel key={JSON.stringify([owner.scope, initialId, suggestion?.context, suggestion?.generation])}
    owner={owner} status={status} initialId={initialId} startWindow={requested} />
}
