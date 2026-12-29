import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Box, Clapperboard, Image, MessageSquare, Network, Sparkles, Waypoints } from 'lucide-react'
import { current, getModel, go, newChat, open, route, useStateData } from '../client'
import { regional, tr } from '../i18n'
import { runCommand, serviceAction } from '../registry'
import { beforeShortcut } from '../triggers'
import { Button } from '../ui'
import { destinations, destinationText, draftLength, fits, suggested, type Destination } from './intent'
import {homeDraft} from './homeDraft'
import { openDraft, openTeam } from './open'
import { managedSession } from '../agents-guide/routing'
import { ModelChoice } from '../controls'
import { homeStart } from '../managed/engineSwitch'
import { useInventory } from '../model-library/checks'
import { fileIssue } from '../model-library/logic'
import { useProfileRoute } from '../model-library/useProfileRoute'
import type { Managed } from '../managed/useManaged'

const modes = {
  chat: { icon: MessageSquare, name: 'Chat', action: 'Nuova chat', prompt: 'Scrivi una domanda…' },
  automations: { icon: Network, name: 'Automatizza', action: 'Prepara il piano', prompt: 'Trasforma gli appunti della riunione in un piano di lavoro verificato.' },
  image: { icon: Image, name: 'Immagine', action: 'Prepara immagine', prompt: 'Una serra di vetro immersa nella nebbia del mattino.' },
  video: { icon: Clapperboard, name: 'Video', action: 'Prepara video', prompt: 'Una barca di carta scivola sul lago. La camera la segue.' },
}
export function Goal({ manager, compact, starting, children }: {
  manager: Managed; compact: boolean; starting: boolean; children: (chat: boolean) => ReactNode
}) {
  const s = useStateData()
  const profile = useProfileRoute(s, manager)
  const inventory = useInventory(s)
  const ref = useRef<HTMLTextAreaElement>(null)
  const priorText = useRef('')
  const page = route.use()
  useEffect(() => {
    if (page.view==='home' && page.target==='goal') ref.current?.focus()
  },[page])
  const detail = useId()
  const session = homeDraft(s.project,s.profile.id)
  const [{text,choice,temporary}, setDraft] = useState(session.read)
  const service = serviceAction(text)
  const hint = suggested(text)
  const selected = getModel(s)
  const managed = managedSession(s)
  const mode = choice || hint
  const fileProblem = selected ? fileIssue(inventory, selected.id) : ''
  const local = fileProblem ? undefined : selected
  const showFileProblem = !!fileProblem && !service &&
    (mode === 'automations' || (mode === 'chat' && !s.connection?.active))
  const team = mode==='automations' && !local && !!managed && !service
  // A local plan can use a separate GGUF while chat is connected to a service.
  const planModel = mode === 'automations' && !service ? local : undefined
  const prompt = destinationText(mode,text)
  const size = draftLength(mode, prompt, team)
  const valid = service ? !service.extra : size.count <= size.max
  const showSize = !service && size.count >= size.max * .85
  const ready = !!local || !!s.connection?.active
  const [busy, lock] = useState(false)
  const disabled = !valid || busy || (team && (s.paused || s.stopped)) || (starting && !service && mode === 'chat')
  function edit(value: string, mode: Destination | undefined) {
    // Keep local command arguments out of both draft stores.
    const stored = serviceAction(value) ? priorText.current : value
    const saved = session.store(stored, mode)
    setDraft({text:value, choice:mode, temporary:!!stored && !saved})
  }
  const select = (kind: Destination) => {
    edit(text,kind)
    ref.current?.focus({ preventScroll: true })
  }
  async function next() {
    if (disabled) return
    const owner = current()
    if (route.get() !== page || owner?.project !== s.project ||
      owner.chat !== s.chat || owner.profile.id !== s.profile.id) return
    if (service) {
      const restore = priorText.current
      priorText.current = ''
      edit(restore,restore ? choice : undefined)
      return runCommand(service.command)
    }
    if (team) return openTeam(s, prompt)
    if (mode !== 'chat') return openDraft(mode, s.project, prompt)
    lock(true)
    try {
      if (await newChat(text.trim() ? text : undefined)) session.store('')
    } finally { lock(false) }
  }
  function nextStep() {
    if (service) return service.issue || service.command.help
    if (team) {
      if (!valid) return 'Riduci l’obiettivo della squadra a 4.000 byte.'
      if (s.stopped || s.paused) return 'Riattiva coda'
      return 'Basalt è collegato. Scegli i ruoli e controlla le richieste prima di avviare la squadra.'
    }
    if (mode === 'automations') {
      if (!valid) return 'Riduci l’obiettivo a 8.000 byte.'
      return local ? 'Scegli i passaggi e approva il piano. Gli agenti lavorano in sequenza sul PC.'
        : 'Puoi preparare il piano ora. Per eseguirlo in sequenza scegli un modello GGUF.'
    }
    if (mode === 'chat') {
      if (!valid) return 'Bozza troppo lunga'
      if (starting) return 'Attendi il collegamento di Basalt prima di creare una nuova chat.'
      if (s.connection?.pending) return 'Verifica in corso…'
      if (ready) return text.trim() ? 'Il testo si aprirà in una nuova chat. Potrai modificarlo prima di inviarlo.' : ''
      if (manager.reading && !manager.status) return 'Verifica in corso…'
      if (homeStart(s, manager)) return ''
      return manager.status?.choices.length ? 'Collega Basalt o scegli un altro modello per la chat.'
        : 'Scegli un modello o collega un servizio per inviare un messaggio.'
    }
    return valid ? 'In Studio puoi modificare la descrizione e scegliere quando generare.' : 'Riduci il prompt a 700 caratteri.'
  }
  const helper = nextStep()
  const preferStart = !ready && !service && mode === 'chat' && homeStart(s, manager)
  return <section className={'goal' + (compact ? ' goal-compact' : '')} aria-label={tr('Inizia da un obiettivo')}>
    <div className="goal-top">
      <div role="group" aria-label={tr('Scegli come procedere')} className="goal-modes">
        {destinations.map(kind => {
          const Icon = modes[kind].icon
          return <Button key={kind} aria-pressed={!service && kind === mode} className="plain" disabled={busy || !!service}
            onClick={() => select(kind)}><Icon size={17}/>{tr(modes[kind].name)}</Button>
        })}
      </div>
      <Button className="plain small goal-coordinate" data-coordinator aria-haspopup="dialog"
        hint={tr('Chiedi a EDEN come svolgere il compito e scegli se procedere.')}
        disabled={busy || !!service && (service.command.id!=='coordina'||service.extra)}
        onClick={()=>service ? next() : open('coordinator',text.trim()?{goal:text}:undefined)}>
        <Waypoints size={16}/>{tr('Coordina')}
      </Button>
    </div>
    <div className="goal-box">
    <div className="goal-field">
      <textarea ref={ref} rows={2} dir="auto" value={text} readOnly={busy}
        autoComplete="off" spellCheck={service ? false : undefined} autoCorrect={service ? 'off' : undefined}
        aria-label={tr('Obiettivo o richiesta')} aria-invalid={!valid}
        aria-describedby={showSize ? detail+' '+detail+'-size' : detail}
        placeholder={tr(choice ? modes[choice].prompt : 'Scrivi una domanda o descrivi un’attività…')}
        onChange={e => {
          const value = e.currentTarget.value
          priorText.current = beforeShortcut(text,value,priorText.current)
          edit(value,choice)
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            if (!e.repeat) void next()
          }
        }}/>
      <div className="goal-submit">
        {!service && mode === 'chat' && <div className="hud-config">
          <div className="hud-config-row">
            <ModelChoice manager={manager} basalt={manager.status} inventory={inventory} profile={profile} />
          </div>
        </div>}
        {!service && mode === 'automations' && !team && !selected &&
          <Button className="small plain goal-model" onClick={() => go('hub', 'installed')}>
            <Box size={15} aria-hidden />{tr('Scegli modello')}
          </Button>}
        {!service && (mode === 'image' || mode === 'video') &&
          <span className="goal-tool"><Sparkles size={15} aria-hidden />{tr('Studio creativo')}</span>}
        <Button className="goal-next" primary={!preferStart} aria-describedby={detail} disabled={disabled} onClick={next}>
          {tr(service?.command.name || (team ? 'Prepara la squadra' : modes[mode].action))}
          <ArrowRight size={16} aria-hidden />
        </Button>
      </div>
    </div>
    <div className="goal-info">
      <small id={detail} role="status">
        {helper && tr(helper)}
        {temporary && <strong data-goal-temporary="">{tr('La bozza è solo in memoria. Copiala prima di ricaricare o chiudere EDEN.')}</strong>}
        {planModel && <strong>{tr('GGUF selezionato')} · <bdi>{planModel.name}</bdi></strong>}
        {showFileProblem && selected && <strong>GGUF · <bdi>{selected.name}</bdi> · {tr(fileProblem)}</strong>}
      </small>
      {showSize && <span id={detail+'-size'} data-goal-count="" dir="ltr">
        {size.count.toLocaleString(regional())} / {size.max.toLocaleString(regional())}{size.unit && ' '+size.unit}
      </span>}
      {showFileProblem && selected && <Button className="small plain" onClick={()=>go('hub','installed:'+selected.id)}>
        {tr('Vedi in Installati')}<ArrowRight size={14} aria-hidden />
      </Button>}
      {team&&<Button className="small plain goal-model" disabled={!fits('automations',prompt)||busy}
        onClick={()=>openDraft('automations',s.project,prompt)}>
        <Network size={15} aria-hidden /><span>{tr('Piano in sequenza con GGUF')}</span><ArrowRight size={14} aria-hidden />
      </Button>}
      {choice && text.trim() && hint !== mode && hint!=='chat' &&
        <Button className="small plain" onClick={() => edit(text,undefined)}>
          <Sparkles size={14} aria-hidden />{tr('Suggerito · {name}', { name: tr(modes[hint].name) })}
        </Button>}
      {s.jobs.some(j => ['queued','starting','running'].includes(j.status)) &&
        <Button className="small plain" onClick={() => go('agents','live')}>{tr('Live View')} <ArrowRight size={14}/></Button>}
    </div>
    {children(!service && mode === 'chat')}
    </div>
  </section>
}
