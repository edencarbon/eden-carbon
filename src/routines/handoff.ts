import {fits} from '../launch/intent.ts'
import {bytes} from './plan.ts'
import {sensitive} from './saved.ts'

export const actionTargets = ['skills','plugins','mcp'] as const
export type ActionTarget = typeof actionTargets[number]
export const isAction = (to:string):to is ActionTarget => actionTargets.some(x=>x===to)
export const destinations = ['chat','image','video','automations','note',...actionTargets] as const
export type Target = typeof destinations[number]
const defaults:readonly Target[] = ['chat','image','video']
export function targets(choices:readonly Target[]=defaults) {
  return [...new Set(choices.filter(x=>destinations.includes(x)))]
}

export function lengthFor(to:Target, text:string) {
  if (isAction(to)) return {count:bytes(text),max:to==='mcp' ? 32_768 : 65_536,unit:'B'}
  if (to==='automations') return {count:bytes(text.trim()),max:8000,unit:'B'}
  if (to==='note') return {count:bytes(text),max:2_000_000,unit:'B'}
  if (to==='chat') return {count:text.length,max:20_000,unit:''}
  // Preserve all source text. Count code points without a large temporary
  // array when a long report is opened for manual editing.
  let count = 0
  for (const _point of text) count++
  return {count,max:700,unit:''}
}

export function draftIssue(to:Target, text:string) {
  if (!text.trim()) return 'Scrivi il testo della bozza.'
  if (sensitive(text)) return 'Rimuovi eventuali credenziali o caratteri di controllo prima di continuare.'
  const {count,max} = lengthFor(to,text)
  if (count > max || !isAction(to) && to!=='note' && !fits(to,text)) return 'Riduci il testo entro il limite. Nessuna parte viene tagliata automaticamente.'
  return ''
}

export function authorized(source:string, current:string|undefined, value:string, to:Target,
  choices:readonly Target[], requiresReview:boolean, checked:boolean) {
  return !!source && current===source && choices.includes(to) &&
    (checked || !requiresReview && !isAction(to)) && !draftIssue(to,value)
}
