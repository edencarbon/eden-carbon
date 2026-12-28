import { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { tr } from '../i18n'
import { Button, Select } from '../ui'
import type { Measurements, Session } from './session'

type Option = [string, string]
type Inventory = { input: Option[]; output: Option[]; failed: boolean; pending: boolean }
const empty: Inventory = { input: [], output: [], failed: false, pending: false }

function options(devices: MediaDeviceInfo[], kind: 'audioinput' | 'audiooutput', name: string) {
  const values = new Map<string, string>()
  for (const { kind: type, deviceId: id, label } of devices) {
    if (type !== kind || !id || id === 'default' || values.has(id)) continue
    values.set(id, label.trim() || name + ' ' + (values.size + 1))
  }
  return Array.from(values.entries())
}

function available(items: Option[], id: string) {
  return !id || items.some(([key]) => key === id)
}

function choices(items: Option[], id: string): Option[] {
  const result: Option[] = [['', tr('Predefinito di Windows')], ...items]
  // Keep the controlled value represented when a USB/Bluetooth device goes
  // away. The HTML select would otherwise display the default by accident.
  if (!available(items, id)) result.push([id, tr('Dispositivo non disponibile')])
  return result
}

export function useVoiceDevices(room: Session | undefined, warn: (message: string) => void) {
  const [inventory, update] = useState(empty)
  const [input, setInput] = useState('')
  const [output, setOutput] = useState('')
  const serial = useRef(0)
  const canList = !!navigator.mediaDevices?.enumerateDevices
  const canRoute = typeof HTMLMediaElement !== 'undefined' &&
    typeof (HTMLMediaElement.prototype as HTMLMediaElement & { setSinkId?: unknown }).setSinkId === 'function'

  const refresh = useCallback(async () => {
    if (!room?.valid || !canList || document.hidden) return
    const request = ++serial.current
    update((prior) => ({ ...prior, pending: true }))
    let next: Inventory
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      // Keep only granted audio endpoints in memory, never camera names or group identifiers.
      next = {
        ...empty,
        input: room.rights.input ? options(devices, 'audioinput', tr('Microfono')) : [],
        output: room.rights.output && canRoute ? options(devices, 'audiooutput', tr('Uscita audio')) : [],
      }
    } catch {
      next = { ...empty, failed: true }
    }
    if (!room.valid || request !== serial.current || document.hidden) return
    const route = room.device
    if (route && !room.awaitingInitialInput && !available(next[route.kind], route.id)) room.stop()
    update(next)
  }, [room, canList, canRoute])

  useEffect(() => {
    if (!room) return
    const changed = () => {
      if (!room.valid) return
      // The Windows default can switch endpoints without changing its ID.
      // Discard input or silence output before a slow device list arrives.
      const route = room.device
      if (route && !room.awaitingInitialInput) {
        room.stop()
        warn(tr(route.kind === 'input'
          ? 'Dispositivi cambiati. Controlla il microfono prima di dettare di nuovo.'
          : 'Dispositivi cambiati. Controlla l’uscita prima di rileggere il testo.'))
      }
      void refresh()
    }
    void refresh()
    navigator.mediaDevices?.addEventListener('devicechange', changed)
    return () => {
      ++serial.current
      navigator.mediaDevices?.removeEventListener('devicechange', changed)
    }
  }, [room, refresh, warn])

  function clear() {
    ++serial.current
    update(empty)
    setInput('')
    setOutput('')
  }

  const missingInput = !available(inventory.input, input)
  const missingOutput = !available(inventory.output, output)
  return {
    input, output, setInput, setOutput, refresh, clear, inventory, canList, canRoute,
    missingInput, missingOutput,
    inputReady: !missingInput && !(input && inventory.pending),
    outputReady: !missingOutput && !(output && inventory.pending),
  }
}

export function DeviceControls({ devices, listen, read, busy }: {
  devices: ReturnType<typeof useVoiceDevices>
  listen: boolean
  read: boolean
  busy: boolean
}) {
  const { inventory, input, output, missingInput, missingOutput } = devices
  const disabled = busy || inventory.pending
  return (
    <section className="voice-block voice-devices" aria-label={tr('Dispositivi audio')}>
      <div className="voice-portbar">
        <div className="voice-ports">
          {listen && <label>
            {tr('Microfono')}
            <Select label={tr('Microfono')} value={input} onChange={devices.setInput}
              disabled={disabled || (!input && !inventory.input.length)}
              items={choices(inventory.input, input)} />
          </label>}
          {read && <label>
            {tr('Uscita audio')}
            <Select label={tr('Uscita audio')} value={output} onChange={devices.setOutput}
              disabled={disabled || (!output && !inventory.output.length)}
              items={choices(inventory.output, output)} />
          </label>}
        </div>
        {devices.canList && <Button className="icon" label={tr('Aggiorna dispositivi')}
          disabled={disabled} onClick={devices.refresh}>
          <RefreshCw size={17} aria-hidden="true" />
        </Button>}
      </div>
      {(missingInput || missingOutput) && (
        <small role="alert">{tr('Ricollega il dispositivo o scegline un altro per continuare.')}</small>
      )}
      {inventory.failed || !devices.canList
        ? <small role="status">{tr('Elenco audio non disponibile. Puoi scegliere il predefinito di Windows.')}</small>
        : read && !devices.canRoute
          ? <small>{tr('Su questo PC l’uscita si sceglie in Windows.')}</small>
          : !inventory.pending && ((listen && !inventory.input.length) || (read && !inventory.output.length))
            ? <small>{tr('I nomi dei dispositivi possono comparire dopo il consenso di Windows.')}</small>
            : null}
    </section>
  )
}

export function ResponseTime({ timing }: { timing: Measurements }) {
  if (timing.firstFrame == null && timing.text == null && timing.playback == null) return null
  return (
    <dl className="voice-latency">
      {timing.firstFrame != null &&
        <div><dt>{tr('Avvio del microfono')}</dt><dd>{timing.firstFrame} ms</dd></div>}
      {timing.text != null &&
        <div><dt>{tr('Dalla fine della dettatura al testo')}</dt><dd>{timing.text} ms</dd></div>}
      {timing.playback != null &&
        <div><dt>{tr('Avvio della lettura')}</dt><dd>{timing.playback} ms</dd></div>}
    </dl>
  )
}
