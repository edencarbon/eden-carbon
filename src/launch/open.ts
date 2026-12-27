import { current, dismiss, notify, route } from '../client'
import { createHandoff, type Opening } from './intent'
import { managedSession } from '../agents-guide/routing'
import type { State } from '../types'

const drafts = createHandoff()
export const initialText = drafts.read
type TeamGoal={project:string;chat:string;connection:string;text:string}
const teams=new WeakMap<object,TeamGoal>()
export function teamGoal(s:State){
  const saved=teams.get(route.get())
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
