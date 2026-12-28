import { labeledModels, modelNames } from './model-library/labels'
import {useState,useEffect} from 'react'
import {ChevronDown,ChevronUp,Plus,SlidersHorizontal,Folder,ArrowRight,Box,Cpu,Check} from 'lucide-react'
import {Button,Help,Select,Row,Dialog,SearchBox} from './ui'
import {getProject,getSpace,getModel,route,open,go,newChat,kilo,change,setSettings,useStateData,listObjects} from './client'
import type {Settings} from './types'
import {ManagedPicker,managedLabel} from './managed'
import {useManaged, type Managed} from './managed/useManaged'
import type {Status} from './managed/logic'
import {tr,regional,spaceName,localTitle} from './i18n'
import {engineChoices, library, matchesModel, type Entry} from './model-library/logic'
import './model-library/style.css'
export const tasks=['Chat','Analisi file','Studio','Codice','Ricerca','Sintesi','Traduzione','Scrittura']
export const presets:Record<string,Partial<Settings>>={
 'Rapido':{task:'Chat',limit:192,temperature:0.4},
 'Bilanciato':{task:'Chat',limit:512,temperature:0.55},
 'Ricerca con fonti':{task:'Ricerca',limit:768,temperature:0.2},
 'Codice esteso':{task:'Codice',limit:1536,temperature:0.2},
 'Tutor':{task:'Studio',limit:768,temperature:0.5},
 'Verifica UI':{task:'Analisi file',limit:512,temperature:0.1,instructions:'Valuta solo elementi effettivamente descritti nel documento, senza presumere di vedere lo schermo.'}
}
export function MainActions(){
 const s=useStateData(), hard=s.profile.mode==='advanced', view=route.use().view
 return <>
 {hard && view==='home' && <Button className="project-shortcut home-project" hint={tr('Scegli spazio e progetto')} onClick={()=>open('chooseProject')}>
  <Folder size={17}/><span>{spaceName(getSpace(s).name)} / {localTitle(getProject(s).name)}</span><ChevronDown size={16}/>
 </Button>}
 <Button className="medium" onClick={()=>newChat()}><Plus/> {tr("Chat")}</Button>{hard&&<Button className="widebutton" primary onClick={()=>open('delegate')}><Plus/> {tr("Nuovo lavoro")}</Button>}</>}
