import type {Job, Message, State} from '../types'

export type Entry = {status:string; at:number; info:string}
export type JobAction = 'start' | 'pause' | 'cancel'
export const groups = ['active', 'queued', 'attention', 'history'] as const
export type Group = typeof groups[number]

export function group(status:string):Group {
  if (['running', 'starting', 'writing', 'streaming', 'checking'].includes(status)) return 'active'
  if (status === 'queued') return 'queued'
  if (['done', 'cancelled', 'removed'].includes(status)) return 'history'
  return 'attention'
}

// Sort a copy of the project's snapshot. Other projects and SQLite's rowid
// tiebreaker are not visible here, so this is not a global queue position.
export function ordered(jobs:Job[]) {
  return [...jobs].sort((a,b) => {
    const left = group(a.status), right = group(b.status)
    if (left !== right) return groups.indexOf(left) - groups.indexOf(right)
    if (left === 'queued') return b.priority - a.priority || a.created - b.created
    return b.modified - a.modified
  })
}

export function matches(query:string, ...values:string[]) {
  const clean = (s:string) => s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  const subject = clean(values.join(' '))
  return clean(query).trim().split(/\s+/).every(word => subject.includes(word))
}

export function move(key:string, index:number, count:number) {
  if (count < 1) return -1
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  if (key === 'ArrowUp') return Math.max(0, index - 1)
  if (key === 'ArrowDown') return Math.min(count - 1, index + 1)
  return -1
}

export function linked(job:Job) {
  return typeof job.spec?.connection === 'string' || job.kind === 'servicebench'
}
// A local GGUF call also consumes a single permission. A persisted job
// cannot resume that permission, even if it never reached the worker.
export function isVoiceTurn(job:Job) {
  return job.spec?.voiceCall === true
}
export function canRepeat(job:Job) {
  return job.kind !== 'routine' && !job.chatDeleted && !linked(job) && !isVoiceTurn(job)
}
export function bench(job:Job) {
  return job.kind === 'benchmark' || job.kind === 'servicebench'
}

// The service checks ownership, live status and attempt count again in job.action.
export function actions(job:Job, stopped:boolean):JobAction[] {
  const out:JobAction[] = []
  if (canRepeat(job)) {
    if (!stopped && job.attempt < 3 && ['draft','paused','interrupted','error'].includes(job.status)) out.push('start')
    if (!stopped && ['running','queued'].includes(job.status)) out.push('pause')
  }
  if (['queued','paused','draft','interrupted','running'].includes(job.status)) out.push('cancel')
  return out
}

export function sameTarget(project:string, selected:Job, activeProject:string, current?:Job) {
  return !!current && project === activeProject && selected.id === current.id &&
    selected.attempt === current.attempt && selected.status === current.status &&
    !!selected.chatDeleted === !!current.chatDeleted
}

export function allowedNow(owner:State, job:Job, state:State|null, action:JobAction) {
  const target = state?.jobs.find(row => row.id === job.id)
  return !!state && state.profile.id === owner.profile.id && !!target &&
    sameTarget(owner.project,job,state.project,target) && actions(target,state.stopped).includes(action)
}

export function timestamp(n:number) {
  return Number.isSafeInteger(n) && n > 0 && n <= 8640000000000000
}

// Multiple consecutive "running" events are benchmark samples, not restarts.
// Interrupted work and an emergency stop can update the row without an event.
// Keep the row authoritative and never fabricate a missing start/end time.
export function phases(entries:Entry[], status:string) {
  const steps:Entry[] = []
  for (const e of entries) if (steps.at(-1)?.status !== e.status) steps.push(e)
  const latest = steps.at(-1)
  const states = steps.map(e => e.status)
  const run = states.lastIndexOf('running')
  const start = steps[run]?.at ?? 0
  const stop = run < 0 ? undefined : steps[run + 1]?.at
  const live = status === 'running' && latest?.status === 'running'
  const started = timestamp(start) && (live || status !== 'running' && stop != null && timestamp(stop) && stop >= start)
  if (latest?.status !== status) states.push(status)
  return {
    states,
    start:started ? start : undefined,
    end:started && !live ? stop : undefined,
  }
}

export function elapsed(start:number, end:number) {
  if (!timestamp(start) || !timestamp(end) || end < start) return '—'
  const seconds = Math.floor((end - start) / 1000)
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(v => String(v).padStart(2,'0')).join(':')
}

// The native marker is emitted *before* each trial, not after it.
export function trial(info:string) {
  const m = /^(.+) · prova (\d+) di (\d+)$/.exec(info)
  if (!m) return undefined
  const index = Number(m[2]), count = Number(m[3])
  if (index < 1 || index > count || !Number.isSafeInteger(count)) return undefined
  return {engine:m[1], index, count}
}

export function excerpt(job:Job, stream:string, messages:Message[]) {
  // Native chunks carry the job id but no attempt number. A pause followed
  // by a restart can leave the preceding attempt in both chunks and result.
  let text = ''
  if (job.status === 'running' && job.attempt === 1 && !bench(job)) text = stream
  if (job.status === 'done' || job.status === 'approval') {
    const saved = job.spec?.message && messages.find(m =>
      m.id === job.spec.message && m.role === 'assistant' && m.status === 'done')
    text = job.result?.text || (saved && saved.text) || ''
  }
  const clipped = text.length > 2000
  let tail = text.slice(-2000)
  if (clipped && /^[\uDC00-\uDFFF]/.test(tail)) tail = tail.slice(1)
  return {tail, clipped}
}
