import { labeledModels } from './model-library/labels'
import { AgentDraft, FlowDraft } from './toolbridge'
import {tr,localTitle} from './i18n'
import {useEffect,useState} from 'react'
import {Waypoints,Boxes,Plus,Clock3,Pause,Play,Square,Folder,ChevronDown,Search} from 'lucide-react'
import {Button,PageHead,Row,Select,Dialog,Tabs,Empty,SearchBox} from './ui'
import {getProject,api,change,go,open,close,statusLabel,route,chunks,useStateData,date,time,inProgress,exportText,selectChat} from './client'
import {RichText} from './Chat'
import LiveView from './liveview'
import {isVoiceTurn} from './liveview/jobs'
import TeamBoard from './delegation/TeamBoard'
import ParallelTeam from './parallel'
import {Guide,TeamModel} from './agents-guide/Guide'
import {agents,agentLabel,description,type Agent} from './agents-guide/profiles'
import {agentPage,initialEngine,localModel,managedSession,resultId,type AgentEngine} from './agents-guide/routing'
import type {Job} from './types'
export type {Agent} from './agents-guide/profiles'
export {Delegate} from './agents-guide/Delegate'
const jobAgent=(j:Job)=>j.spec.name&&!(j.spec.agent&&/^A0[1-6]$/.test(j.spec.agent))?j.spec.name:tr(j.spec.name||'Chat')
export function EditAgent({agent}:{agent?:Agent}){
 const s=useStateData(),[name,N]=useState(agent?.name||''),[instructions,I]=useState(agent?.instructions||''),[model,M]=useState(agent?.model||'')
 const missing=!!model&&!s.models.some(m=>m.id===model)
 return <Dialog title={agent?.rev?tr("Modifica agente"):tr("Nuovo agente")} submit={async()=>{
 if(missing)throw Error('Il modello di questo agente non è più disponibile.')
 await change('object.save',{kind:'agent',id:agent?.rev?agent.id:undefined,rev:agent?.rev,name,data:{instructions,model}},'Agente salvato');close()
 }} footer={<><Button onClick={close}>{tr("Annulla")}</Button><Button primary type="submit" disabled={missing}>{tr("Salva agente")}</Button></>}>
 <label>{tr("Nome")}<input data-focus required maxLength={70} value={name} onChange={e=>N(e.target.value)}/></label>
 <label>{tr("Istruzioni")}<textarea required maxLength={3000} rows={5} value={instructions} onChange={e=>I(e.target.value)}/></label>
 <label>{tr("Modello")}<Select label={tr("Modello agente")} items={[[ '',tr('Eredita dal progetto')],...(missing?[[model,tr('Il modello di questo agente non è più disponibile.')] as [string,string]]:[]),...labeledModels(s.models).map(m=>[m.id,'GGUF · '+m.name] as [string,string])]} value={model} onChange={M}/></label>
 {missing&&<small role="alert">{tr('Il modello di questo agente non è più disponibile.')}</small>}
 <small>{tr('Per usare Basalt, lascia che l’agente erediti il modello dal progetto.')}</small>
 <small>{tr("Questo agente riceve solo il testo e i riferimenti autorizzati. Nessun accesso al desktop, alla shell o al web.")}</small></Dialog>
}
export function JobPanel({job}:{job:Job}){
 const [events,E]=useState<{status:string;at:number;info:string}[]>([]),s=useStateData()
 const output=chunks.use()[job.id]||job.result?.text||s.messages.find(m=>m.id===job.spec.message)?.text
 useEffect(()=>{let stale=false;api<typeof events>('job.events',{id:job.id}).then(r=>{if(!stale)E(r)}).catch(()=>{});return ()=>{stale=true}},[job.id,job.status])
 const act=(action:string)=>change('job.action',{id:job.id,action})
 const repeatable=job.kind!=='routine'&&!job.spec.connection&&!isVoiceTurn(job)
 const ready=repeatable&&['draft','paused','error','interrupted'].includes(job.status)
 const report=()=>['# '+job.title,tr('Progetto')+' · '+localTitle(getProject(s).name),tr('Agente')+' · '+jobAgent(job)+' · '+date(job.created),'## '+tr('Obiettivo'),job.spec.prompt||job.title,'## '+tr('Risultato'),output,'## '+tr('Riferimenti'),...(job.spec.refs||[]).map(r=>'- [['+r.name+']]'),'## '+tr('Registro'),...events.map(e=>'- '+time(e.at)+' · '+tr(e.info))].join('\n\n')
 return <aside className="panel column detail"><div className="inline spread"><h2>{jobAgent(job)}</h2><small>{statusLabel(job.status)}</small></div>
 <strong>{job.title}</strong><small>{tr('Priorità {priority} · Tentativo {attempt} di 3',{priority:job.priority,attempt:job.attempt})}</small>
 <div className="actions wrap">
 {ready&&<Button primary onClick={()=>act('start')} disabled={s.stopped||job.attempt>=3} hint={job.attempt>=3?tr("Limite tentativi raggiunto"):s.stopped?tr("Riabilita le richieste"):tr("Riparte dalla richiesta salvata")}><Play size={16}/>{job.status==='draft'?tr("Avvia"):job.status==='error'?tr("Riprova"):tr("Riprendi")}</Button>}
 {job.kind==='routine'&&<Button onClick={()=>go('automations','job:'+job.id)}>{tr('Automazioni')}</Button>}
 {repeatable&&['running','queued'].includes(job.status)&&<Button onClick={()=>act('pause')}><Pause size={15}/>{tr("Pausa")}</Button>}
 {(inProgress(job)||job.status==='draft')&&<Button onClick={()=>act('cancel')}><Square size={15}/>{tr('Interrompi')}</Button>}
 </div>
 {job.kind==='servicebench'&&<Button onClick={()=>go('bench','Misure servizi')}>{tr("Misure servizi")}</Button>}
 {job.kind==='benchmark'&&<Button onClick={()=>go('bench','Confronto')}>{tr("Apri confronto")}</Button>}
 {job.result?.error&&<div className="callout">{tr(job.result.error)}</div>}
 {output&&<><div className="joboutput"><RichText text={output}/></div>
 {job.kind==='flow'&&<FlowDraft id={job.id} output={output}/>}
 {job.kind==='agent'&&<AgentDraft job={job} project={s.project} output={output}/>}
 {job.status==='approval'?<><p>{tr('Anteprima per {target}. Conferma per creare un nuovo documento nel progetto {project}.',{target:job.spec.destination||'—',project:localTitle(getProject(s).name)})}</p><div className="actions wrap"><Button primary disabled={s.stopped} onClick={()=>change('flow.commit',{id:job.id,consent:true},'Destinazione salvata')}>{tr("Approva e salva")}</Button><Button onClick={()=>change('flow.commit',{id:job.id,consent:true,reject:true},'Risultato rifiutato')}>{tr("Rifiuta")}</Button></div></>:job.result?.note?<Button primary onClick={()=>go('library',job.result.note)}>{tr("Apri nota")}</Button>:job.result?.chat?<Button primary onClick={()=>selectChat(job.result.chat!)}>{tr("Apri conversazione")}</Button>:job.kind==='flow'?null:
 <div className="actions wrap"><Button primary onClick={()=>open('saveNote',{kind:'report',title:tr('Report')+' '+job.title,text:report()})}>{tr("Salva report")}</Button><Button onClick={()=>exportText(report())}>{tr("Esporta")}</Button></div>}</>}
 <h3>{tr("Registro")}</h3><div className="rows">{events.map((e,i)=><Row key={i} label={time(e.at)}>{tr(e.info)}</Row>)}</div></aside>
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
  const [query,filter]=useState(''),[selected,select]=useState(r.target)
  useEffect(()=>{filter('');select(r.target)},[s.project,r.target])
  const jobs=s.jobs.filter(j=>(j.title+' '+jobAgent(j)+' '+statusLabel(j.status)).toLowerCase().includes(query.trim().toLowerCase()))
  const job=jobs.find(j=>j.id===selected)||jobs[0]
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
      <Button data-coordinator disabled={busy} aria-haspopup="dialog" onClick={()=>open('coordinator')}>
        <Waypoints size={17}/>{tr('Coordina')}
      </Button>
      {tab==='Profili'?projectPicker:
        <Button primary disabled={busy} onClick={()=>open('delegate',{engine:taskEngine})}><Plus size={17}/>{tr('Nuovo lavoro')}</Button>}
    </PageHead>
    <div className="inline spread wrap agent-nav">
      <Tabs items={['Profili','Squadra',...(s.managedInstalled?['Squadra parallela']:[]),'Lavori','Live View']} value={tab} onChange={switchTab}/>
      {tab!=='Profili'&&projectPicker}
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
    {tab==='Lavori'&&<div className="twocol">
      <section className="panel column">
        <div className="inline spread wrap">
          <h2>{tr('Lavori')}</h2>
          <small>{tr('Una generazione locale alla volta · In coda {count}',{count:s.jobs.filter(j=>j.status==='queued').length})}</small>
        </div>
        <SearchBox placeholder={tr('Filtra lavori e agenti…')} value={query} onChange={filter}/>
        {jobs.map(j=><Button key={j.id} className={'listrow '+(j.id===job?.id?'selected':'')} aria-pressed={j.id===job?.id}
          onClick={()=>select(j.id)}><Clock3 size={18}/><span className="grow">{j.title}</span><small>{statusLabel(j.status)}</small></Button>)}
        {!s.jobs.length?<Empty icon={Boxes} title={tr('Nessun lavoro assegnato')}>{tr('Crea una bozza oppure avvia una conversazione nel progetto.')}</Empty>:
          !jobs.length&&<Empty icon={Search} title={tr('Nessun risultato')}/>}
      </section>
      {job?<JobPanel key={job.id} job={job}/>:<aside className="panel column">
        <h2>{tr('Risultati')}</h2><p>{tr('Ritrovi bozze e risposte in Lavori.')}</p>
        <Button onClick={()=>switchTab('Profili')}>{tr('Scegli un agente')}</Button>
      </aside>}
    </div>}
  </>
}
