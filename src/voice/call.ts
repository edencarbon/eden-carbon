import type { State } from '../types'
import type { Inventory, Language } from './signal'

export type VoiceMode = 'dictate' | 'call'
export type CallTarget = { model: string; connection: string | null; label: string }
export type Turn = { id: string; message: string }
export type CallRequest = { mode: 'dictate' } | { mode: 'call'; target: CallTarget }

// Only an EDEN-managed Basalt binding or this profile's selected GGUF qualifies.
// Native code also checks ownership and the live generation on every turn.
export function callTarget(s: Pick<State, 'connection' | 'settings' | 'models' | 'managedBusy'>): CallTarget | undefined {
  const c = s.connection
  if (c && (c.pending !== false || typeof c.active !== 'boolean')) return
  if (c?.active) {
    if (c.managed !== true || c.cloud !== false || c.engine !== 'Basalt' ||
      !c.id || !c.model || !Number.isInteger(c.port) || c.port < 1 || c.port > 65535) return
    return { model: c.model, connection: c.id, label: 'Basalt · ' + c.model }
  }
  // A managed engine can still own the runtime during startup, shutdown
  // or a session in another project. Never silently fall back to GGUF.
  if (s.managedBusy) return
  const local = s.models.find((m) => m.id && m.id === s.settings.model)
  if (local) return { model: local.id, connection: null, label: local.name }
}

export function sameTarget(expected: CallTarget, actual: CallTarget | undefined) {
  return actual?.model === expected.model && actual.connection === expected.connection
}

export function selectSpeech(inventory: Inventory, language: Language, preferred = '') {
  const matching = inventory.engines.filter((e) => e.id && e.lang === language)
  const readers = matching.filter((e) => e.mode === 'voice')
  const recognizers = matching.filter((e) => e.mode === 'dictation')
  const best = (items: typeof matching) => items.find((e) => e.recommended)?.id
  const reader = best(readers) || readers.find((e) => !e.id.startsWith('kokoro:'))?.id || readers[0]?.id || ''
  const requested = (preferred === 'whisper' && inventory.whisper) ||
    recognizers.some(e => e.id === preferred && e.id !== 'whisper')
  const recognizer = requested ? preferred :
    best(recognizers) || recognizers.find((e) => e.id === 'whisper-turbo:' + language)?.id ||
    (inventory.whisper ? 'whisper' : '') || recognizers[0]?.id || ''
  return { language, reader, recognizer }
}

// Only prompt for missing features of the action the user chose. The German
// output voice is supplied by Windows and cannot be fixed by downloading Kokoro.
export function setupDestination(mode: VoiceMode, inventory: Inventory, language: Language) {
  const { reader, recognizer } = selectSpeech(inventory, language)
  const missingVoice = mode === 'call' && !reader
  if (missingVoice && language === 'de') return 'review'
  if (!recognizer && (!missingVoice || inventory.whisperRepair)) return 'whisper'
  if (missingVoice) return 'voice'
  return undefined
}

// Dictation always appends to the reviewed draft, retaining its exact
// whitespace and references. Protect the native UTF-8 byte limit too.
export function appendDictation(before: string, utterance: string) {
  const spoken = utterance.trim()
  if (!spoken || spoken.includes('\0')) return
  const next = before + (before && !/\s$/.test(before) ? ' ' : '') + spoken
  if (new TextEncoder().encode(next).byteLength <= 256000) return next
}

export function grantFields(request: CallRequest) {
  return request.mode === 'dictate' ? { input: true, output: false, consent: true } :
    { input: true, output: true, consent: true, call: true, autoSend: true,
      model: request.target.model, connection: request.target.connection }
}

export function callReply(s: Pick<State, 'jobs' | 'messages'>, turn: Turn) {
  const job = s.jobs.find((j) => j.id === turn.id)
  if (!job) return { state: 'missing' } as const
  if (job.kind !== 'chat' || job.spec.message !== turn.message) return { state: 'error' } as const
  if (['queued', 'starting', 'running'].includes(job.status)) return { state: 'pending' } as const
  const message = s.messages.find((m) => m.id === turn.message)
  if (job.status !== 'done' || message?.status !== 'done' || message.role !== 'assistant' || !message.text.trim())
    return { state: 'error' } as const
  return { state: 'done', text: message.text } as const
}
