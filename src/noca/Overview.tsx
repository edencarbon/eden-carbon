import { useId, type ReactNode } from 'react'
import { Activity, ArrowRight, Check, ClipboardList, Eye, Layers, Monitor, PanelsTopLeft, ShieldCheck } from 'lucide-react'
import { go, useStateData } from '../client'
import { tr } from '../i18n'
import type { Managed } from '../managed/useManaged'
import { library } from '../model-library/logic'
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
  setup: ReactNode
  refresh: ()=>Promise<void>
}

type Waypoint = 'host'|'basalt'|'plan'|'routes'
const targets:Record<Waypoint,string>={
  host:'[data-step="host"]',routes:'[data-step="routes"]',
  basalt:'[data-noca="preview-basalt"]',plan:'[data-noca="goal"]'
}

// Bring the existing control into view. Never synthesize a click or issue
// another preview ticket. Consent remains with the owning component.
function reveal(step:Waypoint){
  const el=document.querySelector<HTMLElement>('.view-noca '+targets[step])
  if(!el)return
  const target=el
  for(let parent=target.parentElement;parent;parent=parent.parentElement){
    if(parent instanceof HTMLDetailsElement)parent.open=true
  }
  target.focus({preventScroll:true})
  target.scrollIntoView({block:'center',inline:'nearest'})
}

export function OverviewLinks({disabled=false,virtualDisabled=false}:{disabled?:boolean;virtualDisabled?:boolean}){
  // Receipts select the destination only. Local vision still checks the
  // engine and asks before using an image, just as it does from Chat.
  const files=library(useStateData()).some(item=>item.vision||item.kind==='hud')
  const id=useId()
  return <nav className="panel noca-quick" aria-label={tr('Schermi e attività')}>
    <h2>{tr('Schermi e attività')}</h2>
    <Button className="plain" data-noca="virtual" label={tr('Schermi virtuali NOCA')} aria-describedby={id+'-virtual'} disabled={virtualDisabled}
      onClick={()=>go('noca','screens')}>
      <PanelsTopLeft aria-hidden size={19}/><span><strong>{tr('Schermi virtuali NOCA')}</strong>
        <small id={id+'-virtual'}>{tr('Gestisci manualmente fino a 8 desktop Linux temporanei, separati da Windows.')}</small></span><ArrowRight aria-hidden size={16}/>
    </Button>
    <Button className="plain" data-noca="screens" data-noca-pc="" label={tr('Questo PC')} aria-describedby={id+'-pc'} disabled={disabled}
      onClick={()=>go('desktop','screens')}>
      <Monitor aria-hidden size={19}/><span><strong>{tr('Questo PC')}</strong>
        <small id={id+'-pc'}>{tr('Organizza le finestre di Windows. I desktop Linux restano separati.')}</small></span><ArrowRight aria-hidden size={16}/>
    </Button>
    <Button className="plain" data-noca="vision" label={tr('Visione locale')} aria-describedby={id+'-vision'} disabled={disabled}
      onClick={()=>go(files?'desktop':'components','vision')}>
      <Eye aria-hidden size={19}/><span><strong>{tr('Visione locale')}</strong>
        <small id={id+'-vision'}>{tr(files?'Controlla i componenti e scegli un’immagine da analizzare sul PC.':
          'Prepara Qwen3-VL per le immagini e OmniParser per pulsanti e HUD.')}</small></span><ArrowRight aria-hidden size={16}/>
    </Button>
    <Button className="plain" data-noca="live" label={tr('Live View')} aria-describedby={id+'-live'} disabled={disabled}
      onClick={()=>go('agents','live')}>
      <Activity aria-hidden size={19}/><span><strong>{tr('Live View')}</strong>
        <small id={id+'-live'}>{tr('Segui i lavori nella coda del progetto.')}</small></span><ArrowRight aria-hidden size={16}/>
    </Button>
  </nav>
}

