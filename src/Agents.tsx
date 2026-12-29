import { modelNames } from './model-library/labels'
import { AgentDraft, FlowDraft } from './toolbridge'
import {tr,localTitle} from './i18n'
import {useEffect,useState} from 'react'
import {Waypoints,Boxes,Plus,Clock3,Pause,Play,Square,Folder,ChevronDown,Search} from 'lucide-react'
import {Button,PageHead,Row,Tabs,Empty,SearchBox} from './ui'
import {getProject,api,change,go,open,statusLabel,route,chunks,snapshot,useStateData,date,time,exportText,selectChat} from './client'
import {RichText} from './chat-layout/RichText'
import LiveView from './liveview'
import {actions,allowedNow,canRepeat,type JobAction} from './liveview/jobs'
import {BlindArena,blindRound} from './liveview/BlindArena'
import TeamBoard from './delegation/TeamBoard'
import ParallelTeam from './parallel'
import {Guide,TeamModel} from './agents-guide/Guide'
import {agents,agentLabel,description,type Agent} from './agents-guide/profiles'
import {agentPage,initialEngine,localModel,managedSession,resultId,type AgentEngine} from './agents-guide/routing'
import type {Job,State} from './types'
import './agents-hud.css'
export type {Agent} from './agents-guide/profiles'
export {Delegate} from './agents-guide/Delegate'
export {EditAgent} from './agents-guide/EditAgent'
const jobAgent=(j:Job)=>j.spec.name&&!(j.spec.agent&&/^A0[1-6]$/.test(j.spec.agent))?j.spec.name:tr(j.spec.name||'Chat')
export function JobPanel({job}:{job:Job}){
 const s=useStateData(),round=blindRound(s,job)
 if(round)return <aside className="panel column detail agent-job-detail"><BlindArena s={s} job={job} round={round}/></aside>
 return <JobDetails s={s} job={job}/>
}
function JobDetails({s,job}:{s:State;job:Job}){
 const [events,E]=useState<{status:string;at:number;info:string}[]>([])
 const output=chunks.use()[job.id]||job.result?.text||s.messages.find(m=>m.id===job.spec.message)?.text
 useEffect(()=>{let stale=false;api<typeof events>('job.events',{id:job.id}).then(r=>{if(!stale)E(r)}).catch(()=>{});return ()=>{stale=true}},[job.id,job.status])
 function act(action:JobAction){
   if(job.kind==='chat'&&!allowedNow(s,job,snapshot.get(),action))
     throw Error(tr('Il lavoro è cambiato. Controlla lo stato.'))
   return change('job.action',{id:job.id,action})
 }
 const destination=job.result?.chat
 const deleted=job.chatDeleted||!!destination&&!s.chats.some(c=>c.id===destination)
 const possible=actions(job,s.stopped)
 const ready=canRepeat(job)&&['draft','paused','error','interrupted'].includes(job.status)
 const agentTask=job.kind==='agent'
 const modelId=agentTask?job.spec.settings?.model||'':''
 const model=modelId?modelNames(s.models).get(modelId):undefined
 const missing=!!modelId&&!model
 const fullGoal=agentTask&&job.spec.prompt&&job.spec.prompt!==job.title?job.spec.prompt:''
 const refs=agentTask?job.spec.refs??[]:[]
 const report=()=>['# '+job.title,tr('Progetto')+' · '+localTitle(getProject(s).name),tr('Agente')+' · '+jobAgent(job)+' · '+date(job.created),'## '+tr('Obiettivo'),job.spec.prompt||job.title,'## '+tr('Risultato'),output,'## '+tr('Riferimenti'),...(job.spec.refs||[]).map(r=>'- [['+r.name+']]'),'## '+tr('Registro'),...events.map(e=>'- '+time(e.at)+' · '+tr(e.info))].join('\n\n')
 return <aside className="panel column detail agent-job-detail"><div className="inline spread wrap"><h2><bdi>{jobAgent(job)}</bdi></h2><small role="status">{statusLabel(job.status)}</small></div>
 <strong dir="auto">{job.title}</strong>
 {deleted&&<small>{tr('Chat eliminata')}</small>}
 {model&&<small>{tr('Modello')} · GGUF · <bdi>{model}</bdi></small>}
 {missing&&ready&&<div className="callout" role="status">
   {tr('Per riavviare questo lavoro serve il GGUF originale.')} <bdi>#{modelId.slice(0,8)}</bdi>
   <Button className="small" onClick={()=>go('hub')}>{tr('Apri Model Hub')}</Button>
 </div>}
 {(fullGoal||refs.length>0)&&<details className="agent-job-request" open={ready}>
   <summary>{fullGoal?tr('Obiettivo'):tr('Riferimenti')}{fullGoal&&refs.length>0?' · '+tr('Riferimenti'):''}</summary>
   {fullGoal&&<pre dir="auto" tabIndex={0}>{fullGoal}</pre>}
   {!!refs.length&&<ul>{refs.map((ref,index)=><li key={index}><bdi>{ref.name}</bdi></li>)}</ul>}
 </details>}
 {ready&&s.paused&&!s.stopped&&!missing&&<small>{tr('La coda è in pausa. Il lavoro attenderà la riattivazione.')}</small>}
 <div className="actions wrap">
 {ready&&!missing&&<Button primary onClick={()=>act('start')} disabled={!possible.includes('start')} hint={job.attempt>=3?tr("Limite tentativi raggiunto"):s.stopped?tr("Riabilita le richieste"):tr("Riparte dalla richiesta salvata")}><Play size={16}/>{s.paused&&!s.stopped?tr('Metti in coda'):job.status==='draft'?tr("Avvia"):job.status==='error'?tr("Riprova"):tr("Riprendi")}</Button>}
 {job.kind==='routine'&&<Button onClick={()=>go('automations','job:'+job.id)}>{tr('Automazioni')}</Button>}
 {possible.includes('pause')&&<Button onClick={()=>act('pause')}><Pause size={15}/>{tr("Pausa")}</Button>}
 {possible.includes('cancel')&&<Button onClick={()=>act('cancel')}><Square size={15}/>{tr('Interrompi')}</Button>}
 </div>
 {job.kind==='servicebench'&&<Button onClick={()=>go('bench','Misure servizi')}>{tr("Misure servizi")}</Button>}
 {job.kind==='benchmark'&&<Button onClick={()=>go('bench','Confronto')}>{tr("Apri confronto")}</Button>}
 {job.result?.error&&<div className="callout">{tr(job.result.error)}</div>}
 {output&&<><div className="joboutput"><RichText text={output}/></div>
 {job.kind==='flow'&&<FlowDraft id={job.id} output={output}/>}
 {job.kind==='agent'&&<AgentDraft job={job} project={s.project} output={output}/>}
 {job.status==='approval'?<><p>{tr('Anteprima per {target}. Conferma per creare un nuovo documento nel progetto {project}.',{target:job.spec.destination||'—',project:localTitle(getProject(s).name)})}</p><div className="actions wrap"><Button primary disabled={s.stopped} onClick={()=>change('flow.commit',{id:job.id,consent:true},'Destinazione salvata')}>{tr("Approva e salva")}</Button><Button onClick={()=>change('flow.commit',{id:job.id,consent:true,reject:true},'Risultato rifiutato')}>{tr("Rifiuta")}</Button></div></>:job.result?.note?<Button primary onClick={()=>go('library',job.result.note)}>{tr("Apri nota")}</Button>:destination&&!deleted?<Button primary onClick={()=>selectChat(destination)}>{tr("Apri conversazione")}</Button>:job.kind==='flow'?null:
 <div className="actions wrap"><Button primary onClick={()=>open('saveNote',{kind:'report',title:tr('Report')+' '+job.title,text:report()})}>{tr("Salva report")}</Button><Button onClick={()=>exportText(report())}>{tr("Esporta")}</Button></div>}</>}
 <details className="agent-job-log">
   <summary>{tr('Registro')}</summary>
   <small>{tr('Priorità {priority} · Tentativo {attempt} di 3',{priority:job.priority,attempt:job.attempt})}</small>
   <div className="rows">{events.map((e,i)=><Row key={i} label={time(e.at)}>{tr(e.info)}</Row>)}</div>
 </details></aside>
}
export default function Agents(){
  const s=useStateData(), r=route.use(), all=agents(s)
  const tab=agentPage(r.target,s.managedInstalled)
  const scope=JSON.stringify([s.profile.id,s.project,s.chat])
  const [picked,pick]=useState<{scope:string;engine:AgentEngine}>()
  const [busy,setBusy]=useState(false)
  const preference=picked?.scope===scope?picked.engine:initialEngine(s,'',0)
  const engine=preference==='basalt'&&managedSession(s)?'basalt':'gguf'
  // The sequential team's picker changes the project GGUF, not the
  // independent Profiles preference or the service attached to chat.
  const taskEngine=tab==='Squadra'&&localModel(s)?'gguf':engine
  const result=resultId(s,r.target)
  function switchTab(next:string){
    if(next===tab)return
    const target:Record<string,string>={'Squadra parallela':'parallel','Live View':'live','Squadra':'team','Lavori':'jobs'}
    go('agents',target[next])
  }
  const projectPicker=<Button className="plain small agent-project" hint={tr('Scegli spazio e progetto')} disabled={busy}
    onClick={()=>open('chooseProject')}>
    <Folder size={16}/><bdi>{localTitle(getProject(s).name)}</bdi><ChevronDown size={16}/>
  </Button>
  return <>
    <PageHead title={tr('Agenti')}>
      {projectPicker}
      <Button data-coordinator className="plain small" disabled={busy} aria-haspopup="dialog"
        hint={tr('Descrivi un obiettivo e scegli come realizzarlo.')} onClick={()=>open('coordinator')}>
        <Waypoints size={17}/>{tr('Coordina')}
      </Button>
      {tab!=='Profili'&&(tab!=='Live View'||!!s.jobs.length)&&
        <Button primary disabled={busy} onClick={()=>open('delegate',{engine:taskEngine})}><Plus size={17}/>{tr('Nuovo lavoro')}</Button>}
    </PageHead>
    <div className="inline spread wrap agent-nav">
      <Tabs items={['Profili','Squadra',...(s.managedInstalled?['Squadra parallela']:[]),'Lavori','Live View']} value={tab} onChange={switchTab}/>
      {tab==='Lavori'&&s.managedInstalled&&<Button className="small" onClick={()=>go('agents','parallel:history')}>{tr('Risposte Basalt')}</Button>}
    </div>
    {tab==='Profili'&&<Guide all={all} tab={switchTab} engine={engine}
      choose={engine=>pick({scope,engine})} busy={busy} setBusy={setBusy}/>}
    {tab==='Squadra parallela'&&<ParallelTeam key={scope+':'+(r.target||'')} result={result} browse={r.target==='parallel:history'}
      defaults={all.filter(a=>!a.rev).map(a=>({role:agentLabel(a),context:description(a)}))}/>}
    {tab==='Live View'&&<LiveView agentName={jobAgent}/>}
    {tab==='Squadra'&&<>
      <TeamModel busy={busy} setBusy={setBusy}/>
      <TeamBoard key={s.project} agents={all} panel={j=><JobPanel key={j.id} job={j}/>}/>
    </>}
    {tab==='Lavori'&&<AgentJobs key={s.project+':'+(r.target||'')} target={r.target}/>}
  </>
}

