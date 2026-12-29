import { Check, MemoryStick } from 'lucide-react'
import type { Status } from '../managed/logic'
import { isChatModel, type Resident } from '../model-memory/logic'
import type { State } from '../types'

const badges = {
  live: {label: 'In uso', icon: Check, tone: 'live'},
  memory: {label: 'In memoria', icon: MemoryStick, tone: 'memory'},
  selected: {label: 'Selezionato', icon: Check, tone: 'selected'},
} as const

// Each caller checks its file first. The model still occupying memory may
// differ from the next chat selection, especially after switching services.
export function usageBadge(
  s: Pick<State, 'settings' | 'connection'>,
  selected: boolean,
  resident: Resident | undefined,
  status?: Status,
  preparing = false,
) {
  if (resident) return selected && !preparing && isChatModel(s, status, resident)
    ? badges.live : badges.memory
  if (selected && !s.connection?.pending && !(preparing && s.connection?.active)) return badges.selected
}
