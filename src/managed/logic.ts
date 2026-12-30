import type { State } from '../types'
import { reasonOf, type Reason } from './failure.ts'

export const contexts = [8192, 16384, 32768, 65536, 100000, 131072, 262144, 524288, 1048576]
export function contextsFor(model?: { modelContext?: number; contextLimit?: number }) {
  const maximum = model?.modelContext ?? model?.contextLimit
  return maximum === undefined ? contexts : contexts.filter(value => value <= maximum)
}
export const levels = ['none', 'medium', 'high'] as const
export type Reasoning = (typeof levels)[number]
export type Options = { id: string; context: number; parallel: number; reasoning: Reasoning }
export type Estimate = { requiredMiB?: number; reserveMiB?: number }
type Hybrid = {
  hybrid: true
  spec: 4
  contextLimit: 1048576
  modelContext: 1048576
  contextMiB: number[]
  parallelLimit: 1
  hostRequiredMiB: number
}
export type Choice = Estimate & { id: string; name: string; bytes: number; last?: Options } &
  (Hybrid | { hybrid?: false; modelContext?: number; contextLimit?: number })
export type Status = Estimate & {
  installed: boolean
  autoStart?: boolean
  autoStartDifferent?: boolean
  live?: { id: string; generation: string }
  ready: boolean
  state: 'absent' | 'idle' | 'starting' | 'ready' | 'stopping' | 'error'
  name?: string
  model?: string
  port?: number
  context?: number
  parallel?: number
  kv?: string
  spec?: number
  freeMiB?: number
  hostFreeMiB?: number
  reason?: Reason
  attached?: boolean
  reasoning?: Reasoning
  selected?: string
  choices: Choice[]
}
type Row = Record<string, unknown>
const object = (x: unknown): x is Row => typeof x === 'object' && x !== null && !Array.isArray(x)
const numberIn = (n: unknown, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max ? n : undefined
const clean = (s: unknown) =>
  typeof s === 'string' && s.trim() && !/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(s) ? s : undefined
const level = (s: unknown) => levels.find((item) => item === s)
const estimates = (raw: Row): Estimate => {
  const requiredMiB = numberIn(raw.requiredMiB, 1)
  return requiredMiB === undefined ? {} : { requiredMiB, reserveMiB: numberIn(raw.reserveMiB, 0, requiredMiB) }
}

// A saved launch belongs to exactly one verified entry. An invalid hint
// never changes the live status, the model identity or its eligibility.
function previous(raw: unknown, id: string, hybrid: boolean, maximum?: number): Options | undefined {
  if (!object(raw) || raw.id !== id) return
  const context = numberIn(raw.context, 1, maximum)
  const parallel = numberIn(raw.parallel, 1, hybrid ? 1 : 64)
  const reasoning = level(raw.reasoning)
  if (context && contexts.includes(context) && parallel && reasoning && !(hybrid && reasoning === 'medium'))
    return { id, context, parallel, reasoning }
}

// Treat the architecture and the native memory estimates as a single
// validated contract. Never infer them from the name or file size.
function candidate(item: Row, id: string): Choice | undefined {
  const name = clean(item.name), bytes = numberIn(item.bytes, 1)
  if (!name || !bytes) return
  const modelContext = numberIn(item.modelContext, 1) ?? numberIn(item.contextLimit, 1)
  const last = previous(item.last, id, item.hybrid === true, modelContext)
  const row = { id, name, bytes, ...estimates(item), ...(last && {last}) }
  if (item.hybrid === undefined || item.hybrid === false)
    return modelContext ? { ...row, modelContext, contextLimit: modelContext } : row
  const hostRequiredMiB = numberIn(item.hostRequiredMiB, 1)
  if (item.hybrid !== true || item.spec !== 4 || item.contextLimit !== 1048576 || item.parallelLimit !== 1 ||
      item.modelContext !== 1048576 || !hostRequiredMiB || !row.requiredMiB || row.reserveMiB === undefined) return
  const reserve = row.reserveMiB
  const costs = item.contextMiB
  if (!Array.isArray(costs) || costs.length !== contexts.length ||
      !contexts.every((_,i) => numberIn(costs[i], reserve + 1) && (!i || costs[i] >= costs[i-1]))) return
  return { ...row, hybrid: true, spec: item.spec, contextLimit: item.contextLimit,
    modelContext: item.modelContext, contextMiB: [...costs],
    parallelLimit: item.parallelLimit, hostRequiredMiB }
}

// Never turn a display label, active connection or detected GPU into a
// model identifier. A start can only use an unambiguous entry from status.
export function statusOf(raw: unknown): Status | undefined {
  if (!object(raw) || raw.installed !== true || raw.state === 'absent') return
  const states = ['idle', 'starting', 'ready', 'stopping', 'error'] as const
  const state = states.find((value) => value === raw.state)
  if (!state || typeof raw.ready !== 'boolean') return
  const choices = new Map<string, Choice | undefined>()
  if (Array.isArray(raw.choices)) {
    for (const item of raw.choices) {
      if (!object(item)) continue
      const id = clean(item.id)
      if (id) choices.set(id, choices.has(id) ? undefined : candidate(item, id))
    }
  }
  // Only a live, owned process has an identity for a voluntary release.
  // A selected file, connection label or server address is never sufficient.
  const live = state === 'ready' && raw.ready && object(raw.live) &&
    typeof raw.live.id === 'string' && /^[a-f0-9]{64}$/.test(raw.live.id) &&
    typeof raw.live.generation === 'string' && /^[a-f0-9]{32}$/.test(raw.live.generation)
    ? { id: raw.live.id, generation: raw.live.generation } : undefined
  return {
    live,
    installed: true, ready: raw.ready, state, autoStart: raw.autoStart === true, ...estimates(raw),
    autoStartDifferent: raw.autoStart === true && raw.autoStartDifferent === true,
    choices: [...choices.values()].filter((item): item is Choice => !!item),
    selected: clean(raw.selected), name: clean(raw.name), model: clean(raw.model),
    port: numberIn(raw.port, 1, 65535), context: numberIn(raw.context, 1),
    parallel: numberIn(raw.parallel, 1, 64), reasoning: level(raw.reasoning),
    freeMiB: numberIn(raw.freeMiB), hostFreeMiB: numberIn(raw.hostFreeMiB), kv: clean(raw.kv), spec: numberIn(raw.spec),
    attached: typeof raw.attached === 'boolean' ? raw.attached : undefined,
    reason: state === 'error' && !raw.ready ? reasonOf(raw.reason) : undefined,
  }
}

export function defaults(status: Status, requested?: string): Options {
  const target = requested ?? status.selected ?? (status.choices.length === 1 ? status.choices[0].id : '')
  const choice = status.choices.find((item) => item.id === target)
  const id = choice?.id ?? ''
  // A running process is authoritative. Once idle, switching back to a
  // model recalls that file’s last successful load, never another model’s.
  if (choice?.last && (status.state === 'idle' || status.state === 'error' && !!requested || id !== status.selected)) return { ...choice.last }
  if (choice?.hybrid) return {
    id, context: id === status.selected && status.context && contexts.includes(status.context)
      ? status.context : 100000, parallel: choice.parallelLimit,
    reasoning: id === status.selected && status.reasoning === 'none' ? 'none' : 'high',
  }
  if (id && id !== status.selected && status.selected || status.choices.some(item => item.id === status.selected && item.hybrid))
    return { id, context: contexts[0], parallel: 1, reasoning: 'none' }
  return {
    id,
    context: status.context && contextsFor(choice).includes(status.context) ? status.context : contexts[0],
    parallel: status.parallel ?? 1,
    reasoning: status.reasoning ?? 'none',
  }
}

export function memory(status: Status, options: Options) {
  const choice = status.choices.find((row) => row.id === options.id)
  const selected = choice && (status.selected === choice.id || !status.selected && status.choices.length === 1)
  const estimate = choice?.requiredMiB !== undefined ? choice : selected ? status : undefined
  const reserveMiB = estimate?.reserveMiB
  const requiredMiB = choice?.hybrid ? choice.contextMiB[contexts.indexOf(options.context)] : estimate?.requiredMiB
  // requiredMiB already includes reserveMiB. Never estimate from file size
  // or predict how much memory a change to the launch settings will use.
  // Each hybrid choice has a native floor for every supported window.
  const changed = choice?.hybrid
    ? requiredMiB === undefined || options.parallel !== choice.parallelLimit
    : status.context !== options.context || status.parallel !== options.parallel || status.reasoning !== options.reasoning
  const low = !changed && (status.state === 'idle' || status.state === 'error') &&
    status.freeMiB !== undefined && requiredMiB !== undefined && requiredMiB > status.freeMiB
  const hostLow = !!choice?.hybrid && !changed && (status.state === 'idle' || status.state === 'error') &&
    status.hostFreeMiB !== undefined && choice.hostRequiredMiB > status.hostFreeMiB
  return { requiredMiB, reserveMiB, changed, low, hostLow }
}

export function controls(s: Pick<State, 'managedInstalled' | 'managedBusy' | 'connection' | 'paused' | 'stopped'>,
  status: Status, options: Options) {
  const link = s.connection
  const own = !!link?.managed && !link.cloud
  const other = !!link && !own
  const ready = status.state === 'ready' && status.ready
  const attached = ready && own && !!link?.active && !link.pending && status.attached !== false
  const mismatch = (own || status.attached === true) && !attached
  const canUse = s.managedInstalled === true && status.installed && !s.stopped && !s.paused && !link && !mismatch
  const choice = status.choices.find((item) => item.id === options.id)
  const valid = !!choice && contextsFor(choice).includes(options.context) &&
    !!numberIn(options.parallel, 1, 64) && !!level(options.reasoning) &&
    (!choice.hybrid || options.context <= choice.contextLimit && options.parallel === choice.parallelLimit &&
      options.reasoning !== 'medium')
  const idle = (status.state === 'idle' || status.state === 'error') && !status.ready
  return { ready, attached, other, mismatch, valid, idle,
    start: idle && !s.managedBusy && canUse && valid,
    attach: ready && canUse,
    // A verified error is recorded after the child has gone. Preserve the
    // escape hatch whenever the snapshot still points to a running service.
    stop: status.state !== 'stopping' && (!idle || own || !!status.attached || !!s.managedBusy),
  }
}
