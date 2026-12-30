import { labeledModels, modelNames } from './model-library/labels'
import { parameterTarget } from './model-library/parameterTarget'
import { usageBadge } from './model-library/usageBadge'
import {useState,useEffect,useId} from 'react'
import {flushSync} from 'react-dom'
import {ChevronDown,ChevronUp,Plus,SlidersHorizontal,Folder,ArrowRight,Box,Cpu,Cloud,Server} from 'lucide-react'
import {Button,Help,Select,Row,Dialog,SearchBox} from './ui'
import {getProject,getSpace,getModel,route,open,go,newChat,kilo,change,setSettings,useStateData,listObjects,modal,snapshot,stopping} from './client'
import type {ChatReasoning,ServiceConnection,Settings} from './types'
import {chatSettings,contextCeiling,contextChoice,contextSteps,reasoningChoices,serviceMaximum} from './serviceLimits'
import {ManagedPicker,managedLabel} from './managed'
import {PickerLaunch} from './managed/PickerLaunch'
import {useManaged, type Managed} from './managed/useManaged'
import {defaults as managedDefaults, type Status} from './managed/logic'
import {homeStart} from './managed/engineSwitch'
import {language,tr,regional,spaceName,localTitle} from './i18n'
import {engineChoices, fileIssue, library, matchesModel, type Entry, type Inventory} from './model-library/logic'
import {useInventory} from './model-library/checks'
import {chooseChatModel, disconnectFromPicker} from './model-memory/chatChoice'
import {openPersonalProfile} from './ProfileSwitcher'
import {useProfileRoute} from './model-library/useProfileRoute'
import {useResidents} from './model-memory'
import './model-library/style.css'
import './config-hud.css'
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
// A manual adapter can also be called Basalt. Only the connection flags
// identify the owner of the process and the correct management screen.
const serviceRoute=(link:ServiceConnection)=>link.cloud?'api':link.managed?'managed':'local'
const manualBasalt=(link:ServiceConnection)=>serviceRoute(link)==='local'&&link.engine==='Basalt'
const serviceLabel=(link:ServiceConnection)=>manualBasalt(link)?'Basalt · '+tr('Server manuale'):tr(link.engine)
export function ConfigBar({expanded,routineModel,managed,controller}:{expanded?:boolean; routineModel?:React.ReactNode; managed?:Status; controller?:Managed}={}){
 const s=useStateData(),cfg=routineModel?s.settings:chatSettings(s)
 const pending=!!s.connection?.pending
 const view=route.use().view,linked=!routineModel&&s.connection?.active?s.connection:null
 // Agent and automation editors own an inline form. Ordinary pages keep
 // the same compact controls in either interface mode.
 const standalone=view==='chat'||view==='home'||view==='system'
 const compact=!routineModel&&(standalone||(s.profile.mode==='advanced'&&expanded!==true))
 const panelId=useId()
 const startOpen=compact?false:(expanded??s.profile.mode==='advanced')
 const [full,setFull]=useState(startOpen),model=getModel(s)
 useEffect(()=>setFull(startOpen),[startOpen,s.profile.mode,view])
 const chatManager=useManaged(view==='chat'&&!routineModel&&!controller)
 const target=parameterTarget(s,controller??chatManager,!!routineModel)
 const status=managed??controller?.status??chatManager.status
 const alternate=useProfileRoute(s,controller??chatManager,status)
 const inventory=useInventory(s)
 // Keep an active connection and the configured GGUF intact. An unavailable
 // choice opens its checked registration and never selects a replacement.
 const labelWithIssue=(name:string,id:string)=>{
   const issue=fileIssue(inventory,id)
   return issue?name+' · '+tr(issue):name
 }
 const profile=!routineModel&&(view==='chat'||view==='home')?alternate:undefined
 const projectChoice=!standalone&&<Button className="plain hud-config-project" onClick={()=>open('chooseProject')} hint={tr('Scegli spazio e progetto')}>
   <Folder size={16} aria-hidden/><span>{spaceName(getSpace(s).name)} / {localTitle(getProject(s).name)}</span><ChevronDown size={14} aria-hidden/>
 </Button>
 if(!compact&&s.profile.mode!=='advanced')return ['library','search','reports'].includes(view)?
   <div className="summarybar easy-bar">
    {projectChoice}
   </div>:null
 function fields(){
   const custom=listObjects<Partial<Settings>>(s,'preset')
   // A server connection uses its own resident window. A previously selected
   // GGUF must never narrow its settings, or hide the current request limit.
   const resident=linked?.managed&&!linked.cloud?linked.residentContext:null
   const maximum=linked?serviceMaximum(linked):target.basalt?.residentContext??target.basalt?.modelContext??
     target.basalt?.contextLimit??(model?.context||contextCeiling)
   const contexts=[...new Set([...contextSteps,cfg.context,maximum])].sort((a,b)=>a-b)
     .filter(x=>x>=512&&x<=maximum&&x<contextCeiling)
   const ctxLabel=resident?tr('Contesto per richiesta'):tr('Contesto')
   const contextItems=contexts.map(n=>{
     const label=tr('{count} token',{count:kilo(n)})
     const {limit}=contextChoice(s,n,target.local)
     return [String(n),limit ? label+' · '+tr('Risposta max')+' '+limit.toLocaleString(regional()) : label] as [string,string]
   })
   // Preserve the saved value as a label until the user picks a valid size.
   const overLimit=cfg.context>maximum
   if(overLimit)contextItems.unshift(['outside',kilo(cfg.context)+' · '+tr('Massimo')+' '+kilo(maximum)])
   function chooseContext(value:string){
     if(value==='more'||value==='outside')return open('settings',target)
     const patch=contextChoice(s,Number(value),target.local)
     return setSettings(patch,target,patch.limit ? tr('Limite risposta ridotto a {count} token per il nuovo contesto.',{count:patch.limit.toLocaleString(regional())}) : undefined)
   }
   return <>
   <div><label>{tr("Compito")} <Help topic={tr('Compito')}/></label><Select label={tr("Compito")} disabled={pending} value={cfg.task} items={tasks.map(t=>[t,tr(t)])} onChange={task=>setSettings({task},target)}/></div>
   <div><label>{tr("Preset")} <Help topic={tr('Preset')}/></label><Select label={tr("Preset")} disabled={pending} value={cfg.preset} items={[...Object.keys(presets).map(n=>[n,tr(n)] as [string,string]),...custom.map(c=>c.name),['edit',tr('Gestisci preset…')]]} onChange={name=>name==='edit'?open('presets',target):setSettings({...((presets[name])||custom.find(c=>c.name===name)?.data),preset:name},target)}/></div>
   <div><label>{ctxLabel} <Help topic={tr('Contesto')}/></label><Select label={ctxLabel} disabled={pending} value={overLimit?'outside':String(cfg.context)} items={[...contextItems,['more',tr('Personalizza…')]]} onChange={chooseContext}/></div>
   <div><label>{tr("Modalità")} <Help topic={tr('Modalità')}/></label>{routineModel ? <Select label={tr('Modalità')} value="local" disabled items={[['local',tr('Automazioni')]]} onChange={()=>{}}/> : <Select label={tr("Modalità")} disabled={pending} value={cfg.mode} items={[[ 'Diretta',tr('Diretta')],['delegate',tr('Delega a un agente…')]]} onChange={v=>v==='delegate'?open('delegate'):setSettings({mode:'Diretta'},target)}/>}</div>
   </>
 }
 if(compact)return <div className="hud-config" data-hud-expanded={full||undefined}>
   <div className="hud-config-row">
     {projectChoice}
     <ModelChoice manager={controller??chatManager} basalt={status} profile={profile} inventory={inventory}/>
     <Button className="plain hud-config-toggle" label={tr(full?'Riduci parametri':'Parametri')}
       aria-expanded={full} aria-controls={full?panelId:undefined} onClick={()=>setFull(!full)}>
       <SlidersHorizontal size={15} aria-hidden/><span>{tr('Parametri')}</span>
     </Button>
   </div>
   {full&&<section className="hud-config-fields" id={panelId} aria-label={tr('Parametri del progetto')}>
     {fields()}
     <Button className="plain hud-config-details" aria-haspopup="dialog" disabled={pending}
       onClick={()=>open('settings',target)}>{tr('Parametri del progetto')}<ArrowRight size={15} aria-hidden/></Button>
   </section>}
 </div>
 if(!full)return <div className="summarybar">
 {projectChoice}
 <Button className="plain" onClick={()=>setFull(true)} aria-expanded={false}
   hint={tr("Mostra modello, compito, preset, contesto e modalità")}>
   <SlidersHorizontal size={17} aria-hidden/><span>{tr('Parametri')}</span><ChevronDown size={16} aria-hidden/>
 </Button></div>
 const problem=!linked&&model&&fileIssue(inventory,model.id)
 const basalt=!linked?.managed&&status?.choices.some(c=>fileIssue(inventory,c.id))?undefined:status
 const linkedName=linked?.managed&&!linked.cloud&&basalt?managedLabel(basalt):linked?serviceLabel(linked)+' · '+linked.model:''
 const localEngines=engineChoices(s.transfers,status)
   .filter(item=>!item.managed||basalt?.choices.length!==1)
   .map(item=>['installed:'+item.id,item.engine+' · '+labelWithIssue(item.name,item.id)+' …'] as [string,string])
 return <section className="config panel">
 <div><label>{tr("Modello")} <Help topic={tr('Modello')}/></label>
 {routineModel ?? (<Select label={tr("Modello")} value={linked?'linked':model?.id||''} items={[
   ...(linked?[['linked',linkedName] as [string,string]]:[]),
   ...(!model&&!linked?[['',tr('Scegli modello')] as [string,string]]:[]),
   ...labeledModels(s.models).map(m=>[m.id,labelWithIssue(m.name,m.id)] as [string,string]),
   ...(basalt?[['managed',linked?.managed?tr('Gestisci Basalt'):managedLabel(basalt)] as [string,string]]:[]),
   ...localEngines,['manage',tr('Apri Model Hub…')],['services',tr('Basalt, Strata e altri…')],['cloud',tr('API cloud')]]
 } onChange={v=>v==='cloud'?go('connections','api'):v==='managed'?go('connections','managed'):
   v.startsWith('installed:')?go('hub',v):v==='services'?go('connections','choose'):v==='linked'?go('connections',linked?serviceRoute(linked):undefined):
   v==='manage'?go('hub'):fileIssue(inventory,v)?go('hub','installed:'+v):v&&chooseChatModel(s,v,()=>change('model.use',{id:v}))}/>)}
 {!routineModel&&problem&&model&&<Button className="small plain" data-review-file=""
   onClick={()=>go('hub','installed:'+model.id)}>{tr('Vedi in Installati')}</Button>}
 {profile&&<PickerProfile choice={profile}/>}</div>
 {fields()}
 <Button className="icon fold" label={tr("Riduci parametri")} onClick={()=>setFull(false)}><ChevronUp size={18}/></Button>
 </section>
}
export const effortTitle=()=>language()==='it'?tr('Ragionamento'):tr('Livello di ragionamento')
export function effortName(level:ChatReasoning){
 // "Alto" alone also denotes the top of a canvas in the studio.
 if(level==='high')return language()==='it'?tr('Alto'):tr('Livello alto')
 return level==='none'?tr('Basso'):level==='medium'?tr('Medio'):tr('Massimo')
}
export function ProjectRows({manager}:{manager?:Managed}){
 const s=useStateData()
 const level=reasoningChoices(s.connection).length?s.connection?.reasoning:undefined
 return <div className="rows"><Row label={tr("Spazio")} onClick={()=>open('chooseProject')}>{spaceName(getSpace(s).name)}</Row>
 <Row label={tr("Progetto")} onClick={()=>open('chooseProject')}>{localTitle(getProject(s).name)}</Row>
 <Row label={tr("Memoria")} onClick={()=>go('library')}>{tr("Note selezionate")}</Row>
 {level&&<Row label={effortTitle()} onClick={()=>open('settings',parameterTarget(s,manager))}>{effortName(level)}</Row>}
 {s.profile.mode==='advanced'&&<Row label={tr("Risposta max")} onClick={()=>open('settings',parameterTarget(s,manager))}>{tr('{count} token',{count:chatSettings(s).limit.toLocaleString(regional())})}</Row>}</div>
}
export function LinkButton({label,onClick}:{label:string;onClick:()=>unknown}){return <Button onClick={onClick}>{label}<ArrowRight size={17}/></Button>}

