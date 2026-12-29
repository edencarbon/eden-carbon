import { useEffect, useId, useRef } from 'react'
import { Box, ChevronRight, CircleCheck, Cpu, KeyRound, LockKeyhole, Plug, Server, type LucideIcon } from 'lucide-react'
import { change, confirmAction, go, open, route, useStateData } from '../client'
import { checkTarget } from '../model-memory/chatChoice'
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
  install?: boolean
  choose: () => void
}

function Option({id, icon: Icon, title, hint, service, offlineNote, install, choose}: Choice) {
  const label = useId()
  const state = service && (service.pending ? 'pending' : service.active ? 'active' : 'tested')
  // Cloud setup reads a catalogue. It does not test a chat request.
  const status = service?.cloud
    ? state === 'pending' ? 'Lettura del catalogo…' : state === 'active' ? 'Chat collegata' : 'Catalogo pronto. Chat da collegare.'
    : state === 'pending' ? 'Attendo il servizio…' : state === 'active' ? 'Servizio attivo' : 'Prova riuscita'
  const details = service && [tr(service.engine), (!service.cloud || state === 'active') && service.model].filter(Boolean).join(' · ')
  return <li>
    <Button className="plain connection-option" data-connection-choice={install ? undefined : id}
      data-connection-install={install ? 'basalt' : undefined} data-connection-state={state}
      aria-labelledby={label} aria-describedby={[label + '-info', offlineNote].filter(Boolean).join(' ')}
      onClick={choose}>
      <Icon size={21} aria-hidden/>
      <span>
        <strong id={label}>{tr(title)}</strong>
        <small id={label + '-info'}>
          {state ? <>
            <span className="connection-state">
              {state === 'active' && <CircleCheck size={15} aria-hidden/>}
              {tr(status)}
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
  if (status.state === 'ready') return status.ready ? 'Motore pronto. Collega il modello alla chat.' : 'Stato da verificare'
  if (!status.choices.length) return 'Nessun modello Basalt verificato in questo profilo.'
  return 'Basalt installato. Avvia un modello per la chat e NOCA.'
}

// Keep the requested model and any NOCA return path mounted while an
// external service is disconnected. Never start the replacement implicitly.
export function CurrentService({destination, canContinue = true}: {
  destination: 'managed' | 'api' | 'local'; canContinue?: boolean
}) {
  const s = useStateData()
  const info = s.connection
  if (!info) return null
  const source = info.cloud ? 'api' : info.managed ? 'managed' : 'local'
  const service = [tr(info.engine), tr(source === 'managed' ? 'Gestito da EDEN' :
    source === 'api' ? 'API cloud' : 'Server manuale')].join(' · ')
  // A managed process has its own detach and memory controls.
  const offer = canContinue && source !== 'managed' && !info.pending && !!info.id &&
    !s.stopped && !s.paused && (destination === 'managed' || !s.profile.offline)
  function review() {
    if (!offer || !info) return
    const page = route.get()
    confirmAction(tr('Scollegare {service}?', {service}),
      tr('La sessione terminerà e le richieste collegate verranno interrotte. Le chiavi salvate in Windows resteranno disponibili.'),
      tr('Scollega servizio'), async () => {
        checkTarget(s)
        if (route.get() !== page) throw Error(tr('La connessione è cambiata'))
        await change('connection.disable', {project:s.project, id:info.id}, 'Servizio scollegato')
      })
  }
  return <div className={destination === 'managed' ? 'managed-note' : 'panel managed-note'}>
    <span>
      <strong>{service}</strong>
      {info.model && <> · <bdi>{info.model}</bdi></>}
      <small>{tr(source === 'managed' && destination === 'local'
        ? 'Scollega la chat da Basalt prima di configurare un servizio manuale.'
        : 'Scollega il servizio corrente prima di continuare')}</small>
    </span>
    <Button className="small" data-managed={destination === 'managed' ? 'existing' : undefined}
      onClick={() => go('connections', source)}>
      {tr(source === 'managed' ? 'Gestisci Basalt' : 'Gestisci connessione')}<ChevronRight size={16} aria-hidden/>
    </Button>
    {offer && <Button className="small" primary data-service-disconnect="" onClick={review}>
      {tr('Scollega e continua')}
    </Button>}
  </div>
}

// Navigation only. The destination owns all credentials, checks and consent.
export default function ConnectionGuide({manager}: {manager: Managed}) {
  const s = useStateData()
  const info = s.connection
  const install = !s.managedInstalled && !s.managedBusy && !info?.managed
  const managed = info?.managed && !info.cloud && !manager.stale && manager.status?.ready &&
    manager.status.state === 'ready' && manager.status.attached !== false ? info : undefined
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
      <Option id="managed" icon={Cpu} install={install} title={install ? 'Installa Basalt' : 'Basalt sul PC'}
        service={managed} hint={install ? 'Basalt gestito da EDEN per chat, agenti e NOCA. Richiede NVIDIA Blackwell.' : basaltHint(manager)}
        choose={() => install ? go('components', 'basalt') : go('connections', 'managed')}/>
      <Option id="local" icon={Server} title="Server manuale" hint="Usa un server già avviato, come Strata, Ollama o LM Studio."
        service={!info?.managed && !info?.cloud ? info : undefined} offlineNote={offlineNote} choose={() => go('connections', 'local')}/>
      <Option id="api" icon={KeyRound} title="API cloud" hint="Usa la tua chiave per Claude, OpenAI, Gemini o un altro servizio."
        service={info?.cloud ? info : undefined} offlineNote={offlineNote} choose={() => go('connections', 'api')}/>
    </ul>
    <div className="connection-extras">
      <Button className="plain small" data-connection-choice="models" hint={tr('Apri i file GGUF e Basalt già scaricati.')}
        onClick={() => go('hub', 'installed')}><Box size={16} aria-hidden/>{tr('I miei modelli')}</Button>
      <Button className="plain small" data-connection-choice="mcp" hint={tr('Collega un server MCP e scegli gli strumenti da usare.')}
        aria-describedby={offlineNote} onClick={() => go('extensions', 'mcp')}><Plug size={16} aria-hidden/>{tr('Strumenti MCP')}</Button>
    </div>
    {s.profile.offline && <div className="connection-offline">
      <LockKeyhole size={16} aria-hidden/>
      <small id={offlineNote}>{tr('Solo locale blocca le API e i server esterni a EDEN.')}</small>
      <Button className="small" onClick={() => open('profile')}>{tr('Apri profilo')}</Button>
    </div>}
  </section>
}
