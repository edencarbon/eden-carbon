import { inProgress, stopping } from '../client'
import type { Managed } from '../managed/useManaged'
import type { Status } from '../managed/logic'
import { useSetup } from '../setup/service'
import type { State } from '../types'
import { engineOf } from './logic'

// Use only the current profile's candidates, before any text filter. An
// opaque profile registration tells us nothing about the files it holds.
export function useProfileRoute(s: State, manager: Managed, status: Status | undefined = manager.status) {
  const task = useSetup()
  const halt = stopping.use()
  const count = s.personalCount ?? 0
  if (!Number.isSafeInteger(count) || count < 1 || s.personalProfile || s.restored ||
    s.models.length || status?.choices.length || s.connection?.active || s.connection?.pending ||
    s.managedBusy || manager.action || manager.reading || manager.stale ||
    (s.managedInstalled && !status) || (status && (status.ready || !['idle', 'error'].includes(status.state))) ||
    halt || s.stopped || s.paused || (task && !task.finished && task.plan.scope.profile === s.profile.id) ||
    s.downloads.active.length || s.downloads.waiting.length || s.jobs.some(inProgress) ||
    s.transfers.some(t => !!engineOf(t))) return
  return count === 1 ? 'personal' as const : 'profiles' as const
}
