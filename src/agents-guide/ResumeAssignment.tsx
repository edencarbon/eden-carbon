import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { confirmAction, current, go, modal, open, route, snapshot, stopping, useStateData } from '../client'
import { tr } from '../i18n'
import type { Ref, State } from '../types'
import { Button, Select } from '../ui'
import { chooseAgentModel } from './modelVisit'
import { agentLabel, agents, type Agent } from './profiles'

// Only an explicit setup trip can park an assignment. Keep the references,
// never the underlying files. Neither text nor refs go to the Hub or a URL.
type Pending={scope:string;agent:string;prompt:string;priority:string;refs:Ref[];gguf:boolean}
let pending:Pending|undefined
let unsubscribe:(()=>void)|undefined
const identity=(s:State)=>JSON.stringify([s.profile.id,!!s.personalProfile,!!s.portable,!!s.restored,s.project,s.chat])
const listeners=new Set<()=>void>()
const subscribe=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener)}}
const read=()=>pending
function clear(){
  unsubscribe?.()
  unsubscribe=undefined
  pending=undefined
  listeners.forEach(fn=>fn())
}

function available(scope:string){
  const s=current()
  return !!s && !s.stopped && !stopping.get() && identity(s)===scope
}

function park(task:Pending){
  unsubscribe?.()
  pending=task
  const changed=()=>{if(pending===task&&!available(task.scope))clear()}
  const off=snapshot.subscribe(changed),halt=stopping.subscribe(changed)
  unsubscribe=()=>{off();halt()}
  listeners.forEach(fn=>fn())
}

export function setupElsewhere(s:State,agent:string,prompt:string,priority:string,where:'models'|'connection'|'gguf'|'parallel',refs:Ref[]=[]){
  const scope=identity(s)
  if(!available(scope))return
  const previous=pending
  const task:Pending|undefined=prompt.length||refs.length
    ? {scope,agent,prompt,priority,refs:refs.map(ref=>({...ref})),gguf:where==='gguf'||!!refs.length}
    : undefined
  function visit(){
    if(!available(scope)||pending!==previous)return
    if(task)park(task)
    if(where==='connection'){
      const link=current().connection
      go('connections',link?.managed?'managed':link?.cloud?'api':'local')
    }else if(where==='parallel')go('agents','parallel')
    else if(where==='models')go('hub','Basalt')
    else chooseAgentModel(current(),false,()=>{
      if(task)restoreAssignment(task)
      else if(available(scope))open('delegate',{agent,priority,engine:'gguf'})
    })
  }
  if(!previous||!task)return visit()
  // Keep the new editor mounted underneath. Back and Escape leave both
  // assignments intact. A stale confirmation cannot replace a later draft.
  const page=route.get(),owner=modal.get().at(-1)
  if(previous.scope!==scope||owner?.name!=='delegate')return
  confirmAction(tr('Sostituire l’incarico in sospeso?'),
    tr('In questa chat hai già una bozza. Se continui, conserverai solo l’incarico che stai modificando. I file del progetto resteranno invariati.'),
    tr('Sostituisci incarico'),()=>{
      if(route.get()===page&&modal.get().at(-2)===owner)visit()
    })
}

function restoreAssignment(task:Pending,agent=task.agent){
  if(task!==pending||!available(task.scope))return
  // Returning from model setup can also take this path. Keep the draft
  // parked until the user explicitly picks an available replacement.
  if(!agents(current()).some(a=>a.id===agent))return
  clear()
  open('delegate',{agent,prompt:task.prompt,priority:task.priority,refs:task.refs,
    engine:task.gguf?'gguf':undefined})
}

export function ResumeAssignment({children,busy}:{children:ReactNode;busy:boolean}){
  const s=useStateData(),task=useSyncExternalStore(subscribe,read,()=>undefined)
  if(!task||task.scope!==identity(s))return <>{children}</>
  return <ParkedAssignment key={task.agent} task={task} all={agents(s)} busy={busy}/>
}

function ParkedAssignment({task,all,busy}:{task:Pending;all:Agent[];busy:boolean}){
  const [replacement,select]=useState('')
  const missing=!all.some(a=>a.id===task.agent)
  const chosen=missing?(all.find(a=>a.id===replacement)?.id??''):task.agent
  return <section className="agent-parked inline spread wrap" data-agent="parked">
    <div><h2>{tr('Bozza')}</h2>
      {missing?<div className="agent-model-picker">
        <small role="status">{tr('L’agente della bozza non è più disponibile. Scegli un altro agente per riprendere l’incarico.')}</small>
        <Select label={tr('Scegli un agente')} value={chosen} disabled={busy} onChange={select}
          items={[['',tr('Scegli un agente')],...all.map(a=>[a.id,agentLabel(a)] as [string,string])]}/>
      </div>:<small>{tr(task.refs.length?'Incarico in sospeso con riferimenti al progetto.':'Hai un obiettivo in sospeso in questa chat.')}</small>}
    </div>
    <div className="actions wrap">
      <Button primary disabled={busy||!chosen} onClick={()=>restoreAssignment(task,chosen)}>{tr('Riprendi incarico')}</Button>
      <Button className="plain small" disabled={busy} onClick={()=>{if(task===pending)clear()}}>{tr('Scarta bozza')}</Button>
    </div>
  </section>
}
