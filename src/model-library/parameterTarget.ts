import { homeStart } from '../managed/engineSwitch'
import { defaults } from '../managed/logic'
import type { Managed } from '../managed/useManaged'
import { settingsTarget } from '../serviceLimits'
import type { State } from '../types'

// Keep display facts separate from the destination. A planned Basalt file
// is neither a live connection nor a replacement for a missing GGUF.
function basaltInfo(s: State, manager?: Managed) {
  const status = manager?.status
  const link = s.connection
  if (!status || manager.stale || manager.action || link?.pending) return
  if (link ? !link.active || !link.managed || link.cloud || link.engine !== 'Basalt' : !!s.settings.model) return
  const id = status.ready && status.state === 'ready' && !!link === !!status.attached
    ? status.live?.id
    : homeStart(s, manager) ? defaults(status).id : undefined
  const item = status.choices.find(row => row.id === id)
  if (!item || (link && item.name !== link.model)) return
  return {
    id:item.id, name: item.name, bytes: item.bytes,
    generation:status.live?.generation,
    modelContext:item.modelContext,
    contextLimit: item.contextLimit,
    residentContext: status.ready ? status.context : undefined,
  }
}

export function parameterTarget(s: State, manager?: Managed, local = false) {
  return { ...settingsTarget(s, local), basalt: local ? undefined : basaltInfo(s, manager) }
}
