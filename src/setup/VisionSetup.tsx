import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ArrowRight,Download,Eye,RefreshCw,Scan,Search} from 'lucide-react'
import {api,current,formatBytes,go,modal,open,refresh,route,statusLabel,stopping,telemetry,useStateData} from '../client'
import {tr,userLabel} from '../i18n'
import {openPersonalProfile} from '../ProfileSwitcher'
import {usePreparation} from '../continuity'
import {useAgentVisit} from '../agents-guide/modelVisit'
import {omniRuntimeState} from '../model-library/logic'
import type {Inventory} from '../package-state'
import {Button} from '../ui'
import {useSetup} from './service'
import {enoughSpace,order,readVision,staleVision,visionError,visionKey,visionOrder,visionSources,visionStep,visionTTL,
 type Engine,type Group,type Manifest} from './vision'
import {VisionReview} from './VisionReview'
import {visionProgress,visionTransferEngine,type VisionProgress} from './vision-live'
import './vision-setup.css'

const labels={
 missing:'Da scaricare',present:'Presente · da verificare',restore:'Da ripristinare',busy:'In corso',review:'File da controllare',
}
const title={qwen:'Descrivi l’immagine',omni:'Rileva icone e indicatori'}
const models={qwen:'Qwen3-VL · 4B',omni:'OmniParser V2'}
export const visionSummary='Prepara Qwen3-VL per le immagini e OmniParser per pulsanti e HUD.'
type Summary={key:string;started:number;value:Manifest}
type Runtime=ReturnType<typeof omniRuntimeState>
type Choice={engine:Engine;group?:Group;runtime:Runtime;blocked:boolean;review:(value:Engine)=>void;
 progress:VisionProgress;inspect:()=>Promise<void>}

function fileLabel(state:Group['files'][number]['state']|undefined,file:VisionProgress['files'][number]){
 if(state&&state!=='busy')return tr(labels[state])
 if(!file.stage||state==='busy'&&['cancelled','done','removed'].includes(file.stage)){
  return tr(state?labels[state]:'Da verificare')
 }
 if(file.stage==='done')return tr('Scaricato · da verificare')
 if(file.stage==='checking')return tr('Verifica in corso')
 return statusLabel(file.stage)+(file.stage==='running'?' · '+file.percent+'%':'')
}
const messages={
 queued:'Download in coda',running:'Download in corso',checking:'Verifica in corso',
 paused:'Download in pausa. Apri Download per riprenderlo.',
 error:'Download non riuscito. Apri Download per controllare il file.',
 done:'Download completato. Controlla i file locali per continuare.',
 partial:'Controlla se entrambi i file di Qwen3-VL sono presenti.',
 cancelled:'Download annullato. Controlla i file locali per ricominciare.',
 removed:'File rimosso. Controlla i file locali per ripristinarlo.',
 unknown:'Stato da aggiornare. Apri Download o controlla i file locali.',
}
function VisionChoice({engine,group,runtime,blocked,review,progress,inspect}:Choice){
 const hud=engine==='omni'
 const Icon=hud?Scan:Eye
 const step=group&&visionStep(group)
 const target=hud?'vision:hud':'vision:general'
 const bytes=group?.files.filter(file=>file.state==='missing').reduce((n,f)=>n+f.bytes,0)||0
 const open=()=>go('desktop',target)
 const stage=(!step||step==='busy'&&progress.target)?progress.stage:undefined
 const follow=step==='busy'||!!stage&&(!!progress.target||stage==='unknown')
 const action=follow?<Button onClick={()=>go('downloads',progress.target)}>{tr('Vedi download')}<ArrowRight size={17}/></Button>:
  stage?<Button primary onClick={inspect} disabled={blocked}><Search size={17}/>{tr('Controlla i file locali')}</Button>:
  step==='review'?<Button onClick={()=>go('hub','installed')} disabled={blocked}>{tr('I miei modelli')}<ArrowRight size={17}/></Button>:
  step==='restore'?<Button onClick={open} disabled={blocked}>{tr('Ripristina in Visione locale')}<ArrowRight size={17}/></Button>:
  step==='missing'?<Button primary onClick={()=>review(engine)} disabled={blocked}>
   <Download size={17}/>{tr('Rivedi download')} · {formatBytes(bytes)}</Button>:
  step==='present'?hud&&runtime!=='installed'?
   <Button primary onClick={()=>go('components','omnivision')} disabled={blocked}>
    {tr('Apri OmniVision-2 in Componenti')}<ArrowRight size={17}/></Button>:
   <Button primary onClick={open} disabled={blocked}>{tr('Apri Visione locale')}<ArrowRight size={17}/></Button>:null
 return <article className="pkg panel column" data-kit-engine={engine}>
  <h3 className="inline"><Icon size={20} aria-hidden/>{tr(title[engine])}</h3>
  <strong>{models[engine]}</strong>
  <p className="muted">{tr(hud?'Per OmniParser servono il modello ONNX e il runtime verificato da EDEN.':
    'Per Qwen3-VL verifica che il GGUF e il file mmproj siano della stessa revisione.')}</p>
  <ul className="kit-files">
   {visionSources[engine].files.map((file,i)=>{
    const state=group?.files[i].state
    return <li key={file.id}>
     <span>{hud?'ONNX':i===0?'GGUF · Q4_K_M':'mmproj · F16'} · {formatBytes(file.bytes)}</span>
     <small data-kit-file={file.id}>{fileLabel(state,progress.files[i])}</small>
    </li>
   })}
   {hud&&<li><span>OmniVision-2</span>
    <small>{tr(runtime==='installed'?'Installato':runtime==='missing'?'Da configurare':'Da verificare')}</small>
   </li>}
  </ul>
  {stage&&<small role="status" data-kit-progress={stage}>{tr(messages[stage])}</small>}
  {step==='review'&&<small>{tr('Controlla il profilo e i file in I miei modelli, poi riprova.')}</small>}
  {action&&<div className="inline wrap pkg-actions" data-kit-action={step}
   data-kit-follow={stage?(follow?'downloads':'check'):undefined}>{action}</div>}
 </article>
}

