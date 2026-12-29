import {tr,regional,localTitle} from './i18n'
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type KeyboardEvent} from 'react'
import {MessageSquare,Activity,Monitor,FileText,Folder,Layers,ArrowRight,CornerDownRight,ShieldCheck,HardDrive,Minus,Plus,Maximize2,Network,Box,RefreshCw,Search} from 'lucide-react'
import Graph from 'graphology'
import {useStateData,go,getProject,getModel,api,telemetry} from './client'
import {Button,PageHead,Empty,SearchBox} from './ui'
import {NotePage} from './library/NotePage'
import {pointAt,pointLimit} from './library/geometry'
import {useFreshReading} from './pressure/fresh'
import type {State,View,System} from './types'
import './maps-hud.css'

type Point={id:string;title:string;sub:string;x:number;y:number;icon:React.ElementType;view:View;target?:string}
type Link={from:string;target:string;snippet:string;to?:string|null}
type GraphData={points:Point[];edges:[string,string][];missing:Link[];root:string}
function engineData(s:State,sys?:System):GraphData{
 const model=getModel(s),loaded=s.models.find(x=>x.id===sys?.engine?.model)
 const connected=s.connection?.active?s.connection:undefined
 const engineState=!sys?'In attesa di misure':sys.engine?'Motore attivo':sys.engineAvailable?'Su richiesta':'Da verificare'
 const points:Point[]=[
 {id:'chat',title:tr('Chat'),sub:tr(connected?.engine||s.settings.mode),x:170,y:140,icon:MessageSquare,view:'chat'},
 {id:'agents',title:tr('Agenti'),sub:tr('In corso')+' · '+s.jobs.filter(j=>j.kind==='agent'&&j.status==='running').length,x:170,y:310,icon:Activity,view:'agents'},
 {id:'notes',title:tr('Biblioteca'),sub:s.notes.filter(n=>!n.archived).length+' '+tr('note'),x:170,y:480,icon:Folder,view:'library'},
 {id:'gguf',title:model?.name||tr('Modelli'),sub:tr(model?'GGUF selezionato':'Nessuna selezione'),x:535,y:100,icon:Box,view:'hub',target:model?'installed:'+model.id:undefined},
 {id:'engine',title:'llama.cpp',sub:tr(engineState),x:535,y:310,icon:Layers,view:'system'},
 {id:'requests',title:tr('Lavori'),sub:tr('In coda')+' · '+s.jobs.filter(j=>j.status==='queued').length,x:535,y:525,icon:FileText,view:'agents',target:'jobs'},
 {id:'components',title:tr('Componenti'),sub:tr(!sys?'In attesa':sys.engineAvailable?'Motore presente':'Da verificare'),x:890,y:140,icon:ShieldCheck,view:'components'},
 {id:'cpu',title:sys?.engine?.backend||'CPU / GPU',sub:sys?.engine?tr('{count} thread',{count:sys.engine.threads}):tr(sys?'Non caricato':'In attesa'),x:890,y:310,icon:Monitor,view:'system'},
 {id:'context',title:tr('Contesto'),sub:sys?.engine?tr('{count} token',{count:sys.engine.context.toLocaleString(regional())}):tr(sys?'Non caricato':'In attesa'),x:890,y:480,icon:HardDrive,view:'system'}
 ]
 if(loaded&&loaded.id!==model?.id)points[4].sub=tr('Altro GGUF in RAM')
 const edges:[string,string][]=[['engine','chat'],['engine','agents'],['agents','notes'],['engine','requests'],['engine','cpu'],['cpu','context'],['requests','context'],['engine','gguf'],['gguf','components']]
 return {points,edges,root:'engine',missing:[]}
}
function knowledge(s:State,links:Link[]):GraphData{
 const docs=s.notes.filter(n=>!n.archived),g=new Graph({type:'directed',allowSelfLoops:false}),missing:Link[]=[]
 for(const n of docs)g.addNode(n.id)
 for(const ref of links){
  if(!g.hasNode(ref.from)||ref.from===ref.to)continue
  if(ref.to&&g.hasNode(ref.to)){
   if(!g.hasEdge(ref.from,ref.to))g.addEdge(ref.from,ref.to,{text:ref.snippet})
  }else missing.push(ref)
 }
 const sorted=[...docs].sort((a,b)=>g.degree(b.id)-g.degree(a.id))
 const points=sorted.map((n,i)=>{
  const [x,y]=i<pointLimit?pointAt(i,Math.min(pointLimit,sorted.length)):[540,310]
  return {id:n.id,title:n.title,sub:tr(n.kind==='report'?'Report':'Nota Markdown'),x,y,icon:FileText,view:'library' as const,target:n.id}
 })
 const edges=g.mapEdges((_edge,_attrs,src,tgt)=>[src,tgt] as [string,string])
 return {points,edges,root:points[0]?.id||'',missing}
}

