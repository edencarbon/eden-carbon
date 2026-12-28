import {useId, useLayoutEffect, useRef, useState} from 'react'
import {AppWindow, ArrowLeftToLine, ArrowRightToLine, Check, ChevronDown, Columns2, History, Maximize, PanelsTopLeft, RotateCcw, ShieldCheck} from 'lucide-react'
import {api} from '../../client'
import {regional, tr} from '../../i18n'
import {Button} from '../../ui'
import {watchMinimize} from './minimize'
import {activityList, type ActionList, type ActionResult, type Activity, type Outcome, type WindowAction} from './operations'
import {displayTime} from './view'
import './window-controls.css'

const commands = {
  focus: ['Porta in primo piano', PanelsTopLeft],
  maximize: ['Massimizza', Maximize],
  restore: ['Ripristina finestra', RotateCcw],
  left: ['Affianca a sinistra', ArrowLeftToLine],
  right: ['Affianca a destra', ArrowRightToLine],
} as const
const outcomes: Record<Outcome, string> = {
  applied: 'Azione applicata', cancelled: 'Azione annullata', expired: 'Richiesta scaduta',
  revoked: 'Autorizzazione revocata', unconfirmed: 'Esito non confermato',
}

export type WindowGuide = {action: 'left' | 'maximize'} | {action: 'right'; exclude: string}

// Each review issues fresh keys. The first app's display name is only an
// exclusion for the second choice. It never authorizes or locates a target.
export function guidedWindows(list: ActionList, guide: WindowGuide) {
  return list.windows.filter(app => {
    if (!app.actions.includes(guide.action)) return false
    const name = app.name.toLowerCase()
    if (guide.action === 'right') return name !== guide.exclude
    if (guide.action === 'left') return list.windows.some(other =>
      other.actions.includes('right') && other.name.toLowerCase() !== name)
    return true
  })
}

export function NextWindow({next, done}: {next: () => void; done: () => void}) {
  const title = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    if (document.hasFocus() && document.activeElement === document.body && !document.querySelector('dialog[open]')) {
      title.current?.focus({preventScroll: true})
      title.current?.scrollIntoView({block: 'nearest'})
    }
  }, [])
  return <section className="pc-next" data-screen="pc-next">
    <p ref={title} tabIndex={-1} role="status">
      <Check size={18} aria-hidden/>
      {tr('Prima finestra spostata a sinistra. Hai un minuto per iniziare il secondo passaggio. Se ti fermi, il primo spostamento rimane.')}
    </p>
    <Button primary className="small" data-screen="pc-second" onClick={next}>
      <ArrowRightToLine size={16} aria-hidden/>{tr('Scegli la seconda finestra')}
    </Button>
    <Button className="plain small" data-screen="pc-done" onClick={done}>{tr('Fine')}</Button>
  </section>
}

const steps = {
  left: ['1 di 2 · Scegli la finestra a sinistra. Conferma ogni spostamento in Windows.',
    'Servono due app diverse che puoi affiancare su questo schermo.'],
  right: ['2 di 2 · Scegli un’altra app per il lato destro e conferma in Windows.',
    'Nessun’altra app disponibile a destra. Apri una seconda app su questo schermo e aggiorna l’elenco.'],
  maximize: ['Scegli la finestra da massimizzare e conferma in Windows.',
    'Nessuna finestra può essere massimizzata su questo schermo.'],
} as const

export function WindowControls({list, apply, guide, choose, retry}: {
  list: ActionList; apply: (key:string, action:WindowAction) => void
  guide?: WindowGuide; choose: (value: WindowGuide | undefined) => void; retry: () => void
}) {
  const [selected, select] = useState('')
  const uid = useId()
  if (!list.windows.length && !guide) return <div className="pc-apps" data-screen="pc-empty">
    <p role="status">{tr('Nessuna finestra gestibile su questo schermo.')}</p>
    <small>{tr('Prova a lasciare visibile una sola finestra per app. EDEN esclude le finestre ambigue e alcune app protette.')}</small>
    <Button className="small" data-screen="pc-retry" onClick={retry}>{tr('Aggiorna elenco')}</Button>
  </div>
  const choices = guide ? guidedWindows(list, guide) : list.windows
  const mode = guide?.action
  const toggle = (action?: 'left' | 'maximize') => {
    select('')
    choose(action ? {action} : undefined)
  }
  return <div className="pc-apps">
    {mode !== 'right' && <div role="group" aria-label={tr('Disposizione finestre')} className="pc-layout">
      <Button className="small" data-screen="pc-manual" aria-pressed={!mode} onClick={() => toggle()}>
        {tr('Tutte le azioni')}
      </Button>
      <Button className="small" data-screen="pc-pair" aria-pressed={mode === 'left'} onClick={() => toggle('left')}>
        <Columns2 size={16} aria-hidden/>{tr('Affianca due finestre')}
      </Button>
      <Button className="small" data-screen="pc-max" aria-pressed={mode === 'maximize'} onClick={() => toggle('maximize')}>
        <Maximize size={16} aria-hidden/>{tr('Massimizza')}
      </Button>
    </div>}
    {mode ? <small role="status" data-screen="pc-step">{tr(steps[mode][choices.length ? 0 : 1])}</small> :
      <small>{tr('Scegli un’app e un’azione. Conferma in Windows. L’elenco vale un minuto e si chiude dopo una richiesta.')}</small>}
    {mode === 'right' && !choices.length &&
      <Button className="small" data-screen="pc-retry" onClick={retry}>{tr('Aggiorna')}</Button>}
    {choices.map(({key, name, actions}, index) => {
      if (mode) {
        const [text, Icon] = commands[mode]
        return <Button key={key} className="plain pc-choice" data-screen="pc-choice"
          data-window-action={mode} onClick={() => apply(key, mode)}>
          <AppWindow size={18} aria-hidden/><bdi>{name}</bdi>
          <span><Icon size={16} aria-hidden/>{tr(text)}</span>
        </Button>
      }
      const open = selected === key
      const label = list.windows.filter(app => app.name === name).length > 1 ? name + ' · ' + (index + 1) : name
      const region = uid + '-' + index
      return <div className="pc-app" key={key}>
        <Button className="plain" data-screen="pc-app" aria-expanded={open} aria-controls={region}
          onClick={() => select(open ? '' : key)}>
          <AppWindow size={18} aria-hidden/><bdi>{label}</bdi><ChevronDown size={16} aria-hidden/>
        </Button>
        <div role="group" id={region} aria-label={label} hidden={!open}>
          {open && actions.map(action => {
            const [text, Icon] = commands[action]
            return <Button className="small" key={action} data-window-action={action}
              onClick={() => apply(key, action)}>
              <Icon size={16} aria-hidden/>{tr(text)}
            </Button>
          })}
        </div>
      </div>
    })}
  </div>
}

