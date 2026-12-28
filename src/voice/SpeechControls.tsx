import { useSyncExternalStore } from 'react'
import { RotateCcw } from 'lucide-react'
import { tr } from '../i18n'
import { Button } from '../ui'
import type { Inventory, Language } from './signal'
import { createSpeechPreferences, defaultSpeech, speechOutput, type SpeechPreferences } from './speechPreferences'
import './speech-controls.css'

const choices = createSpeechPreferences()
type Change = (patch: Partial<SpeechPreferences>) => void

export function useSpeechOutput(profile: string, language: Language, inventory?: Inventory) {
  const preferences = useSyncExternalStore(choices.subscribe, () => choices.get(profile, language))
  const change: Change = patch => {
    if (inventory) choices.update(profile, language, inventory, patch)
  }
  return { ...speechOutput(inventory, language, preferences), change }
}

type Props = { rate: number; volume: number; change: Change; disabled: boolean }

export function SpeechControls({ rate, volume, change, disabled }: Props) {
  const speed = rate === 0 ? tr('Normale') : rate > 0 ? '+' + rate : String(rate)
  const adjusted = rate !== defaultSpeech.rate || volume !== defaultSpeech.volume
  return <details className="cv-speech" data-speech-controls="">
    <summary>{tr('Velocità e volume')}{adjusted && <span>{speed} · {volume}%</span>}</summary>
    <div className="cv-speech-row">
      <label>
        <span>{tr('Velocità di lettura')} · {speed}</span>
        <input type="range" min={-4} max={4} step={1} value={rate} disabled={disabled}
          aria-label={tr('Velocità di lettura')} aria-valuetext={speed}
          onChange={e => change({ rate: e.currentTarget.valueAsNumber })}/>
      </label>
      <Button className="small icon plain" disabled={disabled} label={tr('Ripristina velocità di lettura')}
        onClick={() => change({ rate: defaultSpeech.rate })}><RotateCcw size={15} aria-hidden/></Button>
    </div>
    <div className="cv-speech-row">
      <label>
        <span>{tr('Volume di lettura')} · {volume}%</span>
        <input type="range" min={0} max={100} step={1} value={volume} disabled={disabled}
          aria-label={tr('Volume di lettura')} aria-valuetext={volume + '%'}
          onChange={e => change({ volume: e.currentTarget.valueAsNumber })}/>
      </label>
      <Button className="small icon plain" disabled={disabled} label={tr('Ripristina volume di lettura')}
        onClick={() => change({ volume: defaultSpeech.volume })}><RotateCcw size={15} aria-hidden/></Button>
    </div>
  </details>
}
