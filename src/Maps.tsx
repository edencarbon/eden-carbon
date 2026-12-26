import {tr,regional,localTitle} from './i18n'
import {useEffect,useMemo,useState} from 'react'
import {MessageSquare,Activity,Monitor,FileText,Folder,Layers,ArrowRight,CornerDownRight,ShieldCheck,HardDrive,Boxes,Minus,Plus,Maximize2,Network,Workflow,Box} from 'lucide-react'
import Graph from 'graphology'
import {useStateData,go,getProject,getModel,api,telemetry,fail} from './client'
import {Button,PageHead,Empty,Row,Select,SearchBox} from './ui'
import {ConfigBar} from './controls'
import {NotePage} from './library/NotePage'
import {pointAt,pointLimit} from './library/geometry'
import type {State,View,System} from './types'
type Point={id:string;title:string;sub:string;x:number;y:number;icon:React.ElementType;view:View}
type Link={from:string;target:string;snippet:string;to?:string|null}
type GraphData={points:Point[];edges:[string,string][];missing:Link[];root:string}
function engineData(s:State,sys?:System):GraphData{
 const model=getModel(s),loaded=s.models.find(x=>x.id===sys?.engine?.model)
 const points:Point[]=[
 {id:'chat',title:tr('Chat'),sub:tr(s.settings.mode),x:170,y:140,icon:MessageSquare,view:'chat'},
 {id:'agents',title:tr('Agenti'),sub:tr('In corso')+' · '+s.jobs.filter(j=>j.kind==='agent'&&j.status==='running').length,x:170,y:310,icon:Activity,view:'agents'},
 {id:'notes',title:tr('Biblioteca'),sub:s.notes.filter(n=>!n.archived).length+' '+tr('note'),x:170,y:480,icon:Folder,view:'library'},
 {id:'gguf',title:model?.name||tr('Modelli'),sub:model?'GGUF · '+model.architecture:tr('Nessuna selezione'),x:535,y:100,icon:Box,view:'hub'},
 {id:'engine',title:'llama.cpp',sub:tr(sys?.engine?'Motore attivo':'Su richiesta'),x:535,y:310,icon:Layers,view:'system'},
 {id:'requests',title:tr('Richieste'),sub:tr('In coda')+' · '+s.jobs.filter(j=>j.status==='queued').length,x:535,y:525,icon:FileText,view:'agents'},
 {id:'components',title:tr('Componenti'),sub:tr(sys?.engineAvailable?'Motore presente':'Da verificare'),x:890,y:140,icon:ShieldCheck,view:'components'},
 {id:'cpu',title:sys?.engine?.backend||'CPU / GPU',sub:sys?tr('{count} thread',{count:sys.engine?.threads||sys.threads}):tr('In attesa'),x:890,y:310,icon:Monitor,view:'system'},
 {id:'context',title:tr('Contesto'),sub:sys?.engine?tr('{count} token',{count:sys.engine.context.toLocaleString(regional())}):tr('Non caricato'),x:890,y:480,icon:HardDrive,view:'system'}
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
  return {id:n.id,title:n.title,sub:tr(n.kind==='report'?'Report':'Nota Markdown'),x,y,icon:FileText,view:'library' as const}
 })
 const edges=g.mapEdges((_edge,_attrs,src,tgt)=>[src,tgt] as [string,string])
 return {points,edges,root:points[0]?.id||'',missing}
}
export default function Maps({engine}:{engine:boolean}){
 const s=useStateData(),sys=telemetry.use().at(-1)
 const [graph,L]=useState<{project:string;links:Link[];truncated:boolean}>(),[focused,F]=useState(''),[zoom,Z]=useState(1),[pan,P]=useState([0,0]),[q,Q]=useState('')
 const noteSig=s.notes.map(n=>n.id+n.rev+n.archived).join()
 useEffect(()=>{let stale=false;if(!engine)api<{links:Link[];truncated:boolean}>('note.links',{project:s.project,summary:true}).then(r=>{if(!stale)L({...r,project:s.project})}).catch(fail);return ()=>{stale=true}},[engine,s.project,noteSig])
 const data=useMemo(()=>engine?engineData(s,sys):knowledge(s,graph?.project===s.project?graph.links:[]),[s,graph,engine?sys:undefined,engine])
 const {points,edges,missing}=data
 const selected=points.find(p=>p.id===focused)||points.find(p=>p.id===data.root)
 const [expanded,expand]=useState(false)
 const byID=useMemo(()=>new Map(points.map(n=>[n.id,n])),[points])
 const near=useMemo(()=>[...new Set(edges.filter(e=>e.includes(selected?.id||'')).map(e=>byID.get(e[0]===selected?.id?e[1]:e[0])!))],[selected,byID,edges])
 const term=q.trim().toLocaleLowerCase()
 const found=useMemo(()=>!expanded||!term?points:points.filter(p=>p.title.toLocaleLowerCase().includes(term)),[expanded,term,points])
 const references=useMemo(()=>!expanded||!term?missing:missing.filter(m=>[m.target,byID.get(m.from)?.title||''].some(x=>x.toLocaleLowerCase().includes(term))),[expanded,term,missing,byID])
 const visible=useMemo(()=>{
  if(points.length<=pointLimit)return points
  const group=new Set<Point>()
  if(selected)group.add(selected)
  for(const pool of (expanded&&term?[found,near,points]:[near,points])){
   for(const p of pool){if(group.size>=pointLimit)break;group.add(p)}
  }
  return [...group].map((p,i)=>{const [x,y]=pointAt(i,group.size);return {...p,x,y}})
 },[points,selected,near,expanded,term,found])
 const rendered=useMemo(()=>new Map(visible.map(n=>[n.id,n])),[visible])
 const drawEdges=useMemo(()=>edges.filter(([a,b])=>rendered.has(a)&&rendered.has(b)),[edges,rendered])
 const focus=(id:string)=>{F(id);const p=rendered.get(id);if(points.length>pointLimit)P([0,0]);else if(p&&zoom!==1)P([(540-p.x)*zoom,(308-p.y)*zoom])}
 function zoomTo(z:number){Z(Math.max(.45,Math.min(3,z)));if(z===1)P([0,0])}
 const truncate=(t:string,num:number)=>t.length>num?t.slice(0,num-1)+'…':t
 return <><PageHead title={engine?tr("Mappa di llama.cpp"):tr("Grafo della conoscenza")}><small>{tr("Seleziona un nodo per esplorare i collegamenti")}</small><Button onClick={()=>go(engine?'graph':'map')}>{engine?tr("Grafo note"):tr("Mappa llama.cpp")}<ArrowRight size={17}/></Button></PageHead><ConfigBar/>
 <div className="mapgrid"><div className="mapcanvas dotgrid">
 {!points.length?<Empty icon={Network} title={tr("Il grafo parte dalle tue note")} action={<Button primary onClick={()=>go('library','new')}>{tr("Nuova nota")}</Button>}>{tr("Collega due note con [[Titolo]] per visualizzare il legame.")}</Empty>:
 <svg viewBox="0 0 1090 650" role="group" aria-label={tr("Mappa interattiva")} onPointerDown={e=>{if(!(e.target as Element).closest('[role=button]'))e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)){const scale=1090/e.currentTarget.getBoundingClientRect().width;P([pan[0]+e.movementX*scale,pan[1]+e.movementY*scale])}}}>
 <g transform={'translate('+(540+pan[0])+' '+(310+pan[1])+') scale('+zoom+') translate(-540 -310)'}>
 {drawEdges.map(([a,b])=>{
  const n=rendered.get(a)!,t=rendered.get(b)!
  const bright=a===selected?.id||b===selected?.id,dx=(n.x+t.x)/2
  return <path key={a+b} d={`M${n.x} ${n.y} C${dx} ${n.y} ${dx} ${t.y} ${t.x} ${t.y}`} fill="none" stroke={bright?'var(--slate)':'var(--mapedge)'} strokeWidth={bright?1.8:1.4}/>
 })}
 {visible.map(n=>{
  const chosen=n.id===selected?.id,fg=chosen?'var(--darker)':'var(--ink)'
  return <g key={n.id} role="button" aria-label={n.title} tabIndex={0} transform={`translate(${n.x},${n.y})`} onClick={()=>focus(n.id)} onKeyDown={e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();focus(n.id)}}}>
  <title>{n.title}</title>
  {engine?<><rect x="-106" y="-42" width="212" height="84" rx="14" fill={chosen?'var(--ink)':'var(--tile)'} stroke="var(--mapgrid)"/><g transform="translate(-90,-12)" color={fg}><n.icon size={24} strokeWidth={1.7}/></g>
  <text x="-53" y="-5" fontSize="19" fontWeight="650" fill={fg}>{truncate(n.title,14)}</text><text x="-53" y="21" fontSize="15" fill={chosen?'var(--muted-inverse)':'var(--dim)'}>{truncate(n.sub,18)}</text></>:
  <><circle r={visible.length>40&&!chosen?16:23} fill="var(--soft)"/><circle r={visible.length>40&&!chosen?7:11} fill="var(--silver)"/>{(points.length<16||chosen||(near.length<=6&&near.includes(byID.get(n.id)!)))&&<><rect x="-83" y="27" width="166" height="35" rx="18" fill={chosen?'var(--ink)':'var(--soft)'}/><text textAnchor="middle" y="51" fontSize="17" fill={fg}>{truncate(n.title,17)}</text></>}</>}
  </g>
 })}</g></svg>}
 {!!points.length&&<><div className="mapcaption">{points.length} {engine?tr("nodi"):tr("note")} · {edges.length} {tr("collegamenti")}{visible.length<points.length?tr("· 120 visibili"):''}</div>
 <div className="maptools"><Button className="icon" label={tr("Riduci")} onClick={()=>zoomTo(zoom-.2)}><Minus/></Button><Button className="icon" label={tr("Adatta")} onClick={()=>zoomTo(1)}><Maximize2/></Button><Button className="icon" label={tr("Aumenta")} onClick={()=>zoomTo(zoom+.2)}><Plus/></Button></div></>}</div>
 <aside className="panel column"><small>{tr("DETTAGLIO NODO")}</small>
 {!engine&&graph?.project===s.project&&graph.truncated&&<p className="callout">{tr('Il grafo mostra i primi 20.000 collegamenti.')}</p>}
 {selected?<><div><h2>{selected.title}</h2><p className="muted">{selected.sub}</p></div>
 <div className="list"><h3>{tr("Collegamenti diretti")}</h3><NotePage key={selected.id} rows={near} perPage={8} render={n=><Button key={n.id} className="plain muted" onClick={()=>focus(n.id)}><CornerDownRight size={16}/>{n.title}</Button>}/>{!near.length&&<p className="muted">{tr("Nessun collegamento.")}</p>}</div>
 {!engine&&<details onToggle={e=>expand(e.currentTarget.open)}><summary>{tr("Indice e link irrisolti (")}{missing.length})</summary>{expanded&&<>
  <SearchBox value={q} onChange={Q}/>
  <div className="list notelist">
   <NotePage key={'missing'+term} rows={references} perPage={8} render={(m,i)=><Button className="listrow" key={i} onClick={()=>go('library',m.from)}><strong>{byID.get(m.from)?.title} → {m.target}</strong><small>{tr("Assente o ambiguo")}</small></Button>}/>
   {!!found.length&&<h4>{tr('Note')}</h4>}
   <NotePage key={'notes'+term} rows={found} render={n=><Button className="listrow" key={n.id} onClick={()=>focus(n.id)}>{n.title}</Button>}/>
   {!found.length&&!references.length&&<p>{tr('Nessun risultato')}</p>}
  </div>
 </>}</details>}
 <Button primary className="push" onClick={()=>go(selected.view,engine?undefined:selected.id)}>{engine?tr(({chat:'Apri chat',system:'Apri sistema',library:'Apri biblioteca',agents:'Apri agenti',hub:'Apri Model Hub',components:'Apri componenti'} as Record<string,string>)[selected.view]):tr("Apri nota")}</Button></>:<><h2>{localTitle(getProject(s).name)}</h2><p className="muted">{tr("Sono visibili solo le note di questo progetto. Le note archiviate restano fuori dal grafo.")}</p><Button className="push" onClick={()=>go('library')}>{tr("Apri biblioteca")}</Button></>}</aside></div></>
}
