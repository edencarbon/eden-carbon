import { current, dismiss, notify, route, snapshot, stopping } from '../client'
import { createHandoff, type Opening } from './intent'
import { managedSession } from '../agents-guide/routing'
import type { State } from '../types'
import type { Step } from '../routines/plan'
import { continuity } from '../continuity/session'
import { canLeaveForCoordination, prepareCoordination, type Request } from './coordination'

const drafts = createHandoff()
export function initialText(page:Parameters<typeof drafts.read>[0], project:string){
  const here=route.get()
  const s=snapshot.get()
  const offered=here===page&&s&&s.project===project?prepared.get(here)?.read(here,s):undefined
  if(offered?.kind==='image'||offered?.kind==='video')return offered.goal
  return drafts.read(page,project)
}
type Prepared = NonNullable<ReturnType<typeof prepareCoordination>>
const prepared = new WeakMap<object, Prepared>()

export function canCoordinate(s: State): boolean {
  const from = route.get()
  // Returning from setup is an existing draft, even if its editor is not
  // mounted. Safe navigation such as Settings is available during a pause.
  return !continuity.current() && !continuity.beforeStudioTab(s.project, from) &&
    canLeaveForCoordination(from, s, snapshot.get())
}

function openCoordinated(s: State, request: Request): boolean {
  const from = route.get()
  if (stopping.get() || !canCoordinate(s)) return false
  const offer = prepareCoordination(from, s, snapshot.get(), request)
  if (!offer) return false
  const {page, accepts} = offer
  dismiss()
  if (route.get() !== from || !accepts(snapshot.get()) || stopping.get()) return false
  prepared.set(page, offer)
  // Retire stale drafts even if the user later reselects an identical scope
  // before a lazy page mounts. The route and recent commands contain no goal.
  function retire() {
    if (route.get() === page && !stopping.get() && accepts(snapshot.get())) return
    prepared.delete(page)
    for (const unsubscribe of subscriptions) unsubscribe()
  }
  const subscriptions = [snapshot.subscribe(retire), route.subscribe(retire), stopping.subscribe(retire)]
  route.set(page)
  if (!prepared.has(page)) return false
  window.scrollTo(0, 0)
  return true
}

export function openPlan(s: State, goal: string, steps: Step[]): boolean {
  return openCoordinated(s, {kind: 'plan', goal, steps})
}
export function openCoordinatedTeam(s: State, goal: string): boolean {
  return openCoordinated(s, {kind: 'team', goal})
}
export function openCoordinatedMedia(s: State, kind:'image'|'video', goal:string): boolean {
  return openCoordinated(s,{kind,goal})
}
export function coordinatedPlan(s: State) {
  const page = route.get()
  const draft = prepared.get(page)?.read(page, s)
  return draft?.kind === 'plan' ? draft.plan : undefined
}

type TeamGoal={project:string;chat:string;connection:string;text:string}
const teams=new WeakMap<object,TeamGoal>()
export function teamGoal(s:State){
  const page=route.get()
  const draft=prepared.get(page)?.read(page,s)
  if(draft?.kind==='team')return draft.goal
  const saved=teams.get(page)
  return saved && saved.project===s.project && saved.chat===s.chat &&
    managedSession(s)?.id===saved.connection ? saved.text : ''
}
export function openTeam(s:State,text:string){
  const active=current()
  const link=managedSession(active)
  if(route.get().view!=='home'||!link||!link.id||link.id!==managedSession(s)?.id||
    active.project!==s.project||active.chat!==s.chat||active.stopped||active.paused||
    new TextEncoder().encode(text).length>4000)return
  const page={view:'agents' as const,target:'parallel'}
  // Keep the reviewed draft out of route strings, IPC and other conversations.
  teams.set(page,{project:s.project,chat:s.chat,connection:link.id,text})
  dismiss()
  route.set(page)
  window.scrollTo(0,0)
}
export function openDraft(destination: Opening, project: string, text = '') {
  if (current().project !== project) return
  const page = destination === 'automations'
    ? { view: 'automations' as const }
    : { view: 'studio' as const, target: 'generate-' + destination }
  if (!drafts.give(page, project, destination, text)) {
    notify(destination === 'automations' ? 'Riduci l’obiettivo a 8.000 byte.' : 'Riduci il prompt a 700 caratteri.', true)
    return
  }
  dismiss()
  route.set(page)
  window.scrollTo(0, 0)
}
