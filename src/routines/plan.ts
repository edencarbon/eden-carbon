import type {State} from '../types'

type T = (key:string)=>string
export type Step = {agent:string; task:string}
export type Plan = {project:string; goal:string; note:string|null; steps:Step[]; saveNote:boolean}
export type Source = {id:string; title:string; rev:number}
type Assignment = Step & {name:string; model:string; modelName:string; context:number; limit:number}
export type Preview = {
  ticket:string; digest:string; expiresIn:number; project:string; goal:string
  saveNote:boolean; note:(Source & {text:string})|null; budget:number; priority:number
  steps:(Assignment & {system:string})[]
}
type Status = 'queued'|'running'|'done'|'error'|'cancelled'|'interrupted'
export type Run = {
  id:string; project:string; goal:string; saveNote:boolean; note:Source|null; noteId:string|null
  status:Status; created:number; modified:number; budget:number; used:number; estimated:boolean; error:string
  steps:(Assignment & {status:Status|'waiting'|'skipped'; job:string|null; text:string; error:string; used:number})[]
}
export type Review = {input:Plan; preview:Preview; expires:number; revision:string}

export const roles = [
  ['A01','Coordinatore'], ['A02','Ricerca'], ['A03','Codice'],
  ['A04','Visione'], ['A05','Verifica'], ['A06','Documentazione']
] as const
export const templates = [
  ['Analisi e report', [
    ['A02','Estrai i fatti e le lacune dai dati forniti. Non aggiungere fonti esterne.'],
    ['A05','Controlla la coerenza dell’analisi. Separa i fatti dalle ipotesi e indica cosa resta da verificare.'],
    ['A06','Scrivi un breve report con risultati, limiti e prossime azioni.']
  ]],
  ['Piano operativo', [
    ['A01','Proponi un piano in ordine di priorità. Indica per ogni attività i prerequisiti e il risultato atteso.'],
    ['A05','Individua rischi e dipendenze nel piano. Restituisci una lista di azioni verificabili in ordine di esecuzione.']
  ]],
  ['Revisione del codice', [
    ['A03','Esamina il codice fornito come testo. Descrivi possibili errori, cause e correzioni. Non eseguire il codice.'],
    ['A05','Ordina le criticità per impatto. Suggerisci un test per ciascuna e segnala le ipotesi non verificate.']
  ]],
  ['Da zero', [['A01','']]]
] as const

export function template(index:number, tr:T):Step[] {
  return templates[index][1].map(([agent,task]) => ({agent,task:task ? tr(task) : ''}))
}

export function reuse(run:Run):Plan {
  return {project:run.project,goal:run.goal,note:null,saveNote:false,
    steps:run.steps.map(({agent,task})=>({agent,task}))}
}

export function move(steps:Step[], index:number, to:number) {
  if (index < 0 || index >= steps.length || to < 0 || to >= steps.length || index === to) return steps
  const next = [...steps]
  next.splice(to,0,...next.splice(index,1))
  return next
}

export function clean(plan:Plan):Plan {
  // Always make a new allowlisted payload. Never forward a Run or Preview.
  return {project:plan.project,goal:plan.goal.trim(),saveNote:plan.saveNote,note:plan.note,
    steps:plan.steps.map(({agent,task}) => ({agent,task:task.trim()}))}
}

export const bytes = (text:string) => new TextEncoder().encode(text).length
// Restored and portable libraries may have identical project and chat IDs.
// Changing the model within this editor must keep the same draft.
export const routineOwner = (s:State|null) => s && JSON.stringify([
  s.profile.id, !!s.personalProfile, !!s.portable, !!s.restored, s.project, s.chat
])
export const running = (run:Run) => run.status === 'queued' || run.status === 'running'
export const completed = (run:Run) => run.steps.filter(step=>step.status === 'done').length
export const availableNotes = (s:State) => s.notes.filter(note=>!note.archived && !note.excluded)
// Job IDs are resolved against the current project's snapshot. A deep link
// only selects read-only history. It cannot supply an arbitrary run ID.
export function historyLink(s:State, target?:string) {
  if (!s.project || !target?.startsWith('job:')) return
  const job = s.jobs.find(j=>j.kind==='routine' && !!j.id && target==='job:'+j.id)
  if (job?.parent) return {run:job.parent, job:job.id}
}

