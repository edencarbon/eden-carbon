import { api } from '../client'
import { Capture } from './capture'
import { readPhrases } from './reading'
import type { CallTarget, Turn } from './call'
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

export type Measurements = Partial<Record<'input' | 'output' | 'firstFrame' | 'text' | 'playback', number>>
type Effects = {
  inScope: () => boolean
  status: (value: Stage) => void
  level: (value: Meter) => void
  caption: (text: string) => void
  timing: (key: keyof Measurements, elapsed: number) => void
}
export type Selection = {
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
  private readonly chat?: string
  private end: number
  private deadline: number
  readonly rights: Rights
  readonly token: string
  private effects: Effects
  private sequence = 0
  private operation = 0
  private closed = false
  private pending = false
  private recording?: Capture
  private inputOpened = false
  private route?: { kind: 'input' | 'output'; id: string }
  private silence?: () => void
  constructor(project: string, grant: Grant, rights: Rights, effects: Effects, requestedAt: number, chat?: string) {
    this.chat = chat
    this.project = project
    this.rights = rights
    this.effects = effects
    this.token = grant.session
    this.end = Date.now() + grant.seconds * 1000
    // Include time spent waiting for the grant. Moving the system clock back
    // must not make a local capture outlive the original consent.
    this.deadline = requestedAt + grant.seconds * 1000
  }
  get remainingMs() {
    return this.closed ? 0 : Math.max(0, Math.min(this.end - Date.now(), this.deadline - performance.now()))
  }
  get valid() {
    return this.remainingMs > 0 && this.effects.inScope()
  }
  get busy() {
    return this.pending
  }
  get device() {
    return this.route
  }
  // Granting microphone access can itself disclose more device names and
  // fire devicechange. Only tolerate this before receiving the first stream.
  get awaitingInitialInput() {
    return !this.inputOpened && this.recording?.awaitingPermission === true
  }
  private identity() {
    return { session: this.token, project: this.project, ...(this.chat && { chat: this.chat }) }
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
        this.route = undefined
        this.pending = false
        this.effects.status('ready')
        this.effects.caption('')
      }
    }
  }
  stop() {
    ++this.operation
    this.pending = false
    this.route = undefined
    this.recording?.stop(true)
    this.recording = undefined
    this.silence?.()
    this.silence = undefined
    this.effects.status('ready')
    this.effects.caption('')
    this.effects.level({ level: 0, ms: 0 })
    // Silence local tracks immediately. A call must wait for the service
    // to retire the previous synthesis before starting its next recording.
    return api('voice.stop', { ...this.identity(), sequence: ++this.sequence }).then(() => true, () => false)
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
  // A turn consumes the last native transcription once. The UI cannot
  // substitute arbitrary text, attachments, commands or a different chat.
  async callTurn(target: CallTarget): Promise<Turn> {
    if (!this.valid || !this.chat || this.pending || !this.rights.input || !this.rights.output)
      throw Error('Autorizza una nuova sessione vocale')
    return api<Turn>('voice.call.send', { ...this.args(), model: target.model, connection: target.connection })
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
  record(options: Selection, autoEnd: boolean, receive: (text: string) => void, requireSpeech = false) {
    if (!this.rights.input || !options.recognizer) return
    return this.run(async (active) => {
      // Set the route before the permission prompt. A blur or a disconnect
      // while permission is pending must invalidate the capture as well.
      this.route = { kind: 'input', id: options.input }
      const started = performance.now()
      let first = true
      this.effects.level({ ms: 0, level: 0 })
      this.effects.status('asking')
      const foreground = () => active() && !document.hidden && document.hasFocus()
      const capture = new Capture()
      this.recording = capture
      let samples
      try {
        samples = await capture.record({
          device: options.input,
          autoEnd,
          requireSpeech,
          authorized: foreground,
          ready: () => {
            this.inputOpened = true
            if (active()) this.effects.status('listening')
          },
          meter: (m) => {
            if (!active()) return
            if (first) {
              first = false
              this.effects.timing('firstFrame', Math.round(performance.now() - started))
            }
            this.effects.level(m)
          },
        })
      } finally {
        // Keep the input route until decoding settles. A blur or device
        // change must still invalidate a pending transcription.
        if (this.recording === capture) this.recording = undefined
      }
      if (!foreground() || !samples) {
        samples?.fill(0)
        return
      }
      if (samples.byteLength < 3200) {
        samples.fill(0)
        throw Error('Non ho rilevato la voce')
      }
      const finished = performance.now()
      this.effects.status('decoding')
      const result = await this.recognize(options, samples)
      if (!foreground()) return
      this.effects.timing('input', result.elapsed)
      this.effects.timing('text', Math.round(performance.now() - finished))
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
  private async play(wav: string, options: Selection, active: () => boolean, started: () => void) {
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
        let settled = false
        const done = (error?: Error) => {
          if (settled) return
          settled = true
          window.clearTimeout(timer)
          if (error) reject(error)
          else resolve()
        }
        const timer = window.setTimeout(() => done(Error('Tempo vocale scaduto')), 100000)
        this.silence = () => {
          audio.pause()
          done()
        }
        audio.onended = () => done()
        audio.onerror = () => done(Error('Uscita audio non disponibile'))
        audio.src = path
        void audio.play().then(
          () => {
            if (!settled && active()) started()
            else audio.pause()
          },
          () => done(Error('Uscita audio non disponibile')),
        )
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
      this.route = { kind: 'output', id: options.output }
      const started = performance.now()
      let first = true
      await readPhrases(speechChunks(text, options.reader), {
        active,
        preparing: () => this.effects.status('preparing'),
        synthesize: (chunk) => this.synthesize(options, chunk),
        play: async (speech, chunk, startedPlaying) => {
          this.effects.timing('output', speech.elapsed)
          await this.play(speech.wav, options, active, () => {
            if (first) {
              first = false
              this.effects.timing('playback', Math.round(performance.now() - started))
            }
            this.effects.status('reading')
            this.effects.caption(chunk)
            startedPlaying()
          })
          if (active()) this.effects.caption('')
        },
        cancelPending: async () => {
          // A playback failure must retire the next worker too. Keep this
          // operation current so run() can still report the device error.
          await api('voice.stop', { ...this.identity(), sequence: ++this.sequence }).catch(() => {})
        },
      })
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
