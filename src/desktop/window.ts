import { fromPixels } from './pixels.ts'

const denied = 'Nessuna finestra acquisita. Riprova o apri un’immagine.'
const unsupported = 'Il selettore di finestre non è disponibile. Apri un’immagine.'
const wrong = 'Seleziona una sola finestra. Schermi interi e schede vengono esclusi.'
export const canCapture = () => typeof navigator.mediaDevices?.getDisplayMedia === 'function'

export function windowTrack(stream: MediaStream) {
  const track = stream.getVideoTracks()[0]
  if (!track || stream.getTracks().length !== 1 || track.getSettings().displaySurface !== 'window')
    throw Error(wrong)
  if (track.readyState !== 'live') throw Error(denied)
  return track
}

// Invoke directly from a trusted button click. Picker preferences are only hints.
// No frame reaches the canvas unless the actual track reports a single window.
export async function windowImage(signal: AbortSignal) {
  signal.throwIfAborted()
  if (!canCapture()) throw Error(unsupported)
  const hints = {
    video: { displaySurface: 'window' },
    audio: false,
    systemAudio: 'exclude',
    windowAudio: 'exclude',
    monitorTypeSurfaces: 'exclude',
    selfBrowserSurface: 'exclude',
    surfaceSwitching: 'exclude',
  }
  const stream = await navigator.mediaDevices.getDisplayMedia(hints).catch(() => {
    throw Error(denied)
  })
  const stop = () => stream.getTracks().forEach((t) => t.stop())
  let video: HTMLVideoElement | undefined
  try {
    // getDisplayMedia has no standard API to dismiss a pending OS picker. A
    // cancelled picker result is stopped as soon as the promise resolves.
    signal.throwIfAborted()
    const track = windowTrack(stream)
    signal.addEventListener('abort', stop, { once: true })
    const player = document.createElement('video')
    video = player
    player.muted = true
    player.playsInline = true
    await new Promise<void>((resolve, reject) => {
      const fail = () => finish(true)
      const finish = (failed: boolean) => {
        clearTimeout(timer)
        signal.removeEventListener('abort', fail)
        track.removeEventListener('ended', fail)
        player.onloadeddata = null
        player.onerror = null
        if (failed) reject(Error(denied))
        else resolve()
      }
      const timer = window.setTimeout(fail, 6000)
      signal.addEventListener('abort', fail, { once: true })
      track.addEventListener('ended', fail, { once: true })
      player.onerror = fail
      player.onloadeddata = () => finish(false)
      player.srcObject = stream
      void player.play().catch(fail)
    })
    signal.throwIfAborted()
    if (windowTrack(stream) !== track || track.muted) throw Error(denied)
    return fromPixels(player, player.videoWidth, player.videoHeight)
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
    if (video) {
      video.pause()
      video.srcObject = null
    }
  }
}
