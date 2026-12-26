import { api } from '../client'
import { Capture } from './capture'
import {
  binary,
  demo,
  encode,
  pcmFromWave,
  speechChunks,
  type Grant,
  type Language,
  type Stage,
  type LocalSpeech,
  type Meter,
  type Transcription,
} from './signal'

type Effects = {
  status: (value: Stage) => void
  level: (value: Meter) => void
  caption: (text: string) => void
  timing: (key: 'input' | 'output', elapsed: number) => void
}
type Selection = {
  reader: string
  recognizer: string
  language: Language
  rate: number
  input: string
  output: string
  volume: number
}
type Rights = { input: boolean; output: boolean }
type Player = HTMLAudioElement & { setSinkId?: (value: string) => Promise<void> }

export class Session {
  readonly project: string
  readonly end: number
  readonly rights: Rights
  readonly token: string
  private effects: Effects
  private sequence = 0
  private operation = 0
  private closed = false
  private pending = false
  private recording?: Capture
  private silence?: () => void
  constructor(project: string, grant: Grant, rights: Rights, effects: Effects) {
    this.project = project
    this.rights = rights
    this.effects = effects
    this.token = grant.session
    this.end = Date.now() + grant.seconds * 1000
  }
  get valid() {
    return !this.closed && Date.now() < this.end
  }
  get busy() {
    return this.pending
  }
  get capturing() {
    return this.recording?.capturing === true
  }
  private identity() {
    return { session: this.token, project: this.project }
  }
  private args() {
    return { ...this.identity(), sequence: ++this.sequence, consent: true }
  }
  private async run(task: (current: () => boolean) => Promise<void>) {
    if (this.pending || !this.valid) return
    this.pending = true
    const operation = ++this.operation
    const active = () => operation === this.operation && this.valid
    try {
      await task(active)
    } catch (error) {
      if (active()) throw error
    } finally {
      if (active()) {
        this.pending = false
        this.effects.status('ready')
        this.effects.caption('')
      }
    }
  }
  stop() {
    ++this.operation
    this.pending = false
    this.recording?.stop(true)
    this.recording = undefined
    this.silence?.()
    this.silence = undefined
    this.effects.status('ready')
    this.effects.caption('')
    this.effects.level({ level: 0, ms: 0 })
    void api('voice.stop', { ...this.identity(), sequence: ++this.sequence }).catch(() => {})
  }
  revoke() {
    if (this.closed) return
    this.closed = true
    this.stop()
    void api('voice.revoke', this.identity()).catch(() => {})
  }
  finish() {
    this.recording?.stop()
  }
  private async recognize(options: Selection, samples: Uint8Array) {
    const pcm = encode(samples)
    samples.fill(0)
    const result = await api<Transcription>('voice.recognize', {
      ...this.args(),
      pcm,
      language: options.language,
      engine: options.recognizer,
    })
    return result
  }
  record(options: Selection, autoEnd: boolean, receive: (text: string) => void) {
    if (!this.rights.input || !options.recognizer) return
    return this.run(async (active) => {
      this.effects.level({ ms: 0, level: 0 })
      this.effects.status('asking')
      const capture = new Capture()
      this.recording = capture
      let samples
      try {
        samples = await capture.record({
          device: options.input,
          autoEnd,
          ready: () => {
            if (active()) this.effects.status('listening')
          },
          meter: (m) => {
            if (active()) this.effects.level(m)
          },
        })
      } finally {
        if (this.recording === capture) this.recording = undefined
      }
      if (!active() || !samples) {
        samples?.fill(0)
        return
      }
      if (samples.byteLength < 3200) {
        samples.fill(0)
        throw Error('Non ho rilevato la voce')
      }
      this.effects.status('decoding')
      const result = await this.recognize(options, samples)
      if (!active()) return
      this.effects.timing('input', result.elapsed)
      receive(result.text)
    })
  }
  private synthesize(options: Selection, text: string) {
    return api<LocalSpeech>('voice.synthesize', {
      ...this.args(),
      text,
      rate: options.rate,
      engine: options.reader,
    })
  }
  private async play(wav: string, options: Selection, active: () => boolean) {
    const audio: Player = new Audio()
    if (options.output) {
      if (!audio.setSinkId) throw Error('Scegli l’uscita audio predefinita')
      try {
        await audio.setSinkId(options.output)
      } catch {
        throw Error('Uscita audio non disponibile')
      }
    }
    if (!active()) return
    const path = URL.createObjectURL(new Blob([binary(wav)], { type: 'audio/wav' }))
    try {
      audio.volume = options.volume / 100
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(Error('Tempo vocale scaduto')), 100000)
        const done = (error?: Error) => {
          window.clearTimeout(timer)
          if (error) reject(error)
          else resolve()
        }
        this.silence = () => {
          audio.pause()
          done()
        }
        audio.onended = () => done()
        audio.onerror = () => done(Error('Uscita audio non disponibile'))
        audio.src = path
        void audio.play().catch(() => done(Error('Uscita audio non disponibile')))
      })
    } finally {
      audio.onended = null
      audio.onerror = null
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      URL.revokeObjectURL(path)
      if (active()) this.silence = undefined
    }
  }
  read(options: Selection, text: string) {
    if (!this.rights.output || !options.reader) return
    return this.run(async (active) => {
      for (const chunk of speechChunks(text)) {
        this.effects.status('preparing')
        const speech = await this.synthesize(options, chunk)
        if (!active()) return
        this.effects.timing('output', speech.elapsed)
        this.effects.status('reading')
        this.effects.caption(chunk)
        await this.play(speech.wav, options, active)
        if (!active()) return
      }
    })
  }
  diagnose(options: Selection, receive: (result: { source: string; text: string }) => void) {
    if (!this.rights.input || !this.rights.output || !options.reader || !options.recognizer) return
    return this.run(async (active) => {
      this.effects.status('checking')
      const source = demo[options.language]
      const voice = await this.synthesize(options, source)
      if (!active()) return
      this.effects.timing('output', voice.elapsed)
      const response = await this.recognize(options, pcmFromWave(voice.wav))
      if (!active()) return
      this.effects.timing('input', response.elapsed)
      receive({ source, text: response.text })
    })
  }
}
