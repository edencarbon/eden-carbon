import { counter, freshFor } from '../pressure/logic.ts'
import type { System } from '../types'
import type { Operation } from './failure'
import type { Status } from './logic'

type Sample = Pick<System, 'at' | 'managedStartup'>
type Launch = { status?: Pick<Status, 'state' | 'ready'>; action?: Operation; stale?: boolean; startAfter?: number }

// While managed.start is pending its controller still has the preceding
// idle/error status. Another page sees the same launch as "starting".
export function startupReading(sample: Sample | undefined, owner: Launch, now = Date.now()) {
  const { action, status, stale, startAfter } = owner
  if (!status || stale || status.ready || status.state === 'stopping' ||
      (action ? action !== 'start' || !startAfter : status.state !== 'starting')) return
  if (!sample?.managedStartup || !freshFor(sample.at, now) || sample.at <= (startAfter ?? 0)) return
  const { phase, elapsedMs, done, total } = sample.managedStartup
  if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0) return
  if (phase === 'runtime' || phase === 'loading' || phase === 'connecting') return { phase, elapsedMs }
  const bytes = phase === 'model' && counter(done, total)
  if (bytes) return { phase: 'model' as const, elapsedMs, done: bytes.available, total: bytes.total }
}

export function elapsedLabel(ms: number) {
  const seconds = Math.floor(ms / 1000)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return (hours ? hours + ':' + pad(minutes) : minutes) + ':' + pad(seconds % 60)
}
