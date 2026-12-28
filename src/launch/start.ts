import type { State, View } from '../types'

type Startup = Pick<State, 'intro' | 'profile' | 'lightLaunch' | 'update' | 'stopped'>

// A light launch never restores a tool that probes hardware on mount.
// All manual actions and the saved start page remain available.
export function firstScreen(state: Pick<Startup, 'profile' | 'lightLaunch'>): View {
  return state.lightLaunch ? 'home' : state.profile.start || 'home'
}

export function checkUpdatesOnLaunch(state: Startup) {
  return !!(state.intro && state.update.auto && !state.lightLaunch && !state.profile.offline && !state.stopped)
}

// A failed check still records an attempt in the native cache. Re-read the
// local state before showing the error, without retrying the network request.
export async function launchUpdate(state: Startup, check: () => Promise<unknown>, readState: () => Promise<void>) {
  if (!checkUpdatesOnLaunch(state)) return 'skipped'
  try {
    await check()
    return 'complete'
  } catch {
    await readState().catch(() => {})
    return 'failed'
  }
}
