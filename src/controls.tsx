import {useState,useEffect} from 'react'
import {ChevronDown,ChevronUp,Plus,SlidersHorizontal,Folder,ArrowRight} from 'lucide-react'
import {Button,Help,Select,Row,Dialog} from './ui'
import {getProject,getSpace,getModel,route,open,go,newChat,kilo,change,setSettings,useStateData,listObjects} from './client'
import type {Settings} from './types'
import {ManagedPicker,managedLabel} from './managed'
import {useManaged} from './managed/useManaged'
import type {Status} from './managed/logic'
import {tr,regional,spaceName,localTitle} from './i18n'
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
export function ConfigBar({expanded,routineModel,managed}:{expanded?:boolean; routineModel?:React.ReactNode; managed?:Status}={}){
 const s=useStateData(),cfg=s.settings
 const startOpen=expanded??s.profile.mode==='advanced'
 const [full,setFull]=useState(startOpen),model=getModel(s)
 useEffect(()=>setFull(startOpen),[startOpen,s.profile.mode])
 const view=route.use().view,linked=(view==='chat'||view==='home'&&s.connection?.managed)&&s.connection?.active?s.connection:null
 const chatManager=useManaged(view==='chat'&&!routineModel)
 const basalt=managed??chatManager.status
 const linkedName=linked?.managed&&basalt?managedLabel(basalt):linked?tr(linked.engine)+' · '+linked.model:''
 if(s.profile.mode!=='advanced')return <EasyBar model={linked?.model||model?.name} basalt={basalt}/>
 const custom=listObjects<Settings>(s,'preset')
 const contexts=[...new Set([2048,4096,8192,16384,32768,65536,100000,cfg.context])].sort((a,b)=>a-b).filter(x=>x<=(model?.context||100000))
 if(!full)return <div className="summarybar">
 <Button className="plain" onClick={()=>open('chooseProject')} hint={tr("Scegli spazio e progetto")}><Folder size={17}/><span>{spaceName(getSpace(s).name)} / {localTitle(getProject(s).name)}</span><ChevronDown size={16}/></Button>
 <Button className="plain" onClick={()=>setFull(true)} hint={tr("Mostra modello, compito, preset, contesto e modalità")}><SlidersHorizontal size={17}/><span>{linked?linkedName:model?.name||tr("Scegli modello")}{s.profile.mode==='advanced'?' · '+[tr(cfg.task),Object.hasOwn(presets,cfg.preset)?tr(cfg.preset):cfg.preset,kilo(cfg.context),tr(cfg.mode)].join(' · '):cfg.task!=='Chat'?' · '+tr(cfg.task):''}</span><ChevronDown size={16}/></Button></div>
 return <section className="config panel">
 <div><label>{tr("Modello")} <Help topic={tr('Modello')}/></label>
 {routineModel ?? (<Select label={tr("Modello")} value={linked?'linked':cfg.model} items={[...(linked?[['linked',linkedName] as [string,string]]:[]),...(!cfg.model?[['',tr('Scegli modello')] as [string,string]]:[]),...s.models.map(m=>[m.id,m.name] as [string,string]),...(basalt?[['managed',linked?.managed?tr('Gestisci Basalt'):managedLabel(basalt)] as [string,string]]:[]),['manage',tr('Apri Model Hub…')],['services',tr('Basalt, Strata e altri…')],['cloud',tr('Collega API')]]} onChange={v=>v==='cloud'?go('connections','api'):v==='managed'?go('connections','managed'):v==='services'||v==='linked'?go('connections',v==='services'&&linked?.managed?'local':undefined):v==='manage'?go('hub'):v&&change('model.use',{id:v})}/>)}</div>
 <div><label>{tr("Compito")} <Help topic={tr('Compito')}/></label><Select label={tr("Compito")} value={cfg.task} items={tasks.map(t=>[t,tr(t)])} onChange={task=>setSettings({task})}/></div>
 <div><label>{tr("Preset")} <Help topic={tr('Preset')}/></label><Select label={tr("Preset")} value={cfg.preset} items={[...Object.keys(presets).map(n=>[n,tr(n)] as [string,string]),...custom.map(c=>c.name),['edit',tr('Gestisci preset…')]]} onChange={name=>name==='edit'?open('presets'):setSettings({...((presets[name])||custom.find(c=>c.name===name)?.data),preset:name})}/></div>
 <div><label>{tr("Contesto")} <Help topic={tr('Contesto')}/></label><Select label={tr("Contesto")} value={String(cfg.context)} items={[...contexts.map(n=>[String(n),tr('{count} token',{count:kilo(n)})] as [string,string]),['more',tr('Personalizza…')]]} onChange={v=>v==='more'?open('settings'):setSettings({context:Number(v)})}/></div>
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
 const [visible,show]=useState(false)
 const linked=view==='chat'&&s.connection?.active?s.connection:null
 const select=(id:string)=>change('model.use',{id}).then(()=>show(false))
 if(!['chat','library','search','reports'].includes(view))return null
 return <div className="summarybar easy-bar">
 <Button className="plain" onClick={()=>open('chooseProject')} hint={tr('Scegli spazio e progetto')}><Folder size={17}/><span>{spaceName(getSpace(s).name)} / {localTitle(getProject(s).name)}</span><ChevronDown size={16}/></Button>
 {view==='chat'&&<Button className="plain" onClick={()=>show(true)} hint={tr('Scegli modello')}><SlidersHorizontal size={17}/><span>{linked?linked.engine+' · ':''}{model||tr('Scegli modello')}</span><ChevronDown size={16}/></Button>}
 {visible&&<Dialog title={tr('Scegli modello')} onClose={()=>show(false)}>
 {basalt&&<ManagedPicker status={basalt}/>}
 {linked?<div className="column"><h3>{linked.engine} · {linked.model}</h3>
 {(!linked.managed||!basalt)&&<Button onClick={()=>go('connections')}>{tr('Connessioni')}<ArrowRight size={17}/></Button>}
 <Button onClick={()=>linked.managed?change('connection.disable',{project:s.project,id:linked.id}):change('connection.disable')}>{tr(linked.managed?'Scollega chat':'Scollega')}</Button></div>:<>
 {s.models.length>0&&<div className="list"><small>{tr('Sul PC')}</small>{s.models.map(m=><Button className="listrow" aria-pressed={m.id===s.settings.model} key={m.id} onClick={()=>select(m.id)}>{m.name}{m.id===s.settings.model?' ✓':''}</Button>)}</div>}
 <Button primary onClick={()=>go('hub')}>{tr('Apri Model Hub')}<ArrowRight size={18}/></Button>
 <Button onClick={()=>go('connections','api')}>{tr('Collega API')}</Button>
 </>}
 </Dialog>}
 </div>
}
