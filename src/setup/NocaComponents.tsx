import {useEffect,useState,type ReactNode} from 'react'
import {ArrowRight,PackageCheck,RefreshCw} from 'lucide-react'
import {api,confirmAction,current,go,notify,stopping,useStateData} from '../client'
import {tr} from '../i18n'
import type {Inventory} from '../package-state'
import {nocaControls,type NocaStatus} from '../noca-state'
import {VirtualSetup} from '../noca/screens'
import {Button,Row} from '../ui'
import {changed,sameScope,stopDesktops} from './plan'
import {useSetup} from './service'
import {SetupAction} from './SetupAction'

const reasons={
 platform:'Attiva Piattaforma macchina virtuale per tutto il PC. Windows chiederà il permesso di amministratore. Riavvia quando vuoi.',
 wsl:'Installa WSL da Microsoft per tutto il PC. La distribuzione Linux verrà creata separatamente.',
 features:'Apri le funzionalità di Windows per controllare i prerequisiti.',
}
const yes=(value:boolean)=>tr(value?'Rilevato':'Non rilevato')
const agentNotice='Scarica da GHCR l’immagine ufficiale NVIDIA. La verifica della firma è obbligatoria. Servono diversi GB e il registro può richiedere accesso.'
const defaults={desktops:false,agent:false}
function InitialSetup({state,inventory,disabled}:{state:NocaStatus;inventory:Inventory;disabled:boolean}){
 const [options,set]=useState(defaults)
 return <div className="noca-first">
  <fieldset className="noca-options" disabled={disabled}>
   <legend>{tr('Opzioni per questa configurazione')}</legend>
   <div>
    <label>
     <input type="checkbox" checked={options.desktops} data-setup-option="desktops"
       onChange={e=>set({...options,desktops:e.currentTarget.checked})}/>
     <span><strong>{tr('Prepara i desktop Linux')}</strong>
      <small>{tr('EDEN scarica da Docker e Ubuntu i file per una sola immagine condivisa. La dimensione varia. Lascia circa 3 GB liberi su disco.')}</small>
      <small>{tr('I desktop restano spenti. Potrai avviarli e visualizzarli da NOCA.')}</small>
     </span>
    </label>
    <label>
     <input type="checkbox" checked={options.agent} data-setup-option="agent"
       onChange={e=>set({...options,agent:e.currentTarget.checked})}/>
     <span><strong>{tr('Includi l’agente NVIDIA')}</strong>
      <small>{tr(agentNotice)}</small>
      <small>ghcr.io/nvidia/noca · SHA-256 {state.image}…</small>
     </span>
    </label>
   </div>
  </fieldset>
  <div className="inline wrap">
   <SetupAction code="noca" state={state} inventory={inventory} disabled={disabled}
    options={options} onBegin={()=>set(defaults)}/>
  </div>
 </div>
}
export function NocaComponents({inventory,children}:{inventory:Inventory;children:ReactNode}){
 const s=useStateData(),task=useSetup()
 const [n,set]=useState<NocaStatus>(),[error,warn]=useState(''),[revision,update]=useState(0)
 const [working,work]=useState(false)
 const reload=()=>update(v=>v+1)
 const active=!!(task&&!task.finished)
 useEffect(()=>{
  let live=true
  set(undefined);warn('')
  api<NocaStatus>('noca.status').then(r=>{if(live)set(r)}).catch(e=>{if(live)warn(String(e))})
  return ()=>{live=false}
 },[s.profile.id,s.project,s.chat,revision,task?.finished])
 if(!n)return error?<p role="alert">{tr(error)} <Button onClick={reload}>{tr('Riprova')}</Button></p>:
   <p role="status">{tr('Verifica in corso')}</p>
 const h=n.host,c=nocaControls(n,'','',''),needsWindows=h.pending||!h.ready
 const lock=active||working||!!inventory.stage||s.stopped||s.paused||s.profile.offline||c.moving||c.needsStop||!!n.live?.testing
 const scope={profile:s.profile.id,project:s.project,chat:s.chat}
 const windows=(feature:keyof typeof reasons)=>confirmAction(tr('Prerequisiti Windows'),tr(reasons[feature]),tr('Continua'),async()=>{
  if(lock||c.managed||h.pending||h.ready)return
  work(true)
  try{
   const next=await api<NocaStatus>('noca.status')
   const now=current()
   if(!sameScope(now,scope)||stopping.get()||now.paused||now.stopped||now.profile.offline||
     next.live?.basalt||next.owned||JSON.stringify(next.host)!==JSON.stringify(h))throw Error(changed)
   await api('noca.windows',{feature,consent:true})
   notify('Richiesta inviata a Windows')
  }finally{work(false);reload()}
 })
 const properties={state:n,inventory,disabled:lock}
 const choiceKey=JSON.stringify([scope,n.image,n.version,n.record.gateway,n.registered,s.paused,s.stopped,s.profile.offline])
 return <section className={'setup-noca'+(!c.ready?' setup-initial':'')} data-noca-components="">
  <div className="panel column">
   <div className="inline spread wrap"><h2>NVIDIA NOCA</h2>
    <Button label={tr('Verifica Windows')} className="icon" disabled={active||working} onClick={reload}><RefreshCw size={17}/></Button>
   </div>
   <p>{tr('NOCA usa Linux in WSL2. La chat locale e gli agenti EDEN funzionano anche senza NOCA.')}</p>
   {needsWindows?<section data-step="host" className="column">
    <h3>{tr('Prerequisiti Windows')}</h3>
    <div className="rows">
     <Row label="WSL">{yes(h.wsl)}</Row>
     <Row label={tr('Piattaforma macchina virtuale')}>{h.pending&&!h.compute?tr('Riavvio in attesa'):yes(h.compute)}</Row>
     <Row label={tr('Hypervisor Windows')}>{yes(h.hypervisor)}</Row>
    </div>
    {h.pending?<p role="status" data-pending="true">{tr('Windows ha un riavvio in sospeso. Salva il lavoro, riavvia quando vuoi e riapri questa pagina. I file scaricati verranno conservati.')}</p>:
     <div className="inline wrap">
      {!h.compute&&<Button disabled={lock} onClick={()=>windows('platform')}>{tr('Abilita virtualizzazione')}</Button>}
      {!h.wsl&&h.file&&<Button disabled={lock} onClick={()=>windows('wsl')}>{tr('Installa WSL')}</Button>}
      <Button disabled={lock} onClick={()=>windows('features')}>{tr('Funzionalità Windows')}</Button>
      {!h.hypervisor&&<small>{tr('Verifica che la virtualizzazione sia attiva nel firmware del PC.')}</small>}
     </div>}
   </section>:<div className="inline wrap" data-step="setup">
    {c.needsStop||c.moving?<p role="status">{tr(c.moving?'Operazione in corso':'Ferma la sessione NOCA prima di riavviare.')}</p>:
     c.ready?<><SetupAction code="noca" {...properties}/>
      <Button data-virtual="open" disabled={lock} onClick={()=>go('noca','screens')}>
       {tr('Apri desktop Linux')}<ArrowRight size={16}/>
      </Button>
     </>:<InitialSetup key={choiceKey} {...properties}/>}
   </div>}
   {!c.ready&&<Button className="plain" onClick={()=>go('noca')}>{tr('Gestisci NOCA')}<ArrowRight size={16}/></Button>}
   <details className="setup-subsection">
    <summary>{tr('Pacchetti e riparazione')}</summary>
    {children}
    {c.canStart&&<div className="inline wrap"><SetupAction code="noca-repair" {...properties}/></div>}
   </details>
  </div>
  {c.ready&&<div className="panel column">
   <h3>{tr('Agente isolato facoltativo')}</h3>
   <p>{tr('L’agente serve per la prova di collegamento. Puoi generare un piano di testo senza scaricarlo.')}</p>
   <small>{tr(agentNotice)}</small>
   <small>ghcr.io/nvidia/noca · SHA-256 {n.image}…</small>
   {n.live?.desktops?<div className="inline wrap">
    {!c.managed&&<Button primary disabled data-setup-action="noca-agent" aria-describedby="noca-agent-desktops">
      <PackageCheck size={17}/>{tr(n.record.agent?'Verifica agente':'Scarica agente')}
    </Button>}
    <small id="noca-agent-desktops" role="status">{tr(stopDesktops)}</small>
   </div>:!c.managed?<div className="inline wrap"><SetupAction code="noca-agent" {...properties}/></div>:
    <small>{tr(c.bridge?.borrow?
      'Per gestire l’agente, apri il profilo standard dopo aver fermato NOCA.':
      'Per gestire l’agente, scegli Ferma NOCA e poi Avvia NOCA in Installazione e manutenzione.')}</small>}
  </div>}
  <details className="panel setup-subsection setup-virtual">
   <summary>{tr('Desktop virtuali facoltativi')}</summary>
   <VirtualSetup disabled={lock||needsWindows||!c.ready}/>
  </details>
 </section>
}
