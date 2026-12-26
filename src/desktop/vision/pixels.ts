import { discard, fitted, type ImageFrame } from '../pixels'
import type { Capability } from './logic'

export type Preview = { image: ImageFrame; sha256: string; rgb: Uint8Array }
const invalid = 'Impossibile preparare questa immagine per la visione.'

// Only a detached opaque copy of the already cropped and covered canvas is
// reviewed. Its backing store is released as soon as the review is discarded.
export async function freeze(image: ImageFrame, cap: Capability, signal: AbortSignal): Promise<Preview> {
  signal.throwIfAborted()
  if (!cap.ready || !globalThis.crypto?.subtle) throw Error(invalid)
  const { width, height } = fitted(image.canvas, { ...cap, languages: [] })
  const canvas = document.createElement('canvas')
  const rgb = new Uint8Array(width * height * 3)
  try {
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
    if (!ctx) throw Error(invalid)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image.canvas, 0, 0, width, height)
    for (let y = 0; y < height; y += 96) {
      const strip = ctx.getImageData(0, y, width, Math.min(96, height - y)).data
      for (let p = 0, k = y * width * 3; p < strip.length; p += 4) {
        rgb[k++] = strip[p]
        rgb[k++] = strip[p + 1]
        rgb[k++] = strip[p + 2]
      }
      strip.fill(0)
    }
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', rgb))
    signal.throwIfAborted()
    const sha256 = Array.from(digest, (n) => n.toString(16).padStart(2, '0')).join('')
    return { image: { ...image, canvas }, sha256, rgb }
  } catch {
    rgb.fill(0)
    discard(canvas)
    throw Error(invalid)
  }
}

// Encode only on final confirmation. Chunk sizes are multiples of three to
// avoid embedded base64 padding. The bridge receives no source file metadata.
export function consume(rgb: Uint8Array) {
  const chunks: string[] = []
  try {
    for (let i = 0; i < rgb.length; i += 0x6000)
      chunks.push(btoa(String.fromCharCode(...rgb.subarray(i, i + 0x6000))))
    return chunks.join('')
  } finally {
    rgb.fill(0)
  }
}

export function release(preview?: Preview) {
  if (!preview) return
  preview.rgb.fill(0)
  discard(preview.image.canvas)
}
