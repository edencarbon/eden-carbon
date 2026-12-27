import { useEffect, useState, type ReactNode } from 'react'
import { Link2, ListChecks, Play } from 'lucide-react'
import { change, close, current, getProject, go, modal, useStateData } from '../client'
import { localTitle, regional, tr } from '../i18n'
import { Button, Dialog, Select } from '../ui'
import { Review } from '../parallel'
import { useParallel } from '../parallel/useParallel'
import type { Ref } from '../types'
import { ModelPicker } from './ModelPicker'
import { ConnectTask } from './ConnectTask'
import { setupElsewhere } from './ResumeAssignment'
import { agents, agentLabel, description, example, type Agent } from './profiles'
import { initialEngine, localModel, managedSession, offerBasalt, parallelDestination, type AgentEngine } from './routing'
import './guide.css'

type Props = {data?:{agent?:string; refs?:Ref[]; prompt?:string; priority?:string; engine?:AgentEngine;setupBasalt?:boolean}}
type Inputs = (locked:boolean,onGoal?:(goal:string)=>void)=>ReactNode

// Keep the same review, one-time confirmation and project history as a full
// team. No references, conversation history or remote credentials are copied.
function BasaltTask({agent,prompt,inputs,priority,switching}:{agent:Agent; prompt:string; inputs:Inputs;priority:string;switching:boolean}){
  const s=useStateData()
  const c=useParallel([{role:agentLabel(agent),context:description(agent)}],{
    task:{goal:prompt,onStarted:id=>go('agents',parallelDestination(s,id))}
  })
  const locked=switching||!!c.working
  const blocked=s.stopped||s.paused
  const ready=c.enabled&&!c.state?.active
  const label=tr('Nuovo lavoro')
  return <Dialog title={label} wide onClose={()=>{if(!locked)close()}}
    footer={!c.grant&&<>
      <Button disabled={locked} onClick={close}>{tr('Annulla')}</Button>
      {c.state?.active?<Button primary disabled={locked} onClick={()=>go('agents','parallel')}>{tr('Squadra in corso')}</Button>:
       c.state&&!c.enabled&&!blocked?<Button disabled={locked}
         onClick={()=>setupElsewhere(s,agent.id,prompt,priority,'connection')}>{tr('Gestisci Basalt')}</Button>:
       <Button primary data-parallel="review" disabled={locked||!ready||!c.valid} onClick={()=>c.act('review')}>
         <ListChecks size={17}/>{tr('Controlla la richiesta')}
       </Button>}
    </>}>
    {c.error&&<div role="alert" className="callout">{tr(c.error)}</div>}
    {c.grant?<div className="agent-review"><Review c={c} single/></div>:<>
      {inputs(locked,goal=>c.update({...c.form,goal}))}
      {ready?<div className="agent-options">
        <label>{tr('Token per risposta')}
          <input type="number" min={1} max={4096} value={c.form.limit} disabled={locked}
            onChange={e=>c.update({...c.form,limit:e.target.value})}/>
        </label>
        <small>{tr('Ritrovi la risposta in Squadra parallela. Se cambi chat o metti in pausa, l’agente si ferma.')}</small>
        {prompt.trim()&&!c.valid&&<small role="status">{tr('Controlla ruoli, lunghezza dei testi e budget.')}</small>}
      </div>:<small role="status">{tr(blocked?'Riprendi la coda prima di avviare o collegare Basalt.':
        c.state?.active?'È già in corso una squadra locale.':c.state?'Collega Basalt al progetto prima di continuare.':
        c.error?'Stato da verificare':'Caricamento…')}</small>}
      {c.error&&<Button className="small" disabled={locked} onClick={c.refresh}>{tr('Aggiorna')}</Button>}
    </>}
  </Dialog>
}

