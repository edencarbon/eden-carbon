export type Language = 'it' | 'en' | 'es' | 'de' | 'fr'
export type Engine = { id: string; name: string; lang: string; mode: 'voice' | 'dictation' }
export type Inventory = { engines: Engine[]; whisper: boolean }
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
export function speechChunks(body: string) {
  const text = body.replace(/\s+/g, ' ').trim()
  if (!text || text.length > 16000 || text.includes('\0'))
    throw Error('Scegli un testo più breve per la lettura')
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
    if (part) out.push(part)
  }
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
export function pcmFromWave(wav: string) {
  const bytes = binary(wav)
  const fields = new DataView(bytes.buffer)
  if (
    bytes.length < 44 ||
    fields.getUint32(0) !== 0x52494646 ||
    fields.getUint32(8) !== 0x57415645 ||
    fields.getUint32(36) !== 0x64617461 ||
    fields.getUint32(24, true) !== 16000 ||
    fields.getUint16(22, true) !== 1 ||
    fields.getUint16(34, true) !== 16 ||
    fields.getUint32(40, true) !== bytes.length - 44
  )
    throw Error('Audio non valido per la dettatura')
  return bytes.subarray(44)
}
// A brief pause should not end a sentence. Count actual sample duration rather
// than timers so a stalled renderer never produces an inaccurate recording.
export class VoiceGate {
  samples = 0
  private endSpeech = 0
  private voiced = 0
  update(frame: Int16Array) {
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
      silence: this.voiced >= 3200 && this.samples - this.endSpeech >= 20800,
    }
  }
}
