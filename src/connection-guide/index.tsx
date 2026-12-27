import { useEffect, useId, useRef } from 'react'
import { Box, ChevronRight, CircleCheck, Cpu, KeyRound, LockKeyhole, Plug, Server, type LucideIcon } from 'lucide-react'
import { go, open, useStateData } from '../client'
import { tr } from '../i18n'
import type { Managed } from '../managed/useManaged'
import type { ServiceConnection } from '../types'
import { Button } from '../ui'
import './style.css'

type Choice = {
  id: string
  icon: LucideIcon
  title: string
  hint: string
  service?: ServiceConnection
  offlineNote?: string
  choose: () => void
}

function Option({id, icon: Icon, title, hint, service, offlineNote, choose}: Choice) {
  const label = useId()
  const state = service && (service.pending ? 'pending' : service.active ? 'active' : 'tested')
  const details = service && [tr(service.engine), service.model].filter(Boolean).join(' · ')
  return <li>
    <Button className="plain connection-option" data-connection-choice={id} data-connection-state={state}
      aria-labelledby={label} aria-describedby={[label + '-info', offlineNote].filter(Boolean).join(' ')}
      onClick={choose}>
      <Icon size={21} aria-hidden/>
      <span>
        <strong id={label}>{tr(title)}</strong>
        <small id={label + '-info'}>
          {state ? <>
            <span className="connection-state">
              {state === 'active' && <CircleCheck size={15} aria-hidden/>}
              {tr(state === 'pending' ? 'Attendo il servizio…' : state === 'active' ? 'Servizio attivo' : 'Prova riuscita')}
            </span>
            {details && <> · <bdi>{details}</bdi></>}
          </> : tr(hint)}
        </small>
      </span>
      <ChevronRight size={18} aria-hidden/>
    </Button>
  </li>
}

function basaltHint({status, stale, reading}: Managed) {
  if (reading && !status) return 'Verifica in corso…'
  if (stale || !status || status.state === 'error') return 'Stato da verificare'
  if (status.state === 'starting') return 'Avvio di Basalt…'
  if (status.state === 'stopping') return 'Arresto di Basalt…'
  if (status.ready) return 'Motore pronto. Collega il modello alla chat.'
  if (!status.choices.length) return 'Nessun modello Basalt verificato in questo profilo.'
  return 'Scegli il modello e avvia Basalt da EDEN.'
}

// Navigation only. The destination owns all credentials, checks and consent.
export default function ConnectionGuide({manager}: {manager: Managed}) {
  const s = useStateData()
  const info = s.connection
  const heading = useRef<HTMLHeadingElement>(null)
  const title = useId()
  const offlineNote = s.profile.offline ? title + '-offline' : undefined
  useEffect(() => {
    // The launcher removes the originating button when changing pages.
    // Announce the question once and let Tab enter the choices in order.
    const previous = document.activeElement
    if (!document.querySelector('dialog[open]') &&
        (previous === document.body || previous?.matches('button:focus-visible'))) {
      heading.current?.focus({preventScroll: true})
    }
  }, [])
  return <section className="connection-guide" data-connection-guide="" aria-labelledby={title}>
    <h2 id={title} ref={heading} tabIndex={-1}>{tr('Che cosa vuoi collegare?')}</h2>
    <ul className="panel connection-paths">
      {(s.managedInstalled || info?.managed) && <Option id="managed" icon={Cpu} title="Basalt sul PC"
        service={info?.managed && !info.cloud ? info : undefined} hint={basaltHint(manager)}
        choose={() => go('connections', 'managed')}/>}
      <Option id="models" icon={Box} title="I miei modelli" hint="Apri i file GGUF e Basalt già scaricati."
        choose={() => go('hub', 'installed')}/>
      <Option id="api" icon={KeyRound} title="Chiavi API" hint="Scegli Claude, OpenAI, Gemini o un altro fornitore."
        service={info?.cloud ? info : undefined} offlineNote={offlineNote} choose={() => go('connections', 'api')}/>
      <Option id="local" icon={Server} title="Servizi locali" hint="Usa un server già avviato, come Strata, Ollama o LM Studio."
        service={!info?.managed && !info?.cloud ? info : undefined} offlineNote={offlineNote} choose={() => go('connections', 'local')}/>
      <Option id="mcp" icon={Plug} title="Strumenti MCP" hint="Collega un server MCP e scegli gli strumenti da usare."
        offlineNote={offlineNote} choose={() => go('extensions', 'mcp')}/>
    </ul>
    {!s.managedInstalled&&!info?.managed&&<div className="connection-install">
      <Cpu size={18} aria-hidden/>
      <small>{tr('Basalt gestito da EDEN per chat, agenti e NOCA. Richiede NVIDIA Blackwell.')}</small>
      <Button className="small" data-connection-install="basalt" onClick={()=>go('components','basalt')}>
        {tr('Installa Basalt')}<ChevronRight size={16} aria-hidden/>
      </Button>
    </div>}
    {s.profile.offline && <div className="connection-offline">
      <LockKeyhole size={16} aria-hidden/>
      <small id={offlineNote}>{tr('Solo locale blocca le API e i server esterni a EDEN.')}</small>
      <Button className="small" onClick={() => open('profile')}>{tr('Apri profilo')}</Button>
    </div>}
  </section>
}
