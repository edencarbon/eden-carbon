import ComfyPack from './studio/comfypack'
import {usePreparation} from './continuity'
import {useCallback,useEffect,useId,useLayoutEffect,useRef,useState,useSyncExternalStore,type ReactNode} from 'react'
import {ArrowLeft,ArrowRight,AudioLines,Boxes,Brain,Check,ChevronRight,CodeXml,Cpu,Download,FileVideo,FolderOpen,Gpu,Layers,LoaderCircle,Monitor,RefreshCw,ScanEye,Server,ShieldAlert,ShieldCheck,Square,Trash2,type LucideIcon} from 'lucide-react'
import {activeChat,api,basaltChecks,change,confirmAction,current,fail,formatBytes,go,notify,open,refresh,route,stopping,telemetry,useStateData} from './client'
import {Button,Dialog,PageHead,SearchBox,Tabs} from './ui'
import {CudaComponents} from './Engines'
import {NocaComponents} from './setup/NocaComponents'
import {followBasalt} from './noca/SetupReturn'
import {SetupAction} from './setup/SetupAction'
import {PackageFiles} from './setup/PackageFiles'
import {LocalPackages} from './setup/LocalPackages'
import {voiceKit,voiceTitle} from './setup/voice-kit'
import {VoiceKit,voiceSummary} from './setup/VoiceKit'
import {useTurboReady} from './setup/useTurboReady'
import {VisionSetup,visionSummary} from './setup/VisionSetup'
import {visionProgress} from './setup/vision-live'
import {useSetup} from './setup/service'
import {basaltVersion,busyStates,changed as setupChanged,extraction,interruptedGroup,localPackageChecks,planSetup,reviewScope,runtimes,sameScope,visionBlocked,visionRecovery} from './setup/plan'
import {componentMatcher,dependencyMatch,setupAliases} from './setup/find'
import {memoryAccess,memoryRoute,offerMemory} from './recall/access'
import {Requirements} from './Home'
import {tr} from './i18n'
import {packageState,type Inventory} from './package-state'
import {HardwareHint} from './engineguide/Guide'
import {engineForPackage} from './engineguide/logic'
import './packages.css'
// Round up to a whole MB so the displayed minimum is never too small.
const needed=(bytes:number)=>formatBytes(Math.ceil(bytes/1e6)*1e6,3)
const basaltFolder='Basalt-'+basaltVersion
const category={
 'Ambienti':['python','torch-cpu','torch-cu130','ffmpeg',voiceKit,'whisper','omnivision','recall-e5'],
 'Motori':['basalt','strata'],
}
// Short labels describe what each package adds. The full vendor name,
// requirements, licence and file list remain in the individual setup.
const guide:Record<string,{icon:LucideIcon;name:string;use:string}>={
 Necessari:{icon:Monitor,name:'Requisiti Windows',use:'Visual C++ x64 · WebView2 · OCR'},
 cuda:{icon:Gpu,name:'CUDA · llama.cpp',use:'Aggiungi il supporto NVIDIA alla chat locale.'},
 noca:{icon:Boxes,name:'NVIDIA NOCA',use:'Prepara gli agenti e i desktop Linux isolati.'},
 vision:{icon:ScanEye,name:'Visione locale',use:visionSummary},
 basalt:{icon:Layers,name:'Basalt',use:'Usa modelli Basalt in chat e con NOCA su NVIDIA Blackwell.'},
 'basalt-zip':{icon:Layers,name:'Basalt · ZIP',use:'Per un server esterno. Estrai lo ZIP e configura Basalt separatamente.'},
 strata:{icon:Server,name:'Strata',use:'Installa Strata in Windows e collega il server locale.'},
 [voiceKit]:{icon:AudioLines,name:'Dettatura e lettura',use:'Detta i messaggi con Whisper Turbo e ascolta le risposte con Kokoro.'},
 whisper:{icon:AudioLines,name:'Whisper Tiny',use:'Usa la dettatura leggera senza scaricare voci.'},
 'whisper-engine':{icon:AudioLines,name:'Motore Whisper',use:'Whisper Turbo è sul PC. Basta ripristinare il motore condiviso. Il modello Tiny è facoltativo.'},
 omnivision:{icon:ScanEye,name:'OmniVision-2 · OmniParser',use:'Riconosci pulsanti e icone. Il modello si sceglie in Visione locale.'},
 'recall-e5':{icon:Brain,name:'Memoria del progetto',use:'Trova le note pertinenti in chat con Multilingual E5.'},
 ffmpeg:{icon:FileVideo,name:'FFmpeg',use:'Strumenti per leggere e convertire audio e video.'},
 python:{icon:CodeXml,name:'Python',use:'Interprete separato per EDEN. PyTorch include già Python.'},
 'torch-cpu':{icon:Cpu,name:'PyTorch · CPU',use:'Per calcoli su CPU. Include Python e tutte le librerie richieste.'},
 'torch-cu130':{icon:Gpu,name:'PyTorch · CUDA 13.0',use:'Calcoli su GPU NVIDIA. Include Python, richiede un driver compatibile con CUDA 13.0.'}
}
const descriptions:Record<string,string>={
 python:'Interprete separato per EDEN. PyTorch include già Python.',
 'torch-cpu':'Per calcoli su CPU. Include Python e tutte le librerie richieste.',
 'torch-cu130':'Per GPU NVIDIA compatibili con CUDA 13.0. Include Python e librerie. Il driver rimane separato.',
 whisper:'Alternativa leggera per la sola dettatura. Whisper Tiny funziona sul PC anche senza Internet.',
 omnivision:'Motore CPU per rilevare icone e pulsanti con OmniParser. Il modello ONNX si scarica a parte.',
 'recall-e5':'Memoria multilingue su CPU. Crea un indice dalle note del progetto in Chat o Squadra parallela.',
 ffmpeg:'Strumenti per leggere e convertire audio e video.',
 noca:'Ubuntu, NVIDIA NOCA e Cosign per una distribuzione WSL2 riservata a EDEN.'
}
export function useInventory({pauseWhenIdle=false}={}){
 const s=useStateData(),profile=s.profile.id,task=useSetup()
 const [record,set]=useState<{profile:string;inv:Inventory}>()
 const inv=record?.profile===profile?record.inv:undefined
 // A slow poll started before a verification must not undo the fresh result.
 const issued=useRef(0),pending=useRef(0)
 const applied=useRef<{order:number;profile:string;inv:Inventory}|undefined>(undefined)
 const read=useCallback(async()=>{
  const order=++issued.current
  pending.current=order
  const next=await api<Inventory>('component.status').finally(()=>{
   if(pending.current===order)pending.current=0
  })
  if(current()?.profile.id!==profile)return
  const latest=applied.current
  if(latest&&order<latest.order)return latest.profile===profile?latest.inv:undefined
  applied.current={order,profile,inv:next}
  set(applied.current)
  return next
 },[profile])
 const load=useCallback(async()=>{await read()},[read])
 // Initial, manual, and post-operation reads always take precedence over a tick.
 useEffect(()=>{void load().catch(fail)},[load,task?.finished])
 const stage=!!inv?.stage
 const passive=pauseWhenIdle&&!stage&&!(task&&!task.finished)&&!s.transfers.some(t=>busyStates.includes(t.state))
 useEffect(()=>{
  let timer:number|undefined
  const pause=()=>{window.clearInterval(timer);timer=undefined}
  const idle=()=>passive&&(document.hidden||!document.hasFocus())
  const poll=()=>{
   if(idle())return pause()
   if(!pending.current)void load().catch(()=>{})
  }
  const sync=()=>{
   if(idle())return pause()
   if(timer!==undefined)return
   timer=window.setInterval(poll,stage?700:3500)
   poll()
  }
  // WebView2 can remain visible on a second monitor after losing focus.
  // Visibility and focus may arrive together. Resume with one fresh read.
  if(!idle())timer=window.setInterval(poll,stage?700:3500)
  if(passive){
   window.addEventListener('blur',pause)
   window.addEventListener('focus',sync)
   document.addEventListener('visibilitychange',sync)
  }
  return ()=>{
   pause()
   window.removeEventListener('blur',pause)
   window.removeEventListener('focus',sync)
   document.removeEventListener('visibilitychange',sync)
  }
 },[load,passive,stage])
 return {inv,load,read}
}
type InventoryState=ReturnType<typeof useInventory>
export function InstallBar({status,localMaintenance=false}:{status:InventoryState;localMaintenance?:boolean}){
 const s=useStateData(),task=useSetup(),stage=task&&!task.finished?'':status.inv?.stage
 return <>{stage&&<div className="inline callout wrap" role="status"><LoaderCircle className="spin"/><span className="grow">{tr('Operazione in corso')} · {stage}</span><Button onClick={()=>api('component.stop')}><Square size={16}/>{tr('Interrompi')}</Button></div>}
 {s.stopped?<div className="callout inline wrap" role="status">{tr('Arresto globale attivo')}</div>:
  s.profile.offline&&!localMaintenance&&<div className="callout inline wrap">
   <span className="grow">{tr('Solo locale attivo. Importa una cartella o abilita la rete dal profilo.')}</span>
   <Button onClick={()=>open('profile')}>{tr('Profilo')}</Button>
  </div>}</>
}
async function revealStrata(id:string){
 try{await api('download.folder',{id})}
 catch(error){
   // The shared file hasher reports interruption as an import cancellation.
   const message=error instanceof Error?error.message:String(error)
   notify(message==='Importazione interrotta'?'Verifica annullata.':message,true)
 }
}
function StrataConnection(){
 const {connection:c}=useStateData()
 // The installer can be missing on a PC with a working external server.
 // Only a successful test for this project may identify a live session.
 const tested=c?.engine==='Strata'&&!c.cloud&&!c.pending&&c.tested>0
 return <section className="pkg-inline" data-strata-step="server"
   style={{borderTop:'1px solid var(--line)',paddingTop:'1rem',overflowWrap:'anywhere'}}>
   <div className="inline spread wrap">
     <strong>2 · {tr('Server locale Strata')}</strong>
     {tested&&<small data-strata-status="">{tr(c.active?'Chat collegata':'Prova riuscita')}</small>}
   </div>
   {tested?<small><bdi>{c.model}</bdi> · 127.0.0.1:{c.port}</small>:
     <small>{tr('Apri Strata, carica un modello e avvia il server. Per collegarlo a EDEN servono la porta e l’ID del modello.')}</small>}
   <div className="inline wrap">
     <Button data-connect-engine="Strata" onClick={()=>go('connections','Strata')}>
       {tested?tr('Gestisci connessione'):tr('Collega {service}',{service:'Strata'})} <ArrowRight size={17}/>
     </Button>
   </div>
 </section>
}
function MemoryAction(){
 const s=useStateData(),destination=memoryAccess(s)
 const index=destination==='recall'
 const label=index?'Memoria del progetto':destination==='library'?'Apri Biblioteca':destination==='chat'?'Apri chat':'Connessioni'
 const reason=destination==='library'?'Non ci sono note attive da cercare. Crea una nota nella Biblioteca o riattivane una.':
  destination==='connections'?'Per usare E5 in chat scegli un GGUF locale o Basalt gestito da EDEN.':
  destination==='chat'?'Il servizio è cambiato. Rimuovi il riferimento per sceglierne un altro.':''
 function follow(){
  if(destination!=='recall')return go(destination)
  go('chat',memoryRoute)
  offerMemory(route.get(),s)
 }
 return <>
  {reason&&<small>{tr(reason)}</small>}
  <Button primary data-memory-next={destination} disabled={index&&(s.paused||s.stopped||!!activeChat(s))} onClick={follow}>
   {tr(label)}<ArrowRight size={17}/>
  </Button>
 </>
}
function BasaltRepair({disabled,read,hash,repair}:{
 disabled:boolean;read:InventoryState['read'];hash?:string;repair:()=>Promise<void>
}){
 const s=useStateData(),scope={profile:s.profile.id,project:s.project,chat:s.chat}
 const [review,show]=useState(false),[checking,wait]=useState(false)
 const request=useRef(0),description=useId()
 const title=tr('Ripara file temporanei')
 function close(){
  request.current++
  show(false)
  wait(false)
 }
 useLayoutEffect(()=>{
  if(disabled)close()
  return ()=>{request.current++}
 },[disabled])
 async function confirm(actions:Element|null){
  if(disabled||checking||!review||!sameScope(current(),scope))return
  const order=++request.current,page=route.get()
  wait(true)
  // A review is valid only for this copy and this dialog. Never turn
  // an outdated approval into an installation or a different repair.
  const next=await read().catch(()=>undefined)
  if(order!==request.current)return
  close()
  const state=current()
  if(page!==route.get()||!sameScope(state,scope))return
  if(state.paused||state.stopped||state.managedBusy||stopping.get()||next?.stage||
     next?.basaltIssue!=='cache'||next.installed.basalt?.hash!==hash){
   notify(setupChanged,true)
   return
  }
  await repair()
  // The dialog opener disappears after a successful repair. Keep keyboard
  // focus in this card unless the user has already moved elsewhere.
  requestAnimationFrame(()=>{
   if(!actions?.isConnected||page!==route.get()||!sameScope(current(),scope)||
      document.hidden||!document.hasFocus()||document.activeElement!==document.body||document.querySelector('dialog[open]'))return
   actions.querySelector<HTMLButtonElement>(':scope > [data-basalt-setup]:enabled, :scope > [data-basalt-repair]:enabled')?.focus()
  })
 }
 return <>
  <Button primary data-basalt-repair="" aria-haspopup="dialog" disabled={disabled||checking} onClick={()=>show(true)}>
   <RefreshCw size={17} aria-hidden/>{title}
  </Button>
  {review&&<Dialog title={title} describedBy={description} newNoticesOnly onClose={close} footer={<>
   <Button data-focus="" onClick={close}>{tr('Annulla')}</Button>
   <Button primary disabled={disabled||checking} onClick={e=>confirm(e.currentTarget.closest('.pkg-actions'))}>{tr('Sposta e verifica')}</Button>
  </>}>
   <p id={description}>{tr('EDEN sposta solo i file .pyc riconosciuti in una cartella separata fuori da Basalt, poi verifica di nuovo tutti i file del motore.')}</p>
   <p>{tr('I file vengono conservati. EDEN non scarica nulla e non modifica i modelli.')}</p>
  </Dialog>}
 </>
}
type VisionIssue=NonNullable<Inventory['visionIssue']>
function VisionManualHelp(){
 return <small style={{overflowWrap:'anywhere'}}>{tr('Per reinstallare, sposta al sicuro la cartella OmniVision-2 e il file OmniVision-2.manifest.json, se presenti, poi premi Aggiorna.')}</small>
}
function VisionRecovery({issue,load,locked}:{issue:VisionIssue;load:InventoryState['load'];locked:boolean}){
 const s=useStateData(),scope={profile:s.profile.id,project:s.project,chat:s.chat}
 const [review,show]=useState(false),[busy,wait]=useState(false),[failed,warn]=useState(false)
 const request=useRef(0),halt=stopping.use()>0
 useEffect(()=>()=>{request.current++},[])
 const disabled=locked||busy||halt
 const repair=issue==='script'
 const title=tr('Ripara OmniVision-2')
 const details=tr(repair?'Manca detect.py. EDEN può ricrearlo dopo aver verificato gli altri file.':
  issue==='damaged'?'Alcuni file di OmniVision-2 sono cambiati o non sono leggibili.':
  'La destinazione è occupata. EDEN non riconosce questa copia di OmniVision-2.')
 async function restore(){
  if(disabled||!review||!repair||!sameScope(current(),scope))return
  const serial=++request.current
  wait(true)
  try{
   const inv=await api<Inventory>('component.status')
   if(serial!==request.current)return
   const state=current()
   if(!sameScope(state,scope)||state.paused||state.stopped||stopping.get()||inv.stage||
     visionRecovery(inv)!=='script')throw Error(setupChanged)
   show(false)
   const result=await change('component.install',{code:'omnivision',repair:'script',consent:true})
   if(result!=='OmniVision-2 verificato. Nessun modello avviato.')throw Error(visionBlocked)
   if(sameScope(current(),scope))notify(result)
  }catch(error){
   if(serial===request.current)warn(true)
   throw error
  }finally{
   if(serial===request.current){show(false);wait(false);await load()}
  }
 }
 return <article className="pkg panel column" data-group="omnivision" data-vision-recovery={issue}>
  <div className="inline spread wrap"><h3>OmniVision-2 · OmniParser</h3>
   <span className="pkg-size">{tr('Da verificare')}</span>
  </div>
  <p role="status">{details}</p>
  {(!repair||failed)&&<VisionManualHelp/>}
  <div className="pkg-actions inline wrap">
   {repair&&<Button primary disabled={disabled} onClick={()=>show(true)}><RefreshCw size={17}/>{title}</Button>}
   <Button disabled={disabled} onClick={()=>api('component.folder',{code:'omnivision',consent:true})}>
    <FolderOpen size={17}/>{tr('Apri cartella')}
   </Button>
   <Button disabled={disabled} onClick={load}>{tr('Aggiorna')}</Button>
  </div>
  {review&&<Dialog title={title} onClose={()=>{request.current++;show(false);wait(false)}} footer={<>
   <Button disabled={busy} onClick={()=>show(false)}>{tr('Annulla')}</Button>
   <Button primary disabled={disabled} onClick={restore}>{tr('Ripristina il file mancante')}</Button>
  </>}>
   <p>{details}</p>
   <code>OmniVision-2/detect.py</code>
   <p>{tr('EDEN aggiunge solo questo file se tutto il resto è integro. Nessun download o sovrascrittura. Servono fino a 33 MiB liberi, inclusi 32 MiB di riserva.')}</p>
  </Dialog>}
 </article>
}
// Open the ordinary package details once after an explicit review request.
// The card has now read the latest pins. Opening it never enqueues a file.
function ReviewRequest({take,inspect}:{take:()=>boolean;inspect:()=>void}){
 useEffect(()=>{if(take())inspect()},[take,inspect])
 return null
}
// Use the same two archive receipts as the CUDA detail page. Only the
// explicit device check in that page can tell whether a GPU is usable.
function cudaOverview(s:ReturnType<typeof useStateData>,inv:Inventory|undefined,preparing?:string){
 if(preparing==='cuda')return tr('Configurazione in corso')
 if(!inv)return
 const cuda=inv.cuda
 if(!cuda)return tr('Stato non disponibile')
 if(cuda.cudaIncomplete)return tr('Da ripristinare')
 if(cuda.cuda)return tr('Librerie presenti')
 if(inv.stage)return
 try{
  const {files,bytes,online}=planSetup('cuda',{s,inv,cuda})
  if(!online)return tr('File verificati · da installare')
  if(files.some(f=>f.receipt&&busyStates.includes(f.receipt.state)))return tr('Download in corso')
  if(files.some(f=>!f.ready&&f.receipt?.state==='done'))return tr('Da ripristinare')
  if(!bytes||files.some(f=>f.receipt?.state==='error'))return tr('Da verificare')
  if(files.some(f=>f.receipt?.state==='paused'))return tr('In pausa')
  return tr('Da scaricare · {size}',{size:formatBytes(bytes)})
 }catch{
  return tr('Da verificare')
 }
}
function PackageLine({code,state,open,progress,variant}:{code:string;state?:string;open:()=>void;progress?:number;variant?:'whisper-engine'|'basalt-zip'}){
 const {icon:Icon,name,use}=guide[variant||code]
 const shortcut=['cuda','noca','Necessari','vision'].includes(code)
 return <Button className="pkg-line" onClick={open} data-group={shortcut?undefined:code}
   data-setup-windows={code==='Necessari'?'':undefined} data-setup-vision={code==='vision'?'':undefined}>
  <Icon size={20} aria-hidden/>
  <span className="pkg-line-copy"><strong>{tr(name)}</strong><small>{tr(use)}</small></span>
  {state&&<span className="pkg-line-state">{state}
   {progress!==undefined&&<progress aria-label={tr('Download')} max={1} value={progress}/>}
  </span>}
  <ChevronRight size={17} aria-hidden/>
 </Button>
}
const noSubscription=()=>()=>{}
const noSample=()=>undefined
const latestSample=()=>telemetry.get().at(-1)
export function PackageGroup({status,code,compact=false,turbo,takeReview,overview,basaltMode}:{
 status:InventoryState;code:string;compact?:boolean;turbo?:'hint'|'action';takeReview?:()=>boolean
 overview?:(state:string,progress?:number)=>ReactNode
 basaltMode?:{zip:boolean;choose:(zip:boolean)=>void}
}){
 const s=useStateData(),{inv,load}=status
 const [review,set]=useState<string|null>(null),[busy,start]=useState(false)
 const task=useSetup(),halt=stopping.use()>0
 // List rows only use receipts and transfer progress. Disk and GPU readings
 // belong to the detail panel and the explicit setup review.
 const rowOnly=overview&&!takeReview
 const sys=useSyncExternalStore(rowOnly?noSubscription:telemetry.subscribe,rowOnly?noSample:latestSample)
 const issue=code==='omnivision'&&inv?visionRecovery(inv):undefined
 const [failedVision,markVision]=useState<string>()
 const visionKey=code==='omnivision'&&inv?.installed.omnivision?
  JSON.stringify([s.profile.id,s.project,s.chat,inv.installed.omnivision.hash]):undefined
 const failedCheck=!!visionKey&&failedVision===visionKey
 // Moving a runtime out of or back into Components changes the inventory
 // before the main snapshot. Reconcile once, leaving partial copies alone.
 const runtimeChanged=code==='basalt'&&!!inv&&!inv.stage&&!busy&&!inv.basaltIssue&&
   !!s.managedInstalled!==!!inv.installed.basalt
 useEffect(()=>{if(runtimeChanged)void refresh().catch(()=>{})},[runtimeChanged,s.profile.id])
 useEffect(()=>{markVision(undefined)},[visionKey])
 useEffect(()=>{if(issue)set(null)},[issue])
 if(!inv)return <LoaderCircle className="spin"/>
 const locked=!!inv.stage||busy||s.stopped||s.paused||!!(task&&!task.finished)
 if(issue&&overview)return overview(tr(issue==='script'?'Da ripristinare':'Da verificare'))
 if(issue)return <VisionRecovery key={JSON.stringify([s.profile.id,s.project,s.chat,issue])} issue={issue} load={load} locked={locked}/>
 const basalt=code==='basalt', archive=basalt&&!!basaltMode?.zip, managed=basalt&&!archive
 const vision=code==='omnivision',privateRuntime=managed||vision
 const whisperIssue=code==='whisper'?inv.whisperRepair:undefined
 const engineOnly=!!whisperIssue
 const group=packageState(inv,code,s.transfers,archive||engineOnly?'archive':'group')
 const pin=inv.items.find(x=>x.code===code)
 if(!group||!pin)return compact||overview?null:<p role="status">{tr('Dati del componente incompleti. Aggiorna l’elenco per riprovare.')}</p>
 const engine=engineForPackage(code)
 const strata=code==='strata'
 const record=strata||archive?undefined:inv.installed[code]
 const scope={profile:s.profile.id,project:s.project,chat:s.chat}
 const basaltKey=managed?JSON.stringify([scope,record?.hash]):undefined
 const basaltIssue=managed?inv.basaltIssue:undefined
 const basaltLabel=basaltIssue==='incomplete'?'Da verificare':'Verifica non riuscita'
 const installed=!!record||managed&&(!!s.managedInstalled||!!basaltIssue)
 const basaltHelp=basaltIssue==='incomplete'?
   'L’installazione di Basalt è incompleta. Controlla la cartella Componenti, poi ripeti la verifica.':
   basaltIssue==='cache'?
   'File temporanei di Python bloccano Basalt. Puoi spostarli e verificare di nuovo il motore.':
   basaltIssue?'Verifica i file di Basalt prima di riprovare. Se il problema persiste, controlla la cartella del motore.':
   'Per usare Basalt scegli un modello in Connessioni. Puoi verificare il motore anche senza gli archivi.'
 const {files,missing,running,retry,done,size}=group
 const blocked=group.blocked||whisperIssue==='blocked'
 const needsInstall=!installed&&!archive&&runtimes.includes(code)
 const unpack=needsInstall?extraction[code]||0:0
 const filesLabel=needsInstall?'File verificati · da installare':'File verificati'
 const required=size-done+unpack
 if(overview&&!takeReview){
  // Installer receipts and checked archives are not running engines.
  const c=s.connection
  const linked=strata&&c?.engine==='Strata'&&!c.cloud&&!c.pending&&c.tested>0
  const currentSetup=task&&!task.finished&&sameScope(s,task.plan.scope)&&task.plan.code===(archive?'basalt-zip':code)
  const state=currentSetup?tr('Configurazione in corso'):
    linked?tr(c.active?'Chat collegata':'Prova riuscita'):
    basaltIssue?tr(basaltLabel):installed?tr('Installato'):blocked?tr('Da verificare'):
    running?tr('In corso'):!archive&&interruptedGroup(s,task)===code?tr('Rivedi installazione'):
    retry||whisperIssue?tr('Da ripristinare'):
    !missing.length?tr(strata?'Installer scaricato':filesLabel):
    turbo&&code==='whisper'?tr('Tiny facoltativo'):
    done>=size?tr('Da verificare'):
    tr('Da scaricare · {size}',{size:formatBytes(size-done)})
  return overview(state,!installed&&!linked&&missing.length&&size>done&&(running||done>0)?done/size:undefined)
 }
 const minimum=unpack>0&&<small data-setup-space={required} data-basalt-space={managed?required:undefined} data-vision-space={vision?required:undefined}>
   {tr('Spazio libero richiesto')} · {needed(required)}
 </small>
 const resuming=!archive&&interruptedGroup(s,task)===code
 const selection=JSON.stringify([s.profile.id,s.project,s.chat,code,archive,installed,whisperIssue,
   files.map(f=>[f.pin.id,f.pin.bytes,f.pin.revision,f.pin.license,f.pin.source,f.ready,f.problem,resuming&&f.done])])
 const changed=review!==null&&review!==selection
 const inspect=()=>set(selection)
 const title=turbo?'Whisper Tiny':engineOnly?tr('Motore Whisper'):code==='noca'?tr('Pacchetti NOCA'):basalt?'Basalt':vision?'OmniVision-2 · OmniParser':pin.name
 const runnable=!installed&&!blocked&&code!=='noca'&&(!!missing.length||runtimes.includes(code)&&!archive)
 const setup={code:archive?'basalt-zip':code,inventory:inv,disabled:locked,onComplete:load}
 // Weights always have their own source and consent review, including the
 // Tiny file paired with Whisper. They are never dependencies of an engine.
 const weight=code==='whisper'||code==='recall-e5'
 const weightBlocked=locked||running||s.profile.offline||sys?.diskFree!=null&&sys.diskFree<size-done
 const awaitingCheck=!installed&&!running&&!blocked&&!!missing.length&&done===size
 const canCheckLocal=awaitingCheck&&localPackageChecks(s,inv).some(({pin})=>missing.some(file=>file.id===pin.id))
 const weightLabel=done>=size?tr(running?'In corso':'Riprendi'):
   tr(turbo?'Scarica Whisper Tiny':retry?'Scarica di nuovo':'Scarica')+' · '+formatBytes(size-done)
 const canReviewWhisper=code==='whisper'&&runnable&&!weightBlocked
 const tinyFilesReady=code==='whisper'&&!engineOnly&&!turbo&&group.complete&&
   files.some(f=>f.pin.code==='whisper')&&files.some(f=>f.pin.code==='whisper-tiny')
 async function queueWeights(){
  if(!inv||!weight||weightBlocked||!runnable||!review||changed)return
  const plan=planSetup(engineOnly?'whisper-engine':code,{s,inv,diskFree:sys?.diskFree})
  start(true)
  try{
   if(code==='whisper'){
    const latest=await api<Inventory>('component.status')
    reviewScope(current(),plan)
    if(latest.whisperRepair!==whisperIssue) {
     await load()
     notify('I file da scaricare sono cambiati. Aggiorna la selezione prima di confermare.',true)
     return
    }
    const check=planSetup(plan.code,{s:current(),inv:latest,diskFree:telemetry.get().at(-1)?.diskFree})
    if(plan.signature!==check.signature||plan.bytes!==check.bytes||check.files.some((f,i)=>f.ready!==plan.files[i].ready)){
     await load()
     notify('I file da scaricare sono cambiati. Aggiorna la selezione prima di confermare.',true)
     return
    }
   }
   for(const file of plan.files){
    if(file.ready)continue
    reviewScope(current(),plan)
    if(stopping.get())return
    await api('download.start',{id:file.pin.id,consent:true})
   }
  }finally{start(false);await refresh()}
  set(null);notify('Download in coda')
 }
 const warning=blocked?tr('Controlla i file indicati nei dettagli. EDEN non sovrascrive i file diversi o non accessibili.')
   :retry?tr('Mancano file già scaricati. Scarica solo quelli mancanti oppure importa la cartella.'):''
 async function verifyBasalt(repair=false){
   const state=current()
   if(!managed||locked||!sameScope(state,scope)||state.paused||state.stopped||stopping.get()||
      repair&&(basaltIssue!=='cache'||state.managedBusy))return
   start(true)
   try{
    const args={code:'basalt',consent:true,project:state.project,chat:state.chat}
    const outcome=await (repair?change('component.install',{...args,repair:'cache'}):change('component.verify',args))
      .then(()=>'done',error=>(error instanceof Error?error.message:error)==='Verifica interrotta'?'interrupted':'failed')
    if(current()?.profile.id===scope.profile)basaltChecks.set(basaltChecks.get()+1)
    if(!sameScope(current(),scope))return
    // The local inventory is authoritative even when the reply is lost.
    // Never use a receipt or a success string alone as proof of integrity.
    const latest=await status.read().catch(()=>undefined)
    if(!sameScope(current(),scope))return
    if(outcome==='interrupted')notify('Verifica interrotta',true)
    else if(!latest)notify('Stato non disponibile',true)
    else if(outcome==='done'&&latest.installed.basalt?.version===basaltVersion&&!latest.basaltIssue)notify('Componente verificato')
    else if(repair||!latest.basaltIssue)notify('Verifica non riuscita',true)
   }finally{start(false)}
 }
 async function run(method:string){
   start(true)
   try{
    const reply=await change('component.'+method,{code,consent:true,...((archive||engineOnly)&&method==='import'?{onlyArchive:true}:{})})
    if(method==='import'&&reply===null)return
    if(vision&&method==='verify')markVision(undefined)
    if(method==='verify')notify(privateRuntime?'Componente verificato':String(reply))
    else if(method==='import'&&Array.isArray(reply)&&reply.length<files.length)notify('Importazione parziale. Mancano ancora alcuni file.')
    else notify(method==='remove'?'Componente rimosso':method==='install'?'Componente verificato':'Pacchetti importati')
   }catch(error){
    if(vision&&method==='verify')markVision(visionKey)
    throw error
   }finally{start(false);await load()}
 }
 return <article className={compact?'pkg-inline':'pkg panel column'} data-group={code}
   data-whisper-repair={whisperIssue} data-basalt-mode={basalt?(archive?'archive':'managed'):undefined}
   data-basalt-issue={basaltIssue}>
 {takeReview&&runnable&&!running&&<ReviewRequest take={takeReview} inspect={inspect}/>}
 <div className="inline spread wrap"><h3>{title}</h3><span className="pkg-size">
   {managed&&installed&&busy?tr('Verifica in corso'):basaltIssue?<><ShieldAlert size={17} aria-hidden/>{tr(basaltLabel)}</>:
    failedCheck||awaitingCheck?tr('Da verificare'):installed?<>{!vision&&<Check size={17}/>}{tr('Installato')}{privateRuntime&&record?.version?' · '+record.version:''}</>:missing.length?formatBytes(turbo?size-done:size):
     strata?<><Download size={17}/>{tr('Installer scaricato')}</>:<><ShieldCheck size={17}/>{tr(filesLabel)}</>}
 </span></div>
 {basalt&&<>
   <div role="group" aria-label="Basalt" className="tabs pkg-basalt-options">
     <Button aria-pressed={managed} className={managed?'selected':''} disabled={busy}
       onClick={()=>basaltMode?.choose(false)}>{tr('Gestito da EDEN')}</Button>
     <Button aria-pressed={archive} className={archive?'selected':''} disabled={busy}
       onClick={()=>basaltMode?.choose(true)}>{tr('Solo ZIP')}</Button>
   </div>
   <p role={managed&&installed?'status':undefined} className={basaltIssue?'pkg-basalt-help':undefined}>
     {tr(archive?'Per un server esterno. Estrai lo ZIP e configura Basalt separatamente.':
     installed&&busy?'Verifica in corso…':installed?basaltHelp:
     'Per chat, agenti e NOCA. EDEN prepara il motore con le librerie CUDA. Driver e modelli sono separati.')}</p>
   {managed&&!installed&&<small>{tr('EDEN richiede Basalt {version}. Le versioni precedenti restano separate.',{version:basaltVersion})}</small>}
   {s.paused&&<small role="status">{tr(basaltIssue?'Riprendi la coda prima di iniziare':'Riprendi la coda prima di avviare o collegare Basalt.')}</small>}
   {basaltIssue==='cache'&&s.managedBusy&&<small role="status">{tr('Ferma Basalt prima di spostare i file temporanei.')}</small>}
   {basaltIssue==='incomplete'&&<small>{tr('Per reinstallare, sposta al sicuro la cartella {folder} e il file {manifest}, se presenti, poi premi Aggiorna.',
     {folder:basaltFolder,manifest:basaltFolder+'.manifest.json'})}</small>}
 </>}
 {failedCheck&&<><p role="status">{tr(visionBlocked)}</p><VisionManualHelp/></>}
 {turbo?<p data-turbo-ready="" role={turbo==='action'?'status':undefined}>{tr(turbo==='action'?
   'Whisper Turbo è disponibile. In chat scegli «Detta». Whisper Tiny è facoltativo.':
   'Whisper Tiny è un’alternativa leggera e facoltativa a Turbo.')}</p>:
 !failedCheck&&!compact&&!strata&&!basalt&&<p className="muted">{tr(tinyFilesReady?
   'In Chat scegli «Detta». EDEN chiede il consenso prima di attivare il microfono.':engineOnly?
   'Whisper Turbo è sul PC. Basta ripristinare il motore condiviso. Il modello Tiny è facoltativo.':vision&&installed?
   'Apri Visione locale per controllare i componenti e scegliere una sola immagine da analizzare.':
   descriptions[code]||'Pacchetto ufficiale per la GPU indicata. Estrai e avvia separatamente.')}</p>}
 {!!unpack&&<div className="inline spread wrap pkg-basalt-space">
   <small data-basalt-files={managed?'':undefined} data-vision-files={vision?'':undefined}>{tr('File pronti')} · {files.length-missing.length} / {files.length}</small>
   {minimum}
 </div>}
 {engine&&!compact&&<HardwareHint engine={engine} adapters={sys?.adapters||[]} managed={managed}/>}
 {strata&&<section className="pkg-inline" data-strata-step="installer">
   <strong>1 · {tr('Installazione in Windows')}</strong>
   {missing.length===0&&<code dir="ltr" style={{overflowWrap:'anywhere'}}>{pin.file}</code>}
   <small>{tr(missing.length===0?
     'EDEN verifica l’EXE e lo mostra in Esplora file. Per installare Strata, apri il file in Windows.':
     'Il download salva l’EXE. Per installare Strata, aprilo in Windows.')}</small>
   <small>{tr('Hai già installato Strata? Vai al passaggio 2.')}</small>
 </section>}
 {record?.result&&!privateRuntime&&<small>{record.result}</small>}
 {!installed&&warning&&<p role="status" className="callout">{warning}</p>}
 {canCheckLocal&&<small><strong>{tr('Verifica pacchetti')}</strong> · {tr('Controlla il file sul PC e recupera un trasferimento completo senza scaricarlo di nuovo.')}</small>}
 {runnable&&!running&&<small>{tr(canReviewWhisper?
   'Controlla i file e le licenze. Il download parte solo dopo la conferma.':
   'Controlla le licenze in Dettagli prima di procedere.')}</small>}
 {!!done&&!installed&&!!missing.length&&!turbo&&!awaitingCheck&&<div><progress value={done} max={size}/><small>{formatBytes(done)} / {formatBytes(size)}</small></div>}
 <div className="pkg-actions inline wrap">
 {turbo==='action'&&<Button primary data-turbo-chat="" disabled={locked} onClick={()=>go('chat')}>
   {tr('Apri chat')}<ArrowRight size={17}/></Button>}
 {managed&&installed?<>{basaltIssue==='cache'?
   <BasaltRepair key={basaltKey} disabled={locked||halt||!!s.managedBusy} read={status.read} hash={record?.hash}
     repair={()=>verifyBasalt(true)}/>:
   !basaltIssue&&<Button primary data-basalt-setup="" disabled={busy} onClick={()=>followBasalt('connections','managed')}>
    {tr('Gestisci Basalt')}<ArrowRight size={17}/></Button>}
   <Button primary={!!basaltIssue&&basaltIssue!=='cache'} disabled={locked||halt} onClick={()=>verifyBasalt()}>
    <ShieldCheck size={17} aria-hidden/>{tr('Verifica')}</Button></>
 :vision&&installed?<>{failedCheck?
   <Button disabled={locked} onClick={()=>api('component.folder',{code,consent:true})}><FolderOpen size={17}/>{tr('Apri cartella')}</Button>:
   <Button primary data-vision-next="" disabled={locked} onClick={()=>go('desktop','vision:hud')}>
    {tr('Visione locale')}<ArrowRight size={17}/></Button>}
   <Button disabled={locked} onClick={()=>run('verify')}><ShieldCheck size={17}/>{tr('Verifica')}</Button></>
 :record?<><Button primary disabled={locked} onClick={()=>run('verify')}><ShieldCheck size={17}/>{tr('Verifica')}</Button><Button label={tr('Apri cartella')} onClick={()=>api('component.folder',{code,consent:true})}><FolderOpen size={18}/></Button><Button label={tr('Rimuovi componente')} disabled={locked} onClick={()=>confirmAction(tr('Rimuovi componente'),title+' · '+tr('I pacchetti scaricati rimangono disponibili.'),tr('Rimuovi'),()=>run('remove'))}><Trash2 size={17}/></Button></>
 :running?<Button onClick={()=>go('downloads')}>{tr('Vedi download')}<ArrowRight size={17}/></Button>
 :blocked&&engineOnly?<Button disabled={locked} onClick={()=>api('component.folder',{code,consent:true})}><FolderOpen size={17}/>{tr('Apri cartella')}</Button>
 :blocked?<Button disabled={locked} onClick={load}><RefreshCw size={17}/>{tr('Aggiorna')}</Button>
 :runnable?weight?<Button primary={!turbo} disabled={weightBlocked} onClick={inspect} aria-haspopup="dialog"
    hint={canReviewWhisper?tr('Rivedi download'):undefined} data-weight-review={code==='whisper'?code:undefined}>
    <Download size={17}/>{awaitingCheck?tr('Rivedi download'):weightLabel}{canReviewWhisper&&'…'}
   </Button>:
   <SetupAction {...setup}/>
 :code==='whisper'?<>
   {tinyFilesReady&&<Button primary data-tiny-chat="" disabled={locked} onClick={()=>go('chat')}>
     {tr('Apri chat')}<ArrowRight size={17}/>
   </Button>}
   <Button primary={!tinyFilesReady&&turbo!=='action'} onClick={()=>go('voice')}>{tr('Voce locale')}<ArrowRight size={17}/></Button>
  </>
 :code==='recall-e5'?<><MemoryAction/><Button onClick={()=>api('download.folder',{id:pin.id})}><FolderOpen size={17}/>{tr('Mostra file')}</Button></>
 :code==='noca'?(!missing.length&&<span className="muted">{tr('Pronto per la configurazione')}</span>)
 :strata?<Button primary data-strata-reveal="" disabled={locked||s.paused} onClick={()=>revealStrata(pin.id)}>
   <FolderOpen size={17}/>{tr('Verifica e mostra installer')}
 </Button>
 :<Button primary disabled={archive&&locked} onClick={()=>api('download.folder',{id:pin.id})}><FolderOpen size={17}/>{tr('Mostra file')}</Button>}
 {!installed&&!blocked&&!running&&!!missing.length&&
   <Button disabled={locked} onClick={()=>run('import')}><FolderOpen size={17}/>{tr('Importa cartella')}</Button>}
 {archive&&<Button data-connect-engine="Basalt" onClick={()=>go('connections','Basalt')}>{tr('Collega server esterno')}</Button>}
 {!canReviewWhisper&&<Button className="plain" aria-haspopup="dialog" onClick={inspect}>{tr('Dettagli')}</Button>}
 {managed&&installed&&<Button data-basalt-folder="" className="plain small" style={{flexBasis:'auto'}} disabled={locked}
   onClick={()=>api('component.folder',{code:'basalt',consent:true})}>
   <FolderOpen size={17} aria-hidden/>{tr(basaltIssue==='incomplete'?'Apri cartella Componenti':'Mostra Basalt in Esplora file')}
 </Button>}
 </div>
 {strata&&<StrataConnection/>}
 {review!==null&&<Dialog title={basalt?title+' · '+tr(archive?'Solo ZIP':'Gestito da EDEN'):title}
   wide onClose={()=>set(null)} footer={<>
 <Button onClick={()=>set(null)}>{tr('Chiudi')}</Button>
 {/* Refresh and consent must always be independent gestures. */}
 {changed?<Button key="review-refresh" onClick={e=>{e.preventDefault();inspect()}}>{tr('Aggiorna')}</Button>:
   runnable&&(weight?<Button primary key="weight-consent" disabled={weightBlocked} onClick={queueWeights}>{weightLabel}</Button>:
    <SetupAction {...setup} reviewed onBegin={()=>set(null)}/>)}
 </>}>
 {privateRuntime&&installed?<div className="pkg-receipt">
   <p>{tr(vision?descriptions.omnivision:basaltHelp)}</p>
   {record?.version&&<strong>{vision?'ONNX Runtime':'Basalt'} · {record.version}</strong>}
   {/* The Basalt receipt contains EDEN's expected manifest digest even
       when the installed files have not passed the integrity check. */}
   {record?.hash&&<code>{managed?tr('SHA-256 previsto del manifesto'):'SHA-256'} · {record.hash}</code>}
   {managed&&record?.hash&&<small>{tr('Questo valore identifica il manifesto distribuito con EDEN. Usa Verifica per controllare i file installati.')}</small>}
 </div>:<>
 {privateRuntime&&<p>{tr('EDEN verifica ogni SHA-256 e installa il motore nel profilo solo dopo la tua conferma. Nessun driver, download di modelli o avvio automatico.')}</p>}
 {archive&&<p>{tr('Per un server esterno. Estrai lo ZIP e configura Basalt separatamente.')}</p>}
 {engineOnly&&<p>{tr('Whisper Turbo è sul PC. Basta ripristinare il motore condiviso. Il modello Tiny è facoltativo.')}</p>}
 <p>{tr(vision?descriptions.omnivision:runtimes.includes(code)&&!archive?'EDEN estrae i pacchetti in una cartella privata ed esegue un test prima di attivarli. Il sistema resta invariato.':'Controlla origine, versione e licenza. EDEN verifica ogni file prima di renderlo disponibile. Il download non esegue programmi.')}</p>
 {changed&&<p role="alert">{tr('I file da scaricare sono cambiati. Aggiorna la selezione prima di confermare.')}</p>}
 {warning&&<p role="status">{warning}</p>}
 <PackageFiles files={files}/>
 {!!unpack&&<div className="pkg-basalt-space">
   {minimum}
   {managed&&<small>{tr('Oltre ai file mancanti servono {size} per estrarre Basalt.',{size:needed(extraction.basalt)})}</small>}
 </div>}
 <small>{files.length>1&&<>{files.length} {tr('file')} · </>}{formatBytes(size)} · {tr('Spazio libero')} {formatBytes(sys?.diskFree)}</small>
 {sys?.diskFree!=null&&sys.diskFree<required&&<div role="alert">{tr('Spazio insufficiente')}</div>}
 </>}</Dialog>}</article>
}
export default function Packages(){
 const status=useInventory({pauseWhenIdle:true}),page=route.use(),task=useSetup(),s=useStateData()
 const handled=useRef<typeof page|null>(null)
 const requested=page.target?.startsWith('review:')?page.target.slice(7):page.target,inv=status.inv
 const review=page.target?.startsWith('review:')&&requested===interruptedGroup(s,task)?requested:undefined
 const takeReview=()=>{
  if(handled.current===page||route.get()!==page||!review||interruptedGroup(current(),task)!==review)return false
  handled.current=page
  return true
 }
 const all=[...category.Motori,...category.Ambienti]
 const parent=requested&&task&&sameScope(s,task.plan.scope)&&task.finished!=='success'&&
   task.plan.files.some(f=>f.pin.code===requested)&&task.plan.code!=='basalt-zip'?
   task.plan.code:undefined
 const target=requested&&(['ubuntu','cosign','noca-agent','noca-repair'].includes(requested)?'noca':
   requested==='voice'?voiceKit:requested==='whisper-tiny'||requested==='whisper-engine'?'whisper':requested==='basalt-zip'?'basalt':
   all.includes(requested)?requested:parent||all.find(key=>inv?.groups[key]?.includes(requested))||requested)
 const trip=usePreparation()
 const port=trip && trip.kind!=='routine' ? trip.port : undefined
 const tabs=['Tutti',...Object.keys(category),'Necessari']
 // Only explicit catalogue navigation carries the current list and ZIP choice.
 // External links start fresh, including NOCA's managed Basalt setup. Consent
 // and review dialogs always belong to their original package and page.
 type Filter={tab:string;query:string}
 const [browse,setBrowse]=useState<{page:typeof page;scope:string;query:string;zip:boolean;back?:Filter}>()
 const scope=JSON.stringify([s.profile.id,s.project,s.chat])
 const local=browse?.page===page&&browse.scope===scope?browse:undefined
 const query=local?.query??'',zip=local?.zip??(requested==='basalt-zip'),back=local?.back
 const search=(value:string)=>setBrowse({page,scope,query:value,zip,back})
 const basaltMode={zip,choose:(value:boolean)=>setBrowse({page,scope,query,zip:value,back})}
 const text=query.trim().toLowerCase()
 const matches=componentMatcher(text)
 const destination=Object.entries(category).find(([,v])=>v.includes(target||''))?.[0]
 const special=!text&&(target==='cuda'||target==='noca'||target==='vision')?target:''
 const categoryTab=target&&target!=='Necessari'&&tabs.includes(target)?target:'Tutti'
 const tab=text?'Tutti':destination||(target==='Necessari'?target:categoryTab)
 const group=tab==='Tutti'?all:category[tab as keyof typeof category]||[]
 const ordered=target&&group.includes(target)?[target,...group.filter(code=>code!==target)]:group
 const direct=ordered.filter(code=>{
  const pin=inv?.items.find(i=>i.code===code)
  const tags=code==='basalt'?'NVIDIA Blackwell CUDA':code.startsWith('torch')?'PyTorch':
    code===voiceKit?[setupAliases.voice,voiceTitle,tr('Voce locale'),tr('Dettatura e lettura'),tr(voiceSummary)].join(' '):
    code==='whisper'?[setupAliases.whisper,tr('Voce locale'),tr('Riconoscimento audio locale')].join(' '):
    code==='omnivision'?[setupAliases.vision,tr('Visione locale'),tr('Rileva icone e indicatori')].join(' '):
    code==='recall-e5'?[setupAliases.memory,tr('Memoria del progetto'),tr('Indice semantico')].join(' '):''
  return matches(code,pin?.name,pin?.repo,pin?.revision,pin?.file,tags,tr(descriptions[code]||''),tr(guide[code].name),tr(guide[code].use))
 })
 const cuda=tab!=='Ambienti'&&matches(setupAliases.cuda,tr(guide.cuda.use)),
   noca=tab!=='Motori'&&matches(setupAliases.noca,tr(guide.noca.use),tr('Desktop virtuali facoltativi'),tr('Abilita virtualizzazione')),
   vision=tab!=='Motori'&&matches(setupAliases.imageModels,tr('Visione locale'),tr(visionSummary),tr('Descrivi l’immagine'),tr('Rileva icone e indicatori')),
   comfy=tab!=='Ambienti'&&matches(setupAliases.comfy,tr('Studio creativo'),tr('Immagine'),'Video'),
   requirements=tab==='Tutti'&&matches(setupAliases.windows,tr('Requisiti Windows'),tr('Necessari'),tr('Ripara i prerequisiti'),tr('Driver e lingue di Windows'))
 // A search for FFmpeg should return its own tool first. Library names
 // without a separate installer instead lead to the relevant bundles.
 const focused=!text&&target&&all.includes(target)?target:undefined
 const subpage=!!(focused||special||tab==='Necessari')
 const shortcuts=!subpage&&(cuda||noca||comfy||requirements||vision)
 const sections=focused?[focused]:direct.length||shortcuts?direct:ordered.filter(code=>dependencyMatch(inv,code,matches))
 const firstAudio=sections.find(code=>code==='whisper'||code===voiceKit)
 const turbo=useTurboReady(!special&&firstAudio?inv:undefined,task)
 const inKit=firstAudio===voiceKit&&!!inv?.groups[voiceKit]&&!inv.voiceIssue
 function navigate(key:string,value:string,previous?:Filter){
  go('components',key)
  const next=route.get()
  if(next!==page&&next.view==='components'&&next.target===key)
    setBrowse({page:next,scope,query:value,zip,back:previous})
 }
 const pick=(key:string)=>navigate(key,'',tabs.includes(key)&&key!=='Necessari'?undefined:{tab:categoryTab,query})
 const returnTab=back?.tab||categoryTab
 const returnToList=()=>navigate(returnTab,back?.query||'')
 const detail=!!focused||!!text&&sections.length===1&&!shortcuts
 const localMaintenance=detail&&sections[0]==='basalt'&&!zip&&
  !!(s.managedInstalled||inv?.installed.basalt||inv?.basaltIssue)
 const renderPackage=(code:string)=>{
  const variant=code==='whisper'&&inv?.whisperRepair?'whisper-engine':code==='basalt'&&zip?'basalt-zip':undefined
  const overview=detail?undefined:(state:string,progress?:number)=>
    <PackageLine code={code} state={state} progress={progress} variant={variant} open={()=>pick(code)}/>
  return code===voiceKit?
    inv&&<VoiceKit key={code} inv={inv} load={status.load} turbo={turbo&&inKit} overview={overview}/>:
    <PackageGroup key={review===code?'review:'+code:code} status={status} code={code} overview={overview} basaltMode={basaltMode}
      takeReview={focused&&review===code?takeReview:undefined} turbo={turbo&&code==='whisper'?(inKit?'hint':'action'):undefined}/>
 }
 const isFeature=(code:string):boolean=>code===voiceKit||code==='recall-e5'
 const features=sections.filter(isFeature)
 const tools=sections.filter(code=>!isFeature(code))
 const preparing=task&&!task.finished&&sameScope(s,task.plan.scope)?task.plan.code:undefined
 const nocaFiles=shortcuts&&noca&&inv?packageState(inv,'noca',s.transfers):undefined
 const nocaState=preparing?.startsWith('noca')?'Configurazione in corso':
   nocaFiles?.running?'Download in corso':nocaFiles?.blocked?'Archivi da verificare':
   nocaFiles?.retry?'Archivi mancanti':nocaFiles?.complete?'Archivi pronti':undefined
 // A model download is never proof that both vision tools are operational.
 const visionStages=shortcuts&&vision?(['qwen','omni'] as const).map(engine=>visionProgress(engine,s.transfers).stage):[]
 const visionState=visionStages.some(stage=>stage==='running'||stage==='checking'||stage==='queued')?'In corso':
   visionStages.includes('paused')?'In pausa':visionStages.includes('error')?'Da verificare':undefined
 return <><PageHead title={tr('Componenti')}><Button onClick={()=>go('downloads')}><Download size={18}/>{tr('Download')}</Button>
 {inv&&<LocalPackages inv={inv} load={status.load}/>}
 {(!special||!inv)&&<Button className="icon" label={tr('Aggiorna')} onClick={status.load}><RefreshCw size={17}/></Button>}</PageHead>
 <div className="pkg-toolbar">
  {subpage||detail?<Button className="plain" onClick={returnToList}><ArrowLeft size={17} aria-hidden/>{tr(back?.query||returnTab!=='Tutti'?'Indietro':'Tutti i componenti')}</Button>:
   <Tabs items={tabs} value={tab} onChange={pick}/>}
  <SearchBox value={query} onChange={search} placeholder={tr('Cerca componenti')}/>
 </div>
 <InstallBar status={status} localMaintenance={localMaintenance}/>
 {special?(!inv?<p role="status">{tr('Verifica in corso')}</p>:special==='cuda'?<CudaComponents inventory={inv} reload={status.load}/>:
  special==='vision'?<VisionSetup inv={inv}/>:
  <NocaComponents inventory={inv}><PackageGroup status={status} code="noca" compact/></NocaComponents>):
 tab==='Necessari'?<Requirements/>:<div className="pkg-browser">
 {!inv&&<p role="status">{tr('Verifica in corso')}</p>}
 {detail?<div className="pkg-grid pkg-focus">{inv&&sections.map(renderPackage)}</div>:<>
 {!text&&<p className="muted">{tr(tab==='Motori'?'Puoi installare Basalt in EDEN. Per Strata usa il programma di installazione di Windows.':'Per la chat GGUF bastano i componenti inclusi. Scegli solo gli strumenti che vuoi usare.')}</p>}
 {inv&&text&&!sections.length&&!shortcuts&&<p role="status">{tr('Nessun componente trovato.')}</p>}
 {(shortcuts||!!features.length)&&<section>
  <h2>{tr('Funzioni aggiuntive')}</h2>
  <div className="pkg-grid pkg-shortcuts">
   {shortcuts&&cuda&&<PackageLine code="cuda" open={()=>pick('cuda')} state={cudaOverview(s,inv,preparing)}/>}
   {shortcuts&&noca&&<PackageLine code="noca" open={()=>pick('noca')} state={nocaState&&tr(nocaState)}/>}
   {shortcuts&&vision&&<PackageLine code="vision" open={()=>pick('vision')} state={visionState&&tr(visionState)}/>}
   {inv&&features.map(renderPackage)}
   {shortcuts&&comfy&&<div className="pkg-comfy"><FileVideo size={20} aria-hidden/>
    <ComfyPack shortcut key={target?.startsWith('comfypack:')?target:'pack'} port={port}
     selected={!local&&target?.startsWith('comfypack:')?target.slice(10):undefined}/>
   </div>}
   {shortcuts&&requirements&&<PackageLine code="Necessari" open={()=>pick('Necessari')}/>}
  </div>
 </section>}
 {inv&&!!tools.length&&<section>
  <h2>{tr('Motori e librerie')}</h2>
  <div className="pkg-grid">{tools.map(renderPackage)}</div>
 </section>}
 </>}
 </div>}
 </>
}