export function Delegate({data}:Props){
  const s=useStateData(), all=agents(s)
  const [scope]=useState(()=>[s.profile.id,s.project,s.chat])
  const [selected,select]=useState(data?.agent||'A01')
  const agent=all.find(x=>x.id===selected)
  const [prompt,write]=useState(data?.prompt||'')
  const [refs,attach]=useState<Ref[]>(data?.refs||[])
  const [priority,setPriority]=useState(data?.priority||'5')
  const [engine,choose]=useState<AgentEngine>(()=>data?.engine??initialEngine(s,agent?.model||'',refs.length))
  const [busy,setBusy]=useState(false)
  // The Profiles shortcut opens the same explicit connection review as a
  // regular assignment. It never submits a goal or replaces a chat service.
  const [setup,configure]=useState(()=>!!data?.setupBasalt&&offerBasalt(s,agent?.model,refs.length))
  const linked=managedSession(s)
  useEffect(()=>{if(linked)configure(false)},[linked])
  if(scope[0]!==s.profile.id||scope[1]!==s.project||scope[2]!==s.chat||!agent){
    return <Dialog title={tr('Nuovo lavoro')}><p role="alert">{tr('Riapri il lavoro nel progetto e nella chat di partenza.')}</p></Dialog>
  }
  const hasPin=!!agent.model
  const active=hasPin||refs.length?'gguf':engine
  const first=offerBasalt(s,agent.model,refs.length)
  const model=localModel(s,agent.model)
  const sample=example(agent)
  // An installed GGUF remains available even when the user has not picked
  // it yet. Offer the connection separately and only for a text-only task.
  const alternative=active==='gguf'&&!linked&&s.managedInstalled&&!!s.models.length&&!hasPin&&!refs.length
  const connect=()=>{choose('basalt');configure(true)}
  const inputs:Inputs=(locked,onGoal)=>{
    const update=(text:string)=>{write(text);onGoal?.(text)}
    return <>
      <small>{tr('Progetto')} · <bdi>{localTitle(getProject(s).name)}</bdi></small>
      <div className="formgrid agent-fields">
        <label>{tr('Agente')}
          <Select label={tr('Agente')} value={agent.id} disabled={locked}
            items={all.map(a=>[a.id,agentLabel(a)])} onChange={select}/>
          <small dir="auto">{description(agent)}</small>
        </label>
        <div><span>{tr('Modello')}</span>
          <ModelPicker engine={active} choose={choose} agent={agent} busy={locked} setBusy={setBusy} references={refs.length}
            openHubForTask={()=>setupElsewhere(s,agent.id,prompt,priority,'gguf',refs)}/>
          {alternative&&<Button className="small" data-agent="setup" disabled={locked||s.stopped}
            onClick={connect}><Link2 size={16} aria-hidden/>{tr('Collega Basalt')}</Button>}
          {!hasPin&&!first&&!s.models.length&&(!linked||!!refs.length)&&!!(prompt||refs.length)&&
            <small>{tr('Se apri un’altra sezione, torna in Agenti e scegli Riprendi incarico nella stessa chat.')}</small>}
        </div>
      </div>
      <div className="agent-goal">
        <div className="inline spread wrap"><strong>{tr('Obiettivo')}</strong>
          {sample&&!prompt&&<Button className="plain small" disabled={locked} onClick={()=>update(sample)}>{tr('Inserisci esempio')}</Button>}
        </div>
        <textarea data-focus required rows={4} aria-label={tr('Obiettivo')} disabled={locked}
          value={prompt} onChange={e=>update(e.target.value)} placeholder={tr('Quale risultato vuoi ottenere?')}/>
      </div>
    </>
  }
  if(active==='basalt'&&!linked&&setup&&s.managedInstalled)return <ConnectTask
    agent={agent.id} prompt={prompt} priority={priority} back={()=>{configure(false);choose('gguf')}}/>
  if(active==='basalt'&&linked)return <BasaltTask
    key={JSON.stringify([s.project,s.chat,linked.id,agent.id,agent.rev,s.profile.locale])}
    agent={agent} prompt={prompt} inputs={inputs} priority={priority} switching={busy}/>

  const candidates:Ref[]=[
    ...s.notes.filter(n=>!n.archived&&!n.excluded).map(n=>({id:n.id,name:n.title,type:'note' as const})),
    ...s.assets.filter(a=>a.kind==='text').map(a=>({id:a.id,name:a.name,type:'file' as const}))
  ]
  const same=(ref:Ref)=>(r:Ref)=>r.id===ref.id&&r.type===ref.type
  const sources=[...refs.filter(r=>!candidates.some(same(r))),...candidates]
  const unsupported=refs.some(r=>r.type==='provider')
  const disconnected=active==='basalt'&&!linked
  const allowed=!!model&&!disconnected&&!busy&&!!prompt.trim()&&!unsupported&&refs.length<=12
  async function create(start:boolean){
    if(!allowed||!agent||!model||current()?.project!==s.project||current()?.chat!==s.chat||start&&s.stopped)return
    const before=modal.get().at(-1)
    setBusy(true)
    try {
      const job=await change<{id:string}>('job.create',{agent:agent.id,name:agent.name,prompt,refs,priority:+priority,start})
      if(current()?.project===s.project&&current()?.chat===s.chat&&modal.get().at(-1)===before)go('agents',job.id)
    } finally {setBusy(false)}
  }
  return <Dialog title={tr('Nuovo lavoro')} wide submit={()=>create(true)} onClose={()=>{if(!busy)close()}} footer={<>
    <Button disabled={busy} onClick={close}>{tr('Annulla')}</Button>
    {!first&&<Button disabled={!allowed} onClick={()=>create(false)}>{tr('Salva bozza')}</Button>}
    {first||disconnected&&s.managedInstalled?<Button primary data-agent="setup" disabled={busy||s.stopped}
      onClick={connect}>{tr('Collega Basalt')}</Button>:
      <Button primary type="submit" disabled={!allowed||s.stopped}><Play size={16}/>{tr('Avvia')}</Button>}
  </>}>
    {inputs(busy)}
    {disconnected&&!first&&<div className="callout" role="status">
      {tr('Collega Basalt al progetto prima di continuare.')}
      {!!s.models.length&&<Button className="small" onClick={()=>choose('gguf')}>{tr('Passa a GGUF')}</Button>}
    </div>}
    {sources.length>0&&<details className="agent-refs" open={!!refs.length}>
      <summary>{tr('Riferimenti al progetto')} · {refs.length} / 12</summary>
      {sources.map(a=>{
        const checked=refs.some(same(a))
        return <label key={a.type+':'+a.id} className="check"><input type="checkbox" checked={checked}
          disabled={busy||!checked&&refs.length>=12} onChange={()=>attach(checked?refs.filter(r=>!same(a)(r)):[...refs,a])}/>
          <bdi>{a.name}</bdi></label>
      })}
    </details>}
    {unsupported&&<small role="alert">{tr('Rimuovi i riferimenti ai servizi esterni per usare un agente locale.')}</small>}
    {!first&&<div className="agent-options">
      <label>{tr('Priorità')}<Select label={tr('Priorità')} value={priority} disabled={busy}
        items={[[ '3',tr('Bassa')],['5',tr('Normale')],['8',tr('Alta')]]} onChange={setPriority}/></label>
      <small>{tr('Risposta massima')} · {tr('{count} token',{count:s.settings.limit.toLocaleString(regional())})}
        <br/>{tr('Ritrovi bozze e risposte in Lavori.')}</small>
    </div>}
    {(s.paused||s.stopped)&&<small role="status">{tr(s.stopped?'Riabilita le richieste':first||disconnected?
      'Riprendi la coda prima di avviare o collegare Basalt.':'La coda è in pausa. Puoi salvare una bozza.')}</small>}
  </Dialog>
}
