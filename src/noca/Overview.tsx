import type { ReactNode } from 'react'
import { Activity, ArrowRight, Check, ClipboardList, Layers, Monitor, ShieldCheck } from 'lucide-react'
import { go, useStateData } from '../client'
import { tr } from '../i18n'
import type { Managed } from '../managed/useManaged'
import { basaltTarget, type NocaStatus, type nocaControls } from '../noca-state'
import { Button } from '../ui'
import './overview.css'

type Props = {
  state: NocaStatus
  controls: ReturnType<typeof nocaControls>
  service: Managed
  stale: boolean
  busy: boolean
  connecting: boolean
  inference: boolean
  complete: boolean
  mayBorrow: boolean
  uncertain: boolean
  session: string
  stop: ReactNode
  refresh: ()=>Promise<void>
}

type Waypoint = 'host'|'setup'|'agent'|'basalt'|'plan'
const targets:Record<Waypoint,string>={
  host:'[data-step="host"]',setup:'[data-step="setup"]',agent:'[data-step="agent"]',
  basalt:'[data-noca="preview-basalt"]',plan:'[data-noca="goal"]'
}

// Bring the existing control into view. Never synthesize a click or issue
// another preview ticket. Consent remains with the owning component.
function reveal(step:Waypoint){
  const el=document.querySelector<HTMLElement>('.view-noca '+targets[step])
  if(!el)return
  // The setup section can be taller than a portrait viewport. Its download
  // action also lives inside a second disclosure that the user can close.
  const action=step==='setup'||step==='agent'
    ? el.querySelector<HTMLButtonElement>('button:enabled:not(.plain)') : null
  const target=action??el
  for(let parent=target.parentElement;parent;parent=parent.parentElement){
    if(parent instanceof HTMLDetailsElement)parent.open=true
  }
  target.focus({preventScroll:true})
  target.scrollIntoView({block:'center',inline:'nearest'})
}

export function OverviewLinks({disabled=false}:{disabled?:boolean}){
  return <nav className="noca-quick" aria-label={tr('Schermi e attività')}>
    <Button className="plain" data-noca="screens" label={tr('Schermi')} disabled={disabled}
      onClick={()=>go('desktop','screens')}>
      <Monitor aria-hidden size={21}/><span><strong>{tr('Schermi')}</strong>
        <small>{tr('Scegli uno schermo e i permessi. NOCA non riceve accesso.')}</small></span><ArrowRight aria-hidden size={17}/>
    </Button>
    <Button className="plain" data-noca="live" label={tr('Live View')} disabled={disabled}
      onClick={()=>go('agents','live')}>
      <Activity aria-hidden size={21}/><span><strong>{tr('Live View')}</strong>
        <small>{tr('Segui i lavori nella coda del progetto.')}</small></span><ArrowRight aria-hidden size={17}/>
    </Button>
  </nav>
}

