import {useEffect,useId,useState} from 'react'
import {ArrowRight,Download,LoaderCircle,PackageCheck,Square,X} from 'lucide-react'
import {api,current,formatBytes,go,route,stopping,telemetry,useStateData} from '../client'
import {tr} from '../i18n'
import type {NocaStatus} from '../noca-state'
import {nocaControls} from '../noca-state'
import {followBasalt,nocaSetup} from '../noca/SetupReturn'
import type {Inventory} from '../package-state'
import {Button} from '../ui'
import {busyStates,interruptedGroup,planSetup,reviewScope,sameScope,windows,type CudaInventory,type NocaOptions,type SetupPlan} from './plan'
import {beginSetup,closeSetup,stopSetup,useSetup} from './service'
import {voiceKit} from './voice-kit'
import './setup.css'

type Props={
 code:string
 state?:NocaStatus
 inventory?:Inventory
 cuda?:CudaInventory
 options?:NocaOptions
 mayLaunch?:(slot:number)=>boolean
 onOpenComponents?:()=>void
 onDeclineStart?:()=>void
 reviewed?:boolean
 disabled?:boolean
 onBegin?:()=>void|boolean
 onComplete?:()=>unknown
}
const linux=(code:string)=>code.startsWith('noca')
// Keep the archive-only Basalt choice when reopening an active transfer.
export const setupTarget=(code:string)=>linux(code)?'noca':code