type NoteGraph={links:Link[];truncated:boolean}
type GraphLoad={signature:string;data?:NoteGraph}
const clean=(value:string)=>value.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase(regional()).trim()
const shorten=(value:string,limit:number)=>{
 const chars=Array.from(value)
 return chars.length>limit?chars.slice(0,limit-1).join('')+'…':value
}
const destinations:Partial<Record<View,string>>={
 chat:'Apri chat',system:'Apri sistema',library:'Apri biblioteca',agents:'Apri agenti',
 hub:'Apri Model Hub',components:'Apri componenti'
}

// Keep incoming links, the selection and the view transform scoped to one
// project. The note graph does not subscribe to the machine's live samples.
export default function Maps({engine}:{engine:boolean}){
 const s=useStateData()
 const key=s.profile.id+'/'+s.project
 return engine?<EngineMap key={key} state={s}/>:<NoteMap key={key} state={s}/>
}
function EngineMap({state:s}:{state:State}){
 const sample=telemetry.use().at(-1)
 const sys=useFreshReading(sample?.at)?sample:undefined
 const data=useMemo(()=>engineData(s,sys),[s,sys])
 const loaded=s.models.find(m=>m.id===sys?.engine?.model)
 const detail=!sys?tr('In attesa di misure'):
  sys.engine?loaded?tr('Modello caricato')+' · '+loaded.name:tr('Motore attivo'):
  !sys.engineAvailable?tr('Controlla la disponibilità di llama.cpp in Componenti.'):
  !getModel(s)?tr('Scegli un GGUF in Model Hub per usare il motore locale.'):
  tr('Il modello è selezionato. Il motore si avvia alla prima richiesta locale.')
 return <Workspace data={data} engine info={<>
  {s.connection?.active&&<p>{tr('La chat usa {service}. Qui vedi solo il motore GGUF locale.',{service:tr(s.connection.engine)})}</p>}
  <p>{detail}</p>
 </>}/>
}
function NoteMap({state:s}:{state:State}){
 const [graph,load]=useState<GraphLoad>()
 const [attempt,retry]=useState(0)
 const signature=JSON.stringify([attempt,s.notes.map(n=>[n.id,n.rev,n.archived])])
 const hasNotes=s.notes.some(n=>!n.archived)
 useEffect(()=>{
  if(!hasNotes)return
  let stale=false
  api<NoteGraph>('note.links',{project:s.project,summary:true})
   .then(data=>{if(!stale)load({signature,data})})
   .catch(()=>{if(!stale)load({signature})})
  return ()=>{stale=true}
 },[s.project,signature,hasNotes])
 const current=graph?.signature===signature?graph:undefined
 const data=useMemo(()=>knowledge(s,current?.data?.links??[]),[s,current])
 return <Workspace data={data} project={localTitle(getProject(s).name)}
  waiting={!current||!current.data} info={!current?<p role="status">{tr('Caricamento…')}</p>:
  !current.data?<div className="map-warning" role="alert">
    <p>{tr('Collegamenti non disponibili. Puoi comunque aprire le note.')}</p>
    <Button className="small" onClick={()=>retry(i=>i+1)}><RefreshCw size={15}/>{tr('Riprova')}</Button>
  </div>:current.data.truncated?<p>{tr('Il grafo mostra i primi 20.000 collegamenti.')}</p>:undefined}/>
}