type Tip={message:string;button?:string;action?:()=>unknown}
export function Overview({state,controls:c,service,stale,busy,connecting,inference,complete,uncertain,session,stop,refresh,mayBorrow}:Props){
  const s=useStateData(), host=state.host, record=state.record
  const target=!service.stale&&basaltTarget(service.status)
  const linked=!stale&&c.ready&&c.linked
  const available=linked&&c.canTestModels&&!s.profile.offline&&!s.stopped&&!s.paused&&!c.needsStop&&host.ready&&!host.pending
  const working=busy||connecting||inference||!!state.live?.testing||c.moving
  const installed=state.registered&&!!record.gateway
  function next():Tip{
    if(connecting)return {message:'Collegamento a Basalt in corso. Puoi interromperlo con Ferma NOCA.'}
    if(working)return {message:'Operazione in corso'}
    if(stale||uncertain)return {message:'Aggiorna lo stato di NOCA prima di riprovare.',button:'Aggiorna',action:refresh}
    if(c.needsStop)return stop
      ? {message:'Ferma la sessione NOCA prima di riavviare.'}
      : {message:'Sessione NOCA non disponibile.',button:'Aggiorna',action:refresh}
    if(s.stopped)return {message:'Arresto globale attivo'}
    if(s.profile.offline)return {message:'NOCA è disabilitato in modalità solo locale.',button:'Impostazioni',action:()=>go('settings','network')}
    if(s.paused)return {message:'Riprendi la coda prima di avviare o collegare Basalt.'}
    if(host.pending||!host.ready)return {
      message:host.pending?'Riavvio in attesa':'Controlla i requisiti di Windows prima di configurare NOCA.',
      button:'Vai ai requisiti',action:()=>reveal('host')
    }
    if(available)return {
      message:'Descrivi un obiettivo e controlla la richiesta. Riceverai un piano di testo da esaminare.',
      button:'Scrivi un obiettivo',action:()=>reveal('plan')
    }
    if(c.managed)return {message:'Aggiorna lo stato di NOCA prima di riprovare.',button:'Aggiorna',action:refresh}
    if(c.ready&&!record.agent&&!c.agent)return {
      message:'Prepara l’agente isolato in questo ambiente.',
      button:'Vai all’agente',action:()=>reveal('agent')
    }
    if(state.owned)return {
      message:'La sessione manuale è aperta. Per collegare Basalt, ferma prima NOCA.'
    }
    if(mayBorrow&&target)return {
      message:'Esamina il collegamento per verificare se puoi usare l’ambiente del profilo standard.',
      button:'Vai al collegamento',action:()=>reveal('basalt')
    }
    if(!installed)return {
      message:complete?'Configura l’ambiente dedicato con i pacchetti già scaricati.':'Scarica i pacchetti per configurare l’ambiente NOCA.',
      button:'Vai alla configurazione',action:()=>reveal('setup')
    }
    if(!record.agent&&c.canStart)return {
      message:'Avvia NOCA, poi scarica l’agente isolato.',
      button:'Vai all’avvio',action:()=>reveal('setup')
    }
    if(!s.managedInstalled)return {
      message:'Installa il motore Basalt per preparare un piano con il modello Windows.',
      button:'Installa Basalt',action:()=>go('components','basalt')
    }
    if(service.stale)return {message:'Impossibile verificare lo stato di Basalt. Aggiorna prima di riprovare.',button:'Aggiorna',action:refresh}
    if(service.reading&&!target)return {message:'Verifica in corso'}
    if(!target)return {
      message:'Avvia il modello Basalt da EDEN e verifica la connessione locale.',
      button:'Gestisci Basalt',action:()=>go('connections','managed')
    }
    return {
      message:'Esamina il modello e le autorizzazioni prima di collegare Basalt a NOCA.',
      button:'Vai al collegamento',action:()=>reveal('basalt')
    }
  }
  const tip=next()
  const steps=[
    {icon:ShieldCheck,title:'Ambiente dedicato',done:!stale&&installed&&!!record.agent,
      detail:stale?'Stato non disponibile':c.agent?'Verificato in questa sessione':
        installed&&record.agent?'Ambiente installato':installed?'Agente da configurare':'Da configurare'},
    {icon:Layers,title:'Basalt',done:linked,
      detail:stale||service.stale&&!linked?'Stato da verificare':linked?'Collegamento temporaneo attivo':
        target?'Modello pronto da collegare':s.managedInstalled?'Da avviare':'Da installare'},
    {icon:ClipboardList,title:'Piano testuale',done:false,
      detail:working?'Operazione in corso':available?'Puoi inserire un obiettivo':linked?'Stato da verificare':'In attesa del collegamento'}
  ]
  return <>
    <section className="panel noca-overview" data-noca="overview" aria-label={tr('Sessione NOCA')}>
      <div className="inline spread wrap noca-session">
        <span><strong>{tr('Sessione NOCA')}</strong><small>{tr(session)}</small></span>
        {stop}
      </div>
      <ol className="noca-path">
        {steps.map(({title,detail,icon:Icon,done})=><li key={title}>
          <Icon aria-hidden size={21}/>
          <span><strong>{title==='Basalt'?title:tr(title)}</strong><small>{tr(detail)}</small>
            {title==='Basalt'&&linked&&<small><bdi>{c.bridge?.model}</bdi></small>}
          </span>
          {done&&<Check size={17} aria-hidden/>}
        </li>)}
      </ol>
      <div className="noca-next">
        <div><small>{tr('Prossima azione')}</small><p role="status">{tr(tip.message)}</p></div>
        {tip.action&&tip.button&&<Button primary data-noca="next" onClick={tip.action}>{tr(tip.button)}<ArrowRight size={16}/></Button>}
      </div>
    </section>
    <OverviewLinks disabled={working}/>
  </>
}
