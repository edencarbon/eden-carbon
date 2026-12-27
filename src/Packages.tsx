import ComfyPack from './studio/comfypack'
import {usePreparation} from './continuity'
import {useCallback,useEffect,useState} from 'react'
import {ArrowRight,Check,Copy,Download,FolderOpen,LoaderCircle,RefreshCw,ShieldCheck,Square,Trash2} from 'lucide-react'
import {activeChat,api,change,confirmAction,current,fail,formatBytes,go,notify,open,refresh,route,stopping,telemetry,useStateData} from './client'
import {Button,Dialog,PageHead,SearchBox,Tabs} from './ui'
import {CudaComponents} from './Engines'
import {NocaComponents} from './setup/NocaComponents'
import {SetupAction} from './setup/SetupAction'
import {useSetup} from './setup/service'
import {extraction,planSetup,reviewScope,runtimes} from './setup/plan'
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
 'Ambienti':['python','torch-cpu','torch-cu130','ffmpeg','whisper','omnivision','recall-e5'],
 'Motori':['basalt','strata'],
}
const descriptions:Record<string,string>={
 python:'Interprete separato per EDEN. PyTorch include già Python.',
 'torch-cpu':'Per calcoli su CPU. Include Python e tutte le librerie richieste.',
 'torch-cu130':'Per GPU NVIDIA compatibili con CUDA 13.0. Include Python e librerie. Il driver rimane separato.',
 whisper:'Dettatura locale con Whisper Tiny multilingue. Usa la CPU, senza inviare audio in rete.',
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
export function PackageGroup({status,code,compact=false}:{status:InventoryState;code:string;compact?:boolean}){
 const s=useStateData(),{inv,load}=status
 const [review,set]=useState<string|null>(null),[busy,start]=useState(false)
 const task=useSetup()
 const [zipOnly,chooseZip]=useState(false)
 const sys=telemetry.use().at(-1)
 if(!inv)return <LoaderCircle className="spin"/>
 const basalt=code==='basalt', archive=basalt&&zipOnly, managed=basalt&&!archive
 const vision=code==='omnivision',privateRuntime=managed||vision
 const group=packageState(inv,code,s.transfers,archive?'archive':'group')
 const pin=inv.items.find(x=>x.code===code)
 if(!group||!pin)return null
 const engine=engineForPackage(code)
 const strata=code==='strata'
 const record=strata||archive?undefined:inv.installed[code]
 const installed=!!record||managed&&!!s.managedInstalled
 const {files,missing,running,blocked,retry,done,size}=group
 const required=size-done+(installed?0:managed?extraction.basalt:vision?extraction.omnivision:0)
 const minimum=privateRuntime&&!installed&&<small data-basalt-space={managed?required:undefined} data-vision-space={vision?required:undefined}>
   {tr('Spazio libero richiesto')} · {needed(required)}
 </small>
 const selection=JSON.stringify([s.profile.id,s.project,s.chat,code,archive,installed,
   files.map(f=>[f.pin.id,f.pin.bytes,f.pin.revision,f.pin.license,f.pin.source,f.ready,f.problem])])
 const changed=review!==null&&review!==selection
 const inspect=()=>set(selection)
 const title=code==='noca'?tr('Pacchetti NOCA'):basalt?'Basalt':vision?'OmniVision-2 · OmniParser':pin.name
 const locked=!!inv.stage||busy||s.stopped||s.paused||!!(task&&!task.finished)
 const runnable=!installed&&!blocked&&code!=='noca'&&(!!missing.length||runtimes.includes(code)&&!archive)
 const setup={code:archive?'basalt-zip':code,inventory:inv,disabled:locked,onComplete:load}
 // Weights always have their own source and consent review, including the
 // Tiny file paired with Whisper. They are never dependencies of an engine.
 const weight=code==='whisper'||code==='recall-e5'
 const weightBlocked=locked||running||s.profile.offline||sys?.diskFree!=null&&sys.diskFree<size-done
 const weightLabel=tr(retry?'Scarica di nuovo':'Scarica')+' · '+formatBytes(size-done)
 async function queueWeights(){
  if(!inv||!weight||weightBlocked||!runnable||!review||changed)return
  const plan=planSetup(code,{s,inv,diskFree:sys?.diskFree})
  try{
   for(const file of plan.files){
    if(file.ready)continue
    reviewScope(current(),plan)
    if(stopping.get())return
    await api('download.start',{id:file.pin.id,consent:true})
   }
  }finally{await refresh()}
  set(null);notify('Download in coda')
 }
 const warning=blocked?tr('Controlla i file indicati nei dettagli. EDEN non sovrascrive i file diversi o non accessibili.')
   :retry?tr('Mancano file già scaricati. Scarica solo quelli mancanti oppure importa la cartella.'):''
 async function run(method:string){
   start(true)
   try{
    const reply=await change('component.'+method,{code,consent:true,...(archive&&method==='import'?{onlyArchive:true}:{})})
    if(method==='import'&&reply===null)return
    if(method==='verify')notify(privateRuntime?'Componente verificato':String(reply))
    else if(method==='import'&&Array.isArray(reply)&&reply.length<files.length)notify('Importazione parziale. Mancano ancora alcuni file.')
    else notify(method==='remove'?'Componente rimosso':method==='install'?'Componente verificato':'Pacchetti importati')
   }finally{start(false);await load()}
 }
 return <article className={compact?'pkg-inline':'pkg panel column'} data-group={code}
   data-basalt-mode={basalt?(archive?'archive':'managed'):undefined}>
 <div className="inline spread wrap"><h3>{title}</h3><span className="pkg-size">
   {installed?<><Check size={17}/>{tr('Installato')}{privateRuntime&&record?.version?' · '+record.version:''}</>:missing.length?formatBytes(size):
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
 {!compact&&!strata&&!basalt&&<p className="muted">{tr(vision&&installed?
   'Apri Visione locale per controllare i componenti e scegliere una sola immagine da analizzare.':
   descriptions[code]||'Pacchetto ufficiale per la GPU indicata. Estrai e avvia separatamente.')}</p>}
 {privateRuntime&&!installed&&<div className="inline spread wrap pkg-basalt-space">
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
 {!!done&&!installed&&!!missing.length&&<div><progress value={done} max={size}/><small>{formatBytes(done)} / {formatBytes(size)}</small></div>}
 <div className="pkg-actions inline wrap">
 {privateRuntime&&installed?<>{vision?
   <Button primary data-vision-next="" disabled={busy} onClick={()=>go('desktop','vision:hud')}>
    {tr('Visione locale')}<ArrowRight size={17}/></Button>:
   <Button primary data-basalt-setup="" disabled={busy} onClick={()=>go('connections','managed')}>
    {tr('Gestisci Basalt')}<ArrowRight size={17}/></Button>}
   <Button disabled={locked} onClick={()=>run('verify')}><ShieldCheck size={17}/>{tr('Verifica')}</Button></>
 :record?<><Button primary disabled={locked} onClick={()=>run('verify')}><ShieldCheck size={17}/>{tr('Verifica')}</Button><Button label={tr('Apri cartella')} onClick={()=>api('component.folder',{code,consent:true})}><FolderOpen size={18}/></Button><Button label={tr('Rimuovi componente')} disabled={locked} onClick={()=>confirmAction(tr('Rimuovi componente'),title+' · '+tr('I pacchetti scaricati rimangono disponibili.'),tr('Rimuovi'),()=>run('remove'))}><Trash2 size={17}/></Button></>
 :running?<Button onClick={()=>go('downloads')}>{tr('Vedi download')}<ArrowRight size={17}/></Button>
 :blocked?<Button disabled={locked} onClick={load}><RefreshCw size={17}/>{tr('Aggiorna')}</Button>
 :runnable?weight?<Button primary disabled={weightBlocked} onClick={inspect}><Download size={17}/>{weightLabel}</Button>:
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
    <SetupAction {...setup} onBegin={()=>set(null)}/>)}
 </>}>
 {privateRuntime&&installed?<div className="pkg-receipt">
   <p>{tr(vision?descriptions.omnivision:'Per usare Basalt scegli un modello in Connessioni. Puoi verificare il motore anche senza gli archivi.')}</p>
   {record?.version&&<strong>{vision?'ONNX Runtime':'Basalt'} · {record.version}</strong>}
   {record?.hash&&<code>SHA-256 · {record.hash}</code>}
 </div>:<>
 {privateRuntime&&<p>{tr('EDEN verifica ogni SHA-256 e installa il motore nel profilo solo dopo la tua conferma. Nessun driver, download di modelli o avvio automatico.')}</p>}
 {archive&&<p>{tr('Per un server esterno. Estrai lo ZIP e configura Basalt separatamente.')}</p>}
 <p>{tr(vision?descriptions.omnivision:runtimes.includes(code)&&!archive?'EDEN estrae i pacchetti in una cartella privata ed esegue un test prima di attivarli. Il sistema resta invariato.':'Controlla origine, versione e licenza. EDEN verifica ogni file prima di renderlo disponibile. Il download non esegue programmi.')}</p>
 {changed&&<p role="alert">{tr('I file da scaricare sono cambiati. Aggiorna la selezione prima di confermare.')}</p>}
 {warning&&<p role="status">{warning}</p>}
 <div className="pkg-list">{files.map(({pin:p,ready,problem})=><details key={p.code} data-package-issue={problem}>
 <summary><span>{p.name} · {p.revision}</span><small>{ready?'✓ ':problem?tr(problem==='missing'?'File mancante':'File da controllare')+' · ':''}{formatBytes(p.bytes)}</small></summary>
 <p>{p.file}</p>{problem&&<code>Componenti/Pacchetti/{p.component==='cuda'?p.id+'.zip':p.code+'/'+p.file}</code>}
 <small>{p.license} · {p.repo}</small><code>{p.source}</code><code>SHA-256 · {p.id}</code>
 <Button onClick={async()=>{await navigator.clipboard.writeText(p.url);notify('Link copiato')}}><Copy size={16}/>{tr('Copia link alla pagina')}</Button>
 </details>)}</div>
 {privateRuntime&&<div className="pkg-basalt-space">
   {minimum}
   {managed&&<small>{tr('Oltre ai file mancanti servono {size} per estrarre Basalt.',{size:needed(extraction.basalt)})}</small>}
 </div>}
 <small>{files.length>1&&<>{files.length} {tr('file')} · </>}{formatBytes(size)} · {tr('Spazio libero')} {formatBytes(sys?.diskFree)}</small>
 {sys?.diskFree!=null&&sys.diskFree<required&&<div role="alert">{tr('Spazio insufficiente')}</div>}
 </>}</Dialog>}</article>
}
export default function Packages(){
 const status=useInventory(),page=route.use(),task=useSetup()
 const requested=page.target,inv=status.inv
 const all=[...category.Motori,...category.Ambienti]
 const parent=requested&&task?.plan.files.some(f=>f.pin.code===requested)&&task.plan.code!=='basalt-zip'?
   task.plan.code:undefined
 const target=requested&&(['ubuntu','cosign','noca-agent','noca-repair'].includes(requested)?'noca':
   requested==='whisper-tiny'?'whisper':requested==='basalt-zip'?'basalt':
   all.includes(requested)?requested:parent||all.find(key=>inv?.groups[key]?.includes(requested))||requested)
 const trip=usePreparation()
 const port=trip && trip.kind!=='routine' ? trip.port : undefined
 const tabs=['Tutti',...Object.keys(category),'Necessari']
 const [query,search]=useState('')
 useEffect(()=>search(''),[page])
 const text=query.trim().toLowerCase()
 const matches=componentMatcher(text)
 const destination=Object.entries(category).find(([,v])=>v.includes(target||''))?.[0]
 const special=!text&&(target==='cuda'||target==='noca')?target:''
 const tab=text?'Tutti':destination||(target&&tabs.includes(target)?target:'Tutti')
 const group=tab==='Tutti'?all:category[tab as keyof typeof category]||[]
 const ordered=target&&group.includes(target)?[target,...group.filter(code=>code!==target)]:group
 const direct=ordered.filter(code=>{
  const pin=inv?.items.find(i=>i.code===code)
  const tags=code==='basalt'?'NVIDIA Blackwell CUDA':code.startsWith('torch')?'PyTorch':
    code==='whisper'?[setupAliases.whisper,tr('Voce locale'),tr('Riconoscimento audio locale')].join(' '):
    code==='omnivision'?[setupAliases.vision,tr('Visione locale'),tr('Rileva icone e indicatori')].join(' '):
    code==='recall-e5'?[setupAliases.memory,tr('Memoria del progetto'),tr('Indice semantico')].join(' '):''
  return matches(code,pin?.name,pin?.repo,pin?.revision,pin?.file,tags,tr(descriptions[code]||''))
 })
 const cuda=matches(setupAliases.cuda),noca=matches(setupAliases.noca,tr('Desktop virtuali facoltativi'),tr('Abilita virtualizzazione')),
   comfy=matches(setupAliases.comfy,tr('Studio creativo'),tr('Immagine'),'Video'),
   requirements=!!text&&matches(setupAliases.windows,tr('Requisiti Windows'),tr('Necessari'),tr('Ripara i prerequisiti'),tr('Driver e lingue di Windows'))
 // A search for FFmpeg should return its own tool first. Library names
 // without a separate installer instead lead to the relevant bundles.
 const shortcuts=cuda||noca||comfy||requirements
 const sections=direct.length||shortcuts?direct:ordered.filter(code=>dependencyMatch(inv,code,matches))
 const pick=(key:string)=>go('components',key)
 return <><PageHead title={tr('Componenti')}><Button onClick={()=>go('downloads')}><Download size={18}/>{tr('Download')}</Button>
 {(!special||!inv)&&<Button className="icon" label={tr('Aggiorna')} onClick={status.load}><RefreshCw size={17}/></Button>}</PageHead>
 <div className="pkg-toolbar">
  <Tabs items={tabs} value={special?'':tab} onChange={pick}/>
  <SearchBox value={query} onChange={search} placeholder={tr('Cerca componenti')}/>
 </div>
 {shortcuts&&<div className="pkg-shortcuts">
 {requirements&&<Button data-setup-windows="" onClick={()=>pick('Necessari')}><span><strong>{tr('Requisiti Windows')}</strong><small>Visual C++ x64 · WebView2 · OCR</small></span><ArrowRight/></Button>}
 {cuda&&<Button aria-pressed={special==='cuda'} onClick={()=>pick('cuda')}><span><strong>CUDA · llama.cpp</strong><small>{tr('Aggiungi il supporto NVIDIA alla chat locale.')}</small></span><ArrowRight/></Button>}
 {noca&&<Button aria-pressed={special==='noca'} onClick={()=>pick('noca')}><span><strong>NVIDIA NOCA</strong><small>{tr('Configura Ubuntu, Docker e OpenShell in un ambiente WSL2 dedicato.')}</small></span><ArrowRight/></Button>}
 {comfy&&<ComfyPack shortcut key={target?.startsWith('comfypack:')?target:'pack'} port={port} selected={target?.startsWith('comfypack:') ? target.slice(10) : undefined}/>}
 </div>}
 <InstallBar status={status}/>
 {special?(!inv?<p role="status">{tr('Verifica in corso')}</p>:special==='cuda'?<CudaComponents inventory={inv} reload={status.load}/>:
  <NocaComponents inventory={inv}><PackageGroup status={status} code="noca" compact/></NocaComponents>):
 tab==='Necessari'?<Requirements/>:<>
 {!text&&<p className="muted">{tr(tab==='Motori'?'Puoi installare Basalt in EDEN. Per Strata usa il programma di installazione di Windows.':'Per la chat GGUF bastano i componenti inclusi. Scegli solo gli strumenti che vuoi usare.')}</p>}
 {text&&!sections.length&&!shortcuts&&<p role="status">{tr('Nessun componente trovato.')}</p>}
 <div className="pkg-grid">{sections.map(code=><PackageGroup key={code} status={status} code={code}/>)}</div></>}
 </>
}