export function ConfigBar({expanded,routineModel,managed,controller}:{expanded?:boolean; routineModel?:React.ReactNode; managed?:Status; controller?:Managed}={}){
 const s=useStateData(),cfg=s.settings
 const startOpen=expanded??s.profile.mode==='advanced'
 const [full,setFull]=useState(startOpen),model=getModel(s)
 useEffect(()=>setFull(startOpen),[startOpen,s.profile.mode])
 const view=route.use().view,linked=(view==='chat'||view==='home')&&s.connection?.active?s.connection:null
 const chatManager=useManaged(view==='chat'&&!routineModel&&!controller)
 const basalt=managed??controller?.status??chatManager.status
 const linkedName=linked?.managed&&basalt?managedLabel(basalt):linked?tr(linked.engine)+' · '+linked.model:''
 if(s.profile.mode!=='advanced')return <EasyBar model={linked?.model||(model && modelNames(s.models).get(model.id))} basalt={basalt}/>
 const custom=listObjects<Settings>(s,'preset')
 const localEngines=engineChoices(s.transfers,basalt)
   .filter(item=>!item.managed||basalt?.choices.length!==1)
   .map(item=>['installed:'+item.id,item.engine+' · '+item.name+' …'] as [string,string])
 // A server connection uses its own resident window. A previously selected
 // GGUF must never narrow its settings, or hide the current request limit.
 const resident=linked?.managed?linked.residentContext:null
 const maximum=linked?resident||100000:model?.context||100000
 const contexts=[...new Set([2048,4096,8192,16384,32768,65536,100000,cfg.context])].sort((a,b)=>a-b).filter(x=>x===cfg.context||x<=maximum)
 const ctxLabel=resident?tr('Contesto per richiesta'):tr('Contesto')
 const summaryModel=resident&&linked?[linked.engine,linked.model].join(' · '):linked?linkedName:model?.name||tr('Scegli modello')
 const preset=Object.hasOwn(presets,cfg.preset)?tr(cfg.preset):cfg.preset
 const limits=resident?[tr('Contesto del modello')+' '+kilo(resident),ctxLabel+' '+kilo(cfg.context)]:null
 const settings=[tr(cfg.task),preset,tr(cfg.mode)].join(' · ')
 const summary=limits?[summaryModel,settings,...limits].join(' · '):
   [summaryModel,tr(cfg.task),preset,kilo(cfg.context),tr(cfg.mode)].join(' · ')
 if(!full)return <div className="summarybar">
 <Button className="plain" onClick={()=>open('chooseProject')} hint={tr("Scegli spazio e progetto")}><Folder size={17}/><span>{spaceName(getSpace(s).name)} / {localTitle(getProject(s).name)}</span><ChevronDown size={16}/></Button>
 <Button className={limits?'plain managed-toggle':'plain'} onClick={()=>setFull(true)} label={limits?summary:undefined}
   hint={tr("Mostra modello, compito, preset, contesto e modalità")}>
   <SlidersHorizontal size={17}/>
   {limits?<span className="managed-bar" title={summary}>
     <span className="managed-bar-title">
       <span className="managed-bar-model"><bdi>{summaryModel}</bdi></span>
       <span>{settings}</span>
     </span>
     <span className="managed-bar-limits"><span>{limits[0]}</span><span>{limits[1]}</span></span>
   </span>:<span title={summary}>{summary}</span>}
   <ChevronDown size={16}/>
 </Button></div>
 return <section className="config panel">
 <div><label>{tr("Modello")} <Help topic={tr('Modello')}/></label>
 {routineModel ?? (<Select label={tr("Modello")} value={linked?'linked':model?.id||''} items={[
   ...(linked?[['linked',linkedName] as [string,string]]:[]),
   ...(!model&&!linked?[['',tr('Scegli modello')] as [string,string]]:[]),
   ...labeledModels(s.models).map(m=>[m.id,m.name] as [string,string]),
   ...(basalt?[['managed',linked?.managed?tr('Gestisci Basalt'):managedLabel(basalt)] as [string,string]]:[]),
   ...localEngines,['manage',tr('Apri Model Hub…')],['services',tr('Basalt, Strata e altri…')],['cloud',tr('Collega API')]]
 } onChange={v=>v==='cloud'?go('connections','api'):v==='managed'?go('connections','managed'):
   v.startsWith('installed:')?go('hub',v):v==='services'?go('connections','choose'):v==='linked'?go('connections'):
   v==='manage'?go('hub'):v&&change('model.use',{id:v})}/>)}</div>
 <div><label>{tr("Compito")} <Help topic={tr('Compito')}/></label><Select label={tr("Compito")} value={cfg.task} items={tasks.map(t=>[t,tr(t)])} onChange={task=>setSettings({task})}/></div>
 <div><label>{tr("Preset")} <Help topic={tr('Preset')}/></label><Select label={tr("Preset")} value={cfg.preset} items={[...Object.keys(presets).map(n=>[n,tr(n)] as [string,string]),...custom.map(c=>c.name),['edit',tr('Gestisci preset…')]]} onChange={name=>name==='edit'?open('presets'):setSettings({...((presets[name])||custom.find(c=>c.name===name)?.data),preset:name})}/></div>
 <div><label>{ctxLabel} <Help topic={tr('Contesto')}/></label><Select label={ctxLabel} value={String(cfg.context)} items={[...contexts.map(n=>[String(n),tr('{count} token',{count:kilo(n)})] as [string,string]),['more',tr('Personalizza…')]]} onChange={v=>v==='more'?open('settings'):setSettings({context:Number(v)})}/></div>
 <div><label>{tr("Modalità")} <Help topic={tr('Modalità')}/></label>{routineModel ? <Select label={tr('Modalità')} value="local" disabled items={[['local',tr('Automazioni')]]} onChange={()=>{}}/> : <Select label={tr("Modalità")} value={cfg.mode} items={[[ 'Diretta',tr('Diretta')],['delegate',tr('Delega a un agente…')]]} onChange={v=>v==='delegate'?open('delegate'):setSettings({mode:'Diretta'})}/>}</div>
 <Button className="icon fold" label={tr("Riduci parametri")} onClick={()=>setFull(false)}><ChevronUp size={18}/></Button>
 </section>
}
export function ProjectRows(){
 const s=useStateData()
 return <div className="rows"><Row label={tr("Spazio")} onClick={()=>open('chooseProject')}>{spaceName(getSpace(s).name)}</Row>
 <Row label={tr("Progetto")} onClick={()=>open('chooseProject')}>{localTitle(getProject(s).name)}</Row>
 <Row label={tr("Memoria")} onClick={()=>go('library')}>{tr("Note selezionate")}</Row>
 {s.profile.mode==='advanced'&&<><Row label={tr("Budget")} onClick={()=>open('settings')}>{tr('{count} token',{count:s.settings.budget.toLocaleString(regional())})}</Row>
 <Row label={tr("Risposta max")} onClick={()=>open('settings')}>{tr('{count} token',{count:s.settings.limit.toLocaleString(regional())})}</Row></>}</div>
}
export function LinkButton({label,onClick}:{label:string;onClick:()=>unknown}){return <Button onClick={onClick}>{label}<ArrowRight size={17}/></Button>}