export function linkStep(summary:Run, requestedJob?:string) {
  if (!requestedJob) return
  const index = summary.steps.findIndex(step=>step.job === requestedJob)
  return index < 0 ? undefined : index
}

// The default server page contains thirty summaries. A selected older result
// can be accessed by ID, but never put the step bodies in the list cache.
export async function historyPage(project:string, selected:string|undefined, items:Run[],
    fetchById:(id:string)=>Promise<Run[]>) {
  const local = items.filter(row=>row.project===project)
  if (selected && project && !local.some(row=>row.id===selected)) {
    const row = (await fetchById(selected)).find(item=>item.project===project && item.id===selected)
    if (row) local.push({...row,steps:row.steps.map(step=>({...step,text:''}))})
  }
  return local
}

export function initialNote(s:State, target?:string) {
  if (!s.project || !target) return null
  return availableNotes(s).find(note=>!!note.id && Number.isSafeInteger(note.rev) && note.rev>0 &&
    target==='note:'+note.id+':'+note.rev)?.id ?? null
}

export function agents(s:State, tr:T) {
  const local = (id:string) => ({modelId:id,model:s.models.find(m=>m.id===id)?.name})
  const builtin = roles.map(([id,name])=>({id,name:tr(name),...local(s.settings.model)}))
  return [...builtin,...s.objects.filter(o=>o.kind==='agent').map(o=>({
    id:o.id,name:o.name,
    ...local(typeof o.data.model === 'string' && o.data.model || s.settings.model)
  }))]
}

export function issue(s:State, input:Plan) {
  if (s.project !== input.project) return 'Il progetto è cambiato.'
  if (s.stopped) return 'Arresto globale attivo'
  if (s.paused) return 'Coda in pausa. Riattivala prima di avviare una routine.'
  if (!input.goal.trim()) return 'Scrivi un obiettivo per preparare l’anteprima.'
  if (bytes(input.goal.trim()) > 8000) return 'L’obiettivo supera 8.000 byte.'
  if (input.steps.length < 1 || input.steps.length > 8) return 'Scegli da uno a otto passaggi.'
  if (input.note && !availableNotes(s).some(n=>n.id===input.note)) return 'La nota non è più disponibile. Scegline un’altra o rimuovila.'
  const profiles = agents(s,k=>k)
  for (const step of input.steps) {
    if (!step.task.trim()) return 'Completa il compito di ogni passaggio.'
    if (bytes(step.task.trim()) > 4000) return 'Un compito supera 4.000 byte.'
    const profile = profiles.find(a=>a.id===step.agent)
    if (!profile) return 'Sostituisci gli agenti non disponibili.'
    if (!profile.model) return 'Scegli un modello locale installato per ogni agente.'
  }
  return ''
}

// This in-memory binding catches changes visible in the current snapshot.
// The service also validates the one-use ticket, source and configuration.
export function binding(s:State, plan:Plan) {
  const ids = new Set(plan.steps.map(step=>step.agent))
  return JSON.stringify([s.project,s.settings,s.profile.locale,
    availableNotes(s).find(n=>n.id===plan.note)?.rev,
    s.objects.filter(o=>o.kind==='agent' && ids.has(o.id)).map(o=>[o.id,o.rev]).sort(),
    s.models.map(m=>m.id).sort()])
}

export function consistent(input:Plan, preview:Preview, s:State) {
  const profiles = agents(s,k=>k)
  return !!preview?.ticket && !!preview.digest && preview.expiresIn > 0 && preview.expiresIn <= 300 &&
    preview.project === input.project && preview.project === s.project && preview.goal === input.goal &&
    preview.saveNote === input.saveNote && preview.priority === 5 && preview.budget > 0 && preview.budget === s.settings.budget &&
    (input.note === null ? preview.note === null :
      preview.note?.id === input.note && availableNotes(s).some(n=>n.id===input.note && n.rev===preview.note?.rev)) &&
    Array.isArray(preview.steps) && preview.steps.length === input.steps.length && preview.steps.every((step,i)=>
      step.agent === input.steps[i].agent && step.task === input.steps[i].task &&
      profiles.some(a=>a.id===step.agent && !!a.model && a.modelId===step.model) &&
      step.limit > 0 && step.context > 0)
}

export function canStart(review:Review, s:State, now:number) {
  return review.expires > now && !issue(s,review.input) &&
    review.revision === binding(s,review.input) && consistent(review.input,review.preview,s)
}
