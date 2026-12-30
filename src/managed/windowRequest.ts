import { current, go, route } from '../client'
import type { State } from '../types'
import { contextsFor } from './logic'
import type { BasaltInfo } from '../model-library/ModelFacts'

// A settings link can prefill a launch. It cannot authorize an unload,
// attach or load. Forget it on navigation, project switch or process change.
type Suggestion = { model: string; context: number; scope: string; generation?: string }
const suggestions = new WeakMap<object, Suggestion>()
const identity = (s: State) => JSON.stringify([s.profile.id,s.project,s.chat])

export function prepareWindow(s: State, item: BasaltInfo, context: number) {
  if (!contextsFor(item).includes(context) || !/^[0-9a-f]{64}$/.test(item.id)) return
  const scope = identity(s)
  const same = () => identity(current()) === scope && s.connection?.id === current().connection?.id
  if (same()) go('connections','managed:'+item.id,page => {
    if (same()) suggestions.set(page,{model:item.id,context,scope,generation:item.generation})
  })
}

export function useWindowSuggestion(scope: string, model?: string) {
  const page = route.use()
  const draft = suggestions.get(page)
  return draft && draft.scope === scope && draft.model === model ? draft : undefined
}
