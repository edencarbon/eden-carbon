// Capture the editor canvas only. No desktop, microphone or system audio.
export function webmMime() {
  if (!globalThis.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return ''
  return (
    ['video/webm;codecs=vp9', 'video/webm;codecs=vp8'].find((type) => MediaRecorder.isTypeSupported(type)) ??
    ''
  )
}
export async function captureWebm(
  canvas: HTMLCanvasElement,
  draw: (t: number) => void,
  progress: (percent: number) => void,
  signal: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  const mimeType = webmMime()
  if (!mimeType || document.hidden || signal.aborted) throw Error('Registrazione WebM non disponibile')
  const stream = canvas.captureStream(30)
  let recorder: MediaRecorder | undefined
  const chunks: Blob[] = []
  let request = 0
  let timeout = 0
  let stop = () => {}
  try {
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 })
    const rec = recorder
    await new Promise<void>((ok, no) => {
      let started = 0,
        last = -1,
        bytes = 0
      stop = () => {
        if (rec.state !== 'inactive') rec.stop()
        no(Error('Render interrotto'))
      }
      signal.addEventListener('abort', stop, { once: true })
      document.addEventListener('visibilitychange', stop)
      timeout = window.setTimeout(stop, 9500)
      rec.ondataavailable = (event) => {
        if (!event.data.size) return
        bytes += event.data.size
        if (bytes > 32_000_000) {
          stop()
          return
        }
        chunks.push(event.data)
      }
      rec.onerror = stop
      rec.onstop = () => {
        if (!chunks.length || signal.aborted || last < 99) no(Error('Render interrotto'))
        else ok()
      }
      const frame = (now: number) => {
        if (!started) started = now
        const t = Math.min(1, (now - started) / 6000)
        try {
          draw(t)
          if (last !== Math.floor(t * 100)) progress((last = Math.floor(t * 100)))
          if (t < 1) request = requestAnimationFrame(frame)
          else if (rec.state === 'recording') rec.stop()
        } catch {
          stop()
        }
      }
      rec.start(500)
      request = requestAnimationFrame(frame)
    })
    const bytes = new Uint8Array(await new Blob(chunks, { type: mimeType }).arrayBuffer())
    if (bytes.length < 128 || new DataView(bytes.buffer).getUint32(0) !== 0x1a45dfa3)
      throw Error('Render interrotto')
    return bytes
  } finally {
    signal.removeEventListener('abort', stop)
    document.removeEventListener('visibilitychange', stop)
    clearTimeout(timeout)
    cancelAnimationFrame(request)
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    for (const track of stream.getTracks()) track.stop()
  }
}