type ProfileRoute=NonNullable<ReturnType<typeof useProfileRoute>>
function PickerProfile({choice,dismiss}:{choice:ProfileRoute;dismiss?:()=>void}){
 const s=useStateData()
 function activate(){
  if(snapshot.get()!==s||stopping.get()||modal.get().length)return
  // Close the local picker before a second dialog or an external window.
  if(dismiss)flushSync(dismiss)
  return choice==='personal'?openPersonalProfile():open('profiles')
 }
 return <Button data-picker-profile="" className={dismiss?'':'small plain'} onClick={activate}>
  {tr(choice==='personal'?'Apri profilo personale':'Cambia profilo')}<ArrowRight size={16} aria-hidden/>
 </Button>
}

// The expanded chat hides its configuration bar. Reuse its exact model
// checks in a standalone picker without nesting one dialog inside another.
export function FocusModelPicker({manager,close}:{manager:Managed;close:()=>void}){
 const s=useStateData()
 const profile=useProfileRoute(s,manager)
 const inventory=useInventory(s)
 return <ModelChoice manager={manager} profile={profile} inventory={inventory} dismiss={close}/>
}

// Reuse existing snapshots. Displaying this picker never connects a service
// or starts an engine. A selected file and a resident model are distinct.
export function ModelChoice({manager,basalt=manager.status,profile,inventory,dismiss}:{manager:Managed;basalt?:Status;profile?:ProfileRoute;inventory?:Inventory;dismiss?:()=>void}){
 const {s,rows:loaded,pending:releasing}=useResidents(manager)
 const [opened,show]=useState(false),[query,search]=useState('')
 const visible=!!dismiss||opened
 const close=dismiss??(()=>show(false))
 const linked=s.connection?.active?s.connection:null
 const activeRoute=linked?serviceRoute(linked):undefined
 const local=getModel(s)
 const file=local&&!linked?fileIssue(inventory,local.id):''
 const gguf=loaded.find(item=>item.kind==='gguf')
 const running=local&&!file&&gguf?.id===local.id
 const resident=loaded.find(item=>item.kind==='basalt'&&item.generation===basalt?.live?.generation)
 const pending=!!s.connection?.pending
 const service=pending?s.connection:linked
 const busy=manager.action==='start'||basalt?.state==='starting'
 const shuttingDown=manager.action==='stop'||basalt?.state==='stopping'
 const missing=!service&&!local&&!!s.settings.model
 const detached=!service&&!s.settings.model&&!!resident&&!basalt?.attached
 const planned=basalt&&!service&&!s.settings.model&&!resident&&homeStart(s,manager)
   ?basalt.choices.find(m=>m.id===managedDefaults(basalt).id):undefined
 const managed=busy||detached||shuttingDown||!!planned
 const provider=service?tr(service.engine):managed?'Basalt':''
 const name=service?.model||(managed?resident?.name||planned?.name||basalt?.name||basalt?.model:
   local?modelNames(s.models).get(local.id)??local.name:undefined)
 const currentName=[provider,name].filter(Boolean).join(' · ')||tr(missing?'GGUF non disponibile':'Scegli modello')
 const status=s.stopped?tr('Arresto globale attivo'):s.paused?tr('In pausa'):
   pending||releasing?tr('Verifica in corso…'):
   activeRoute==='api'?tr('API cloud'):
   linked&&activeRoute==='local'?tr(manualBasalt(linked)?'Server manuale':'Connesso'):
   shuttingDown?tr('Arresto di Basalt…'):busy?tr('Avvio di Basalt…'):
   linked?.managed?tr(manager.stale||basalt?.attached===false?'Da verificare':resident&&basalt?.attached?'In memoria':'Connesso'):
   detached?tr('Da collegare'):planned?tr('Da avviare'):file?tr(file):running?tr('In memoria'):local?tr('Selezionato'):''
 const title=[currentName,status].filter(Boolean).join(' · ')
 const Icon=service?.cloud?Cloud:service&&!service.managed?Server:provider?Cpu:Box
 const reviewFile=(id:string)=>{close();go('hub','installed:'+id)}
 const select=(id:string)=>fileIssue(inventory,id)?reviewFile(id):
   chooseChatModel(s,id,()=>change('model.use',{id}).then(close))
 // A single managed weight appears only in the Basalt button. Include it in search results.
 const group=manager.stale||(!linked?.managed&&basalt?.choices.some(c=>fileIssue(inventory,c.id)))?undefined:basalt
 const single=group?.choices.length===1?group.choices[0]:undefined
 const engines=visible?engineChoices(s.transfers,basalt).filter(item=>!item.managed||!single):[]
 // Search the current profile's file names, repositories and quantizations,
 // just like Installed. Only chat choices are eligible, including their aliases.
 const entries=visible&&query.trim()?new Map(library(s,inventory).map(entry=>[entry.id,entry])):undefined
 const matches=(item:Entry)=>!entries||matchesModel(entries.get(item.id)??item,query,item.name)
 const models=visible?labeledModels(s.models).filter(m=>matches({...m,model:m,format:'GGUF',kind:'chat'})):[]
 const services=engines.filter(item=>matches({...item,kind:'engine',bytes:0,format:item.engine}))
 const matchesPicker=!entries||single&&matches({...single,kind:'engine',format:'Basalt',
   meta:s.transfers.find(t=>t.id===single.id)?.meta})
 const picker=matchesPicker?group:undefined
 const searchable=s.models.length+engines.length+(single?1:0)>5||!!query
 const searchBox=visible&&searchable&&<SearchBox placeholder={tr('Cerca modelli…')} value={query} onChange={search}/>
 const rows=models.length+services.length
 function connectionButton(destination:'local'|'api'){
   const ConnectionIcon=destination==='api'?Cloud:Server
   return <Button onClick={()=>go('connections',destination)}>
    <ConnectionIcon size={17} aria-hidden/>{tr(destination==='api'?'API cloud':'Server manuale')}<ArrowRight size={16} aria-hidden/>
   </Button>
 }
 const dialog=visible&&<Dialog newNoticesOnly title={tr('Scegli modello')} onClose={close}>
 <PickerLaunch manager={manager} status={basalt} inventory={inventory} close={close}>{withLaunch=><>
 {single&&searchBox}
 {picker&&withLaunch(single?.id,<ManagedPicker status={picker}/>)}
 {linked&&<div className="column hud-current-service">{(activeRoute!=='managed'||!picker)&&<h3>{serviceLabel(linked)} · <bdi>{linked.model}</bdi></h3>}
 {activeRoute==='managed'&&!picker&&<Button onClick={()=>go('connections','managed')}>{tr('Gestisci Basalt')}<ArrowRight size={17}/></Button>}
 {(activeRoute==='api'||activeRoute==='local')&&connectionButton(activeRoute)}
 <Button onClick={()=>disconnectFromPicker(s)}>{tr(activeRoute==='managed'?'Scollega chat':'Scollega')}</Button>
 {s.models.length>0&&<small>{tr('Scegliendo un GGUF scolleghi la chat da {name}.',{name:serviceLabel(linked)})}</small>}</div>}
 {(rows>0||!single&&searchable)&&<div className="list model-picker-list">
 <small>{tr('Sul PC')}</small>
 {!single&&searchBox}
 {models.map(m=>{
   const chosen=!service&&m.id===s.settings.model
   const issue=fileIssue(inventory,m.id)
   const usage=issue?undefined:usageBadge(s,chosen,gguf?.id===m.id?gguf:undefined)
   const Indicator=issue?ArrowRight:usage?.icon
   return <Button className={chosen?'listrow selected':'listrow'} aria-pressed={chosen} key={m.id} onClick={()=>select(m.id)}>
     <Box size={18} aria-hidden/><span><bdi>{m.name}</bdi><small>GGUF · {tr(issue||usage?.label||'Chat locale')}</small></span>
     {Indicator&&<Indicator size={17} aria-hidden/>}
   </Button>
 })}
 {services.map(item=>withLaunch(item.managed?item.id:undefined,<Button className="listrow" key={item.id} onClick={()=>item.managed&&!fileIssue(inventory,item.id)?go('connections','managed:'+item.id):reviewFile(item.id)}>
   <Cpu size={18}/><span><bdi>{item.name}</bdi><small>{tr(fileIssue(inventory,item.id)||'Configura {engine}',{engine:item.engine})}</small></span><ArrowRight size={17}/>
 </Button>))}
 </div>}
 </>}</PickerLaunch>
 {!rows&&!picker&&query.trim()&&<small role="status">{tr('Nessun modello corrispondente')}</small>}
 {profile&&<PickerProfile choice={profile} dismiss={close}/>}
 <Button primary onClick={()=>go('hub')}>{tr('Apri Model Hub')}<ArrowRight size={18}/></Button>
 {activeRoute!=='local'&&connectionButton('local')}
 {activeRoute!=='api'&&connectionButton('api')}
 </Dialog>
 if(dismiss)return dialog
 return <div className={'hud-model'+(s.profile.mode==='advanced'?'':' easy-bar')}>
 <Button className="plain hud-picker" data-planned={planned?true:undefined} aria-haspopup="dialog" onClick={()=>{search('');show(true)}} disabled={pending}
   label={currentName===tr('Scegli modello')?title:tr('Scegli modello')+' · '+title} hint={title}>
   <Icon size={16} aria-hidden/>
   <span className="hud-model-label">
     <bdi>{provider&&name&&<span className="hud-model-source">{provider} · </span>}{name||currentName}</bdi>
     {status&&<span className="hud-model-status">{status}</span>}
   </span>
   <ChevronDown size={14} aria-hidden/>
 </Button>
 {dialog}
 </div>
}
