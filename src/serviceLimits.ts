import type { ChatReasoning, ServiceConnection, Settings, State } from './types'

type RequestState = Pick<State, 'settings' | 'connection'>
type Scope = RequestState & Pick<State, 'profile' | 'project' | 'chat' | 'restored' | 'personalProfile'>
type Limits = Pick<Settings, 'context' | 'limit'>
export const changedTarget = 'La destinazione è cambiata o è in aggiornamento. Controlla i parametri e riprova.'

// Only EDEN's own active Basalt process advertises per-request reasoning.
// Manual Basalt endpoints and older snapshots don't expose this control.
export function reasoningChoices(link?: ServiceConnection | null): ChatReasoning[] {
  if (!link?.managed || !link.id || link.engine !== 'Basalt' || link.cloud || !link.active || link.pending) return []
  const choices: ChatReasoning[] = link.hybrid ? ['none', 'high', 'max'] : ['none', 'medium', 'high']
  return link.reasoning && choices.includes(link.reasoning) ? choices : []
}

// The signed native context counter is a validation boundary only. It is
// not a claim about a model whose actual window has not been reported.
export const contextCeiling = 0x7fff_ffff
export const contextSteps = [2048,4096,8192,16384,32768,65536,100000,131072,262144,524288,1048576]

export function serviceMaximum(link?: ServiceConnection | null) {
  const size = link?.managed && !link.cloud ? link.residentContext : undefined
  return size != null && Number.isSafeInteger(size) && size >= 512 ? Math.min(size, contextCeiling) : contextCeiling
}

export function responseMaximum(context: number) {
  return Math.max(1, Math.min(16384, context - 128))
}

function bounded(link: ServiceConnection, values: Limits): Limits {
  const context = Math.max(512, Math.min(serviceMaximum(link), values.context))
  const limit = Math.max(1, Math.min(responseMaximum(context), values.limit))
  return { context, limit }
}

// Keep the GGUF configuration intact. A connection has no independent limits
// until its first update, and may have a smaller resident window than the GGUF.
export function chatSettings({settings, connection}: RequestState): Settings {
  if (!connection?.active || connection.pending) return settings
  const limits = connection.requestLimits
  const context = limits && Number.isSafeInteger(limits.context) && limits.context >= 512 ? limits.context : settings.context
  const limit = limits && Number.isSafeInteger(limits.limit) && limits.limit > 0 ? limits.limit : settings.limit
  return { ...settings, ...bounded(connection, {context, limit}) }
}

// Only the fast context menu offers to reduce the response limit. Values
// entered in the dialog or applied from a preset must be accepted as shown.
export function contextChoice(s: RequestState, context: number, local = false): Partial<Limits> {
  const maximum = responseMaximum(context)
  return !local && s.connection?.active && chatSettings(s).limit > maximum ? {context, limit:maximum} : {context}
}

export function serviceLimitError(link: ServiceConnection, value: Limits) {
  if (!Number.isSafeInteger(value.context) || value.context < 512)
    return 'Il contesto deve essere di almeno 512 token.'
  if (value.context > serviceMaximum(link)) return 'Contesto superiore alla finestra del modello collegato.'
  if (!Number.isSafeInteger(value.limit) || value.limit < 1 || value.limit > responseMaximum(value.context))
    return 'La risposta deve lasciare spazio alle istruzioni e al messaggio'
}

// Hold only the identity of the destination while a form is open. Do not
// retain a snapshot containing messages, files or drafts in dialog state.
export function settingsTarget(s: Scope, local = false) {
  const c = s.connection
  const key = JSON.stringify([s.profile.id, !!s.personalProfile, !!s.restored, s.project, s.chat, c?.active && !local ? s.settings.model : null,
    c?.id, c?.engine, c?.model, c?.port, c?.resource, !!c?.managed, !!c?.cloud, !!c?.active, !!c?.pending, c?.residentContext, !!c?.hybrid])
  return {key, local}
}

export type SettingsTarget = ReturnType<typeof settingsTarget>

export function targetReady(s: Scope, target: SettingsTarget) {
  return !s.connection?.pending && (!s.connection?.active || !!s.connection.id) && settingsTarget(s,target.local).key === target.key
}

// A response to an earlier preview may arrive between a snapshot update and
// the React commit that invalidates the displayed confirmation.
export function matchesPreview(before: Scope, now: Scope) {
  if (!before.connection?.active || !targetReady(now, settingsTarget(before))) return false
  const a = chatSettings(before), b = chatSettings(now)
  return a.context === b.context && a.limit === b.limit && a.temperature === b.temperature && a.budget === b.budget &&
    before.connection.reasoning === now.connection?.reasoning
}

export function optionsFor(s: Scope, patch: Partial<Settings>, target = settingsTarget(s), reasoning?: ChatReasoning) {
  if (!targetReady(s, target) || 'reasoning' in patch) throw Error(changedTarget)
  if (reasoning !== undefined && (target.local || !reasoningChoices(s.connection).includes(reasoning))) throw Error(changedTarget)
  if (target.local || !s.connection?.active) return {value: {...s.settings, ...patch}}
  const value = {...chatSettings(s), ...patch, model:s.settings.model}
  if (patch.preset && value.backend !== s.settings.backend) {
    if (s.settings.backend === undefined) delete value.backend
    else value.backend = s.settings.backend
  }
  const error = serviceLimitError(s.connection, value)
  if (error) throw Error(error)
  return {value, connection:s.connection.id, ...(reasoning !== undefined ? {reasoning} : {})}
}

// A service preset carries the request limits, never the ID of an unrelated
// local model. Duplicating an unlinked local preset must preserve its shape.
export function presetData(s: Scope, target: SettingsTarget, values: Partial<Settings>, copy = false) {
  if (!targetReady(s, target)) throw Error(changedTarget)
  const service = !target.local && s.connection?.active
  const data = copy ? {...values} : {...(service ? chatSettings(s) : s.settings), ...values}
  // Model-specific reasoning belongs to a connection, never to a portable preset.
  Reflect.deleteProperty(data, 'reasoning')
  if (service) {
    delete data.model
    delete data.backend
  }
  return data
}