export function WindowApproval({action, cancelling, cancel}: {
  action:WindowAction; cancelling:boolean; cancel:() => void
}) {
  return <div className="pc-approval" data-screen="pc-pending">
    <ShieldCheck size={20} aria-hidden/>
    <div role="status">
      <strong>{tr(commands[action][0])}</strong>
      <small>{tr(cancelling ? 'Annullamento richiesto. Attendi la risposta di Windows.' :
        'Conferma in Windows. Hai fino a 15 secondi. Premi Esc per annullare.')}</small>
    </div>
    <Button className="small" data-screen="pc-cancel" disabled={cancelling} onClick={cancel}>{tr('Annulla')}</Button>
  </div>
}

export function WindowNotice({result}: {result:ActionResult}) {
  return <p role="status" data-window-result={result.status}>
    {tr(commands[result.action][0])} · {tr(result.status === 'unconfirmed'
      ? 'Esito non confermato. Controlla la finestra prima di riprovare.' : outcomes[result.status])}
  </p>
}

// The log is disclosed only on demand. No application, window or display
// identifier is sent to the audit method or included in the returned rows.
export function WindowActivity({project,chat,here}: {
  project:string; chat:string; here:() => boolean
}) {
  const [rows, setRows] = useState<Activity[]>()
  const [loading, wait] = useState(false)
  const [error, fail] = useState(false)
  const reading = useRef(0)
  const id = useId()
  const open = !!rows || loading || error
  function clear() {
    reading.current++
    setRows(undefined)
    wait(false)
    fail(false)
  }
  useLayoutEffect(() => {
    if (!open) return
    const controller = new AbortController()
    watchMinimize(controller.signal, clear)
    document.addEventListener('visibilitychange', () => { if (document.hidden) clear() }, {signal: controller.signal})
    window.addEventListener('pagehide', clear, {signal: controller.signal})
    return () => { reading.current++; controller.abort() }
  }, [open])
  async function toggle() {
    if (open) { clear(); return }
    if (!here()) return
    const order = ++reading.current
    wait(true)
    try {
      const result = activityList(await api('desktop.screens.audit', {project, chat}))
      if (reading.current === order && here()) setRows(result)
    } catch {
      if (reading.current === order && here()) fail(true)
    } finally { if (reading.current === order) wait(false) }
  }
  return <div className="pc-activity">
    <Button className="small plain" aria-controls={id} aria-expanded={open} data-screen="pc-activity"
      onClick={() => { void toggle() }}>
      <History size={16} aria-hidden/>{tr('Azioni recenti sulle finestre')}<ChevronDown size={16} aria-hidden/>
    </Button>
    <div id={id} hidden={!open}>
      {loading && <small role="status">{tr('Caricamento…')}</small>}
      {error && <small role="alert">{tr('Impossibile leggere le azioni recenti.')}</small>}
      {rows && <small>{tr('Fino a 16 azioni in memoria. Solo ora, azione ed esito.')}</small>}
      {rows && !rows.length && <p role="status">{tr('Nessuna azione recente sulle finestre.')}</p>}
      {!!rows?.length && <ol>{rows.map(({action, status, at}, index) =>
        <li key={index}><time dateTime={new Date(at).toISOString()}>{displayTime(at, regional())}</time>
          <span>{tr(commands[action][0])}</span><small>{tr(outcomes[status])}</small></li>)}</ol>}
    </div>
  </div>
}
