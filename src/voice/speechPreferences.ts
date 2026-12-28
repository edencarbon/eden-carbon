import { selectSpeech } from './call.ts'
import type { Inventory, Language } from './signal'

export type SpeechPreferences = Readonly<{ reader: string; rate: number; volume: number }>
export const defaultSpeech: SpeechPreferences = Object.freeze({ reader: '', rate: 0, volume: 85 })
const readersFor = (inventory: Inventory | undefined, language: Language) =>
  inventory?.engines.filter(e => e.id && e.mode === 'voice' && e.lang === language) ?? []

// Missing voices fall back for this inventory only. Adjusting the volume
// while a voice is absent must not replace the user's explicit choice.
export function speechOutput(inventory: Inventory | undefined, language: Language, prefs: SpeechPreferences) {
  const readers = readersFor(inventory, language)
  const reader = readers.find(e => e.id === prefs.reader)?.id ||
    (inventory ? selectSpeech(inventory, language).reader : '')
  return { readers, reader, rate: prefs.rate, volume: prefs.volume }
}

// Owned by one window for its lifetime. Only explicit changes are retained.
export function createSpeechPreferences() {
  const choices = new Map<string, SpeechPreferences>()
  const listeners = new Set<() => void>()
  const get = (profile: string, language: Language) => choices.get(language + ':' + profile) ?? defaultSpeech
  function subscribe(notify: () => void) {
    listeners.add(notify)
    return () => { listeners.delete(notify) }
  }
  function update(profile: string, language: Language, inventory: Inventory, patch: Partial<SpeechPreferences>) {
    const readers = readersFor(inventory, language)
    if (!profile || !readers.length) return
    const prior = get(profile, language)
    const reader = readers.find(e => e.id === patch.reader)?.id || prior.reader
    const rate = valid(patch.rate, -4, 4) ? patch.rate : prior.rate
    const volume = valid(patch.volume, 0, 100) ? patch.volume : prior.volume
    if (reader === prior.reader && rate === prior.rate && volume === prior.volume) return
    // Whitelist these three primitives. No devices, grants, or inventory objects.
    choices.set(language + ':' + profile, Object.freeze({ reader, rate, volume }))
    listeners.forEach(notify => notify())
  }
  return { get, update, subscribe }
}

function valid(value: number | undefined, min: number, max: number): value is number {
  return value !== undefined && Number.isInteger(value) && value >= min && value <= max
}
