// Isolated capture processor. Post 50 ms mono PCM packets and never copy
// microphone input to an output channel. The context is fixed at 16 kHz.
class EdenVoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.frame = new Int16Array(800)
    this.next = 0
  }
  process(inputs) {
    const samples = inputs[0]?.[0]
    if (!samples) return true
    for (const sample of samples) {
      const value = Math.min(1, Math.max(-1, sample))
      this.frame[this.next++] = Math.round(value * (value < 0 ? 32768 : 32767))
      if (this.next === this.frame.length) {
        this.port.postMessage(this.frame, [this.frame.buffer])
        this.frame = new Int16Array(800)
        this.next = 0
      }
    }
    return true
  }
}
registerProcessor('eden-voice-capture', EdenVoiceCapture)
