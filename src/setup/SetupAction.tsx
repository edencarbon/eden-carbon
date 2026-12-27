import {useEffect,useState} from 'react'
import {ArrowRight,Download,LoaderCircle,PackageCheck,Square,X} from 'lucide-react'
import {api,current,formatBytes,go,route,stopping,telemetry,useStateData} from '../client'
import {tr} from '../i18n'
import type {NocaStatus} from '../noca-state'
import {nocaControls} from '../noca-state'
import type {Inventory} from '../package-state'
import {Button} from '../ui'
import {planSetup,reviewScope,sameScope,windows,type CudaInventory,type NocaOptions,type SetupPlan} from './plan'
import {beginSetup,closeSetup,stopSetup,useSetup} from './service'
import './setup.css'

type Props={
 code:string
 state?:NocaStatus
 inventory?:Inventory
 cuda?:CudaInventory
 options?:NocaOptions
 mayLaunch?:(slot:number)=>boolean
 disabled?:boolean
 onBegin?:()=>void
 onComplete?:()=>unknown
}
const linux=(code:string)=>code.startsWith('noca')
export const setupTarget=(code:string)=>linux(code)?'noca':code==='basalt-zip'?'basalt':code

// Shared by the Components card and shortcuts in other views. A shortcut can
// supply its own live readings instead of creating a second polling loop.
export function SetupAction({code,state,inventory,cuda,options,mayLaunch,disabled,onBegin,onComplete}:Props){
 const s=useStateData(),sys=telemetry.use().at(-1),page=route.use().view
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
 const link=<Button data-setup-link={code} onClick={()=>go('components',setupTarget(code))}>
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
 // The artifact type is known even if a prerequisite prevents planning.
 // Never suggest that an external installer can run inside EDEN.
 const title=launch!==undefined?'Prepara e avvia desktop {n}':code==='strata'?'Scarica installer':code==='basalt-zip'?'Scarica ZIP':
   method==='noca.start'?'Avvia NOCA':code==='noca-agent'?noca?.record.agent?'Verifica agente':'Scarica agente':
   code==='noca-repair'?'Ripara ambiente':code==='noca'?download?'Scarica e configura NOCA':'Configura NOCA':
   method==='files'?'Scarica':
   download?'Scarica e configura':code==='basalt'||code==='omnivision'?'Verifica e installa':'Installa e verifica'
 const reason=s.stopped?'Arresto globale attivo':s.paused?'Coda in pausa. Riprendi manualmente i lavori interrotti.':
   plan?.online&&s.profile.offline?'Solo locale attivo':problem
 const noAction=!!(disabled||halt||active||reason||busy||!plan||method==='files'&&!download)
 const run=async()=>{
  if(!plan||noAction)return
  onBegin?.()
  await beginSetup(plan,mayLaunch)
  if(!sameScope(current(),plan.scope))return
  reload(v=>v+1)
  await onComplete?.()
 }
 return <>
  {linux(code)&&code!=='noca-agent'&&method!=='noca.desktop'&&<small className="setup-notice">{tr(method==='noca.start'?
    'Riattiva i servizi Linux e il gateway OpenShell. Il gateway può verificare e scaricare i propri componenti.':
    'EDEN installa Ubuntu, Docker e OpenShell in WSL2 e avvia i servizi. Servono Internet e diversi GB. L’agente NVIDIA è facoltativo.')}</small>}
  {launch!==undefined&&<small className="setup-notice">{tr('Se manca, EDEN scarica da Docker e Ubuntu l’immagine condivisa. Riserva 3 GB sul disco. Si avvierà solo il desktop {n}, senza mostrare lo schermo o attivare l’agente.',{n:launch})}</small>}
  {busy?<Button onClick={()=>go('downloads')}>{tr('Vedi download')}<ArrowRight size={16}/></Button>:
   <Button primary data-setup-action={code} disabled={noAction} onClick={run}>
    {download?<Download size={17}/>:<PackageCheck size={17}/>}
    {launch!==undefined?tr(title,{n:launch}):tr(title)}{download&&plan&&plan.bytes>0?' · '+(linux(code)?tr('File iniziali · {size}',{size:formatBytes(plan.bytes)}):formatBytes(plan.bytes)):''}
   </Button>}
  {reason&&!active&&<small className="setup-notice">{tr(reason)}</small>}
 </>
}

export function SetupProgress(){
 const task=useSetup(),s=useStateData(),page=route.use()
 if(!task||!sameScope(s,task.plan.scope))return null
 const {plan,work,finished}=task,target=setupTarget(plan.code)
 if(finished==='success')return null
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
   {work.phase==='download'&&!finished&&<>
    <progress aria-label={tr('Download')} max={plan.bytes||1}
      value={plan.bytes?Math.max(0,plan.bytes-work.remaining):undefined}/>
    <small>{work.ready} / {work.total} {tr('file')} · {tr('{size} rimanenti',{size:formatBytes(work.remaining)})}</small>
   </>}
  </div>
  {page.view!=='components'&&<Button className="small" onClick={()=>go('components',target)}>{tr('Componenti')}</Button>}
  {finished?<Button className="icon" label={tr('Chiudi')} onClick={closeSetup}><X size={16}/></Button>:
   work.phase!=='launch'&&(work.phase!=='verify'||plan.extras)&&!(plan.method==='cuda.install'&&work.phase==='install')&&
     <Button className="small" disabled={task.stopping} onClick={stopSetup}><Square size={15}/>{tr('Interrompi')}</Button>}
 </aside>
}
