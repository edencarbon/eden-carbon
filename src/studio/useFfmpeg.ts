import { useEffect, useState } from 'react'
import { api, useStateData } from '../client'
import { useSetup } from '../setup/service'

type Package = { code: string; license: string; bytes: number }
type Inventory = { installed: { ffmpeg?: unknown }; items: Package[] }
type Reading = {
  project: string
  profile: string
  attempt: number
  phase: 'ready' | 'missing' | 'unknown'
  info?: Package
}

// Setup can finish after the user has left Components. Refresh just the local
// inventory on either outcome, without restarting an editor or its preview.
export function useFfmpeg(project: string) {
  const profile = useStateData().profile.id
  const task = useSetup()
  const installing = task?.plan.code === 'ffmpeg' && task.plan.scope.profile === profile && !task.finished
  const [attempt, retry] = useState(0)
  const [reading, publish] = useState<Reading>()
  useEffect(() => {
    if (installing) { publish(undefined); return }
    let active = true
    const scope = { project, profile, attempt }
    const unavailable = () => { if (active) publish({ ...scope, phase: 'unknown' }) }
    void api<Inventory>('component.status', { project }).then(data => {
      if (!active) return
      if (!data?.installed || typeof data.installed !== 'object' || Array.isArray(data.installed) ||
          !Array.isArray(data.items)) return unavailable()
      const info = data.items.find(item => item.code === 'ffmpeg')
      if (data.installed.ffmpeg) publish({ ...scope, phase: 'ready' })
      else if (info) publish({ ...scope, phase: 'missing', info })
      else unavailable()
    }).catch(unavailable)
    return () => { active = false }
  }, [project, profile, attempt, installing])
  const current = !installing && reading?.project === project && reading.profile === profile &&
    reading.attempt === attempt ? reading : undefined
  return {
    phase: installing ? 'installing' : current?.phase ?? 'checking',
    info: current?.info,
    recheck: () => retry(value => value + 1),
  } as const
}