function AgentJobs({target}:{target?:string}){
  const s=useStateData()
  const [query,filter]=useState(''),[selected,select]=useState(target==='jobs'||target==='jobs:agents'?undefined:target)
  const [agentsOnly,restrict]=useState(target==='jobs:agents')
  const source=agentsOnly?s.jobs.filter(j=>j.kind==='agent'):s.jobs
  const term=query.trim().toLowerCase()
  const rows=source.map(job=>{
    const round=blindRound(s,job)
    return {job,title:round?.title??job.title,name:round?tr('Confronto cieco'):jobAgent(job)}
  })
  const jobs=term?rows.filter(({job,title,name})=>(title+' '+name+' '+statusLabel(job.status)).toLowerCase().includes(term)):rows
  // Never substitute another task for a saved job link that has fallen out
  // of the current project's history. Starting that row would be misleading.
  const missing=!!selected&&!s.jobs.some(j=>j.id===selected)
  const job=missing?undefined:(jobs.find(row=>row.job.id===selected)||jobs[0])?.job
  const queued=source.filter(j=>j.status==='queued').length
  return <div className="twocol agent-jobs">
      <section className="panel column">
        <div className="inline spread wrap">
          <h2>{tr('Lavori')}</h2>
          <label className="check"><input type="checkbox" checked={agentsOnly}
              onChange={e=>restrict(e.target.checked)}/>{tr('Solo lavori degli agenti')}</label>
        </div>
        <SearchBox placeholder={tr('Filtra lavori e agenti…')} value={query} onChange={filter}/>
        {queued>0&&<small>{tr('Una generazione locale alla volta · In coda {count}',{count:queued})}</small>}
        {jobs.length>0?<div className="agent-job-list">
          {jobs.map(({job:j,title,name})=><Button key={j.id} className={'listrow '+(j.id===job?.id?'selected':'')} aria-pressed={j.id===job?.id}
            onClick={()=>select(j.id)}><Clock3 size={16} aria-hidden/><span className="agent-job-name">
              <bdi>{title}</bdi><small><bdi>{name}</bdi> · {date(j.created)}</small>
            </span><small>{statusLabel(j.status)}</small></Button>)}
        </div>:source.length?<Empty icon={Search} title={tr('Nessun risultato')}/>:
          <Empty icon={Boxes} title={tr('Nessun lavoro assegnato')}>{tr(agentsOnly?'Premi Assegna, scrivi l’obiettivo e controlla il modello.':'Crea una bozza oppure avvia una conversazione nel progetto.')}</Empty>}
      </section>
      {job?<JobPanel key={job.id} job={job}/>:missing?<aside className="panel column">
        <p role="status">{tr('Il lavoro precedente non è più in elenco.')}</p>
        <Button onClick={()=>select(undefined)}>{tr('Lavori')}</Button>
      </aside>:<aside className="panel column">
        <h2>{tr('Risultati')}</h2><p>{tr('Ritrovi bozze e risposte in Lavori.')}</p>
        {s.managedInstalled&&<small>{tr('Trovi il risultato in Risposte Basalt.')}</small>}
        <Button onClick={()=>go('agents')}>{tr('Scegli un agente')}</Button>
      </aside>}
    </div>
}
