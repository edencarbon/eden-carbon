import {Goal} from './launch/Goal'
import {contextHistory, fixedPoints, metricHistory, readings, responses} from './launch/metrics'
import EasyHome from './EasyHome'
import {ManagedHome} from './managed'
import {useManaged} from './managed/useManaged'
import WindowsMemory from './pressure'
import {useState} from 'react'
import {MessageSquare,FileText,Folder,Workflow,Box,Activity,Search,ArrowRight,Plus,BookOpen,Monitor,Power,LoaderCircle,Check,ChartSpline,HardDrive} from 'lucide-react'
import {Button,Help,PageHead,Row,Empty} from './ui'
import {MainActions,ConfigBar} from './controls'
import {change,api,measure,notify,formatBytes,newChat,getModel,getProject,go,open,time,kilo,gb,telemetry,useStateData,selectChat,statusLabel} from './client'
import type {View} from './types'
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
 const label=[gpu?.name?.replace(/^(?:NVIDIA\s+)?(?:GeForce\s+)?(?:AMD\s+)?/i,'')||'Processore',gpu?'Memoria video':'Memoria RAM',gpu?'Memoria RAM':'Disco locale','Contesto'][focus]
 const latest=contextHistory(s.messages)
 const series=focus===3?latest.map(m=>m.percent):metricHistory(rows,focus)
 const used=latest.at(-1)?.used??0
 const memory=(focus===0||focus===1)&&gpu?gpu.total-gpu.used:sys?.available
 const activity=series.at(-1)
 return <aside className="panel meter"><div className="meter-heading"><h2 title={focus===0?gpu?.name:undefined}>{tr(label)}<Help topic={tr(label)} text={tr(focus===3?'Token dell’ultima richiesta completa, inclusa la risposta. Il grafico mostra una misura per risposta.':'Le misure sono campioni reali raccolti con l’app aperta. Il grafico parte dalla prima lettura e si aggiorna ogni due secondi.')}/></h2>
 {sys&&<small className="meter-time" title={tr("Ultima misura ·")+' '+time(sys.at)}>{time(sys.at)}</small>}</div>
 <div className="chartwrap"><LineChart count={focus===3?responses:readings} aria={tr('Storico · {metric}',{metric:tr(label)})} series={series}/>{!series.length&&<small>{tr("In attesa di misure")}</small>}</div>
 <div className="rows">
 <Row label={tr([gpu?'Utilizzo GPU':'Utilizzo CPU','Memoria usata',gpu?'RAM usata':'Spazio usato','Token utilizzati'][focus])}>{focus===3?used.toLocaleString(regional()):activity===undefined?'—':Math.round(activity)+'%'}</Row>
 <Row label={focus===3?tr("Finestra"):focus===2&&!gpu?tr("Spazio libero"):tr("Memoria libera")}>{focus===3?tr('{count} token',{count:kilo(latest.at(-1)?.limit??s.settings.context)}):focus===2&&!gpu?formatBytes(sys?.diskFree):memory!=null?gb(memory)+' GB':'—'}</Row>
 <Row label={tr("Motore")} onClick={()=>go('map')}>{sys?.engine?'llama.cpp · '+sys.engine.backend:model?tr("Su richiesta"):tr("Nessun modello")}</Row>
 </div>
 </aside>
}
function Gauges({focus,setFocus,system}:{focus:number;setFocus:(n:number)=>void;system:boolean}){
 const s=useStateData(),sys=telemetry.use().at(-1),gpu=sys?.gpu
 const latest=contextHistory(s.messages).at(-1)
 const tokens=latest?.used??0,limit=latest?.limit??s.settings.context
 const ram:[string,string,number]=[system?'RAM usata':'RAM',sys?gb(sys.used)+' / '+gb(sys.total)+(system?' GiB':' GB'):'—',sys?sys.used/sys.total:0]
 const data:Array<[string,string,number]>=[
  [gpu?'GPU · '+gpu.name.replace(/^(?:NVIDIA\s+)?(?:GeForce\s+)?(?:AMD\s+)?/i,''):'CPU'+(sys?' · '+tr('{count} thread',{count:sys.cores}):''),sys&&(gpu||sys.cpu!=null)?Math.round(gpu?.load??sys.cpu??0)+'%':'—',(gpu?.load??sys?.cpu??0)/100],
  gpu?['VRAM',gb(gpu.used)+' / '+gb(gpu.total)+' GB',gpu.used/gpu.total]:ram,
  gpu?ram:['Disco · spazio libero',formatBytes(sys?.diskFree),sys?sys.diskFree/sys.diskTotal:0],
  ['Contesto',kilo(tokens)+' / '+kilo(limit),tokens/limit]
 ]
 return <div className="gauges">{data.map(([label,value,pct],i)=><Gauge key={i} label={label} percent={pct} value={value} active={i===focus} click={()=>setFocus(i)}/>)}</div>
}
import {greet,tr,regional,spaceName,localTitle,userLabel} from './i18n'
function Quick(){
 const s=useStateData(), model=getModel(s)
 const quick:[React.ElementType,string,()=>unknown][]=[
 [MessageSquare,'Nuova chat',()=>newChat()],[Search,'Cerca nelle note',()=>go('search')],[FileText,'Analizza file',()=>go('chat','attach')],
 [Box,'Model Hub',()=>go('hub')],s.profile.mode==='advanced'?[Workflow,'Studio nodi',()=>go('nodes')]:[FileText,'Biblioteca',()=>go('library')],[Folder,'Grafo note',()=>go('graph')]]
 const chats=s.chats.filter(c=>c.title!=='Nuova chat'||c.draft).slice(0,3)
 return <article className="panel quick"><h2>{tr("Azioni rapide")}</h2>
 <div className="quickgrid">{quick.map(([Icon,name,fn])=><Button key={name} onClick={fn}><Icon/>{tr(name)}</Button>)}</div>
 <div className="rows recents">
 {chats.length?chats.map(c=><Row key={c.id} label={localTitle(c.title)} onClick={()=>selectChat(c.id)}>{c.draft?tr("Bozza"):tr("Chat")} · {new Date(c.modified).toLocaleDateString(regional(),{day:'numeric',month:'short'})}</Row>):<>
 <Row label={tr("Progetto attivo")} onClick={()=>open('chooseProject')}>{localTitle(getProject(s).name)}<ArrowRight size={17}/></Row>
 <Row label={tr("Modello locale")} onClick={()=>go('hub')}>{model?.name||tr("Scegli un modello")}<ArrowRight size={17}/></Row>
 <Row label={tr("Biblioteca")} onClick={()=>go('library')}>{s.notes.filter(n=>!n.archived).length} {tr("note")}<ArrowRight size={17}/></Row>
 </>}
 </div></article>
}
function Processes(){
 const s=useStateData(), sys=telemetry.use().at(-1), model=s.models.find(m=>m.id===sys?.engine?.model),selected=getModel(s)
 const busy=s.jobs.filter(j=>j.status==='running').length
 async function engine(){
  if(!selected&&!model)return go('hub')
  if(model)await api('engine.unload')
  else await api('engine.load')
  await measure();notify(model?'Modello scaricato dalla RAM':'Modello pronto')
 }
 return <article className="panel processes"><h2>{tr("Processi locali")}</h2>
 <div className="rows">
 <Row label={tr("Modello caricato")} onClick={()=>go('hub')}>{model?.name||tr("Nessuno")}</Row>
 <Row label={tr("Motore di inferenza")} onClick={()=>go('bench')}>{sys?.runtime||'—'} · {sys?.engine?.backend||(s.settings.backend&&s.settings.backend!=='auto'?s.settings.backend:tr('Automatico'))}</Row>
 <Row label={tr("Thread di generazione")}>{sys?.engine?.threads||sys?.threads||'—'}</Row>
 {sys?.gpuMonitor===false&&<Row label={tr("Monitoraggio GPU")} onClick={()=>go('settings','hardware')}>{tr('Disattivato')}</Row>}
 <Row label={tr("Lavori in corso")} onClick={()=>go('agents')}>{busy}</Row>
 <Row label={tr("Contesto per richiesta")}>{tr('{count} token',{count:(sys?.engine?.context??s.settings.context).toLocaleString(regional())})}</Row>
 </div>
 <div className="actions stretch"><Button primary onClick={()=>go('bench')}>{tr("Motori e GPU")}</Button><Button onClick={()=>open('settings')}>{tr("Limiti")}</Button><Button onClick={engine} disabled={busy>0} hint={busy?tr("Attendi la fine del lavoro"):model?tr("Libera la RAM senza eliminare il file"):tr("Avvia il motore locale")}>{model?tr("Libera memoria"):selected?tr("Carica modello"):tr("Scegli modello")}</Button></div></article>
}
export default function Home({system=false}:{system?:boolean}){
 const s=useStateData(),[focus,setFocus]=useState(0)
 const manager=useManaged(!system)
 if(!system&&s.profile.mode!=='advanced')return <EasyHome manager={manager}/>
 return <><PageHead title={system?tr('Risorse di sistema'):s.profile.name==='Utente'&&s.profile.greeting==='Bentornato'?tr('Panoramica'):greet(s.profile.greeting)+', '+userLabel(s.profile.name)}><MainActions/></PageHead>
 {!system&&<Goal compact key={s.project}/>}
 {!system&&<ManagedHome owner={manager}/>}
 <ConfigBar managed={manager.status}/><Gauges focus={focus} setFocus={setFocus} system={system}/>
 {system&&<WindowsMemory/>}
 <div className="homegrid">{system?<Processes/>:<Quick/>}<MeterPanel focus={focus}/></div></>
}
export function Requirements(){
 const sys=telemetry.use().at(-1),[verified,setVerified]=useState('')
 const s=useStateData()
 return <><div className="actions"><Button primary onClick={async()=>{const r=await api<{version:string}>('engine.verify');setVerified(r.version);await measure();notify('Integrità ed esecuzione verificate')}}>{tr("Verifica motore")}</Button></div>
 <div className="twocol"><section className="panel"><h2>{tr("Necessari")}</h2><p className="muted">{tr("Il motore CPU è incluso. I modelli si scelgono a parte.")}</p>
 <div className="rows">
 <Row label="WebView2 · Microsoft">{sys?.webview||tr("Verifica in corso")}</Row>
 <Row label="llama.cpp · MIT">{verified?tr("Verificato · b13665"):sys?.engineAvailable?tr("Presente · da verificare"):tr("Non trovato")}</Row>
 <Row label="Visual C++ x64 · Microsoft">{verified?tr("Caricamento riuscito"):tr("Incluso nella prova del motore")}</Row>
 <Row label={tr("Archivio SQLite")}>{tr("Aperto")}</Row>
 <Row label={tr("Modelli GGUF")} onClick={()=>go('hub')}>{s.models.length} {tr("installati")}<ArrowRight size={17}/></Row></div>
 {verified&&<p className="callout"><Check/>{verified}</p>}
 <p className="muted">{tr("Se il motore è danneggiato, chiudi l’app e riesegui l’installer per riparare i file. Per il runtime Microsoft usa il pacchetto ufficiale Visual C++ x64.")}</p></section>
 <aside className="panel column"><h2>{tr("Ambiente")}</h2><div className="rows"><Row label={tr("Sistema")}>{sys?.os||'—'}</Row><Row label={tr("Edizione")}>{s.portable?tr("Portatile"):tr("Installata")}</Row><Row label={tr("Motore caricato")}>{sys?.engine?.backend||tr("Nessuno")}</Row><Row label={tr("Schede video")} onClick={()=>go('bench')}>{sys?.adapters?.length??'—'}</Row></div>
 <p className="muted">{tr("CPU e Vulkan inclusi. Il modulo CUDA è facoltativo e separato dai driver. Puoi importarlo, verificarlo o rimuoverlo da Motori e GPU.")}</p><Button className="push" onClick={()=>go('bench','Moduli')}>{tr("Gestisci motori")} <ArrowRight/></Button></aside></div></>
}