export function VisionSetup({inv}:{inv:Inventory}){
 const s=useStateData(),task=useSetup(),halt=stopping.use()>0
 const preparation=usePreparation(),assignment=useAgentVisit(),dialog=modal.use().length>0
 const [summary,set]=useState<Summary>()
 const [review,select]=useState<Engine>()
 const [error,warn]=useState(''),[submitted,track]=useState<string[]>([])
 const [busy,work]=useState(false)
 const version=useRef(0),working=useRef(false),mounted=useRef(false)
 const runtime=omniRuntimeState(inv)
 const disabled=!!(s.paused||s.stopped||halt||inv.stage||task&&!task.finished)
 const key=JSON.stringify([visionKey(s),s.restored,s.personalProfile,s.profile.name,disabled,runtime,inv.installed.omnivision?.hash,inv.installed.omnivision?.version])
 const shown=summary?.key===key?summary:undefined
 const selected=shown?.value.groups.find(group=>group.engine===review)
 const missing=shown?.value.groups.some(group=>visionStep(group)==='missing')
 const canSwitch=!s.restored&&(!!s.personalProfile||!!s.personalCount)&&!preparation&&!assignment
 const direct=!s.personalProfile&&s.personalCount===1
 const transfer=shown?.value.groups.some(group=>visionStep(group)==='busy')||
  s.transfers.some(t=>['queued','running','checking'].includes(t.state)&&visionTransferEngine(t))
 const blocked=disabled||busy||dialog||!!review
 const identity=<strong data-kit-profile-name="">
  {tr(s.restored?'Copia ripristinata':s.personalProfile?'Profilo personale':'Profilo standard')} · <bdi>{userLabel(s.profile.name)}</bdi>
 </strong>
 function clear(){
  version.current++
  select(undefined)
  set(undefined)
 }
 useLayoutEffect(()=>{
  mounted.current=true
  function leave(){if(document.hidden)clear()}
  document.addEventListener('visibilitychange',leave)
  return ()=>{mounted.current=false;version.current++;document.removeEventListener('visibilitychange',leave)}
 },[])
 useLayoutEffect(()=>{
  // Progress invalidates a ticket too. Only interrupt the user with an
  // expiry warning if an approval dialog actually had to be dismissed.
  if(review&&summary&&summary.key!==key)warn(staleVision)
  clear()
 },[key])
 useLayoutEffect(()=>{warn('');track([])},[s.profile.id,s.project,s.chat])
 useEffect(()=>{
  if(!shown)return
  const timer=window.setTimeout(()=>{clear();warn(staleVision)},Math.max(0,shown.started+visionTTL-performance.now()))
  return ()=>window.clearTimeout(timer)
 },[shown])
 function valid(){
  const now=current(),page=route.get()
  return mounted.current&&!document.hidden&&!stopping.get()&&!disabled&&page.view==='components'&&page.target==='vision'&&
   !!now&&visionKey(now)===visionKey(s)
 }
 async function switchProfile(){
  if(!canSwitch||blocked||transfer||working.current||!valid()||current().restored||
   modal.get().length||document.querySelector('dialog[open]'))return
  // Opening a separate profile cannot carry a pending download approval.
  clear();warn('')
  if(!direct||current().personalProfile||current().personalCount!==1){open('profiles');return}
  work(true);working.current=true
  try{await openPersonalProfile()}
  finally{working.current=false;if(mounted.current)work(false)}
 }
 async function inspect(){
  if(!valid()||working.current||review||modal.get().length)return
  clear()
  const marker=version.current,started=performance.now()
  work(true);working.current=true;warn('');track([])
  try{
   const result=await api<unknown>('vision.setupInfo')
   if(marker!==version.current||!valid())return
   if(performance.now()-started>=visionTTL)throw Error(staleVision)
   set({key,started,value:readVision(result,s.profile.id)})
  }catch(error){
   if(marker===version.current&&valid())warn(error instanceof Error&&error.message===staleVision?staleVision:visionError)
  }finally{working.current=false;if(mounted.current)work(false)}
 }
 async function submit(){
  if(!shown||!selected||working.current||modal.get().length)return
  if(!valid()||current().profile.offline||performance.now()-shown.started>=visionTTL){
   clear();warn(staleVision);return
  }
  const request=visionOrder(shown.value,selected.engine)
  if(!enoughSpace(request.bytes,telemetry.get().at(-1)?.diskFree)){clear();warn('Spazio insufficiente');return}
  const owns=()=>mounted.current&&current()?.profile.id===request.profile&&current().project===s.project&&current().chat===s.chat
  // A ticket authorizes a single, exact group. Never retry a partially
  // completed queue or reuse the other group's ticket after submission.
  working.current=true;work(true);clear();warn('')
  try{
   const reply=await api<{queued:number}>('vision.setupQueue',{...request,consent:true,accepted:true})
   if(reply?.queued!==request.files.length)throw Error(staleVision)
   if(owns())track(request.files)
  }catch(error){
   if(owns())warn(error instanceof Error?error.message:String(error))
  }finally{
   await refresh().catch(()=>{})
   working.current=false
   if(mounted.current)work(false)
  }
 }
 return <section className="kit-vision" data-kit-vision="" aria-labelledby="kit-vision-heading">
  <header>
   <h2 id="kit-vision-heading">{tr('Visione locale')}</h2>
   <small>{tr('Il controllo legge solo lo stato dei file sul PC. Nessuna cattura o connessione a Internet.')}</small>
  </header>
  <div className="kit-profile inline spread wrap" data-kit-profile="">
   <div className="kit-profile-info">{identity}
    <small>{tr(s.restored?'Questa copia ripristinata usa soltanto il suo profilo.':
     missing&&canSwitch&&!transfer?'Mancano file in questo profilo. Prima di scaricarli, controlla se li hai già in un altro profilo.':
     'EDEN cerca i file solo in questo profilo.')}</small>
   </div>
   <div className="inline wrap pkg-actions">
    {canSwitch&&<Button className="small plain" data-kit-switch="" onClick={switchProfile} disabled={blocked||transfer}>
     {tr(direct?'Apri profilo personale':!s.personalProfile&&s.personalCount?'Scegli un profilo':'Cambia profilo')}
     <ArrowRight size={16} aria-hidden/>
    </Button>}
    <Button primary={!shown} data-kit-check="" onClick={inspect} disabled={blocked}>
     {shown?<RefreshCw size={17}/>:<Search size={17}/>}{tr(shown?'Aggiorna':'Controlla i file locali')}
    </Button>
   </div>
  </div>
  {error&&<p role="alert">{tr(error)}</p>}
  {s.profile.offline&&<small>{tr('Solo locale è attivo. Per scaricare, disattivalo in Impostazioni → Connessioni.')}</small>}
  <div className="kit-choices">{order.map(engine=><VisionChoice key={engine} engine={engine}
    group={shown?.value.groups.find(row=>row.engine===engine)} runtime={runtime}
    blocked={blocked} review={select} inspect={inspect}
    progress={visionProgress(engine,s.transfers,busy?[]:submitted)}/>)}</div>
  {selected&&<VisionReview key={selected.engine} group={selected} disabled={disabled||busy||dialog} close={clear} submit={submit}
   destination={<div className="kit-profile-info" data-kit-destination="">
    <small>{tr('Destinazione')}</small>{identity}
    <small>{tr(canSwitch&&!transfer?'Per controllare un altro profilo, annulla e torna a Visione locale.':
     'I file verranno salvati in questo profilo.')}</small>
   </div>}/>}
 </section>
}
