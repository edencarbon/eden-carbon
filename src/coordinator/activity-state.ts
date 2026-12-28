import {parallelDestination, resultId} from '../agents-guide/routing.ts'
import {group} from '../liveview/jobs.ts'
import type {State as Parallel} from '../parallel/model'
import type {Run} from '../routines/plan'
import type {Job, State, View} from '../types'

type Owner = Pick<State,'profile'|'project'|'chat'|'personalProfile'|'restored'>
type Source = Owner & Pick<State,'jobs'|'managedInstalled'>
export type Link = {view:View; target?:string}
export type Item = Pick<Job,'id'|'status'|'title'|'modified'|'kind'|'attempt'|'parent'>
export type Progress = {done:number; total:number; status:string}
export type Team = Progress & {id:string; updated:number}

export function activityScope(s:Owner) {
  return JSON.stringify([s.profile.id,!!s.personalProfile,!!s.restored,s.project,s.chat])
}

function rank(job:Item) {
  const state = group(job.status)
  return state === 'active' ? 0 : state === 'queued' ? 1 : job.status === 'approval' ? 2 : 3
}

// The snapshot is project-scoped and capped. It contains only the routine
// steps already queued, so it cannot establish a total or an overall outcome.
export function recentJobs(jobs:Job[]):Item[] {
  const rows = new Map<string, Job>()
  for (const job of jobs) {
    if (!job.id) continue
    const key = job.kind === 'routine' && job.parent ? 'run:' + job.parent : 'job:' + job.id
    const previous = rows.get(key)
    if (!previous || job.created > previous.created ||
        job.created === previous.created && (rank(job) < rank(previous) ||
        rank(job) === rank(previous) && job.modified > previous.modified)) rows.set(key,job)
  }
  return [...rows.values()]
    .sort((a,b)=>rank(a)-rank(b) || b.modified-a.modified)
    .slice(0,3)
    .map(({id,status,title,modified,kind,attempt,parent})=>({id,status,title,modified,kind,attempt,parent}))
}

export function routineProgress(project:string, items:Item[], runs:Run[]) {
  const progress = new Map<string, Progress>()
  for (const item of items) {
    if (item.kind !== 'routine' || !item.parent) continue
    const run = runs.find(r=>r.project === project && r.id === item.parent)
    if (!run || run.modified !== item.modified || !run.steps.length || run.steps.length > 8) continue
    const last = run.steps.filter(step=>step.job).at(-1)
    if (last?.job !== item.id || last.status !== run.status) continue
    progress.set(item.id,{status:run.status,total:run.steps.length,
      done:run.steps.filter(step=>step.status === 'done').length})
  }
  return progress
}

// Read the head of the project's Basalt history, without requesting outputs.
export function teamSummary(s:Source, data:Pick<Parallel,'active'|'history'>):Team|undefined {
  if (!s.managedInstalled || !s.project || !s.chat) return
  const run = data.active ? data.history.find(row=>row.id === data.active) : data.history[0]
  if (!run || !resultId(s,parallelDestination(s,run.id))) return
  const {id,status,done,count,updated} = run
  if (!Number.isSafeInteger(done) || !Number.isSafeInteger(count) || done < 0 ||
      done > count || count < 1 || count > 64) return
  return {id,status,done,total:count,updated}
}

export function jobLink(s:Source, scope:string, item:Item, from:View):Link|undefined {
  if (activityScope(s) !== scope) return
  const current = s.jobs.find(j=>j.id === item.id)
  if (!current || current.kind !== item.kind || current.parent !== item.parent ||
      current.attempt !== item.attempt || current.status !== item.status) return
  // An already-mounted plan editor reads its history target only on mount.
  if (item.kind === 'routine' && item.parent && from !== 'automations') {
    return {view:'automations',target:'job:' + item.id}
  }
  return {view:'agents',target:item.id}
}

export function teamLink(s:Source, scope:string, team:Team):Link|undefined {
  if (activityScope(s) !== scope || !s.managedInstalled) return
  const target = parallelDestination(s,team.id)
  if (resultId(s,target) === team.id) return {view:'agents',target}
}
