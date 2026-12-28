import { useSyncExternalStore } from 'react'
import { snapshot } from '../client'
import type { State } from '../types'
import { checkedInventory, currentInventory, fileIssue, type CheckedInventory, type Inventory } from './logic'

// Keep only the findings from an explicit local check in this window. They
// are hints for recovery, never a successful integrity check or permission.
type Scope = Pick<State, 'personalProfile' | 'restored'> & {profile: {id:string}}
const owner = (s: Scope) => JSON.stringify([s.profile.id, !!s.personalProfile, !!s.restored])
export const sameLibrary = (a: Scope, b?: Scope | null) => !!b && owner(a) === owner(b)
type Findings = {owner: string; report: CheckedInventory}
let last: Findings | undefined
let off: (() => void) | undefined
const listeners = new Set<() => void>()
const read = () => last
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
function publish(value?: Findings) {
  last = value
  if (value) off ??= snapshot.subscribe(reconcile)
  else { off?.(); off = undefined }
  listeners.forEach(fn => fn())
}

// Retire changed registrations immediately, even during a visit to another
// page. A file disappearing and returning must not revive its previous status.
function reconcile() {
  const now = snapshot.get()
  if (!last || !now || last.owner !== owner(now)) return publish()
  const previous = last.report
  if (!previous.stamps.size) return
  const next = checkedInventory(now, currentInventory(now, previous))
  if (previous.stamps.size !== next.stamps.size ||
      [...previous.stamps].some(([id, value]) => next.stamps.get(id) !== value))
    publish({owner: last.owner, report: next})
}

export function rememberCheck(s: State, report: CheckedInventory) {
  if (s !== snapshot.get()) return
  publish({owner: owner(s), report: checkedInventory(s, currentInventory(s, report))})
}

// Import or recovery can verify the same bytes under an unchanged receipt.
// Clear just the resolved findings, keeping unrelated missing files visible.
export function resolvedFiles(scope: Scope & Pick<State,'models'|'transfers'>, ids: string[]) {
  const s = snapshot.get()
  if (!last || !s || owner(s) !== last.owner || owner(scope) !== last.owner) return
  const before = currentInventory(s, last.report)
  // A late completion cannot dismiss a finding for a new registration
  // of the same digest created after this action began.
  const start = checkedInventory(scope, before)
  const stamps = last.report.stamps
  const keep = (id: string) => !ids.includes(id) || start.stamps.get(id) !== stamps.get(id)
  const after: Inventory = {
    removedAtCheck: before.removedAtCheck?.filter(keep),
    missing: before.missing.filter(keep), missingSecondary: before.missingSecondary?.filter(keep),
    unchecked: before.unchecked?.filter(keep), recoverable: before.recoverable.filter(r => keep(r.id)),
    restorePackages: before.restorePackages?.filter(r => keep(r.id)),
    restoreVision: before.restoreVision?.filter(r => keep(r.id)),
  }
  publish({owner: last.owner, report: checkedInventory(s, after)})
}

export function knownIssue(s: State, id: string) {
  return last?.owner === owner(s) ? fileIssue(currentInventory(s, last.report), id) : ''
}

export function useInventory(s: State) {
  const seen = useSyncExternalStore(subscribe, read, read)
  return seen?.owner === owner(s) ? currentInventory(s, seen.report) : undefined
}
