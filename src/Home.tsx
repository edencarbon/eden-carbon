import {contextHistory, fixedPoints, measurement, metricHistory, readings, resourceOrder, responses, type Resource} from './launch/metrics'
import EasyHome from './EasyHome'
import SystemService,{activeService} from './managed/SystemService'
import {useManaged} from './managed/useManaged'
import {basaltState,noGguf} from './managed/engineSwitch'
import {useEngineSwitch} from './managed/useEngineSwitch'
import {MemoryButton} from './model-memory'
import WindowsMemory from './pressure'
import {binarySize} from './pressure/logic'
import {useFreshReading} from './pressure/fresh'
import {useEffect,useState} from 'react'
import {ArrowRight,Check,Activity,Monitor} from 'lucide-react'
import {Button,Help,PageHead,Row} from './ui'
import {ConfigBar} from './controls'
import './system-hud.css'
import {api,current,measure,notify,getModel,go,time,kilo,telemetry,useStateData,route,open} from './client'
import {tr,regional} from './i18n'

function percentage(n?:number) {
 return n==null ? '—' : n.toLocaleString(regional(),{maximumFractionDigits:1})+'%'
}

function capacity(used:number,total:number) {
 const taken=binarySize(used,regional()), maximum=binarySize(total,regional())
 // Keep unlike units explicit and never strand a unit on its own line.
 const unit=maximum.slice(maximum.lastIndexOf(' '))
 const amount=taken.endsWith(unit)?taken.slice(0,-unit.length):taken
 return amount.replace(' ','\u00a0')+' / '+maximum.replace(' ','\u00a0')
}

export function Gauge({label,value,percent,active,click}:{label:string;value:string;percent?:number;active?:boolean;click:()=>void}){
 const segments=percent==null||percent<=0?0:percent>=100?16:Math.max(1,Math.min(15,Math.round(16*percent/100)))
 return <Button className={'gauge '+(active?'active':'')} onClick={click} aria-pressed={!!active} aria-controls="system-chart"
   label={value==='—'?label+' · '+tr('Non disponibile'):undefined}
   hint={tr('Mostra grafico · {metric}',{metric:label})}>
   <span>{label}</span>
   <div><strong>{value}</strong><i aria-hidden="true">{Array.from({length:16},(_,i)=><b key={i} className={i<segments?'on':''}/>)}</i></div>
 </Button>
}

export function LineChart({series,top=100,aria,count=readings}:{series:number[];top?:number;aria:string;count?:number}){
 const coords=fixedPoints(series,count,top)
 const levels=fixedPoints([top,top*.75,top*.5,top*.25,0],5,top)
 const last=coords.at(-1)
 return <svg className="chart" viewBox="0 0 520 156" preserveAspectRatio="none" role="img" aria-label={aria}>
   {levels.map(([,y])=><path key={y} d={'M0 '+y+'H520'} stroke="var(--line)" vectorEffect="non-scaling-stroke" />)}
   {last&&<>
     <polyline fill="none" stroke="currentColor" strokeWidth="2.25" points={coords.map(c=>c.join(',')).join(' ')} strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
     <path d={'M'+last.join(' ')+'h0'} stroke="currentColor" strokeLinecap="round" strokeWidth="6" vectorEffect="non-scaling-stroke"/>
   </>}
 </svg>
}

type Selection=Resource|'context'
type Metric={
 id:Selection; label:string; value:string; percent?:number; title:string
 usageLabel:string; usage:string; detailLabel:string; detail:string
}

function initialGauge(){
 const target=route.get().target
 return target&&/^[0-3]$/.test(target)?Number(target):0
}