function EasyBar({model,basalt}:{model?:string;basalt?:Status}){
 const s=useStateData(),view=route.use().view
 const [visible,show]=useState(false),[query,search]=useState('')
 const linked=view==='chat'&&s.connection?.active?s.connection:null
 const select=(id:string)=>change('model.use',{id}).then(()=>show(false))
 if(!['chat','library','search','reports'].includes(view))return null
 // A single managed weight appears only in the Basalt button. Include it in search results.
 const single=basalt?.choices.length===1?basalt.choices[0]:undefined
 const engines=visible?engineChoices(s.transfers,basalt).filter(item=>!item.managed||!single):[]
 // Search the current profile's file names, repositories and quantizations,
 // just like Installed. Only chat choices are eligible, including their aliases.
 const entries=visible&&query.trim()?new Map(library(s).map(entry=>[entry.id,entry])):undefined
 const matches=(item:Entry)=>!entries||matchesModel(entries.get(item.id)??item,query,item.name)
 const models=visible?labeledModels(s.models).filter(m=>matches({...m,model:m,format:'GGUF',kind:'chat'})):[]
 const services=engines.filter(item=>matches({...item,kind:'engine',bytes:0,format:item.engine}))
 const matchesPicker=!entries||single&&matches({...single,kind:'engine',format:'Basalt',
   meta:s.transfers.find(t=>t.id===single.id)?.meta})
 const picker=matchesPicker?basalt:undefined
 const searchable=s.models.length+engines.length+(single?1:0)>5||!!query
 const searchBox=visible&&searchable&&<SearchBox placeholder={tr('Cerca modelli…')} value={query} onChange={search}/>
 const rows=models.length+services.length
 return <div className="summarybar easy-bar">
 <Button className="plain" onClick={()=>open('chooseProject')} hint={tr('Scegli spazio e progetto')}><Folder size={17}/><span>{spaceName(getSpace(s).name)} / {localTitle(getProject(s).name)}</span><ChevronDown size={16}/></Button>
 {view==='chat'&&<Button className="plain" onClick={()=>{search('');show(true)}} hint={tr('Scegli modello')}><SlidersHorizontal size={17}/><span>{linked?linked.engine+' · ':''}{model||tr('Scegli modello')}</span><ChevronDown size={16}/></Button>}
 {visible&&<Dialog title={tr('Scegli modello')} onClose={()=>show(false)}>
 {single&&searchBox}
 {picker&&<ManagedPicker status={picker}/>}
 {linked&&<div className="column">{(!linked.managed||!basalt)&&<h3>{linked.engine} · {linked.model}</h3>}
 {(!linked.managed||!basalt)&&<Button onClick={()=>go('connections')}>{tr('Connessioni')}<ArrowRight size={17}/></Button>}
 <Button onClick={()=>linked.managed?change('connection.disable',{project:s.project,id:linked.id}):change('connection.disable')}>{tr(linked.managed?'Scollega chat':'Scollega')}</Button>
 {s.models.length>0&&<small>{tr('Scegliendo un GGUF scolleghi la chat da {name}.',{name:linked.engine})}</small>}</div>}
 {(rows>0||!single&&searchable)&&<div className="list model-picker-list">
 <small>{tr('Sul PC')}</small>
 {!single&&searchBox}
 {models.map(m=><Button className="listrow" aria-pressed={!linked&&m.id===s.settings.model} key={m.id} onClick={()=>select(m.id)}>
   <Box size={18}/><span><bdi>{m.name}</bdi><small>GGUF · {tr('Chat locale')}</small></span>{!linked&&m.id===s.settings.model&&<Check size={17}/>}
 </Button>)}
 {services.map(item=><Button className="listrow" key={item.id} onClick={()=>item.managed?go('connections','managed:'+item.id):go('hub','installed:'+item.id)}>
   <Cpu size={18}/><span><bdi>{item.name}</bdi><small>{tr('Configura {engine}',{engine:item.engine})}</small></span><ArrowRight size={17}/>
 </Button>)}
 </div>}
 {!rows&&!picker&&query.trim()&&<small role="status">{tr('Nessun modello corrispondente')}</small>}
 <Button primary onClick={()=>go('hub')}>{tr('Apri Model Hub')}<ArrowRight size={18}/></Button>
 <Button onClick={()=>go('connections','local')}>{tr('Servizi locali')}</Button>
 <Button onClick={()=>go('connections','api')}>{tr('Collega API')}</Button>
 </Dialog>}
 </div>
}