// Shared by the Components card and shortcuts in other views. A shortcut can
// supply its own live readings instead of creating a second polling loop.
export function SetupAction({code,state,inventory,cuda,options,mayLaunch,disabled,onBegin,onComplete,onOpenComponents,onDeclineStart,reviewed}:Props){
 const s=useStateData(),sys=telemetry.use().at(-1),page=route.use().view
 const notice=useId()
 const task=useSetup(),halt=stopping.use()>0
 const [readings,set]=useState<{key:string;inv:Inventory;noca?:NocaStatus}>()
 const [error,warn]=useState(''),[revision,reload]=useState(0)
 const key=JSON.stringify([s.profile.id,s.project,s.chat,code,revision])
 const needsNoca=linux(code)&&!state,needsInv=!inventory
 useEffect(()=>{
  if(!needsInv&&!needsNoca)return
  let live=true
  warn('')
  async function load(){
   try{
    const inv=needsInv?await api<Inventory>('component.status'):inventory!
    const noca=needsNoca&&live?await api<NocaStatus>('noca.status'):undefined
    if(live){set({key,inv,noca});warn('')}
   }catch(e){if(live){set(undefined);warn(String(e))}}
  }
  void load()
  return ()=>{live=false}
 },[key,needsInv,needsNoca,task?.finished])
 const local=readings?.key===key?readings:undefined
 const inv=inventory||local?.inv,noca=state||local?.noca
 function openComponents(){
   if(onOpenComponents)return onOpenComponents()
   if(code==='noca'&&options?.launch!==undefined)return nocaSetup('noca',{kind:'desktop',slot:options.launch})
   go('components',setupTarget(code))
 }
 const link=<Button data-setup-link={code} onClick={openComponents}>
   {tr('Apri componenti')}<ArrowRight size={16}/></Button>
 if(!inv||linux(code)&&!noca)return error?<><small role="alert">{tr(error)}</small>
   <Button onClick={()=>reload(v=>v+1)}>{tr('Aggiorna')}</Button>{page!=='components'&&link}</>:
   <small role="status">{tr('Verifica in corso')}</small>
 const launch=options?.launch
 if(code==='noca'&&launch===undefined&&noca&&nocaControls(noca,'','','').ready){
  return page==='noca'?<small>{tr('Sessione WSL aperta')}</small>:
   <Button primary data-setup-open="noca" onClick={()=>go('noca')}>{tr('Gestisci NOCA')}<ArrowRight size={16}/></Button>
 }
 const active=task&&!task.finished
 if(active&&task.plan.code===code)return <small role="status">{tr('Operazione in corso')}</small>
 let plan:SetupPlan|undefined,problem=''
 try{
  plan=planSetup(code,{s,inv,noca,cuda,diskFree:sys?.diskFree},options)
  reviewScope(s,plan)
 }catch(e){problem=e instanceof Error?e.message:String(e)}
 if(problem===windows&&page!=='components')return <><small>{tr(windows)}</small>{link}</>
 const method=plan?.method,files=plan?.files||[]
 const download=files.some(f=>!f.ready)
 const busy=files.some(f=>f.receipt&&['queued','running','checking'].includes(f.receipt.state))
 const resume=download&&interruptedGroup(s,task)===code
 // A stopped multi-file setup has lost its approval. A shortcut or a card
 // can reopen the list, but only that fresh review can enqueue the group.
 if(resume&&!reviewed&&!busy)return <Button data-setup-review={code} disabled={disabled||halt}
   onClick={()=>followBasalt('components','review:'+code)}>{tr('Rivedi installazione')}<ArrowRight size={16}/></Button>
 // The artifact type is known even if a prerequisite prevents planning.
 // Never suggest that an external installer can run inside EDEN.
 const title=resume?'Riprendi e configura':launch!==undefined?'Prepara e avvia desktop {n}':code==='strata'?'Scarica installer':code==='basalt-zip'?'Scarica ZIP':
   method==='noca.start'?'Avvia NOCA':code==='noca-agent'?noca?.record.agent?'Verifica agente':'Scarica agente':
   code==='noca-repair'?'Ripara ambiente':code==='noca'?download?'Scarica e configura NOCA':'Configura NOCA':
   method==='files'?code===voiceKit?'Ripristina file audio':'Scarica':
   download?'Scarica e configura':code==='basalt'||code==='omnivision'||code===voiceKit?'Verifica e installa':'Installa e verifica'
 const reason=s.stopped?'Arresto globale attivo':s.paused?'Coda in pausa. Riprendi manualmente i lavori interrotti.':
   plan?.online&&s.profile.offline?'Solo locale attivo':problem
 const noAction=!!(disabled||halt||active||reason||busy||!plan||method==='files'&&!download)
 // Only the plain start requested in Chat may offer a yes/no choice.
 // A changed plan must render its own setup or download control instead.
 const directStart=!!onDeclineStart&&code==='noca'&&method==='noca.start'&&!options&&!plan?.extras&&!download&&!busy
 const run=async()=>{
  const origin=route.get()
  if(!plan||noAction||onBegin?.()===false)return false
  const outcome=await beginSetup(plan,mayLaunch)
  // An interrupted setup may still have installed files. Refresh only
  // the original view and never report a declined click as completion.
  if(outcome==='declined'||origin!==route.get()||!sameScope(current(),plan.scope))return false
  reload(v=>v+1)
  await onComplete?.()
  return outcome==='success'
 }
 const control=busy?<Button onClick={()=>go('downloads')}>{tr('Vedi download')}<ArrowRight size={16}/></Button>:
   <Button primary data-setup-action={code} disabled={noAction} onClick={run}>
    {download?<Download size={17}/>:<PackageCheck size={17}/>}
    {directStart?tr('Sì, avvia'):launch!==undefined?tr(title,{n:launch}):tr(title)}{download&&plan&&plan.bytes>0?' · '+(linux(code)?tr('File iniziali · {size}',{size:formatBytes(plan.bytes)}):formatBytes(plan.bytes)):''}
   </Button>
 return <>
  {linux(code)&&code!=='noca-agent'&&method!=='noca.desktop'&&<small className="setup-notice" id={directStart?notice:undefined}>{tr(method==='noca.start'?
    'Riattiva i servizi Linux e il gateway OpenShell. Il gateway può verificare e scaricare i propri componenti.':
    'EDEN installa Ubuntu, Docker e OpenShell in WSL2 e avvia i servizi. Servono Internet e diversi GB. L’agente NVIDIA è facoltativo.')}</small>}
  {launch!==undefined&&<>
   <small className="setup-notice">{tr('Se manca, EDEN scarica da Docker e Ubuntu l’immagine condivisa. Riserva 3 GB sul disco. Si avvierà solo il desktop {n}, senza mostrare lo schermo o attivare l’agente.',{n:launch})}</small>
   <LaunchNotice/>
  </>}
  {directStart?<div className="inline wrap" role="group" data-noca-confirm="start" aria-label={tr('Avvia NOCA')} aria-describedby={notice}>
    <strong>{tr('Confermi?')}</strong>
    <div className="noca-decisions">
      <Button data-noca-decline="start" onClick={onDeclineStart}>{tr('No')}</Button>
      {control}
    </div>
  </div>:control}
  {reason&&!active&&<small className="setup-notice">{tr(reason)}</small>}
 </>
}

