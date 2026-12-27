import { useSyncExternalStore } from 'react'
import { current, go, route, snapshot, stopping } from '../client'
import { continuity } from '../continuity/session'
import type { State } from '../types'

// Only an explicit GGUF setup trip gets a project-only model choice.
// The hub never receives the assignment text, file references or credentials.
type Visit = { scope: string; team: boolean }
const identity = (s: State) => JSON.stringify([s.profile.id,s.project,s.chat])
let visit: Visit | undefined
let unsubscribe: (()=>void) | undefined
let afterChoice: (()=>void) | undefined
const listeners = new Set<()=>void>()
const subscribe = (fn:()=>void) => { listeners.add(fn); return ()=>{listeners.delete(fn)} }
const changed = () => listeners.forEach(fn=>fn())
export const agentVisit = () => visit
export const useAgentVisit = () => useSyncExternalStore(subscribe,agentVisit,()=>undefined)

function clear(){
  unsubscribe?.()
  unsubscribe=undefined
  afterChoice=undefined
  visit=undefined
  changed()
}

export function chooseAgentModel(s: State, team=false, resume?:()=>void){
  const scope=identity(s)
  const valid=()=>!!current() && identity(current())===scope && !current().stopped && !stopping.get()
  if(!valid())return
  const from=route.get()
  go('hub')
  // The command palette can open a task on top of a routine editor.
  // Respect that editor's existing return trip if it parked a plan.
  if(!valid() || route.get()===from || route.get().view!=='hub' || continuity.current())return
  if(visit)clear()
  visit={scope,team}
  afterChoice=resume
  const check=()=>{
    const {view}=route.get()
    if(!valid() || (view!=='hub' && view!=='downloads'))clear()
  }
  const offRoute=route.subscribe(check),offState=snapshot.subscribe(check),offStop=stopping.subscribe(check)
  unsubscribe=()=>{offRoute();offState();offStop()}
  changed()
}

export function returnToAgents(expected: Visit, selected=false){
  if(visit!==expected || !current() || identity(current())!==expected.scope)return
  const resume=selected?afterChoice:undefined
  go('agents',expected.team?'team':undefined)
  if(route.get().view==='agents' && current() && identity(current())===expected.scope)resume?.()
}