function SystemMetrics({manager}:{manager:ReturnType<typeof useManaged>}){
 const s=useStateData(),page=route.use(),rows=telemetry.use(),sys=rows.at(-1),gpu=sys?.gpu
 const fresh=useFreshReading(sys?.at), service=activeService(s), model=getModel(s)
 const [selected,select]=useState<Selection|number>(initialGauge)
 useEffect(()=>{if(page.target)select(initialGauge())},[page])

 const name=gpu?.name?.replace(/^(?:NVIDIA\s+)?(?:GeForce\s+)?(?:AMD\s+)?/i,'').trim()
 const labels={
   cpu:'CPU'+(sys?.cores?' · '+tr('{count} thread',{count:sys.cores}):''),
   gpu:name?'GPU · '+name:'GPU', ram:tr('RAM usata'), vram:'VRAM', disk:tr('Disco · spazio usato')
 }
 const titles={cpu:tr('Processore'),gpu:name||'GPU',ram:tr('Memoria RAM'),vram:tr('Memoria video'),disk:tr('Disco locale')}
 const usage={cpu:tr('Utilizzo CPU'),gpu:tr('Utilizzo GPU'),ram:tr('RAM usata'),vram:tr('VRAM usata'),disk:tr('Spazio usato')}
 const metrics:Metric[]=resourceOrder(gpu).map(id=>{
   const {percent,used,total,free}=measurement(fresh?sys:undefined,id)
   return {
     id,label:labels[id],title:titles[id],percent,
     value:used!=null&&total!=null?capacity(used,total):percentage(percent),
     usageLabel:usage[id],usage:percentage(percent),
     detailLabel:tr(id==='disk'?'Spazio libero':id==='gpu'||id==='vram'?'VRAM libera':'RAM disponibile'),
     detail:free==null?'—':binarySize(free,regional()),
   }
 })
 const history=contextHistory(s.messages), latest=history.at(-1)
 const limit=latest?.limit??(service?service.context:s.settings.context)
 metrics.push({
   id:'context',label:tr(service&&latest?'Ultima richiesta':'Contesto'),title:tr('Contesto'),
   value:limit?kilo(latest?.used??0)+' / '+kilo(limit):'—',percent:latest?.percent,
   usageLabel:tr('Token utilizzati'),usage:latest?.used.toLocaleString(regional())??'—',
   detailLabel:tr('Finestra'),detail:limit?tr('{count} token',{count:kilo(limit)}):'—'
 })

 // A numeric deep link addresses a position. A user selection follows its
 // resource if the GPU becomes available and RAM moves to another column.
 const index=typeof selected==='number'?selected:Math.max(0,metrics.findIndex(m=>m.id===selected))
 const active=metrics[index],context=active.id==='context'
 const series=context?history.map(m=>m.percent):fresh?metricHistory(rows,index):[]
 const missing=tr(context?'In attesa della prima risposta con conteggio dei token':sys&&!fresh?
   'Misura scaduta. In attesa di nuovi dati.':'In attesa di misure')
 const aria=tr('Storico · {metric}',{metric:active.title})+' · '+(series.length?percentage(series.at(-1)):missing)
 return <div className="system-metrics">
   <div className="gauges" role="group" aria-label={tr('Risorse di sistema')}>
     {metrics.map(m=><Gauge key={m.id} label={m.label} value={m.value} percent={m.percent} active={m===active} click={()=>select(m.id)}/>)}
   </div>
   <div className="homegrid">
     <aside className="panel meter" id="system-chart" aria-label={active.title}>
       <div className="meter-heading">
         <h2 title={active.id==='gpu'?gpu?.name:undefined}><bdi>{active.title}</bdi>
           <Help topic={active.title} text={tr(context?'Token dell’ultima richiesta completa, inclusa la risposta. Il grafico mostra una misura per risposta.':'Le misure sono campioni reali raccolti con l’app aperta. Il grafico parte dalla prima lettura e si aggiorna ogni due secondi.')}/>
         </h2>
         {!context&&sys&&Number.isFinite(sys.at)&&sys.at>0&&<small className="meter-time" title={tr('Ultima misura ·')+' '+time(sys.at)}>{time(sys.at)}</small>}
       </div>
       <div className="chartwrap">
         <div className="meter-plot">
           <div className="meter-scale" aria-hidden="true"><span>100%</span><span>50%</span><span>0%</span></div>
           <LineChart count={context?responses:readings} aria={aria} series={series}/>
           {!series.length&&<small>{missing}</small>}
         </div>
         {!!series.length&&<div className="meter-summary">
           <span>{tr(context?'Risposte':'Campioni')} <b>{series.length}</b></span>
           <span>{tr('Media')} <b>{percentage(series.reduce((a,b)=>a+b,0)/series.length)}</b></span>
           <span>{tr('Picco')} <b>{percentage(Math.max(...series))}</b></span>
         </div>}
       </div>
       <div className="rows">
         <Row label={active.usageLabel}>{active.usage}</Row>
         <Row label={active.detailLabel}>{active.detail}</Row>
         {service?<Row label={tr('Servizio attivo')} onClick={service.manage}><bdi>{service.engine}</bdi></Row>
           :<Row label={tr('Motore')} onClick={()=>go('map')}>
             {!fresh?tr('In attesa di misure'):sys?.engine?'llama.cpp · '+sys.engine.backend:model?tr('Su richiesta'):tr('Nessun motore collegato')}
           </Row>}
       </div>
     </aside>
     <Processes manager={manager}/>
   </div>
 </div>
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
 <div className="actions stretch"><Button onClick={()=>open('settings')}>{tr("Parametri del progetto")}</Button>
   {model ? <MemoryButton manager={manager} kind="gguf" modelId={model.id}/> :
    (!selected||gguf.kind==='clear'&&basalt.kind==='clear')&&
    <Button primary data-gguf-action={selected?'load':'choose'} onClick={engine} disabled={busy>0} hint={busy?tr("Attendi la fine del lavoro"):selected?tr("Avvia il motore locale"):tr('Apri Model Hub')}>
     {service?tr(selected?'Carica GGUF':'Scegli GGUF'):tr(selected?'Carica modello':'Scegli modello')}
    </Button>}
 </div></article>
}
export default function Home({system=false}:{system?:boolean}){
 const s=useStateData()
 const manager=useManaged()
 if(!system)return <EasyHome advanced={s.profile.mode==='advanced'} manager={manager}/>
 const service=activeService(s)
 return <><PageHead title={tr('Risorse di sistema')}>
   <Button onClick={()=>go('components','Necessari')}><Monitor size={16} aria-hidden/>{tr('Requisiti Windows')}</Button>
   <Button onClick={()=>go('bench')}><Activity size={16} aria-hidden/>{tr('Motori e GPU')}</Button>
  </PageHead>
  {service?<SystemService service={service} manager={manager}/>:<ConfigBar controller={manager}/>}
  <SystemMetrics manager={manager}/>
  <WindowsMemory/></>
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
