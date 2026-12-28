import {contextHistory, fixedPoints, metricHistory, readings, responses} from './launch/metrics'
import EasyHome from './EasyHome'
import SystemService,{activeService} from './managed/SystemService'
import {useManaged} from './managed/useManaged'
import {basaltState,noGguf} from './managed/engineSwitch'
import {useEngineSwitch} from './managed/useEngineSwitch'
import {MemoryButton} from './model-memory'
import WindowsMemory from './pressure'
import {useFreshReading} from './pressure/fresh'
import {useState} from 'react'
import {ArrowRight,Power,Check,ChartSpline,HardDrive,LoaderCircle,Activity,Monitor} from 'lucide-react'
import {Button,Help,PageHead,Row,Empty} from './ui'
import {MainActions,ConfigBar} from './controls'
import {api,current,measure,notify,formatBytes,getModel,go,time,kilo,gb,telemetry,useStateData,route,open} from './client'
export function Gauge({label,value,percent,active,click}:{label:string;value:string;percent:number;active?:boolean;click:()=>void}){
 return <Button className={'gauge '+(active?'active':'')} onClick={click} hint={tr(label)+' · '+value}>
 <span>{tr(label)}</span><div><strong>{value}</strong><i aria-hidden="true">{Array.from({length:16},(_,i)=><b key={i} className={i<Math.round(16*percent)?'on':''}/>)}</i></div></Button>
}
export function LineChart({series,top=100,aria,count=readings}:{series:number[];top?:number;aria:string;count?:number}){
 const coords=fixedPoints(series,count,top)
 return <svg className="chart" viewBox="0 0 520 156" preserveAspectRatio="none" role="img" aria-label={aria}>
 {[5,41,77,113,149].map(y=><path key={y} d={'M0 '+y+'H520'} stroke="var(--line)" vectorEffect="non-scaling-stroke" />)}
 {!!series.length&&<><polyline fill="none" stroke="currentColor" strokeWidth="2.25" points={coords.map(c=>c.join(',')).join(' ')} strokeLinejoin="round" vectorEffect="non-scaling-stroke"/><circle cx={coords.at(-1)?.[0]} cy={coords.at(-1)?.[1]} r="3" fill="currentColor"/></>}</svg>
}
function MeterPanel({focus}:{focus:number}){
 const rows=telemetry.use(),s=useStateData(),sys=rows.at(-1),gpu=sys?.gpu,model=getModel(s)
 const fresh=useFreshReading(sys?.at)
 const label=[gpu?.name?.replace(/^(?:NVIDIA\s+)?(?:GeForce\s+)?(?:AMD\s+)?/i,'')||'Processore',gpu?'Memoria video':'Memoria RAM',gpu?'Memoria RAM':'Disco locale','Contesto'][focus]
 const latest=contextHistory(s.messages)
 const series=focus===3?latest.map(m=>m.percent):metricHistory(rows,focus)
 const service=activeService(s), used=latest.at(-1)?.used
 const limit=latest.at(-1)?.limit??(service?service.context:s.settings.context)
 const memory=(focus===0||focus===1)&&gpu?gpu.total-gpu.used:sys?.available
 const activity=series.at(-1)
 return <aside className="panel meter"><div className="meter-heading"><h2 title={focus===0?gpu?.name:undefined}>{tr(label)}<Help topic={tr(label)} text={tr(focus===3?'Token dell’ultima richiesta completa, inclusa la risposta. Il grafico mostra una misura per risposta.':'Le misure sono campioni reali raccolti con l’app aperta. Il grafico parte dalla prima lettura e si aggiorna ogni due secondi.')}/></h2>
 {sys&&<small className="meter-time" title={tr("Ultima misura ·")+' '+time(sys.at)}>{time(sys.at)}</small>}</div>
 <div className="chartwrap"><LineChart count={focus===3?responses:readings} aria={tr('Storico · {metric}',{metric:tr(label)})} series={series}/>{!series.length&&<small>{tr("In attesa di misure")}</small>}</div>
 <div className="rows">
 <Row label={tr([gpu?'Utilizzo GPU':'Utilizzo CPU','Memoria usata',gpu?'RAM usata':'Spazio usato','Token utilizzati'][focus])}>{focus===3?used?.toLocaleString(regional())??'—':activity===undefined?'—':Math.round(activity)+'%'}</Row>
 <Row label={focus===3?tr("Finestra"):focus===2&&!gpu?tr("Spazio libero"):tr("Memoria libera")}>{focus===3?limit?tr('{count} token',{count:kilo(limit)}):'—':focus===2&&!gpu?formatBytes(sys?.diskFree):memory!=null?gb(memory)+' GB':'—'}</Row>
 {service?<Row label={tr('Servizio attivo')} onClick={service.manage}><bdi>{service.engine}</bdi></Row>
  :<Row label={tr("Motore")} onClick={()=>go('map')}>
    {!fresh?tr('In attesa di misure'):sys?.engine?'llama.cpp · '+sys.engine.backend:model?tr("Su richiesta"):tr("Nessun motore collegato")}
  </Row>}
 </div>
 </aside>
}
function Gauges({focus,setFocus,system}:{focus:number;setFocus:(n:number)=>void;system:boolean}){
 const s=useStateData(),sys=telemetry.use().at(-1),gpu=sys?.gpu
 const latest=contextHistory(s.messages).at(-1)
 const service=activeService(s), tokens=latest?.used??0
 const limit=latest?.limit??(service?service.context:s.settings.context)
 const ram:[string,string,number]=[system?'RAM usata':'RAM',sys?gb(sys.used)+' / '+gb(sys.total)+(system?' GiB':' GB'):'—',sys?sys.used/sys.total:0]
 const data:Array<[string,string,number]>=[
  [gpu?'GPU · '+gpu.name.replace(/^(?:NVIDIA\s+)?(?:GeForce\s+)?(?:AMD\s+)?/i,''):'CPU'+(sys?' · '+tr('{count} thread',{count:sys.cores}):''),sys&&(gpu||sys.cpu!=null)?Math.round(gpu?.load??sys.cpu??0)+'%':'—',(gpu?.load??sys?.cpu??0)/100],
  gpu?['VRAM',gb(gpu.used)+' / '+gb(gpu.total)+' GB',gpu.used/gpu.total]:ram,
  gpu?ram:['Disco · spazio libero',formatBytes(sys?.diskFree),sys?sys.diskFree/sys.diskTotal:0],
  [service&&latest?'Ultima richiesta':'Contesto',limit?kilo(tokens)+' / '+kilo(limit):'—',limit?tokens/limit:0]
 ]
 return <div className="gauges">{data.map(([label,value,pct],i)=><Gauge key={i} label={label} percent={pct} value={value} active={i===focus} click={()=>setFocus(i)}/>)}</div>
}
import {tr,regional} from './i18n'
function initialGauge(){
 const target=route.get().target
 return target&&/^[0-3]$/.test(target)?Number(target):0
}
function ResourceStrip(){
 return <div className="resource-strip">
  <Gauges focus={-1} setFocus={index=>go('system',String(index))} system={false}/>
 </div>
}
function Start({advanced,manager}:{advanced:boolean;manager:ReturnType<typeof useManaged>}){
 return <EasyHome manager={manager} advanced={advanced}>
   {advanced && <ConfigBar managed={manager.status}/>}
   {advanced && <ResourceStrip/>}
 </EasyHome>
}
function Processes({manager}:{manager:ReturnType<typeof useManaged>}){
 const {s,sys,gguf,basalt,review}=useEngineSwitch(manager)
 const selected=getModel(s),service=activeService(s)
 const model=gguf.kind==='release'?gguf.model:undefined
 const loaded=model?sys?.engine:undefined
 const waiting=gguf.kind==='wait'||basalt.kind==='wait'
 const detached=service?.target!=='managed'&&basalt.kind==='release'
 const switchNeeded=!!selected&&!model&&basalt.kind==='release'
 const checkNeeded=gguf.kind==='check'||basalt.kind==='check'
 const showReview=!!selected||!!sys?.engine||s.managedBusy
 const gpuSuspended=s.lightLaunch||sys?.gpuMonitorSuspended
 const context=loaded?loaded.context:service?undefined:s.settings.context
 const busy=s.jobs.filter(j=>j.status==='running').length
 async function engine(){
  if(!selected)return go('hub')
  const now=current()
  if(now.profile.id!==s.profile.id||now.project!==s.project||now.chat!==s.chat||getModel(now)?.id!==selected.id)return
  if(gguf.kind!=='clear'||!noGguf(telemetry.get().at(-1))||basaltState(now,manager).kind!=='clear')return review()
  await api('engine.load')
  await measure();notify('Modello pronto')
 }
 return <article className="panel processes"><h2>{tr("Processi locali")}</h2>
 {!waiting&&(detached||switchNeeded)&&basalt.kind==='release'&&
  <div className="managed-note" data-engine-switch="basalt">
   <span>{detached&&<bdi>Basalt · {basalt.model.name}</bdi>}
    {switchNeeded&&<small style={{display:'block'}}>{tr('Per caricare un GGUF, libera prima la memoria occupata da Basalt.')}</small>}
   </span>
   {detached&&<MemoryButton manager={manager} kind="basalt" modelId={basalt.model.id}/>}
  </div>}
 {showReview&&!model&&!switchNeeded&&(waiting||checkNeeded)&&<div className="managed-note" data-engine-switch="check">
   {waiting?<span role="status">{tr('Operazione in corso')}</span>:<>
     <span>{tr('Stato dei modelli incompleto. Aggiorna e riprova.')}</span>
     <Button data-engine-refresh="" onClick={review}>{tr('Ricontrolla la memoria')}</Button>
   </>}
 </div>}
 <div className="rows">
 {service&&!loaded?<Row label={tr(selected?'GGUF selezionato':'Modelli GGUF')} onClick={()=>go('hub','installed')}>
   {selected?<bdi>{selected.name}</bdi>:s.models.length+' '+tr('installati')}
 </Row>:<>
   <Row label={tr(service||detached?'GGUF caricato':'Modello caricato')} onClick={()=>go('hub',model?'installed:'+model.id:'installed')}>
     {model?<bdi>{model.name}</bdi>:gguf.kind==='clear'?tr('Nessuno'):tr(sys?'Stato da verificare':'In attesa di misure')}
   </Row>
   <Row label={tr(service||detached?'Motore GGUF':'Motore di inferenza')} onClick={()=>go('bench')}>{sys?.runtime||'—'} · {loaded?.backend||(s.settings.backend&&s.settings.backend!=='auto'?s.settings.backend:tr('Automatico'))}</Row>
   <Row label={tr("Thread di generazione")}>{loaded?.threads||sys?.threads||'—'}</Row>
 </>}
  {(gpuSuspended||sys?.gpuMonitor===false)&&<Row label={tr("Monitoraggio GPU")} onClick={()=>go('settings','hardware')}>
    {tr(gpuSuspended?'Sospeso per questo avvio':'Disattivato')}
  </Row>}
 <Row label={tr("Lavori in corso")} onClick={()=>go('agents')}>{busy}</Row>
 {context!=null&&context>0&&<Row label={tr(service?'Contesto GGUF':'Contesto per richiesta')}>{tr('{count} token',{count:context.toLocaleString(regional())})}</Row>}
 </div>
 <div className="actions stretch"><Button primary onClick={()=>go('bench')}>{tr("Motori e GPU")}</Button><Button onClick={()=>open('settings')}>{tr("Limiti")}</Button>
   {model ? <MemoryButton manager={manager} kind="gguf" modelId={model.id}/> :
    (!selected||gguf.kind==='clear'&&basalt.kind==='clear')&&
    <Button data-gguf-action={selected?'load':'choose'} onClick={engine} disabled={busy>0} hint={busy?tr("Attendi la fine del lavoro"):selected?tr("Avvia il motore locale"):tr('Apri Model Hub')}>
     {service?tr(selected?'Carica GGUF':'Scegli GGUF'):tr(selected?'Carica modello':'Scegli modello')}
    </Button>}
 </div></article>
}
export default function Home({system=false}:{system?:boolean}){
 const s=useStateData(),[focus,setFocus]=useState(()=>system ? initialGauge():0)
 const manager=useManaged()
 if(!system)return <Start advanced={s.profile.mode==='advanced'} manager={manager}/>
 const service=activeService(s)
 return <><PageHead title={tr('Risorse di sistema')}><MainActions/></PageHead>
  {service?<SystemService service={service} manager={manager}/>:<ConfigBar/>}
  <Gauges focus={focus} setFocus={setFocus} system/>
  <WindowsMemory/>
  <div className="homegrid"><Processes manager={manager}/><MeterPanel focus={focus}/></div></>
}
// Fixed documentation links from docs/BUILD.md. Copying is local and never
// launches a browser, a download or a privileged installer.
const microsoftPages=[
 ['Visual C++ x64','https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist'],
 ['WebView2','https://developer.microsoft.com/microsoft-edge/webview2/'],
] as const
export function Requirements(){
 const sys=telemetry.use().at(-1),[verified,setVerified]=useState('')
 const s=useStateData()
 return <><div className="actions"><Button primary onClick={async()=>{const r=await api<{version:string}>('engine.verify');setVerified(r.version);await measure();notify('Integrità ed esecuzione verificate')}}>{tr("Verifica motore")}</Button></div>
 <div className="twocol pkg-requirements" data-windows-requirements=""><section className="panel"><h2>{tr("Requisiti Windows")}</h2><p className="muted">{tr("Il motore CPU è incluso. I modelli si scelgono a parte.")}</p>
 <div className="rows">
 <Row label="WebView2 · Microsoft">{sys?.webview||tr("Verifica in corso")}</Row>
 <Row label="llama.cpp · MIT">{verified?tr("Verificato · b13665"):sys?.engineAvailable?tr("Presente · da verificare"):tr("Non trovato")}</Row>
 <Row label="Visual C++ x64 · Microsoft">{verified?tr("Caricamento riuscito"):tr("Incluso nella prova del motore")}</Row>
 <Row label={tr("Archivio SQLite")}>{tr("Aperto")}</Row>
 <Row label={tr("Modelli GGUF")} onClick={()=>go('hub')}>{s.models.length} {tr("installati")}<ArrowRight size={17}/></Row></div>
 {verified&&<p className="callout"><Check/>{verified}</p>}
 <h3>{tr('Ripara i prerequisiti')}</h3>
 <p>{tr('Chiudi EDEN e riapri il programma di installazione. Se manca Visual C++ x64 o WebView2, puoi autorizzare il download da Microsoft.')}</p>
 <small>{tr('Per installarli a mano, copia il link e aprilo nel browser.')}</small>
 <div className="inline wrap pkg-microsoft">{microsoftPages.map(([name,url])=>
  <Button className="small" key={name} data-microsoft-link={name} title={url}
    onClick={async()=>{await navigator.clipboard.writeText(url);notify('Link copiato')}}>{tr('Copia link')} · {name}</Button>)}</div>
 </section>
 <aside className="panel column"><h2>{tr("Ambiente")}</h2><div className="rows"><Row label={tr("Sistema")}>{sys?.os||'—'}</Row><Row label={tr("Edizione")}>{s.portable?tr("Portatile"):tr("Installata")}</Row><Row label={tr("Motore caricato")}>{sys?.engine?.backend||tr("Nessuno")}</Row><Row label={tr("Schede video")} onClick={()=>go('bench')}>{sys?.adapters?.length??'—'}</Row></div>
 <h3>{tr('Driver e lingue di Windows')}</h3>
 <p>{tr('CPU e Vulkan sono inclusi. Per la GPU usa un driver compatibile del produttore. EDEN installa solo le librerie CUDA della chat.')}</p>
 <p>{tr('Per le voci e il riconoscimento del testo cerca la lingua nelle impostazioni di Windows. Controlla le funzioni disponibili nelle opzioni della lingua.')}</p>
 <div className="inline wrap">
  <Button onClick={()=>go('components','cuda')}>CUDA · llama.cpp<ArrowRight size={16}/></Button>
  <Button onClick={()=>go('voice')}>{tr('Voce locale')}<ArrowRight size={16}/></Button>
  <Button onClick={()=>go('desktop')}>OCR<ArrowRight size={16}/></Button>
 </div></aside></div></>
}
