import type { State } from '../types'

// Keep only the identity of the last service for this project in this
// profile. No draft, endpoint, credential or model data is stored here.
type Link = { id: string; engine: string; managed: boolean; connected: boolean; ticket?: string; model?: string }
const last = new Map<string, Link>()
let profile: string | undefined
const listeners = new Set<() => void>()
const scope = (s: State) => JSON.stringify([s.profile.id, !!s.personalProfile, !!s.restored])

// Called only for a committed snapshot, including transitions outside Chat.
export function observeChatService(s: State) {
  if (scope(s) !== profile) {
    last.clear()
    profile = scope(s)
  }
  const c = s.connection
  const known = last.get(s.project)
  const prior = s.previousManaged
  if (c?.active && !c.pending) {
    const managed = !!c.managed && !c.cloud
    const saved = managed ? prior : undefined
    // A reconnect starts a new decision even if the same connection ID is reused.
    if (!known?.connected || known.id !== c.id || known.engine !== c.engine || known.managed !== managed ||
        known.ticket !== saved?.ticket || known.model !== saved?.model) {
      last.set(s.project, {
        id: c.id, engine: c.engine, managed, connected: true,
        ticket: saved?.ticket, model: saved?.model,
      })
    }
  } else if (prior && !c?.pending) {
    // The native guard survives a release, a profile switch or a restart.
    // Keep the object stable while one and the same approval is pending.
    if (known?.managed && known.ticket === prior.ticket && known.model === prior.model)
      known.connected = false
    else last.set(s.project, {
      id: '', engine: 'Basalt', managed: true, connected: false,
      ticket: prior.ticket, model: prior.model,
    })
  } else if (known?.ticket && !c?.pending) {
    // Only the native store can retire a durable decision.
    last.delete(s.project)
  } else if (known) known.connected = false
  for (const id of last.keys()) {
    if (id !== s.project && !s.projects.some(p => p.id === id)) last.delete(id)
  }
}

export function lastService(s: State) {
  return scope(s) === profile ? last.get(s.project) : undefined
}

export function pendingSwitch(s: State) {
  return !s.connection?.active ? lastService(s) : undefined
}
export type Switch = NonNullable<ReturnType<typeof pendingSwitch>>

// Bind a local submission to both the reviewed engine release and the GGUF.
// An ordinary chat or a network service never needs this field.
export function confirmedFields(choice: Switch | undefined, model: string) {
  return choice?.managed && choice.ticket ? { confirmedManagedTicket: choice.ticket, model } : {}
}

export function onChoice(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

// A failed operation or a late answer from another connection never consumes
// a newer decision. Returning to the page alone does not count as a choice.
export function acceptChoice(s: State, expected: Switch | undefined, model: string) {
  // A native receipt disappears from the next committed snapshot after success.
  if (!expected || expected.ticket || expected !== pendingSwitch(s) || s.settings.model !== model || s.connection?.pending) return
  last.delete(s.project)
  listeners.forEach(fn => fn())
}
