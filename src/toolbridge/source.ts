import type { ExtensionRow, ToolResult } from '../extensions/types'
import { plain, type Receipt, type Server } from '../mcp/model.ts'
import { sensitive } from '../routines/saved.ts'
import type { Job, State } from '../types'
import type { Run } from '../routines/plan'
import { isProposalRun } from '../routines/planner/logic.ts'

// Keep source identifiers solely for invalidation. The only value allowed to
// enter a destination is the visible text of one explicitly selected result.
export type Source = Readonly<{
  kind: 'mcp' | 'plugin' | 'flow' | 'agent' | 'step'
  project: string
  id: string
  revision: string | number
  text: string
  team?: string
}>
export type Slice = Readonly<{ start: number; end: number }>
export type Review = { ok: false; issue: 'sensitive' | 'invalid' } | { ok: true; parts: Slice[] }
type Session = Pick<State, 'project' | 'paused' | 'stopped'> & { profile: Pick<State['profile'], 'offline'> }
type Inventory = Pick<Server, 'id' | 'active'> & { tools: Pick<Server['tools'][number], 'name' | 'allowed'>[] }
type Flows = Pick<State, 'project' | 'jobs' | 'chats' | 'notes'>

const limits = { mcp: 131072, plugin: 250000, flow: 2000000, agent: 2000000, step: 2000000 }
const operations = new Set(['statistics', 'deduplicate', 'checklist', 'template'])
const utf8 = new TextEncoder()
const compact = 128 * 1024
const step = compact / 8 // Enough room even if every code unit is escaped as \uXXXX.

// A selected team row can be older than the main job snapshot. The row
// displayed by JobPanel is authoritative, never a streamed fragment or report.
export function agentResult(project:string, job:Job, visible:string):Source|null {
  const text = job.result?.text
  if (!project || job.kind!=='agent' || !job.id || job.status!=='done' ||
      job.spec?.connection || job.result?.error || typeof text!=='string' || text!==visible ||
      !text.trim() || !Number.isSafeInteger(job.modified)) return null
  return {kind:'agent', project, id:job.id, revision:job.modified, text,
    ...(job.parent ? {team:job.parent} : {})}
}

export function stepResult(run:Run, index:number):Source|null {
  const row = run.steps[index]
  if (!run.project || !run.id || !Number.isSafeInteger(index) || !row?.job ||
      row.status!=='done' || row.error || typeof row.text!=='string' || !row.text.trim() ||
      isProposalRun(run)) return null
  return {kind:'step', project:run.project, id:row.job, revision:run.id+'/'+index, text:row.text}
}

export function mcpResult(
  project: string, server: Inventory, receipt: Receipt, blocked: boolean,
): Source | null {
  const { output } = receipt
  if (!output || receipt.server !== server.id) return null
  if (blocked || !project || !server.id || server.active !== true || output.error !== false ||
      typeof output.text !== 'string' || !output.text.trim() || !output.tool ||
      !server.tools.some(item => item.name === output.tool && item.allowed === true)) return null
  return { kind: 'mcp', project, id: server.id, revision: output.tool, text: output.text }
}

export function pluginResult(
  project: string, row: ExtensionRow, result: ToolResult, blocked: boolean,
): Source | null {
  const m = row.manifest
  if (blocked || !project || !row.id || row.enabled !== true || !Number.isSafeInteger(row.rev) ||
      m.kind !== 'plugin' || m.permissions.length !== 1 || m.permissions[0] !== 'text.transform' ||
      !operations.has(m.operation ?? '') || typeof result.text !== 'string' || !result.text.trim()) return null
  return { kind: 'plugin', project, id: row.id, revision: row.rev, text: result.text }
}

// A job preview can already contain text while the user is still considering
// the commit. Require the exact final state written by flows.rs and a current
// destination in this project's snapshot. Never fall back to a prompt, event,
// partial stream, attachment, graph definition or the destination's contents.
function committed(job: Job) {
  const result = job.result
  if (job.kind !== 'flow' || !job.id || job.status !== 'done' || !result || result.error ||
      typeof result.text !== 'string' || !result.text.length || result.text.length > limits.flow) return false
  const target = job.spec?.destination
  if (target === 'Risposta chat') return !!result.chat && result.note === undefined
  return (target === 'Bozza Markdown' || target === 'Report Markdown') && !!result.note && result.chat === undefined
}

function fromJob(project: string, job: Job): Source {
  const revision = [job.modified, job.spec.destination, job.result.note || job.result.chat].join('/')
  return { kind: 'flow', project, id: job.id, revision, text: job.result.text! }
}