function LaunchNotice(){
 return <small className="setup-notice" data-setup-launch-notice="">{tr('Se cambi pagina o riduci la finestra, annulli l’avvio in attesa. La preparazione può continuare.')}</small>
}

export function SetupProgress(){
 const task=useSetup(),s=useStateData(),page=route.use()
 if(!task||!sameScope(s,task.plan.scope))return null
 const {plan,work,finished}=task,target=setupTarget(plan.code)
 if(finished==='success')return null
 const review=interruptedGroup(s,task)
 const waiting=review&&s.transfers.some(t=>busyStates.includes(t.state)&&plan.files.some(f=>f.pin.id===t.id))
 // The numbered start belongs to the originating page. A setup shortcut
 // that navigates away from it would revoke the pending launch.
 const pendingLaunch=!finished&&plan.extras?.launch!==undefined
 const extra=work.phase==='desktops'||work.phase==='launch'?'Desktop Linux temporanei':work.phase==='agent'?'Agente NVIDIA':''
 const info=task.message|| (task.stopping?'Interruzione in corso':work.phase==='download'?'Download':
    work.phase==='desktops'?'Preparazione dei desktop in corso…':work.phase==='agent'?'Preparazione e verifica dell’agente…':
    work.phase==='install'?'Configurazione in corso':'Verifica in corso')
 return <aside className="setup-progress" data-setup-progress={plan.code} aria-label={tr('Componenti')}>
  {!finished&&<LoaderCircle className="spin" size={17}/>}
  <div className="grow">
   <span role={finished?'alert':'status'}><strong>{plan.name}{finished&&extra?' · '+tr(extra):''}</strong> · {!finished&&work.phase==='launch'?
     tr('Avvio del desktop {n}…',{n:plan.extras!.launch!}):tr(info)}</span>
   {finished&&extra&&<small>{tr('Controlla la sessione in Componenti → NVIDIA NOCA. Le opzioni rimaste richiedono una nuova conferma.')}</small>}
   {review&&<small>{tr(waiting?'Attendi la fine dei trasferimenti prima di rivedere il gruppo.':
     'I comandi nella coda riguardano un file alla volta. Per installare il gruppo, rivedi e conferma l’elenco.')}</small>}
   {pendingLaunch&&!task.stopping&&work.phase!=='launch'&&<LaunchNotice/>}
   {work.phase==='download'&&!finished&&<>
    <progress aria-label={tr('Download')} max={plan.bytes||1}
      value={plan.bytes?Math.max(0,plan.bytes-work.remaining):undefined}/>
    <small>{work.ready} / {work.total} {tr('file')} · {tr('{size} rimanenti',{size:formatBytes(work.remaining)})}</small>
   </>}
  </div>
  {review?<Button className="small" data-review-group={review} disabled={!!waiting}
    onClick={()=>followBasalt('components','review:'+review)}>{tr('Rivedi installazione')}</Button>:
    !pendingLaunch&&page.view!=='components'&&<Button className="small" onClick={()=>go('components',target)}>{tr('Componenti')}</Button>}
  {finished?<Button className="icon" label={tr('Chiudi')} onClick={closeSetup}><X size={16}/></Button>:
   work.phase!=='launch'&&(work.phase!=='verify'||plan.extras)&&!(plan.method==='cuda.install'&&work.phase==='install')&&
     <Button className="small" disabled={task.stopping} onClick={stopSetup}><Square size={15}/>{tr('Interrompi')}</Button>}
 </aside>
}
