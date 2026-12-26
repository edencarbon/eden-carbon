import { AgentDraft, FlowDraft } from './toolbridge'
import {tr,localTitle,regional} from './i18n'
import {useEffect,useState} from 'react'
import {Boxes,Plus,Clock3,Pause,Play,Square,Folder,Copy,ArrowRight,FileText,Check,Eye,RefreshCw,SlidersHorizontal,UserRound,Trash2} from 'lucide-react'
import {Button,PageHead,Row,Select,Dialog,Tabs,Empty,Help,SearchBox} from './ui'
import {getProject,getModel,api,action,change,go,open,close,notify,statusLabel,route,chunks,useStateData,listObjects,date,time,inProgress,confirmAction,exportText,selectChat} from './client'
import {ConfigBar} from './controls'
import {RichText} from './Chat'
import LiveView from './liveview'
import TeamBoard from './delegation/TeamBoard'
import ParallelTeam from './parallel'
import type {State,Job,Ref} from './types'
export type Agent={id:string;name:string;instructions:string;model:string;rev?:number}
const base=[['Coordinatore','Piano e dipendenze'],['Ricerca','Analisi delle fonti fornite'],['Codice','Revisione testuale del codice'],['Visione','Solo descrizioni testuali'],['Verifica','Controllo dei risultati'],['Documentazione','Report e sintesi Markdown']]
function agents(s:State):Agent[]{return [...base.map(([name,instructions],i)=>({id:'A0'+(i+1),name,instructions,model:''})),...listObjects<{instructions:string;model:string}>(s,'agent').map(a=>({...a.data,id:a.id,name:a.name,rev:a.rev}))]}
// The IDs and names sent to the job service remain stable across language changes.
const agentLabel=(a:Agent)=>a.rev?a.name:tr(a.name)
const jobAgent=(j:Job)=>j.spec.name&&!(j.spec.agent&&/^A0[1-6]$/.test(j.spec.agent))?j.spec.name:tr(j.spec.name||'Chat')
export function EditAgent({agent}:{agent?:Agent}){
 const s=useStateData(),[name,N]=useState(agent?.name||''),[instructions,I]=useState(agent?.instructions||''),[model,M]=useState(agent?.model||'')
 return <Dialog title={agent?.rev?tr("Modifica agente"):tr("Nuovo agente")} submit={async()=>{
 await change('object.save',{kind:'agent',id:agent?.rev?agent.id:undefined,rev:agent?.rev,name,data:{instructions,model}},'Agente salvato');close()
 }} footer={<><Button onClick={close}>{tr("Annulla")}</Button><Button primary type="submit">{tr("Salva agente")}</Button></>}>
 <label>{tr("Nome")}<input data-focus required maxLength={70} value={name} onChange={e=>N(e.target.value)}/></label>
 <label>{tr("Istruzioni")}<textarea required maxLength={3000} rows={5} value={instructions} onChange={e=>I(e.target.value)}/></label>
 <label>{tr("Modello")}<Select label={tr("Modello agente")} items={[[ '',tr('Eredita dal progetto')],...s.models.map(m=>[m.id,m.name] as [string,string])]} value={model} onChange={M}/></label>
 <small>{tr("Questo agente riceve solo il testo e i riferimenti autorizzati. Nessun accesso al desktop, alla shell o al web.")}</small></Dialog>
}
export function Delegate({data}:{data?:{agent?:string;refs?:Ref[];prompt?:string}}){
 const s=useStateData(),all=agents(s),[selected,S]=useState(data?.agent||'A01'),[prompt,P]=useState(data?.prompt||''),[refs,R]=useState<Ref[]>(data?.refs||[]),[priority,Pr]=useState('5')
 const agent=all.find(x=>x.id===selected)||all[0],model=s.models.find(x=>x.id===(agent.model||s.settings.model))
 const candidates:Ref[]=[...s.notes.filter(n=>!n.archived&&!n.excluded).map(n=>({id:n.id,name:n.title,type:'note' as const})),...s.assets.filter(a=>a.kind==='text').map(a=>({id:a.id,name:a.name,type:'file' as const}))]
 async function create(start:boolean){
  if(!prompt.trim())throw Error('Descrivi l’obiettivo prima di continuare')
  const job=await change<{id:string}>('job.create',{agent:agent.id,name:agent.name,prompt,refs,priority:+priority,start})
  go('agents',job.id)
 }
 return <Dialog title={tr("Nuovo lavoro")} wide submit={()=>create(true)} footer={<><Button onClick={close}>{tr("Annulla")}</Button><Button disabled={!model} onClick={()=>create(false)}>{tr("Salva bozza")}</Button>{model?<Button primary type="submit" disabled={s.stopped}><Play size={16}/>{tr("Avvia")}</Button>:<Button primary onClick={()=>go('hub')}>{tr("Scegli modello")}</Button>}</>}>
 <div className="formgrid"><label>{tr("Agente")}<Select label={tr("Agente")} value={agent.id} items={all.map(a=>[a.id,agentLabel(a)])} onChange={S}/></label><label>{tr("Priorità")}<Select label={tr("Priorità")} value={priority} items={[['3',tr('Bassa')],['5',tr('Normale')],['8',tr('Alta')]]} onChange={Pr}/></label></div>
 <label>{tr("Obiettivo")}<textarea data-focus required rows={4} value={prompt} onChange={e=>P(e.target.value)} placeholder={tr("Quale risultato vuoi ottenere?")}/></label>
 {!!candidates.length&&<details><summary>{tr('Riferimenti al progetto')} · {refs.length}</summary>{candidates.map(a=><label key={a.id} className="check"><input type="checkbox" checked={refs.some(x=>x.id===a.id)} onChange={e=>R(e.target.checked?[...refs,a]:refs.filter(x=>x.id!==a.id))}/>{a.name}</label>)}</details>}
 <div className="rows"><Row label={tr("Progetto")}>{localTitle(getProject(s).name)}</Row><Row label={tr("Modello")}>{model?.name||tr("Da scegliere")}</Row><Row label={tr("Permessi")}>{tr('Solo lettura · Riferimenti {count}',{count:refs.length})}</Row><Row label={tr("Risposta massima")}>{tr('{count} token',{count:s.settings.limit.toLocaleString(regional())})}</Row></div>
 <small>{tr("Il lavoro usa il motore locale. I risultati rimangono nel registro finché scegli di salvarli come report.")}</small></Dialog>
}
export function JobPanel({job}:{job:Job}){
 const [events,E]=useState<{status:string;at:number;info:string}[]>([]),s=useStateData()
 const output=chunks.use()[job.id]||job.result?.text||s.messages.find(m=>m.id===job.spec.message)?.text
 useEffect(()=>{let stale=false;api<typeof events>('job.events',{id:job.id}).then(r=>{if(!stale)E(r)}).catch(()=>{});return ()=>{stale=true}},[job.id,job.status])
 const act=(action:string)=>change('job.action',{id:job.id,action})
 const ready=job.kind!=='routine'&&!job.spec.connection&&['draft','paused','error','interrupted'].includes(job.status)
 const report=()=>['# '+job.title,tr('Progetto')+' · '+localTitle(getProject(s).name),tr('Agente')+' · '+jobAgent(job)+' · '+date(job.created),'## '+tr('Obiettivo'),job.spec.prompt||job.title,'## '+tr('Risultato'),output,'## '+tr('Riferimenti'),...(job.spec.refs||[]).map(r=>'- [['+r.name+']]'),'## '+tr('Registro'),...events.map(e=>'- '+time(e.at)+' · '+tr(e.info))].join('\n\n')
 return <aside className="panel column detail"><div className="inline spread"><h2>{jobAgent(job)}</h2><small>{statusLabel(job.status)}</small></div>
 <strong>{job.title}</strong><small>{tr('Priorità {priority} · Tentativo {attempt} di 3',{priority:job.priority,attempt:job.attempt})}</small>
 <div className="actions wrap">
 {ready&&<Button primary onClick={()=>act('start')} disabled={s.stopped||job.attempt>=3} hint={job.attempt>=3?tr("Limite tentativi raggiunto"):s.stopped?tr("Riabilita le richieste"):tr("Riparte dalla richiesta salvata")}><Play size={16}/>{job.status==='draft'?tr("Avvia"):job.status==='error'?tr("Riprova"):tr("Riprendi")}</Button>}
 {job.kind==='routine'&&<Button onClick={()=>go('automations','job:'+job.id)}>{tr('Automazioni')}</Button>}
 {job.kind!=='routine'&&!job.spec.connection&&['running','queued'].includes(job.status)&&<Button onClick={()=>act('pause')}><Pause size={15}/>{tr("Pausa")}</Button>}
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
 const s=useStateData(),r=route.use(),all=agents(s)
 const [tab,T]=useState(s.managedInstalled&&r.target==='parallel'?'Squadra parallela':r.target==='live'?'Live View':r.target==='team'?'Squadra':r.target?'Lavori':'Profili')
 const [selected,S]=useState(r.target==='parallel'||r.target==='team'||r.target==='live'?'':r.target||''),[q,Q]=useState('')
 const job=s.jobs.find(j=>j.id===selected)||s.jobs[0]
 useEffect(()=>{
  if(s.managedInstalled&&r.target==='parallel'){T('Squadra parallela');return}
  if(r.target==='live'){T('Live View');return}
  if(r.target==='team'){T('Squadra');return}
  if(r.target){S(r.target);Q('');T('Lavori')}
 },[r])
 function switchTab(next:string){
  if(next===tab)return
  T(next)
  if(next==='Squadra parallela')go('agents','parallel')
  else if(next==='Live View')go('agents','live')
  else if(next==='Squadra')go('agents','team')
  else if(r.target)go('agents')
 }
 return <><PageHead title={tr("Agenti")}><Button onClick={()=>go('automations')}>{tr('Automazioni')}</Button><Button onClick={()=>go('noca')}>NVIDIA NOCA<ArrowRight size={17}/></Button><Button onClick={()=>open('editAgent')}><Plus/>{tr("Nuovo agente")}</Button><Button primary onClick={()=>open('delegate')}><Plus/>{tr("Nuovo lavoro")}</Button></PageHead>{tab!=='Live View'&&tab!=='Squadra parallela'&&<ConfigBar/>}
 <div className="inline spread wrap"><Tabs items={['Profili','Squadra',...(s.managedInstalled?['Squadra parallela']:[]),'Lavori','Live View']} value={tab} onChange={switchTab}/>{tab!=='Squadra parallela'&&<small>{tr('Una generazione locale alla volta · In coda {count}',{count:s.jobs.filter(j=>j.status==='queued').length})}</small>}</div>
 {s.managedInstalled&&tab==='Squadra parallela'?<ParallelTeam key={s.project+':'+s.chat} defaults={all.filter(a=>!a.rev).map(a=>({role:agentLabel(a),context:tr(a.instructions)}))}/>:tab==='Live View'?<LiveView agentName={jobAgent}/>:tab==='Squadra'?<TeamBoard key={s.project} agents={all} panel={j=><JobPanel key={j.id} job={j}/>}/>:tab==='Profili'?<div className="cards">{all.map(a=><article key={a.id} className="panel column"><div className="inline spread"><Boxes/><small>{a.rev?tr("Personalizzato"):a.id}</small></div>
 <h2>{agentLabel(a)}</h2><p className="muted">{a.rev?a.instructions:tr(a.instructions)}</p><div className="actions push">
 <Button onClick={()=>open('delegate',{agent:a.id})}><Plus size={17}/>{tr("Assegna")}</Button>
 {a.rev&&<Button onClick={()=>open('editAgent',a)}>{tr("Modifica")}</Button>}
 <Button className="icon" label={tr("Clona agente")} onClick={()=>open('editAgent',{...a,name:tr('{name} · copia',{name:agentLabel(a)}),instructions:a.rev?a.instructions:tr(a.instructions),rev:undefined})}><Copy size={17}/></Button></div></article>)}</div>:
 <div className="twocol"><section className="panel column"><SearchBox placeholder={tr("Filtra lavori e agenti…")} value={q} onChange={Q}/>
 {s.jobs.filter(j=>(j.title+' '+jobAgent(j)+' '+statusLabel(j.status)).toLowerCase().includes(q.toLowerCase())).map(j=><Button key={j.id} className={'listrow '+(j.id===job?.id?'selected':'')} onClick={()=>S(j.id)}><Clock3 size={18}/><span className="grow">{j.title}</span><small>{statusLabel(j.status)}</small></Button>)}
 {!s.jobs.length&&<Empty icon={Boxes} title={tr("Nessun lavoro assegnato")}>{tr("Crea una bozza oppure avvia una conversazione nel progetto.")}</Empty>}</section>
 {job?<JobPanel job={job}/>:<aside className="panel column"><h2>{tr("Ambiente locale")}</h2><p>{tr("Il registro riporta le attività reali. Nessun desktop è collegato.")}</p></aside>}</div>}</>
}
