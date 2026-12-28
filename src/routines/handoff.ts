import {fits} from '../launch/intent.ts'
import {draftIssue as goalIssue, scopeKey} from '../coordinator/state.ts'
import type {State} from '../types'
import {bytes} from './plan.ts'
import {sensitive} from './saved.ts'

export const actionTargets = ['skills','plugins','mcp'] as const
export type ActionTarget = typeof actionTargets[number]
export const isAction = (to:string):to is ActionTarget => actionTargets.some(x=>x===to)
export const destinations = ['chat','image','video','automations','note','coordinator',...actionTargets] as const
export type Target = typeof destinations[number]
const defaults:readonly Target[] = ['chat','image','video']
export function targets(choices:readonly Target[]=defaults) {
  return [...new Set(choices.filter(x=>destinations.includes(x)))]
}

export function lengthFor(to:Target, text:string) {
  if (isAction(to)) return {count:bytes(text),max:to==='mcp' ? 32_768 : 65_536,unit:'B'}
  if (to==='automations') return {count:bytes(text.trim()),max:8000,unit:'B'}
  if (to==='note') return {count:bytes(text),max:2_000_000,unit:'B'}
  if (to==='chat' || to==='coordinator') return {count:text.length,max:20_000,unit:''}
  // Preserve all source text. Count code points without a large temporary
  // array when a long report is opened for manual editing.
  let count = 0
  for (const _point of text) count++
  return {count,max:700,unit:''}
}

export function draftIssue(to:Target, text:string) {
  if (!text.trim()) return 'Scrivi il testo della bozza.'
  // The receiving editor validates a plain goal first. Its chosen route
  // (team, plan, media...) has its own limits and a separate review.
  if (to==='coordinator') return goalIssue('chat',text,false)
  if (sensitive(text)) return 'Rimuovi eventuali credenziali o caratteri di controllo prima di continuare.'
  const {count,max} = lengthFor(to,text)
  if (count > max || !isAction(to) && to!=='note' && !fits(to,text)) return 'Riduci il testo entro il limite. Nessuna parte viene tagliata automaticamente.'
  return ''
}

export function authorized(source:string, current:string|undefined, value:string, to:Target,
  choices:readonly Target[], requiresReview:boolean, checked:boolean) {
  return !!source && current===source && choices.includes(to) &&
    (checked || !requiresReview && !isAction(to) && to!=='coordinator') && !draftIssue(to,value)
}

export function coordinatorOwner(s:State|null) {
  if (!s?.profile.id || !s.project || !s.chat ||
      !s.projects.some(p=>p.id===s.project && !p.archived) || !s.chats.some(c=>c.id===s.chat)) return
  return scopeKey(s)
}

// The chat menu offers only the user's ordinary draft. Inspect compatibility
// characters without rewriting the text or carrying any chat references.
export function chatDraftGoal(owner:string|undefined, s:State|null, value:string) {
  if (!owner || coordinatorOwner(s)!==owner || draftIssue('coordinator',value)) return
  const normalized = value.normalize('NFKC')
  if (normalized.trimStart().startsWith('/') || /\s\/\S|@provider(?![\p{L}\p{N}_])/iu.test(normalized)) return
  return value
}
