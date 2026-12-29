import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, basaltChecks, current, fail, measure, refresh, telemetry, useStateData } from '../client'
import { noGguf } from './engineSwitch'
import { engineOf } from '../model-library/logic'
import { controls, statusOf, type Options, type Status } from './logic'
import { operationFailure, operationReason, type Operation, type Reason } from './failure'

type Snapshot = {
  scope: string
  status?: Status
  action?: Operation
  reading?: boolean
  stale?: boolean
  error?: string
  reason?: Reason
}
const unavailable = 'Impossibile verificare lo stato di Basalt. Aggiorna prima di riprovare.'
// The sampler and the managed service are shared by Home and Connections.
// Keep only this timestamp across navigation, never the launch arguments.
let lastManualStart: number | undefined
async function readStatus(project: string, chat: string) {
  const raw = await api<{ installed: boolean }>('managed.status', { project, chat })
  const status = statusOf(raw)
  if (!status && raw?.installed !== false) throw Error(unavailable)
  return status
}

// One controller per visible page. No probe, model load or test prompt is
// triggered by navigation. A later Stop always supersedes a pending start.
export function useManaged(enabled = true) {
  const s = useStateData()
  const checkRevision = basaltChecks.use()
  const { project, chat, profile: { id } } = s
  // An owned process may outlive its on-disk component. Keep the release
  // path available while it runs, without enabling a subsequent launch.
  const scope = enabled && (s.managedInstalled || s.managedBusy) ? JSON.stringify([id, project, chat]) : ''
  // Only a completed Basalt weight can affect the native catalog. Progress,
  // transfers for other tools and hiding download history do not invalidate it.
  const catalog = scope ? s.transfers.filter(t => engineOf(t) === 'Basalt')
    .map(t => [t.id, t.size, t.updated].join(':')).sort().join('|') : ''
  const observed = useRef(catalog)
  const [snapshot, set] = useState<Snapshot>({ scope: '' })
  const active = useRef<Operation | undefined>(undefined)
  const serial = useRef(0)
  const data: Snapshot = scope && snapshot.scope === scope ? snapshot : { scope, reading: !!scope }
  const matches = useCallback(() => {
    const now = current()
    return !!scope && now?.profile.id === id && now.project === project && now.chat === chat &&
      !!(now.managedInstalled || now.managedBusy)
  }, [scope, id, project, chat])

  useLayoutEffect(() => {
    set({ scope, reading: !!scope })
    return () => {
      active.current = undefined
      serial.current++
    }
  }, [scope])

  const read = useCallback(async () => {
    if (!matches() || active.current) return
    const order = ++serial.current
    set((old) => ({ ...old, scope, reading: true }))
    try {
      const status = await readStatus(project, chat)
      if (serial.current !== order || !matches()) return
      const { connection: link, managedBusy } = current()
      // Stop can return while the launch worker is still exiting. The
      // existing status poll may be the only indication that it finished.
      const finished = !status?.ready && (status?.state === 'idle' || status?.state === 'error')
      if (managedBusy && finished || status?.attached === true && !link?.managed ||
          link?.managed && (!status?.ready || status.attached === false))
        await refresh()
      if (serial.current === order && matches()) set({ scope, status })
    } catch {
      if (serial.current === order && matches())
        set((old) => ({ scope, status: old.status, stale: true, error: unavailable }))
    }
  }, [matches, scope, project, chat])

  useEffect(() => {
    if (!scope || active.current) return
    observed.current = catalog
    void read()
  }, [read, scope, catalog, checkRevision, s.stopped, s.paused, s.managedBusy, s.connection?.active, s.connection?.pending, s.connection?.id])
  // A transfer can finish while a start or stop is in flight. Defer this
  // read until the action settles and let the native status decide eligibility.
  useEffect(() => {
    if (!scope || active.current || data.action || observed.current === catalog) return
    observed.current = catalog
    void read()
  }, [read, scope, catalog, data.action])
  useEffect(() => {
    if (!scope || data.action || data.reading || data.stale) return
    if (data.status?.state !== 'starting' && data.status?.state !== 'stopping') return
    const timer = window.setTimeout(() => { void read() }, 2000)
    return () => clearTimeout(timer)
  }, [scope, data, read])

  async function run(op: Operation, options: Options) {
    const status = data.status
    if (!matches() || !status) return
    const now = current()
    const access = controls(now, status, options)
    if (op === 'stop') {
      if (active.current === 'stop' || (!access.stop && !data.stale && active.current !== 'start')) return
    } else {
      if (active.current || data.reading || data.stale) return
      if (op === 'autostart' && (status.state === 'starting' || status.state === 'stopping' ||
          !status.autoStart && (!access.attached || now.paused || now.stopped || now.restored))) return
      if (op === 'start' && !access.start || op === 'attach' && !access.attach) return
      if (op === 'start' && (now.managedBusy || !noGguf(telemetry.get().at(-1)))) {
        void measure().catch(fail)
        return
      }
      if (op === 'detach' && (!access.attached || !now.connection?.id || now.connection.id !== s.connection?.id)) return
    }
    const order = ++serial.current
    const live = () => serial.current === order && matches()
    active.current = op
    if (op === 'start') lastManualStart = Date.now()
    set({ scope, status, action: op })
    const args = { project, chat }
    try {
      let next: Status | undefined
      if (op === 'detach') {
        await api('connection.disable', { ...args, id: now.connection!.id })
      } else {
        const payload = op === 'start' ? {
          ...args, id: options.id, context: options.context, parallel: options.parallel,
          reasoning: options.reasoning, consent: true,
        } : op === 'autostart' ? { ...args, enabled: !status.autoStart, consent: true } :
          op === 'attach' ? { ...args, consent: true } : args
        const result = await api<{ installed: boolean }>('managed.' + op, payload)
        if (!live()) {
          // A user may leave the panel while the native service is starting.
          // Reconcile from the current snapshot, never from this stale result.
          if (matches()) void refresh().catch(() => {})
          return
        }
        next = statusOf(result)
        if (!next && result?.installed !== false) throw Error(unavailable)
      }
      if (!live()) return
      await refresh()
      if (!live()) return
      if (op === 'detach') next = await readStatus(project, chat)
      if (live()) set({ scope, status: next })
    } catch (error) {
      if (!live()) return
      // An IPC error need not mean the process failed to start. Re-read,
      // never retry the command. Keep Stop available if the read also fails.
      try {
        await refresh()
        if (!live()) return
        const next = await readStatus(project, chat)
        if (live()) set({ scope, status: next, error: operationFailure(op, error, next, options.id), reason: operationReason(error) })
      } catch {
        if (live()) set({ scope, status, stale: true, error: unavailable })
      }
    } finally {
      if (serial.current === order) active.current = undefined
    }
  }
  return { ...data, startAfter: lastManualStart, run, read }
}
export type Managed = ReturnType<typeof useManaged>
