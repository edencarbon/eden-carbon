import type {ReactElement, ReactNode} from 'react'
import {current, telemetry} from '../client'
import {knownIssue} from '../model-library/checks'
import {engineOf, fileIssue, type Inventory} from '../model-library/logic'
import {noGguf} from './engineSwitch'
import {reviewRuntime} from './failure'
import {LaunchSplit} from './LaunchSplit'
import {controls, defaults, type Options, type Status} from './logic'
import {useEngineSwitch} from './useEngineSwitch'
import type {Managed} from './useManaged'
import './picker-launch.css'

type Props = {
  manager: Managed
  status?: Status
  inventory?: Inventory
  close: () => void
  children: (withLaunch: (id: string | undefined, row: ReactElement) => ReactElement) => ReactNode
}

// Share one memory check across the visible choices. Keep the ordinary
// management button even when a file or a running service prevents a start.
export function PickerLaunch({manager, status, inventory, close, children}: Props) {
  const {s, gguf, basalt} = useEngineSwitch(manager)
  if (!status || !manager.scope || manager.status !== status || manager.stale || s.connection ||
      status.ready || status.live || status.attached || reviewRuntime(status, manager.reason)) {
    return children((_id, row) => row)
  }
  const reason = manager.reason ?? status.reason
  const files = new Map(s.transfers.filter(t => engineOf(t) === 'Basalt').map(t => [t.id, t.size]))
  const disabled = gguf.kind !== 'clear' || basalt.kind !== 'clear'
  return children((id, row) => {
    if (!id || fileIssue(inventory, id) ||
        id === status.selected && (reason === 'model' || reason === 'missing')) return row
    const choice = status.choices.find(item => item.id === id)
    if (!choice || choice.bytes !== files.get(id)) return row
    const options = defaults(status, id)
    const access = controls(s, status, options)
    if (!access.idle || !access.valid) return row

    const start = (next: Options) => {
      // Recheck the latest snapshot and reading at click time. A stale
      // picker must not close and start a different choice or session.
      if (disabled || next.id !== id || current() !== s ||
          knownIssue(s, next.id) || !noGguf(telemetry.get().at(-1)) ||
          !controls(s, status, next).start) return
      void manager.run('start', next)
      close()
    }

    return <div key={manager.scope + id} className="picker-launch-row" data-picker-launch={id} role="group" aria-label={choice.name}>
      {row}
      <LaunchSplit status={status} options={options} disabled={disabled || !access.start}
        picker compact onStart={start}/>
    </div>
  })
}
