import processor from './pcm-worklet.js?url&no-inline'
import { VoiceGate, captureLimit, type Meter } from './signal'

type Params = {
  device: string
  autoEnd: boolean
  requireSpeech?: boolean
  authorized: () => boolean
  ready: () => void
  meter: (level: Meter) => void
}
export function describeDeviceError(error: unknown): Error {
  const name = error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return Error('Microfono negato. Verifica la privacy di Windows e i permessi di EDEN.')
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return Error('Microfono non trovato. Scegli un altro dispositivo.')
  if (name === 'NotReadableError' || name === 'AbortError') return Error('Microfono occupato o disconnesso')
  return Error('Acquisizione audio non disponibile su questo PC')
}
export class Capture {
  private stream?: MediaStream
  private context?: AudioContext
  private node?: AudioWorkletNode
  private frames: Int16Array[] = []
  private gate = new VoiceGate()
  private timer = 0
  private closed = false
  private requested = false
  get awaitingPermission() {
    return this.requested && !this.closed && !this.stream
  }
  private requireSpeech = false
  private deliver?: (data: Uint8Array | null) => void
  private reject?: (e: Error) => void
  private stopDevices() {
    if (this.closed) return
    this.closed = true
    clearTimeout(this.timer)
    for (const track of this.stream?.getTracks() || []) {
      track.onended = null
      track.stop()
    }
    this.stream = undefined
    if (this.node) {
      this.node.port.onmessage = null
      this.node.port.close()
      this.node.disconnect()
      this.node = undefined
    }
    void this.context?.close().catch(() => {})
    this.context = undefined
  }
  private clear() {
    this.frames.forEach((f) => f.fill(0))
    this.frames = []
  }
  stop(discard = false) {
    if (this.closed) return
    this.stopDevices()
    if (discard || !this.frames.length) {
      this.clear()
      this.deliver?.(null)
      return
    }
    // A long timeout or a click on "Finish" can occur before any speech.
    // Both dictation paths must discard silence. Calls retain the stricter
    // gate because their next step can send a message automatically.
    if (!this.gate.detected(this.requireSpeech)) {
      this.clear()
      this.reject?.(Error('Non ho rilevato la voce'))
      return
    }
    const samples = new Int16Array(this.gate.samples)
    let cursor = 0
    for (const frame of this.frames) {
      samples.set(frame, cursor)
      cursor += frame.length
    }
    this.clear()
    this.deliver?.(new Uint8Array(samples.buffer))
  }
  private failure(e: unknown) {
    if (this.closed) return
    this.stopDevices()
    this.clear()
    this.reject?.(describeDeviceError(e))
  }
  record(params: Params) {
    return new Promise<Uint8Array | null>((resolve, reject) => {
      this.requireSpeech = !!params.requireSpeech
      this.deliver = resolve
      this.reject = reject
      void this.open(params).catch((err) => this.failure(err))
    })
  }
  private async open({ device, autoEnd, meter, ready, authorized }: Params) {
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) throw Error('unsupported')
    const context = new AudioContext({ sampleRate: 16000 })
    this.context = context
    if (context.sampleRate !== 16000) throw Error('sample-rate')
    await context.audioWorklet.addModule(processor)
    if (this.closed || !authorized()) return this.stop(true)
    this.requested = true
    const stream = await navigator.mediaDevices.getUserMedia({
      video: false,
      audio: {
        ...(device ? { deviceId: { exact: device } } : {}),
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })
    // A system permission prompt may outlive the session. A late stream must
    // be stopped before connecting anything or exposing any samples.
    if (this.closed || !authorized()) {
      for (const track of stream.getTracks()) track.stop()
      return this.stop(true)
    }
    this.stream = stream
    const track = stream.getAudioTracks()[0]
    if (!track || track.readyState !== 'live') throw new DOMException('', 'NotFoundError')
    track.onended = () => this.failure(new DOMException('', 'NotReadableError'))
    const node = new AudioWorkletNode(context, 'eden-voice-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: 'explicit',
    })
    this.node = node
    node.onprocessorerror = () => this.failure(new Error('processor'))
    node.port.onmessage = (event: MessageEvent<Int16Array>) => {
      if (this.closed || !authorized()) {
        if (event.data instanceof Int16Array) event.data.fill(0)
        return this.stop(true)
      }
      if (!(event.data instanceof Int16Array) || event.data.length !== 800) {
        this.failure(new Error('pcm'))
        return
      }
      this.frames.push(event.data)
      const update = this.gate.update(event.data, this.requireSpeech)
      meter(update)
      if (update.full || (autoEnd && update.silence)) this.stop()
    }
    context.createMediaStreamSource(stream).connect(node)
    this.timer = window.setTimeout(() => this.stop(), captureLimit)
    ready()
    await context.resume()
  }
}
