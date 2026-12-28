import { useEffect, useRef, useSyncExternalStore } from 'react'
import { needsVoiceCheck, subscribeVoiceCheck } from '../setup/voice-recheck'
import { useSetup } from '../setup/service'
import { voiceAssets, voiceKit } from '../setup/voice-kit'
import type { State } from '../types'

const packages = new Set([...voiceAssets, 'whisper-tiny'])

// Poll no devices. A component receipt or a finished setup in this profile
// can change the choices in a review that the user already has open.
export function useVoiceUpdate(s: State, enabled: boolean, update: () => void) {
  const task = useSetup()
  const relevant = task?.plan.scope.profile === s.profile.id &&
    (task.plan.code === voiceKit || task.plan.code === 'whisper') ? task : undefined
  const receipts = JSON.stringify(s.transfers.filter(t =>
    t.state === 'done' && t.meta?.code && packages.has(t.meta.code)
  ).map(t => [t.id, t.updated]).sort(([a],[b]) => String(a).localeCompare(String(b))))
  const failed = useSyncExternalStore(subscribeVoiceCheck, () => needsVoiceCheck(s.profile.id))
  const prior = useRef({ receipts, failed, task: relevant, pending: false })
  useEffect(() => {
    const previous = prior.current
    if (failed !== previous.failed || receipts !== previous.receipts ||
      (relevant !== previous.task && relevant?.finished === 'success')) previous.pending = true
    previous.receipts = receipts
    previous.failed = failed
    previous.task = relevant
    if (previous.pending && enabled && (!relevant || relevant.finished)) {
      previous.pending = false
      update()
    }
  })
}
