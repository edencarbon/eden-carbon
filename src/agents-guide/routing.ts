import type { State } from '../types'

type Snapshot = Pick<State, 'connection' | 'managedInstalled' | 'models' | 'settings'>
export type AgentEngine = 'gguf' | 'basalt'

// A manual endpoint named "Basalt" is not a managed local session.
export function managedSession(s: Snapshot) {
  const c = s.connection
  return s.managedInstalled && c?.managed && c.active && !c.pending && !c.cloud && c.model ? c : undefined
}

export function localModel(s: Snapshot, pinned = '') {
  return s.models.find(m => m.id === (pinned || s.settings.model))
}

// A downloaded runtime is a setup option, never proof that a model is live.
export function offerBasalt(s: Snapshot, pinned = '', references = 0, sequential = false) {
  return !!s.managedInstalled && !managedSession(s) && !s.models.length &&
    !pinned && !references && !sequential
}

export function initialEngine(s: Snapshot, pinned: string, references: number): AgentEngine {
  // Only ordinary local jobs understand saved model pins and project references.
  return !pinned && !references && managedSession(s) ? 'basalt' : 'gguf'
}

export function parallelDestination(s: Pick<State, 'project'|'chat'>, id: string) {
  return ['parallel', s.project, s.chat, id].join(':')
}

export function resultId(s: Pick<State, 'project'|'chat'>, target?: string) {
  const prefix = parallelDestination(s, '')
  if (!target?.startsWith(prefix)) return
  const id = target.slice(prefix.length)
  return /^[a-f0-9]{32}$/.test(id) ? id : undefined
}

export function agentPage(target?: string, installed?: boolean) {
  if (target === 'live') return 'Live View'
  if (target === 'team') return 'Squadra'
  if (target === 'parallel' || target?.startsWith('parallel:')) return installed ? 'Squadra parallela' : 'Profili'
  return target ? 'Lavori' : 'Profili'
}
