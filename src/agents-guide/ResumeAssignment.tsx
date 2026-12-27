import { useSyncExternalStore, type ReactNode } from 'react'
import { current, go, open, snapshot, stopping, useStateData } from '../client'
import { tr } from '../i18n'
import type { Ref, State } from '../types'
import { Button } from '../ui'
import { chooseAgentModel } from './modelVisit'

// Only an explicit setup trip can park an assignment. Keep the references,
// never the underlying files. Neither text nor refs go to the Hub or a URL.
type Pending={scope:string;agent:string;prompt:string;priority:string;refs:Ref[];gguf:boolean}
let pending:Pending|undefined
let unsubscribe:(()=>void)|undefined
const identity=(s:State)=>JSON.stringify([s.profile.id,s.project,s.chat])
const listeners=new Set<()=>void>()
const subscribe=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener)}}
const read=()=>pending
function clear(){
  unsubscribe?.()
  unsubscribe=undefined
  pending=undefined
  listeners.forEach(fn=>fn())
}

export function setupElsewhere(s:State,agent:string,prompt:string,priority:string,where:'models'|'connection'|'gguf',refs:Ref[]=[]){
  const scope=identity(s)
  if(!current()||scope!==identity(current())||stopping.get()||current().stopped)return
  if(prompt.length||refs.length){
    clear()
    pending={scope,agent,prompt,priority,refs:refs.map(ref=>({...ref})),gguf:where==='gguf'||!!refs.length}
    const changed=()=>{
      const state=current()
      if(!state||state.stopped||identity(state)!==scope||stopping.get())clear()
    }
    const off=snapshot.subscribe(changed),halt=stopping.subscribe(changed)
    unsubscribe=()=>{off();halt()}
    listeners.forEach(fn=>fn())
  }
  if(where==='connection')go('connections',s.connection?.managed?'managed':s.connection?.cloud?'api':'local')
  else if(where==='models')go('hub','Basalt')
  else {
    const task=prompt.length||refs.length?pending:undefined
    chooseAgentModel(s,false,()=>{
      if(task)restoreAssignment(task)
      else open('delegate',{agent,priority,engine:'gguf'})
    })
  }
}

function restoreAssignment(task:Pending){
  if(task!==pending||!current()||identity(current())!==task.scope||current().stopped||stopping.get())return
  clear()
  open('delegate',{agent:task.agent,prompt:task.prompt,priority:task.priority,refs:task.refs,
    engine:task.gguf?'gguf':undefined})
}

export function ResumeAssignment({children,busy}:{children:ReactNode;busy:boolean}){
  const s=useStateData(),task=useSyncExternalStore(subscribe,read,()=>undefined)
  if(!task||task.scope!==identity(s))return <>{children}</>
  return <section className="agent-parked inline spread wrap" data-agent="parked">
    <div><h2>{tr('Bozza')}</h2>
      <small>{tr(task.refs.length?'Incarico in sospeso con riferimenti al progetto.':'Hai un obiettivo in sospeso in questa chat.')}</small>
    </div>
    <div className="actions wrap">
      <Button primary disabled={busy} onClick={()=>restoreAssignment(task)}>{tr('Riprendi incarico')}</Button>
      <Button className="plain small" disabled={busy} onClick={clear}>{tr('Scarta bozza')}</Button>
    </div>
  </section>
}
