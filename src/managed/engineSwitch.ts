import type { State, System } from '../types'
import type { Resident } from '../model-memory/logic'
import { freshFor } from '../pressure/logic.ts'
import { controls, defaults, type Status } from './logic.ts'

type Sample = Pick<System, 'at' | 'engine'>
type Monitor = { status?: Status; action?: string; reading?: boolean; stale?: boolean }
type Engine = { kind: 'check' | 'wait' | 'clear' } | { kind: 'release'; model: Resident }

// Keep a single GGUF release button on Home. Move it next to the Start
// action only when the compact card can actually show that action.
export function homeStart(s: Parameters<typeof controls>[0], {status, stale}: Monitor) {
  if (!status || stale || s.connection) return false
  const access = controls(s, status, defaults(status))
  return access.idle && !access.mismatch && access.valid
}

export function noGguf(sample?: Sample, now = Date.now()) {
  return freshFor(sample?.at, now) > 0 && sample?.engine === null
}

// rows contains only verified, non-retired generations. A missing row on
// its own cannot mean "empty" while a process still appears in telemetry.
export function ggufState(sample: Sample | undefined, rows: Resident[], pending: boolean, now = Date.now()): Engine {
  if (pending) return {kind: 'wait'}
  if (noGguf(sample, now)) return {kind: 'clear'}
  if (!sample?.engine || !freshFor(sample.at, now)) return {kind: 'check'}
  const {model, generation} = sample.engine
  const current = rows.find(row => row.kind === 'gguf' && row.id === model && row.generation === generation)
  return current ? {kind: 'release', model: current} : {kind: 'check'}
}

// Disconnecting chat leaves the managed process in memory. An external
// connection named Basalt is never evidence of an EDEN-owned process.
export function basaltState(s: Pick<State, 'managedBusy' | 'connection'>,
  {status, action, reading, stale}: Monitor, rows: Resident[] = []): Engine {
  if (reading || action) return {kind: 'wait'}
  if (stale) return {kind: 'check'}
  if (status?.state === 'starting' || status?.state === 'stopping') return {kind: 'wait'}
  const live = status?.live
  if (live && status?.ready && status.state === 'ready') {
    const current = rows.find(row => row.kind === 'basalt' && row.id === live.id && row.generation === live.generation)
    if (current) return {kind: 'release', model: current}
  }
  if (s.managedBusy || status?.ready || status?.state === 'ready' || status?.attached || live ||
    (s.connection?.managed && !s.connection.cloud)) return {kind: 'check'}
  return {kind: 'clear'}
}