export function flowResult(s: Flows, id: string, visible?: string): Source | null {
  const job = s.jobs.find(j => j.id === id)
  if (!s.project || !job || !committed(job) || (visible !== undefined && job.result.text !== visible)) return null
  const { chat, note } = job.result
  const valid = chat ? s.chats.some(c => c.id === chat) :
    s.notes.some(n => n.id === note && n.excluded === 0 && n.archived === 0)
  return valid ? fromJob(s.project, job) : null
}

export function flowOptions(s: Flows) {
  // Only metadata is used to populate the selector. Scan a body after selection.
  const jobs = s.jobs.filter(committed)
  if (!s.project || jobs.length === 0) return []
  const pendingNotes = new Set(jobs.map(j => j.result.note))
  const pendingChats = new Set(jobs.map(j => j.result.chat))
  for (const n of s.notes) if (n.excluded === 0 && n.archived === 0) pendingNotes.delete(n.id)
  for (const c of s.chats) pendingChats.delete(c.id)
  return jobs.filter(j => j.result.chat ? !pendingChats.has(j.result.chat) : !pendingNotes.has(j.result.note))
    .map(j => ({
      id: j.id, modified: j.modified, destination: j.spec.destination!,
      title: j.title && j.title.length <= 120 && !sensitive(j.title) ? plain(j.title) : '',
    }))
}

export function available(s: Session | null, source: Source) {
  return !!s && !!source.project && s.project === source.project && !s.stopped && !s.paused &&
    (source.kind !== 'mcp' || !s.profile.offline)
}

// The existing append-to-current-chat action keeps its previous references.
// Check both the native snapshot and the live UI again after the async read.
export function canAppend(s: (Session & { chat: string }) | null, target: { project: string; chat: string }) {
  return !!s && !!target.project && !!target.chat && s.project === target.project &&
    s.chat === target.chat && !s.paused && !s.stopped && !s.profile.offline
}

export function sameResult(open: Source, live: Source | null) {
  return !!live && open.project === live.project && open.kind === live.kind && open.id === live.id &&
    open.revision === live.revision && open.team === live.team && open.text === live.text
}

// Recheck on the actual click as well as on every render. Old routine and
// team results can come from their own selected history outside s.jobs.
export function currentResult(s:(Session & Flows)|null,source:Source) {
  if (!s || !available(s,source)) return false
  if (source.kind==='flow') return sameResult(source,flowResult(s,source.id))
  if (source.kind!=='agent' && source.kind!=='step') return true
  const job = s.jobs.find(j=>j.id===source.id)
  if (!job) return source.kind==='step' || !!source.team
  if (source.kind==='agent') return sameResult(source,agentResult(s.project,job,source.text))
  return job.kind==='routine' && job.status==='done' && !!job.parent &&
    job.parent===String(source.revision).split('/')[0] && !job.result?.error && job.result?.text===source.text
}

export function shown(source: Source, { start, end }: Slice) {
  const text = source.text.slice(start, end)
  return source.kind === 'mcp' ? plain(text) : text
}

function partition(text: string): Slice[] {
  const parts: Slice[] = []
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + step, text.length)
    if (end < text.length) {
      // Prefer paragraph boundaries near the end. Bound the search per slice
      // even on a single, very long line. Keep CRLF and surrogate pairs intact.
      const last = text.slice(end - step / 4, end).lastIndexOf('\n')
      if (last !== -1) end = end - step / 4 + last + 1
      else if ((text[end - 1] === '\r' && text[end] === '\n') ||
               (text.charCodeAt(end - 1) >= 0xd800 && text.charCodeAt(end - 1) <= 0xdbff)) end--
    }
    parts.push({ start, end })
    start = end
  }
  return parts
}

export function inspect(source: Source): Review {
  const raw = source.text
  if (!source.project || !source.id || raw.length > limits[source.kind] ||
      !raw.trim() || utf8.encode(raw).length > limits[source.kind]) return { ok: false, issue: 'invalid' }
  // Check the whole original before escaping or splitting. A credential could
  // otherwise span two blocks and pass both individual checks.
  if (sensitive(raw) || (source.kind === 'mcp' && sensitive(String(source.revision)))) {
    return { ok: false, issue: 'sensitive' }
  }
  const all = { start: 0, end: raw.length }
  if (raw.length <= compact && utf8.encode(shown(source, all)).length <= compact) {
    return { ok: true, parts: [all] }
  }
  return { ok: true, parts: partition(raw) }
}
