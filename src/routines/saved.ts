import type {ObjectRow, State} from '../types'
import {agents, bytes} from './plan.ts'
import type {Plan, Step} from './plan'

export const kind = 'routineTemplate'
export type Saved = {schema:1; goal:string; steps:Step[]}
export type Stamp = {project:string; id:string; rev:number; name:string}

export function onlyPlan(plan:Pick<Plan,'goal'|'steps'>):Saved {
  return {schema:1,goal:plan.goal.trim(),steps:plan.steps.map(step=>({
    agent:step.agent,task:step.task.trim()
  }))}
}

export const signature = (plan:Pick<Plan,'goal'|'steps'>) => JSON.stringify(onlyPlan(plan))
export const templatesIn = (s:State) => s.objects.filter(o=>o.kind===kind)
export function currentStamp(s:State, stamp:Stamp) {
  return s.project === stamp.project && templatesIn(s).some(row=>row.id===stamp.id && row.rev===stamp.rev)
}

export function titleIssue(name:string) {
  if (!name.trim() || bytes(name.trim()) > 200 || /[\u0000-\u001f\u007f]/.test(name)) {
    return 'Inserisci un titolo su una riga di massimo 200 byte.'
  }
  return sensitive(name) ? 'Rimuovi le credenziali dai testi prima di salvare.' : ''
}

// A conservative check for common credential formats in editable text.
// This is an extra UI precaution, not a way to identify every possible secret.
export function sensitive(text:string):boolean {
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u.test(text)) return true
  if (/-----BEGIN [\w ]*(?:PRIVATE KEY|CREDENTIALS|SECRET KEY BLOCK)-----/i.test(text)) return true
  if (/\b(?:sk-(?:[a-z]+-)?[a-z0-9_-]{18,}|gh[pousr]_[a-z0-9]{20,}|github_pat_[a-z0-9_]{20,}|hf_[a-z0-9]{20,}|AKIA[A-Z0-9]{16}|AIza[\w-]{30,})\b/i.test(text)) return true
  if (/\bbearer\s+[a-z0-9._~+/-]{8,}|\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/i.test(text)) return true
  if (/\b(?:api[_ -]?key|authorization|password|access[_ -]?token|client[_ -]?secret|auth[_ -]?token|refresh[_ -]?token|session[_ -]?id|secret|ticket|token)["']?\s*[:=]\s*["']?\S+/i.test(text)) return true
  return /\b[a-z][a-z0-9+.-]{0,31}:\/\/[^\s/:@]+:[^\s/@]+@/i.test(text)
}

function fields(data:Saved) {
  if (typeof data?.goal !== 'string' || bytes(data.goal.trim()) > 8000 || data.goal.includes('\0')) return false
  if (!Array.isArray(data.steps) || data.steps.length < 1 || data.steps.length > 8) return false
  return data.steps.every(step=>
    typeof step?.agent === 'string' && /^(?:A0[1-6]|[a-f0-9]{32})$/i.test(step.agent) &&
    typeof step.task === 'string' && !!step.task.trim() && !step.task.includes('\0') && bytes(step.task.trim()) <= 4000)
}

export function saveIssue(s:State, plan:Plan) {
  if (plan.project !== s.project) return 'Il progetto è cambiato.'
  if (bytes(plan.goal.trim()) > 8000) return 'L’obiettivo supera 8.000 byte.'
  if (plan.steps.some(step=>bytes(step.task.trim())>4000)) return 'Un compito supera 4.000 byte.'
  if (!fields(onlyPlan(plan))) return 'Completa il compito di ogni passaggio.'
  const profiles = agents(s,k=>k)
  if (plan.steps.some(step=>!profiles.some(a=>a.id===step.agent))) return 'Sostituisci gli agenti non disponibili.'
  if ([plan.goal,...plan.steps.map(step=>step.task)].some(sensitive)) return 'Rimuovi le credenziali dai testi prima di salvare.'
  return ''
}

export function payload(s:State, plan:Plan, name:string, stamp?:Stamp) {
  const block = titleIssue(name) || saveIssue(s,plan)
  if (block) throw Error(block)
  if (stamp && !currentStamp(s,stamp)) throw Error('Il modello è cambiato. Riaprilo o salva una copia.')
  return {project:plan.project,kind,name:name.trim(),data:onlyPlan(plan),
    ...(stamp ? {id:stamp.id,rev:stamp.rev} : {})}
}

const exact = (obj:object,names:string[]) => Object.keys(obj).length === names.length &&
  names.every(key=>Object.hasOwn(obj,key))

// A deleted custom agent is intentionally preserved as an unresolved slot.
// Never substitute a different role, source, permission or output destination.
export function readPlan(s:State, stamp:Stamp, row:ObjectRow & {project?:string}):Plan {
  if (!currentStamp(s,stamp) || !row || row.id !== stamp.id || row.rev !== stamp.rev ||
      row.kind !== kind || row.project !== undefined && row.project !== s.project) {
    throw Error('Il modello è cambiato. Riaprilo o salva una copia.')
  }
  const value = row.data as unknown as Saved
  if (value?.schema !== 1 || !exact(value,['schema','goal','steps']) || !fields(value) ||
      !value.steps.every(step=>exact(step,['agent','task'])) || typeof row.name !== 'string' || titleIssue(row.name) ||
      [value.goal,...value.steps.map(step=>step.task)].some(sensitive)) {
    throw Error('Formato del modello non valido.')
  }
  const data = onlyPlan(value)
  return {project:s.project,goal:data.goal,steps:data.steps,note:null,saveNote:false}
}
