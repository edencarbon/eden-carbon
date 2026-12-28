import type { State, System } from '../types'
import type { Status } from '../managed/logic'
import { modelNames } from '../model-library/labels.ts'

export type Resident = {
  kind: 'gguf' | 'basalt'
  id: string
  generation: string
  name: string
  backend: string
  autoStart?: boolean
}

export function residents(s: Pick<State, 'models'>, engine: System['engine'] | undefined, managed?: Status) {
  const rows: Resident[] = []
  if (engine && typeof engine.model === 'string' && /^[a-f0-9]{64}$/.test(engine.model) &&
      typeof engine.generation === 'string' && /^[a-f0-9]{32}$/.test(engine.generation) &&
      typeof engine.backend === 'string' && /^(?:CPU|CUDA\d+|Vulkan\d+)$/.test(engine.backend)) {
    rows.push({
      kind: 'gguf', id: engine.model, generation: engine.generation, backend: engine.backend,
      name: modelNames(s.models).get(engine.model) || 'GGUF · #' + engine.model.slice(0, 8),
    })
  }
  if (managed?.live && managed.ready && managed.state === 'ready') {
    const {id, generation} = managed.live
    const name = managed.choices.find(item=>item.id===id)?.name || managed.model || 'Basalt · #' + id.slice(0, 8)
    rows.push({kind: 'basalt', id, generation, name, backend: 'Basalt', autoStart: managed.autoStart})
  }
  return rows
}

export function releaseCall(row: Resident, {project, chat}: Pick<State, 'project' | 'chat'>) {
  const {id, generation} = row
  return row.kind === 'gguf'
    ? {method: 'engine.unload', args: {project, chat, model: id, generation}} as const
    : {method: 'managed.unload', args: {project, chat, id, generation, consent: true}} as const
}

export function isChatModel(s: Pick<State, 'settings' | 'connection'>, status: Status | undefined, row: Resident) {
  const link = s.connection
  return row.kind === 'gguf'
    ? !link?.active && !link?.pending && s.settings.model === row.id
    : !!link?.active && !!link.managed && !link.cloud && !link.pending && !!status?.attached
}
