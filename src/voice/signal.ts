export type Language = 'it' | 'en' | 'es' | 'de' | 'fr'
export type Engine = { id: string; name: string; lang: string; mode: 'voice' | 'dictation'; recommended?: boolean }
export type Inventory = { engines: Engine[]; whisper: boolean; whisperRepair?: 'missing' | 'blocked' }
export type LocalSpeech = { wav: string; duration: number; elapsed: number }
export type Transcription = { text: string; duration: number; elapsed: number }
export type Grant = { session: string; seconds: number }
export type Stage = 'ready' | 'asking' | 'listening' | 'decoding' | 'preparing' | 'reading' | 'checking'
export type Meter = { ms: number; level: number }
export const demo: Record<Language, string> = {
  it: 'Questa è una prova. Il cielo è azzurro e il sole splende.',
  en: 'This is a simple test. The sun is shining and the sky is blue.',
  es: 'Esta es una prueba. El cielo es azul y brilla el sol.',
  de: 'Dies ist ein Test. Der Himmel ist blau und die Sonne scheint.',
  fr: 'Ceci est un test. Le ciel est bleu et le soleil brille.',
}
export const captureLimit = 30000
// Match the Unicode letter or number required by Kokoro's normal_text.
// Test the whole phrase, never strip punctuation from words or identifiers.
export function hasSpeechText(text: string) {
  return /[\p{L}\p{N}]/u.test(text)
}
export function speechChunks(body: string, reader = '') {
  const text = body.replace(/\s+/g, ' ').trim()
  if (!text || text.length > 16000 || text.includes('\0'))
    throw Error('Scegli un testo più breve per la lettura')
  const kokoro = reader.startsWith('kokoro:')
  const points = Array.from(text),
    out: string[] = []
  while (points.length) {
    let end = Math.min(220, points.length)
    if (end < points.length) {
      let split = 0
      for (let i = end - 1; i >= 70; i--) {
        if (!/\s/.test(points[i])) continue
        if (!split) split = i
        if (/[.?!…。]/u.test(points[i - 1])) {
          split = i
          break
        }
      }
      end = split || end
    }
    const part = points.splice(0, end).join('').trim()
    if (part && (!kokoro || hasSpeechText(part))) out.push(part)
  }
  // An editable draft has no generated fallback. Do not start a worker
  // or report a completed reading when it contains only symbols.
  if (!out.length) throw Error('Questa risposta non contiene testo da leggere.')
  return out
}
export function binary(value: string) {
  const raw = atob(value),
    bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}
export function encode(bytes: Uint8Array) {
  let data = ''
  for (let i = 0; i < bytes.length; i += 16384) data += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return btoa(data)
}
// The synthetic round trip feeds Whisper 16 kHz input. Normal playback keeps
// the original 24 kHz voice. Only accept the two exact layouts EDEN emits.
export function pcmFromWave(wav: string) {
  const invalid = 'Audio non valido per la dettatura'
  if (wav.length > (44 + 30 * 48000) * 4 / 3 + 4) throw Error(invalid)
  const bytes = binary(wav)
  if (bytes.length <= 44 || bytes.byteLength % 2 !== 0) throw Error(invalid)
  const fields = new DataView(bytes.buffer)
  const hz = fields.getUint32(24, true)
  if (
    fields.getUint32(0) !== 0x52494646 ||
    fields.getUint32(4, true) !== bytes.length - 8 ||
    fields.getUint32(8) !== 0x57415645 ||
    fields.getUint32(12) !== 0x666d7420 ||
    fields.getUint32(16, true) !== 16 ||
    fields.getUint16(20, true) !== 1 ||
    fields.getUint16(22, true) !== 1 ||
    (hz !== 16000 && hz !== 24000) ||
    fields.getUint32(28, true) !== hz * 2 ||
    fields.getUint16(32, true) !== 2 ||
    fields.getUint16(34, true) !== 16 ||
    fields.getUint32(36) !== 0x64617461 ||
    fields.getUint32(40, true) !== bytes.length - 44 ||
    bytes.length - 44 > hz * 2 * 30
  ) throw Error(invalid)
  if (hz === 16000) return bytes.subarray(44)
  const count = (bytes.length - 44) / 2
  if (count < 3) throw Error(invalid)
  const sample = (i: number) => fields.getInt16(44 + 2 * Math.max(0, Math.min(i, count - 1)), true)
  const output = new Int16Array(Math.floor(count * 2 / 3))
  // At a 3:2 ratio only two phases are needed. Average adjacent samples
  // before decimating so high frequency noise is less likely to alias.
  for (let n = 0; n < output.length; n++) {
    const i = Math.floor(n * 1.5)
    output[n] = Math.round(n % 2
      ? (sample(i) + sample(i + 1)) / 2
      : (sample(i - 1) + 2 * sample(i) + sample(i + 1)) / 4)
  }
  return new Uint8Array(output.buffer)
}
// A brief pause should not end a sentence. Count actual sample duration rather
// than timers so a stalled renderer never produces an inaccurate recording.
export class VoiceGate {
  samples = 0
  private endSpeech = 0
  private voiced = 0
  // An explicit dictation can be a single short word. Require 100 ms of
  // actual signal even when the user ends a long silent recording by hand.
  get hasDictation() {
    return this.voiced >= 1600
  }
  get hasSpeech() {
    return this.voiced >= 3200
  }
  // Automatic pause and manual finish must agree on what counts as a word.
  // Calls send without a draft review, so keep the stricter default.
  detected(requireSpeech: boolean) {
    return requireSpeech ? this.hasSpeech : this.hasDictation
  }
  update(frame: Int16Array, requireSpeech = true) {
    let power = 0
    for (const v of frame) power += (v / 32768) ** 2
    const rms = Math.sqrt(power / Math.max(1, frame.length))
    this.samples += frame.length
    if (rms > 0.012) {
      this.endSpeech = this.samples
      this.voiced += frame.length
    }
    const ms = this.samples / 16
    return {
      ms,
      level: Math.min(1, rms * 8),
      full: ms >= captureLimit,
      silence: this.detected(requireSpeech) && this.samples - this.endSpeech >= 20800,
    }
  }
}