type WorkspaceProps={data:GraphData;engine?:boolean;project?:string;waiting?:boolean;info?:React.ReactNode}
function Workspace({data,engine=false,project,waiting=false,info}:WorkspaceProps){
 const {points,edges,missing}=data
 const [focused,select]=useState('')
 const [expanded,expand]=useState(false)
 const [query,search]=useState('')
 const term=expanded?clean(query):''
 const byID=useMemo(()=>new Map(points.map(n=>[n.id,n])),[points])
 const selected=byID.get(focused)||byID.get(data.root)
 const near=useMemo(()=>{
  const adjacent=new Set<Point>()
  for(const [a,b] of edges){
   if(a===selected?.id||b===selected?.id)adjacent.add(byID.get(a===selected.id?b:a)!)
  }
  return [...adjacent]
 },[selected,byID,edges])
 const found=useMemo(()=>!term?points:points.filter(p=>clean(p.title).includes(term)),[term,points])
 const references=useMemo(()=>!term?missing:missing.filter(m=>
  clean(m.target).includes(term)||clean(byID.get(m.from)?.title??'').includes(term)),[term,missing,byID])
 const visible=useMemo(()=>{
  if(points.length<=pointLimit)return points
  const group=new Set<Point>()
  if(selected)group.add(selected)
  for(const pool of (term?[found,near,points]:[near,points])){
   for(const p of pool){if(group.size>=pointLimit)break;group.add(p)}
  }
  return [...group].map((p,i)=>{const [x,y]=pointAt(i,group.size);return {...p,x,y}})
 },[points,selected,near,term,found])
 const launch=selected?.id==='requests'?'Apri lavori':engine&&selected?destinations[selected.view]:'Apri nota'
 return <>
  <PageHead title={tr(engine?'Mappa di llama.cpp':'Grafo della conoscenza')}>
   <Button className="plain small" onClick={()=>go(engine?'graph':'map')}>
    {engine?<Network size={16} aria-hidden/>:<Layers size={16} aria-hidden/>}
    {tr(engine?'Grafo note':'Mappa llama.cpp')}
   </Button>
   {engine?<Button onClick={()=>go('bench')}>{tr('Motori e GPU')}<ArrowRight size={16} aria-hidden/></Button>:
    selected&&<Button onClick={()=>go('library','new')}><Plus size={16} aria-hidden/>{tr('Nuova nota')}</Button>}
  </PageHead>
  <div className="mapgrid map-hud" data-empty={!selected||undefined}>
   {!selected?<div className="mapcanvas dotgrid">
    <Empty icon={Network} title={tr('Il grafo parte dalle tue note')} action={<div className="actions wrap">
     <Button onClick={()=>go('library')}>{tr('Apri biblioteca')}</Button>
     <Button primary onClick={()=>go('library','new')}>{tr('Nuova nota')}</Button>
    </div>}>
     {project} · {tr('Sono visibili solo le note di questo progetto. Le note archiviate restano fuori dal grafo.')}
     <br/>{tr('Collega due note con [[Titolo]] per visualizzare il legame.')}
    </Empty>
   </div>:<>
    <MapCanvas engine={engine} selected={selected} select={select} visible={visible} all={points}
      near={near} edges={edges} waiting={waiting}/>
    <aside className="panel column map-details" aria-label={tr('Dettagli')}>
     <div className="map-selection" aria-live="polite">
      <small>{engine?selected.sub:project+' · '+selected.sub}</small>
      <h2 dir="auto">{selected.title}</h2>
     </div>
     <Button primary onClick={()=>go(selected.view,selected.target)}>
      {tr(launch??'Apri')}<ArrowRight size={16} aria-hidden/>
     </Button>
     {info&&<div className="map-info">{info}</div>}
     {!engine&&<details className="map-index" onToggle={e=>expand(e.currentTarget.open)}>
      <summary><Search size={16} aria-hidden/>{missing.length?tr('Indice e link irrisolti (')+missing.length+')':tr('Cerca nelle note')}</summary>
      {expanded&&<>
       <SearchBox value={query} onChange={search} placeholder={tr('Titolo o collegamento…')}/>
       <div className="list notelist">
        <NotePage key={'missing'+term} rows={references} perPage={8} render={(m,i)=>
         <Button className="listrow" key={i} onClick={()=>go('library',m.from)}>
          <strong>{byID.get(m.from)?.title} → {m.target}</strong><small>{tr('Assente o ambiguo')}</small>
         </Button>}/>
        {!!found.length&&<h4>{tr('Note')}</h4>}
        <NotePage key={'notes'+term} rows={found} render={n=>
         <Button className="listrow" key={n.id} aria-current={n.id===selected.id||undefined} onClick={()=>select(n.id)}>{n.title}</Button>}/>
        {!found.length&&!references.length&&<p role="status">{tr('Nessun risultato')}</p>}
       </div>
      </>}
     </details>}
     {!waiting&&<section className="map-neighbors">
      <h3>{tr('Collegamenti diretti')} <span>{near.length}</span></h3>
      <NotePage key={selected.id} rows={near} perPage={8} render={n=>
       <Button key={n.id} className="plain" onClick={()=>select(n.id)}>
        <CornerDownRight size={16} aria-hidden/><bdi>{n.title}</bdi>
       </Button>}/>
      {!near.length&&<p className="muted">{tr('Collega due note con [[Titolo]] per visualizzare il legame.')}</p>}
     </section>}
    </aside>
   </>}
  </div>
 </>
}

