import type { State } from '../types'
import { reasonOf, type Reason } from './failure.ts'

export const contexts = [8192, 16384, 32768, 65536, 100000]
export const levels = ['none', 'medium', 'high'] as const
export type Reasoning = (typeof levels)[number]
export type Options = { id: string; context: number; parallel: number; reasoning: Reasoning }
export type Estimate = { requiredMiB?: number; reserveMiB?: number }
type Hybrid = {
  hybrid: true
  spec: 4
  contextLimit: 8192
  parallelLimit: 1
  hostRequiredMiB: number
}
export type Choice = Estimate & { id: string; name: string; bytes: number } & (Hybrid | { hybrid?: false })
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

// Basalt 0.11 has one supported hybrid preset. Never infer it from the
// model name or file size, or silently start an invalid preset as GPU-only.
function candidate(item: Row, id: string): Choice | undefined {
  const name = clean(item.name), bytes = numberIn(item.bytes, 1)
  if (!name || !bytes) return
  const row = { id, name, bytes, ...estimates(item) }
  if (item.hybrid === undefined || item.hybrid === false) return row
  const hostRequiredMiB = numberIn(item.hostRequiredMiB, 1)
  if (item.hybrid !== true || item.spec !== 4 || item.contextLimit !== 8192 || item.parallelLimit !== 1 ||
      !hostRequiredMiB || !row.requiredMiB || row.reserveMiB === undefined) return
  return { ...row, hybrid: true, spec: item.spec, contextLimit: item.contextLimit,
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
  if (choice?.hybrid) return {
    id, context: choice.contextLimit, parallel: choice.parallelLimit,
    reasoning: id === status.selected && status.reasoning === 'none' ? 'none' : 'high',
  }
  if (status.choices.some(item => item.id === status.selected && item.hybrid))
    return { id, context: contexts[0], parallel: 1, reasoning: 'none' }
  return {
    id,
    context: status.context && contexts.includes(status.context) ? status.context : contexts[0],
    parallel: status.parallel ?? 1,
    reasoning: status.reasoning ?? 'none',
  }
}

export function memory(status: Status, options: Options) {
  const choice = status.choices.find((row) => row.id === options.id)
  const selected = choice && (status.selected === choice.id || !status.selected && status.choices.length === 1)
  const estimate = choice?.requiredMiB !== undefined ? choice : selected ? status : undefined
  const { requiredMiB, reserveMiB } = estimate || {}
  // requiredMiB already includes reserveMiB. Never estimate from file size
  // or predict how much memory a change to the launch settings will use.
  // Hybrid estimates belong to the preset on this choice, even when the
  // current status still describes a different model. Both efforts use it.
  const changed = choice?.hybrid
    ? options.context !== choice.contextLimit || options.parallel !== choice.parallelLimit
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
  const valid = !!choice && contexts.includes(options.context) &&
    !!numberIn(options.parallel, 1, 64) && !!level(options.reasoning) &&
    (!choice.hybrid || options.context === choice.contextLimit && options.parallel === choice.parallelLimit &&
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
