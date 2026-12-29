import { Clock3 } from 'lucide-react'
import { formatBytes } from '../client'
import { tr } from '../i18n'
import { useFreshReading } from '../pressure/fresh'
import type { System } from '../types'
import { elapsedLabel, startupReading } from './startup'
import type { Managed } from './useManaged'

const phases = {
  runtime: 'Verifica del motore',
  model: 'Verifica del file del modello',
  loading: 'Caricamento del modello',
  connecting: 'Attesa della connessione',
}

export function StartupProgress({ sample, owner }: { sample?: System; owner: Managed }) {
  const row = startupReading(sample, owner)
  const fresh = useFreshReading(row ? sample?.at : undefined)
  if (!fresh || !row) return null
  const phase = tr(phases[row.phase])
  const time = elapsedLabel(row.elapsedMs)
  const bytes = row.phase === 'model' && { done: formatBytes(row.done, 2), total: formatBytes(row.total, 2) }
  // Only phase changes are live announcements. A changing clock and byte
  // counters would otherwise interrupt the user at each system reading.
  return <div className="managed-startup" data-managed-startup={row.phase}>
    <span role="status">{phase}</span>
    <span role="timer" aria-label={tr('Tempo trascorso · {time}', { time })}>
      <Clock3 size={14} aria-hidden />{time}
    </span>
    {bytes && <>
      <span className="managed-startup-bytes" aria-hidden>{bytes.done} / {bytes.total}</span>
      <progress value={row.done} max={row.total} aria-label={phase} aria-valuetext={tr('{done} letti su {total}', bytes)} />
    </>}
  </div>
}
