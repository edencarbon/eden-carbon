import { useEffect, useId, useRef, useState } from 'react'
import { ArrowRight, Box, Clapperboard, Image, MessageSquare, Network, Plug, Sparkles, Waypoints } from 'lucide-react'
import { current, getModel, go, newChat, open, route, useStateData } from '../client'
import { tr } from '../i18n'
import { runCommand, serviceAction } from '../registry'
import { beforeShortcut } from '../triggers'
import { Button } from '../ui'
import { destinations, destinationText, fits, suggested, type Destination } from './intent'
import { openDraft, openTeam } from './open'
import { managedSession } from '../agents-guide/routing'
import './goal.css'

const modes = {
  chat: { icon: MessageSquare, name: 'Chat', action: 'Continua in chat', prompt: 'Scrivi una domanda…' },
  automations: { icon: Network, name: 'Automatizza', action: 'Prepara il piano', prompt: 'Trasforma gli appunti della riunione in un piano di lavoro verificato.' },
  image: { icon: Image, name: 'Immagine', action: 'Genera immagine', prompt: 'Una serra di vetro immersa nella nebbia del mattino.' },
  video: { icon: Clapperboard, name: 'Video', action: 'Genera video', prompt: 'Una barca di carta scivola sul lago. La camera la segue.' },
}
export function Goal({ compact = false }: { compact?: boolean }) {
  const s = useStateData()
  const ref = useRef<HTMLTextAreaElement>(null)
  const priorText = useRef('')
  const page = route.use()
  useEffect(() => {
    if (page.view==='home' && page.target==='goal') ref.current?.focus()
  },[page])
  const detail = useId()
  const key = 'eden.draft.' + s.project + '.home'
  const [text, setText] = useState(() => {
    try { return sessionStorage.getItem(key) || '' } catch { return '' }
  })
  const modeKey = key + '.mode'
  const [choice, setChoice] = useState<Destination | undefined>(() => {
    try {
      const explicit = text && sessionStorage.getItem(modeKey)
      return destinations.find(kind => kind === explicit)
    } catch { return undefined }
  })
  const service = serviceAction(text)
  const hint = suggested(text)
  const local = getModel(s)
  const api = s.connection?.active ? s.connection : null
  const managed = managedSession(s)
  const startWithChat = !local && !!(s.managedInstalled || api)
  const mode = choice || (text.trim() ? hint : startWithChat ? 'chat' : 'automations')
  const team = mode==='automations' && !local && !!managed && !service
  // The compact Home bar names the connected chat service. A sequential
  // plan defaults to the project's GGUF, which individual roles can override.
  const planModel = compact && mode === 'automations' && api && !service ? local : undefined
  const prompt = destinationText(mode,text)
  const valid = service ? !service.extra : team ? new TextEncoder().encode(prompt).length<=4000 : fits(mode, prompt)
  const ready = !!local || !!api
  const [busy, lock] = useState(false)
  const select = (kind: Destination) => {
    setChoice(kind)
    if (text) try { sessionStorage.setItem(modeKey, kind) } catch {}
    ref.current?.focus({ preventScroll: true })
  }
  async function next() {
    if (busy || !valid) return
    if (service) {
      const owner = current()
      if (route.get() !== page || owner?.project !== s.project ||
        owner.chat !== s.chat || owner.profile.id !== s.profile.id) return
      const restore = service.noca || service.command.example ? priorText.current : ''
      priorText.current = ''
      setText(restore)
      if (!restore) setChoice(undefined)
      try {
        if (restore) sessionStorage.setItem(key,restore)
        else { sessionStorage.removeItem(key); sessionStorage.removeItem(modeKey) }
      } catch {}
      return runCommand(service.command)
    }
    if (team) return openTeam(s, prompt)
    if (mode !== 'chat') return openDraft(mode, s.project, prompt)
    lock(true)
    try {
      if (await newChat(text)) {
        try { sessionStorage.removeItem(key); sessionStorage.removeItem(modeKey) } catch {}
      }
    } finally { lock(false) }
  }
  const helper = service ? service.issue || service.command.help
    : team ? !valid ? 'Riduci l’obiettivo della squadra a 4.000 byte.' : s.stopped || s.paused ? 'Riattiva coda' :
      'Basalt è collegato. Scegli i ruoli e controlla le richieste prima di avviare la squadra.'
    : !valid
    ? mode === 'automations' ? 'Riduci l’obiettivo a 8.000 byte.' : mode==='chat' ? 'Bozza troppo lunga' : 'Riduci il prompt a 700 caratteri.'
    : mode === 'automations' && !local ? 'Puoi preparare il piano ora. Per eseguirlo in sequenza scegli un modello GGUF.'
    : mode === 'automations' ? 'Scegli i passaggi e approva il piano. Gli agenti lavorano in sequenza sul PC.'
    : mode === 'chat' ? ready ? 'Potrai rileggere il testo prima di inviarlo.' : 'Scegli un modello o collega un servizio per inviare un messaggio.'
    : mode === 'video' ? 'Dal testo a un breve video con Wan 2.1 e ComfyUI sul PC.' : 'Dal testo a un’immagine con Stable Diffusion e ComfyUI sul PC.'
  return <section className={'goal panel' + (compact ? ' goal-compact' : '')} aria-label={tr('Inizia da un obiettivo')}>
    <div className="goal-top">
      {!compact && <h2>{tr('Cosa vuoi fare oggi?')}</h2>}
      <div role="group" aria-label={tr('Scegli come procedere')} className="goal-modes">
        {destinations.map(kind => {
          const Icon = modes[kind].icon
          return <Button key={kind} aria-pressed={kind === mode} className="plain" disabled={busy}
            onClick={() => select(kind)}><Icon size={17}/>{tr(modes[kind].name)}</Button>
        })}
      </div>
      <Button className="small goal-coordinate" data-coordinator aria-haspopup="dialog"
        disabled={busy || !!service && (service.command.id!=='coordina'||service.extra)}
        onClick={()=>service ? next() : open('coordinator',text.trim()?{goal:text}:undefined)}>
        <Waypoints size={16}/>{tr('Coordina')}
      </Button>
    </div>
    <div className="goal-field">
      <textarea ref={ref} rows={compact ? 1 : 2} maxLength={20000} value={text} readOnly={busy}
        autoComplete="off" spellCheck={service ? false : undefined} autoCorrect={service ? 'off' : undefined}
        aria-label={tr('Obiettivo o richiesta')} aria-invalid={!valid} aria-describedby={detail}
        placeholder={tr(choice ? modes[choice].prompt : 'Descrivi cosa vuoi ottenere…')}
        onChange={e => {
          const value = e.currentTarget.value
          priorText.current = beforeShortcut(text,value,priorText.current)
          setText(value)
          try {
            if (serviceAction(value)) return
            if (value) sessionStorage.setItem(key, value)
            else sessionStorage.removeItem(key)
            if (value && choice) sessionStorage.setItem(modeKey, choice)
            else sessionStorage.removeItem(modeKey)
          } catch {}
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            if (!e.repeat) void next()
          }
        }}/>
      <Button primary aria-describedby={planModel ? detail : undefined} disabled={!valid || busy || team&&(s.paused||s.stopped)} onClick={next}>
        {tr(service?.command.name || (team ? 'Prepara la squadra' : mode === 'chat' && !text.trim() ? 'Nuova chat' : modes[mode].action))}
        <ArrowRight size={17}/>
      </Button>
    </div>
    <div className="goal-info">
      <small id={detail} role="status">
        {tr(helper)}
        {planModel && <strong style={{ display: 'block', overflowWrap: 'anywhere' }}>
          {tr('GGUF selezionato')} · <bdi>{planModel.name}</bdi>
        </strong>}
      </small>
      {team&&<Button className="small plain goal-model" disabled={!fits('automations',prompt)||busy}
        onClick={()=>openDraft('automations',s.project,prompt)}>
        <Network size={15}/><span>{tr('Piano in sequenza con GGUF')}</span><ArrowRight size={14}/>
      </Button>}
      {!team && !compact && ready && (mode==='chat' || mode==='automations') && <>
        {mode==='chat' && api ?
          <Button className="small plain goal-model" onClick={()=>go('connections',api.cloud?'api':undefined)}>
            <Plug size={15}/><span>{api.engine} · {api.model}</span><ArrowRight size={14}/>
          </Button> :
          <Button className="small plain goal-model" onClick={()=>go('hub')}>
            <Box size={15}/><span>{local ? tr('Modello locale')+' · '+local.name : tr('Scegli modello')}</span><ArrowRight size={14}/>
          </Button>}
        {mode==='chat' && !api && <Button className="small plain" onClick={()=>go('connections','api')}>
          <Plug size={15}/>{tr('Collega API')}</Button>}
      </>}
      {choice && text.trim() && hint !== mode && hint!=='chat' &&
        <Button className="small plain" onClick={() => {
          setChoice(undefined)
          try { sessionStorage.removeItem(modeKey) } catch {}
        }}><Sparkles size={14}/>{tr('Suggerito · {name}', { name: tr(modes[hint].name) })}</Button>}
      {s.jobs.some(j => ['queued','starting','running'].includes(j.status)) &&
        <Button className="small plain" onClick={() => go('agents','live')}>Live View <ArrowRight size={14}/></Button>}
    </div>
  </section>
}