type CanvasProps={
 engine:boolean;selected:Point;select:(id:string)=>void;visible:Point[];all:Point[]
 near:Point[];edges:[string,string][];waiting:boolean
}
type Drag={pointer:number;startX:number;startY:number;scale:number}
const center={x:540,y:310}
const initialView={x:0,y:0,zoom:1}
function MapCanvas({engine,selected,select,visible,all,near,edges,waiting}:CanvasProps){
 const [view,setView]=useState(initialView)
 const {zoom,x,y}=view
 const canvas=useRef<SVGSVGElement>(null)
 const drag=useRef<Drag|null>(null)
 const fromKeys=useRef(false)
 const rendered=useMemo(()=>new Map(visible.map(n=>[n.id,n])),[visible])
 const target=rendered.get(selected.id)!
 useLayoutEffect(()=>{
  if(fromKeys.current){
   canvas.current?.querySelector<SVGGElement>('[tabindex="0"]')?.focus({preventScroll:true})
   fromKeys.current=false
  }
  setView(v=>v.zoom===1?initialView:{zoom:v.zoom,x:(center.x-target.x)*v.zoom,y:(center.y-target.y)*v.zoom})
 },[selected.id,target.x,target.y])
 // Keep one tab stop even for a full vault. Arrow keys follow the stable
 // index, not the re-centred slice used to draw large note collections.
 function keyboard(e:KeyboardEvent<SVGGElement>,node:Point){
  if(e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return
  if(e.key===' '||e.key==='Enter'){
   e.preventDefault()
   if(!e.repeat)select(node.id)
   return
  }
  const i=all.findIndex(n=>n.id===node.id)
  const next=e.key==='Home'?0:e.key==='End'?all.length-1:
   e.key==='ArrowRight'||e.key==='ArrowDown'?(i+1)%all.length:
   e.key==='ArrowLeft'||e.key==='ArrowUp'?(i+all.length-1)%all.length:-1
  if(next<0)return
  e.preventDefault()
  if(all[next].id===selected.id)return
  fromKeys.current=true
  select(all[next].id)
 }
 function scale(delta:number){
  const next=Math.max(.6,Math.min(3,Math.round((zoom+delta)*10)/10))
  setView({x:x*next/zoom,y:y*next/zoom,zoom:next})
 }
 // Paint the background edges in one pass so dense projects do not create
 // thousands of elements. Selected links stay on top.
 const paths=useMemo(()=>{
  const light:string[]=[],dim:string[]=[]
  for(const [a,b] of edges){
   const start=rendered.get(a),end=rendered.get(b)
   if(!start||!end)continue
   const middle=(start.x+end.x)/2
   const lines=a===selected.id||b===selected.id?light:dim
   lines.push('M'+start.x+' '+start.y+' C'+middle+' '+start.y+' '+middle+' '+end.y+' '+end.x+' '+end.y)
  }
  return {light:light.join(' '),dim:dim.join(' ')}
 },[edges,rendered,selected.id])
 const neighbors=useMemo(()=>new Set(near.map(n=>n.id)),[near])
 return <div className="mapcanvas dotgrid" data-map-mode={engine?'engine':'notes'}>
  <svg ref={canvas} viewBox="0 0 1080 630" role="group" aria-label={tr('Mappa interattiva')}
   onPointerDown={e=>{
    if(!e.isPrimary||e.button!==0||(e.target as Element).closest('[role=button]'))return
    const scale=e.currentTarget.getScreenCTM()?.a
    if(!scale)return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current={pointer:e.pointerId,startX:e.clientX-x*scale,startY:e.clientY-y*scale,scale}
   }}
   onLostPointerCapture={()=>{drag.current=null}}
   onPointerMove={e=>{
    const d=drag.current
    if(!d||d.pointer!==e.pointerId||!e.currentTarget.hasPointerCapture(e.pointerId))return
    const clamp=(n:number,bound:number)=>Math.max(-bound,Math.min(bound,n))
    setView({zoom,x:clamp((e.clientX-d.startX)/d.scale,center.x*zoom),
     y:clamp((e.clientY-d.startY)/d.scale,center.y*zoom)})
   }}>
   <g transform={'translate('+(center.x+x)+' '+(center.y+y)+') scale('+zoom+') translate(-540 -310)'}>
    <path d={paths.dim} fill="none" stroke="var(--mapedge)" strokeWidth={1.3} vectorEffect="non-scaling-stroke"/>
    <path d={paths.light} fill="none" stroke="var(--slate)" strokeWidth={1.65} vectorEffect="non-scaling-stroke"/>
    {visible.map(n=>{
     const chosen=n.id===selected.id
     const fg=chosen?'var(--inverse)':'var(--ink)'
     const dense=visible.length>40&&!chosen
     const label=chosen||visible.length<=10||(near.length<=6&&neighbors.has(n.id))
     return <g key={n.id} role="button" aria-label={n.title} aria-pressed={chosen} tabIndex={chosen?0:-1}
      transform={'translate('+n.x+','+n.y+')'} onClick={()=>select(n.id)} onKeyDown={e=>keyboard(e,n)}>
      <title>{n.title+' · '+n.sub}</title>
      {engine?<><rect x="-123" y="-43" width="246" height="86" rx="14" fill={chosen?'var(--accent)':'var(--tile)'} stroke="var(--mapgrid)"/>
       <g transform="translate(-106,-13)" color={fg}><n.icon size={26} strokeWidth={1.7}/></g>
       <text x="-66" y="-5" fontSize="19" fontWeight="650" fill={fg}>{shorten(n.title,16)}</text>
       <text x="-66" y="21" fontSize="16" fill={chosen?'var(--inverse)':'var(--dim)'}>{shorten(n.sub,19)}</text>
      </>:<>
       <circle r={dense?16:23} fill="var(--soft)" stroke={chosen?'var(--accent)':'var(--line)'}/>
       <circle r={dense?7:11} fill={chosen?'var(--accent)':'var(--silver)'}/>
       {label&&<><rect x="-86" y="27" width="172" height="35" rx="18" fill={chosen?'var(--accent)':'var(--soft)'}/>
        <text textAnchor="middle" y="50" fontSize="17" fill={fg}>{shorten(n.title,16)}</text></>}
      </>}
     </g>
    })}
   </g>
  </svg>
  <div className="map-controls">
   <div className="mapcaption">
    <span>{tr(engine?'Nodi':'Note')} <b>{all.length.toLocaleString(regional())}</b></span>
    {!waiting&&<span>{tr('Collegamenti')} <b>{edges.length.toLocaleString(regional())}</b></span>}
    {visible.length<all.length&&<span>{tr('Visibili sulla mappa · {count}',{count:visible.length})}</span>}
   </div>
   <div className="maptools">
    <Button className="icon" label={tr('Riduci')} disabled={zoom<=.6} onClick={()=>scale(-.2)}><Minus size={16}/></Button>
    <Button className="plain small" label={tr('Adatta')} onClick={()=>setView(initialView)}>
     <Maximize2 size={15} aria-hidden/>{Math.round(zoom*100)}%
    </Button>
    <Button className="icon" label={tr('Aumenta')} disabled={zoom>=3} onClick={()=>scale(.2)}><Plus size={16}/></Button>
   </div>
  </div>
 </div>
}
