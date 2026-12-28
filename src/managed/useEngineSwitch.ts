import { measure, refresh, telemetry } from '../client'
import { useResidents } from '../model-memory'
import { basaltState, ggufState } from './engineSwitch'
import type { Managed } from './useManaged'

export function useEngineSwitch(manager: Managed) {
  const {s, rows, pending} = useResidents(manager)
  const sys = telemetry.use().at(-1)
  const gguf = ggufState(sys, rows, pending)
  const basalt = basaltState(s, manager, rows)

  // A refresh only reads state. None of these operations queues a launch.
  async function review() {
    if (pending || manager.action || manager.reading) return
    if (basalt.kind === 'check') await Promise.all([measure(), refresh(), manager.read()])
    else await measure()
  }
  return {s, sys, gguf, basalt, review}
}
