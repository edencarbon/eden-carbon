import ComfyPack from './studio/comfypack'
import {usePreparation} from './continuity'
import {useCallback,useEffect,useRef,useState} from 'react'
import {ArrowRight,Check,Download,FolderOpen,LoaderCircle,RefreshCw,ShieldCheck,Square,Trash2} from 'lucide-react'
import {activeChat,api,change,confirmAction,current,fail,formatBytes,go,notify,open,refresh,route,stopping,telemetry,useStateData} from './client'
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
import {useSetup} from './setup/service'
import {changed as setupChanged,extraction,interruptedGroup,planSetup,reviewScope,runtimes,sameScope,visionBlocked,visionRecovery} from './setup/plan'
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
const category={
 'Ambienti':['python','torch-cpu','torch-cu130','ffmpeg',voiceKit,'whisper','omnivision','recall-e5'],
 'Motori':['basalt','strata'],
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
export function useInventory(){
 const profile=useStateData().profile.id,task=useSetup()
 const [record,set]=useState<{profile:string;inv:Inventory}>()
 const inv=record?.profile===profile?record.inv:undefined
 const load=useCallback(async()=>{
  const next=await api<Inventory>('component.status')
  if(current()?.profile.id===profile)set({profile,inv:next})
 },[profile])
 useEffect(()=>{load().catch(fail);const t=window.setInterval(()=>load().catch(()=>{}),inv?.stage?700:3500);return ()=>clearInterval(t)},[load,!!inv?.stage,task?.finished])
 return {inv,load}
}
type InventoryState=ReturnType<typeof useInventory>
export function InstallBar({status}:{status:InventoryState}){
 const s=useStateData(),task=useSetup(),stage=task&&!task.finished?'':status.inv?.stage
 return <>{stage&&<div className="inline callout wrap" role="status"><LoaderCircle className="spin"/><span className="grow">{tr('Operazione in corso')} · {stage}</span><Button onClick={()=>api('component.stop')}><Square size={16}/>{tr('Interrompi')}</Button></div>}
 {(s.profile.offline||s.stopped)&&<div className="callout inline wrap"><span className="grow">{tr(s.profile.offline?'Solo locale attivo. Importa una cartella o abilita la rete dal profilo.':'Arresto globale attivo')}</span>{s.profile.offline&&<Button onClick={()=>open('profile')}>{tr('Profilo')}</Button>}</div>}</>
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
export function PackageGroup({status,code,compact=false,turbo,takeReview}:{status:InventoryState;code:string;compact?:boolean;turbo?:'hint'|'action';takeReview?:()=>boolean}){
 const s=useStateData(),{inv,load}=status
 const [review,set]=useState<string|null>(null),[busy,start]=useState(false)
 const task=useSetup()
 const [zipOnly,chooseZip]=useState(false)
 const sys=telemetry.use().at(-1)
 const issue=code==='omnivision'&&inv?visionRecovery(inv):undefined
 const [failedVision,markVision]=useState<string>()
 const visionKey=code==='omnivision'&&inv?.installed.omnivision?
  JSON.stringify([s.profile.id,s.project,s.chat,inv.installed.omnivision.hash]):undefined
 const failedCheck=!!visionKey&&failedVision===visionKey
 useEffect(()=>{markVision(undefined)},[visionKey])
 useEffect(()=>{if(issue)set(null)},[issue])
 if(!inv)return <LoaderCircle className="spin"/>
 const locked=!!inv.stage||busy||s.stopped||s.paused||!!(task&&!task.finished)
 if(issue)return <VisionRecovery key={JSON.stringify([s.profile.id,s.project,s.chat,issue])} issue={issue} load={load} locked={locked}/>
 const basalt=code==='basalt', archive=basalt&&zipOnly, managed=basalt&&!archive
 const vision=code==='omnivision',privateRuntime=managed||vision
 const whisperIssue=code==='whisper'?inv.whisperRepair:undefined
 const engineOnly=!!whisperIssue
 const group=packageState(inv,code,s.transfers,archive||engineOnly?'archive':'group')
 const pin=inv.items.find(x=>x.code===code)
 if(!group||!pin)return null
 const engine=engineForPackage(code)
 const strata=code==='strata'
 const record=strata||archive?undefined:inv.installed[code]
 const installed=!!record||managed&&!!s.managedInstalled
 const {files,missing,running,retry,done,size}=group
 const blocked=group.blocked||whisperIssue==='blocked'
 const unpack=installed||archive||!runtimes.includes(code)?0:extraction[code]||0
 const required=size-done+unpack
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
 const weightLabel=tr(turbo?'Scarica Whisper Tiny':retry?'Scarica di nuovo':'Scarica')+' · '+formatBytes(size-done)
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
   data-whisper-repair={whisperIssue} data-basalt-mode={basalt?(archive?'archive':'managed'):undefined}>
 {takeReview&&runnable&&!running&&<ReviewRequest take={takeReview} inspect={inspect}/>}
 <div className="inline spread wrap"><h3>{title}</h3><span className="pkg-size">
   {failedCheck?tr('Da verificare'):installed?<>{!vision&&<Check size={17}/>}{tr('Installato')}{privateRuntime&&record?.version?' · '+record.version:''}</>:missing.length?formatBytes(turbo?size-done:size):
     strata?<><Download size={17}/>{tr('Installer scaricato')}</>:<><ShieldCheck size={17}/>{tr('File verificati')}</>}
 </span></div>
 {basalt&&<>
   <div role="group" aria-label="Basalt" className="tabs pkg-basalt-options">
     <Button aria-pressed={managed} className={managed?'selected':''} disabled={busy}
       onClick={()=>chooseZip(false)}>{tr('Gestito da EDEN')}</Button>
     <Button aria-pressed={archive} className={archive?'selected':''} disabled={busy}
       onClick={()=>chooseZip(true)}>{tr('Solo ZIP')}</Button>
   </div>
   <p>{tr(archive?'Per un server esterno. Estrai lo ZIP e configura Basalt separatamente.':
     installed?'Per usare Basalt scegli un modello in Connessioni. Puoi verificare il motore anche senza gli archivi.':
     'Per chat, agenti e NOCA. EDEN prepara il motore con le librerie CUDA. Driver e modelli sono separati.')}</p>
   {s.paused&&<small role="status">{tr('Riprendi la coda prima di avviare o collegare Basalt.')}</small>}
 </>}
 {failedCheck&&<><p role="status">{tr(visionBlocked)}</p><VisionManualHelp/></>}
 {turbo?<p data-turbo-ready="" role={turbo==='action'?'status':undefined}>{tr(turbo==='action'?
   'Whisper Turbo è disponibile. In chat scegli «Detta». Whisper Tiny è facoltativo.':
   'Whisper Tiny è un’alternativa leggera e facoltativa a Turbo.')}</p>:
 !failedCheck&&!compact&&!strata&&!basalt&&<p className="muted">{tr(engineOnly?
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
 {runnable&&!running&&<small>{tr('Controlla le licenze in Dettagli prima di procedere.')}</small>}
 {!!done&&!installed&&!!missing.length&&!turbo&&<div><progress value={done} max={size}/><small>{formatBytes(done)} / {formatBytes(size)}</small></div>}
 <div className="pkg-actions inline wrap">
 {turbo==='action'&&<Button primary data-turbo-chat="" disabled={locked} onClick={()=>go('chat')}>
   {tr('Apri chat')}<ArrowRight size={17}/></Button>}
 {privateRuntime&&installed?<>{failedCheck?
   <Button disabled={locked} onClick={()=>api('component.folder',{code,consent:true})}><FolderOpen size={17}/>{tr('Apri cartella')}</Button>:vision?
   <Button primary data-vision-next="" disabled={locked} onClick={()=>go('desktop','vision:hud')}>
    {tr('Visione locale')}<ArrowRight size={17}/></Button>:
   <Button primary data-basalt-setup="" disabled={busy} onClick={()=>followBasalt('connections','managed')}>
    {tr('Gestisci Basalt')}<ArrowRight size={17}/></Button>}
   <Button disabled={locked} onClick={()=>run('verify')}><ShieldCheck size={17}/>{tr('Verifica')}</Button></>
 :record?<><Button primary disabled={locked} onClick={()=>run('verify')}><ShieldCheck size={17}/>{tr('Verifica')}</Button><Button label={tr('Apri cartella')} onClick={()=>api('component.folder',{code,consent:true})}><FolderOpen size={18}/></Button><Button label={tr('Rimuovi componente')} disabled={locked} onClick={()=>confirmAction(tr('Rimuovi componente'),title+' · '+tr('I pacchetti scaricati rimangono disponibili.'),tr('Rimuovi'),()=>run('remove'))}><Trash2 size={17}/></Button></>
 :running?<Button onClick={()=>go('downloads')}>{tr('Vedi download')}<ArrowRight size={17}/></Button>
 :blocked&&engineOnly?<Button disabled={locked} onClick={()=>api('component.folder',{code,consent:true})}><FolderOpen size={17}/>{tr('Apri cartella')}</Button>
 :blocked?<Button disabled={locked} onClick={load}><RefreshCw size={17}/>{tr('Aggiorna')}</Button>
 :runnable?weight?<Button primary={!turbo} disabled={weightBlocked} onClick={inspect}><Download size={17}/>{weightLabel}</Button>:
   <SetupAction {...setup}/>
 :code==='whisper'?<Button primary onClick={()=>go('voice')}>{tr('Voce locale')}<ArrowRight size={17}/></Button>
 :code==='recall-e5'?<><MemoryAction/><Button onClick={()=>api('download.folder',{id:pin.id})}><FolderOpen size={17}/>{tr('Mostra file')}</Button></>
 :code==='noca'?(!missing.length&&<span className="muted">{tr('Pronto per la configurazione')}</span>)
 :strata?<Button primary data-strata-reveal="" disabled={locked||s.paused} onClick={()=>revealStrata(pin.id)}>
   <FolderOpen size={17}/>{tr('Verifica e mostra installer')}
 </Button>
 :<Button primary disabled={archive&&locked} onClick={()=>api('download.folder',{id:pin.id})}><FolderOpen size={17}/>{tr('Mostra file')}</Button>}
 {!installed&&!blocked&&!running&&!!missing.length&&
   <Button disabled={locked} onClick={()=>run('import')}><FolderOpen size={17}/>{tr('Importa cartella')}</Button>}
 {archive&&<Button data-connect-engine="Basalt" onClick={()=>go('connections','Basalt')}>{tr('Collega server esterno')}</Button>}
 <Button className="plain" onClick={inspect}>{tr('Dettagli')}</Button>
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
   <p>{tr(vision?descriptions.omnivision:'Per usare Basalt scegli un modello in Connessioni. Puoi verificare il motore anche senza gli archivi.')}</p>
   {record?.version&&<strong>{vision?'ONNX Runtime':'Basalt'} · {record.version}</strong>}
   {record?.hash&&<code>SHA-256 · {record.hash}</code>}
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
 const status=useInventory(),page=route.use(),task=useSetup(),s=useStateData()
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
   requested==='voice'?voiceKit:requested==='whisper-tiny'?'whisper':requested==='basalt-zip'?'basalt':
   all.includes(requested)?requested:parent||all.find(key=>inv?.groups[key]?.includes(requested))||requested)
 const trip=usePreparation()
 const port=trip && trip.kind!=='routine' ? trip.port : undefined
 const tabs=['Tutti',...Object.keys(category),'Necessari']
 const [query,search]=useState('')
 useEffect(()=>search(''),[page])
 const text=query.trim().toLowerCase()
 const matches=componentMatcher(text)
 const destination=Object.entries(category).find(([,v])=>v.includes(target||''))?.[0]
 const special=!text&&(target==='cuda'||target==='noca'||target==='vision')?target:''
 const tab=text?'Tutti':destination||(target&&tabs.includes(target)?target:'Tutti')
 const group=tab==='Tutti'?all:category[tab as keyof typeof category]||[]
 const ordered=target&&group.includes(target)?[target,...group.filter(code=>code!==target)]:group
 const direct=ordered.filter(code=>{
  const pin=inv?.items.find(i=>i.code===code)
  const tags=code==='basalt'?'NVIDIA Blackwell CUDA':code.startsWith('torch')?'PyTorch':
    code===voiceKit?[setupAliases.voice,voiceTitle,tr('Voce locale'),tr('Dettatura e lettura'),tr(voiceSummary)].join(' '):
    code==='whisper'?[setupAliases.whisper,tr('Voce locale'),tr('Riconoscimento audio locale')].join(' '):
    code==='omnivision'?[setupAliases.vision,tr('Visione locale'),tr('Rileva icone e indicatori')].join(' '):
    code==='recall-e5'?[setupAliases.memory,tr('Memoria del progetto'),tr('Indice semantico')].join(' '):''
  return matches(code,pin?.name,pin?.repo,pin?.revision,pin?.file,tags,tr(descriptions[code]||''))
 })
 const cuda=matches(setupAliases.cuda),noca=matches(setupAliases.noca,tr('Desktop virtuali facoltativi'),tr('Abilita virtualizzazione')),
   vision=matches(setupAliases.imageModels,tr('Visione locale'),tr(visionSummary),tr('Descrivi l’immagine'),tr('Rileva icone e indicatori')),
   comfy=matches(setupAliases.comfy,tr('Studio creativo'),tr('Immagine'),'Video'),
   requirements=!!text&&matches(setupAliases.windows,tr('Requisiti Windows'),tr('Necessari'),tr('Ripara i prerequisiti'),tr('Driver e lingue di Windows'))
 // A search for FFmpeg should return its own tool first. Library names
 // without a separate installer instead lead to the relevant bundles.
 const shortcuts=cuda||noca||comfy||requirements||vision
 const sections=direct.length||shortcuts?direct:ordered.filter(code=>dependencyMatch(inv,code,matches))
 const firstAudio=sections.find(code=>code==='whisper'||code===voiceKit)
 const turbo=useTurboReady(!special&&firstAudio?inv:undefined,task)
 const inKit=firstAudio===voiceKit&&!!inv?.groups[voiceKit]&&!inv.voiceIssue
 const pick=(key:string)=>go('components',key)
 return <><PageHead title={tr('Componenti')}><Button onClick={()=>go('downloads')}><Download size={18}/>{tr('Download')}</Button>
 {inv&&<LocalPackages inv={inv} load={status.load}/>}
 {(!special||!inv)&&<Button className="icon" label={tr('Aggiorna')} onClick={status.load}><RefreshCw size={17}/></Button>}</PageHead>
 <div className="pkg-toolbar">
  <Tabs items={tabs} value={special?'':tab} onChange={pick}/>
  <SearchBox value={query} onChange={search} placeholder={tr('Cerca componenti')}/>
 </div>
 {shortcuts&&<div className="pkg-shortcuts">
 {requirements&&<Button data-setup-windows="" onClick={()=>pick('Necessari')}><span><strong>{tr('Requisiti Windows')}</strong><small>Visual C++ x64 · WebView2 · OCR</small></span><ArrowRight/></Button>}
 {cuda&&<Button aria-pressed={special==='cuda'} onClick={()=>pick('cuda')}><span><strong>CUDA · llama.cpp</strong><small>{tr('Aggiungi il supporto NVIDIA alla chat locale.')}</small></span><ArrowRight/></Button>}
 {noca&&<Button aria-pressed={special==='noca'} onClick={()=>pick('noca')}><span><strong>NVIDIA NOCA</strong><small>{tr('Configura Ubuntu, Docker e OpenShell in un ambiente WSL2 dedicato.')}</small></span><ArrowRight/></Button>}
 {vision&&<Button aria-pressed={special==='vision'} data-setup-vision="" onClick={()=>pick('vision')}><span><strong>{tr('Visione locale')}</strong><small>{tr(visionSummary)}</small></span><ArrowRight/></Button>}
 {comfy&&<ComfyPack shortcut key={target?.startsWith('comfypack:')?target:'pack'} port={port} selected={target?.startsWith('comfypack:') ? target.slice(10) : undefined}/>}
 </div>}
 <InstallBar status={status}/>
 {special?(!inv?<p role="status">{tr('Verifica in corso')}</p>:special==='cuda'?<CudaComponents inventory={inv} reload={status.load}/>:
  special==='vision'?<VisionSetup inv={inv}/>:
  <NocaComponents inventory={inv}><PackageGroup status={status} code="noca" compact/></NocaComponents>):
 tab==='Necessari'?<Requirements/>:<>
 {!text&&<p className="muted">{tr(tab==='Motori'?'Puoi installare Basalt in EDEN. Per Strata usa il programma di installazione di Windows.':'Per la chat GGUF bastano i componenti inclusi. Scegli solo gli strumenti che vuoi usare.')}</p>}
 {text&&!sections.length&&!shortcuts&&<p role="status">{tr('Nessun componente trovato.')}</p>}
 <div className="pkg-grid">{sections.map(code=>code===voiceKit?
   inv&&<VoiceKit key={code} inv={inv} load={status.load} turbo={turbo&&inKit}/>:
   <PackageGroup key={review===code?'review:'+code:code} status={status} code={code}
     takeReview={review===code?takeReview:undefined} turbo={turbo&&code==='whisper'?(inKit?'hint':'action'):undefined}/>)}</div></>}
 </>
}