type Tip={message:string;button?:string;action?:()=>unknown;jump?:boolean}
export function Overview({state,controls:c,service,stale,busy,connecting,inference,complete,uncertain,session,stop,refresh,mayBorrow,setup}:Props){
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
      button:'Scrivi un obiettivo',jump:true,action:()=>reveal('plan')
    }
    if(c.managed)return {message:'Aggiorna lo stato di NOCA prima di riprovare.',button:'Aggiorna',action:refresh}
    // Managed plans require the gateway, not the optional sandbox image.
    // Finishing setup leaves a manual session open until the user stops it.
    if(state.owned)return s.managedInstalled
      ? {message:'La sessione manuale è aperta. Per collegare Basalt, ferma prima NOCA.'}
      : {message:'La sessione manuale è aperta. Puoi controllare i modelli in Linux.',
        button:'Modelli in Linux',jump:true,action:()=>reveal('routes')}
    if(!installed&&!mayBorrow)return {
      message:complete?'Configura l’ambiente dedicato con i pacchetti già scaricati.':'Scarica l’ambiente Linux di NOCA. Potrai preparare desktop temporanei e collegare Basalt.'
    }
    if(!s.managedInstalled)return {
      message:'Installa Basalt per creare un piano con il modello sul tuo PC.',
      button:'Installa Basalt',action:()=>go('components','basalt')
    }
    // Check an eligible profile's managed model before suggesting another
    // Linux installation. No profile lookup is triggered by this guidance.
    if(installed||mayBorrow){
      if(service.stale)return {message:'Impossibile verificare lo stato di Basalt. Aggiorna prima di riprovare.',button:'Aggiorna',action:refresh}
      if(service.reading&&!target)return {message:'Verifica in corso'}
      if(!target)return {
        message:'Scegli un modello in Basalt, avvialo e torna qui per collegarlo a NOCA.',
        button:'Gestisci Basalt',action:()=>go('connections','managed')
      }
    }
    if(mayBorrow&&target)return {
      message:'Esamina il collegamento per verificare se puoi usare l’ambiente del profilo standard.',
      button:'Vai al collegamento',jump:true,action:()=>reveal('basalt')
    }
    if(!installed)return {
      message:complete?'Configura l’ambiente dedicato con i pacchetti già scaricati.':'Scarica i pacchetti per configurare l’ambiente NOCA.',
      button:'Apri componenti',action:()=>go('components','noca')
    }
    return {
      message:'Esamina il collegamento a Basalt. Per il piano di testo puoi saltare il download dell’agente.',
      button:'Vai al collegamento',jump:true,action:()=>reveal('basalt')
    }
  }
  const tip=next()
  const steps=[
    {icon:ShieldCheck,title:'Ambiente dedicato',done:!stale&&(installed||linked),
      detail:stale?'Stato non disponibile':linked&&c.bridge?.borrow?'Ambiente del profilo standard':
        installed?'Ambiente installato':mayBorrow?'Da verificare':'Da configurare'},
    {icon:Layers,title:'Basalt',done:linked,
      detail:stale||c.needsStop||service.stale&&!linked?'Stato da verificare':linked?'Collegamento temporaneo attivo':
        connecting?'Operazione in corso':
        target?'Modello pronto da collegare':s.managedInstalled?'Da avviare':'Assente nel profilo'},
    {icon:ClipboardList,title:'Piano testuale',done:false,
      detail:stale||uncertain?'Stato da verificare':working?'Operazione in corso':available?'Puoi inserire un obiettivo':
        s.profile.offline||s.paused||s.stopped?'Non disponibile':linked?'Stato da verificare':
        s.managedInstalled?'In attesa del collegamento':'Non disponibile'}
  ]
  return <section className="panel noca-overview" data-noca="overview" aria-label={tr('Sessione NOCA')}>
      <div className="inline spread wrap noca-session">
        <span><strong>{tr('Sessione NOCA')}</strong><small>{tr(session)}</small></span>
        {stop}
      </div>
      <ol className="noca-path">
        {steps.map(({title,detail,icon:Icon,done})=><li key={title}>
          <strong>{done?<Check size={16} aria-hidden/>:<Icon aria-hidden size={16}/>}{title==='Basalt'?title:tr(title)}</strong>
          <small>{tr(detail)}</small>
        </li>)}
      </ol>
      <div className="noca-next">
        <div><small>{tr('Prossima azione')}</small><p role="status">{tr(tip.message)}</p></div>
        {!tip.action&&!installed&&!mayBorrow&&!working&&!stale&&!uncertain&&!c.needsStop&&!state.owned&&!s.stopped&&!s.paused&&!s.profile.offline&&host.ready&&!host.pending&&
          <div className="column noca-action" data-noca="automatic">{setup}</div>}
        {tip.action&&tip.button&&<Button primary={!tip.jump} className={tip.jump?'plain':''} data-noca="next" onClick={tip.action}>{tr(tip.button)}<ArrowRight size={16} aria-hidden/></Button>}
      </div>
    </section>
}
