// Pixels are owned by this view. The canvas is opaque. Only a flattened, masked
// grayscale copy can be passed to Windows, never a path, source file, or metadata.
export type Size = { width: number; height: number }
export type Area = Size & { x: number; y: number }
export type Limits = { edge: number; pixels: number; languages: string[] }
export type ImageSource = 'file' | 'window' | 'screen-still'
export type ImageFrame = { source: ImageSource; canvas: HTMLCanvasElement; covers: number }
export const maxBytes = 32 * 1024 * 1024
const invalid = 'Scegli un’immagine PNG, JPEG o WebP valida'
const sizeError = 'Usa un’immagine fino a 32 MB, 24 megapixel e 12.000 pixel per lato'
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, Math.trunc(value)))
export function dimensions(width: number, height: number): Size {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 2 || height < 2)
    throw Error(invalid)
  if (width > 12000 || height > 12000 || width * height > 24_000_000) throw Error(sizeError)
  return { width, height }
}
export function readHeader(buffer: ArrayBuffer, mime: string): Size {
  // Fail closed on SVG, on mislabeled files and on unexpected container sizes.
  const a = new DataView(buffer)
  const at = (p: number, n: number) => String.fromCharCode(...new Uint8Array(buffer, p, n))
  if (buffer.byteLength < 26) throw Error(invalid)
  if (
    (!mime || mime === 'image/png') &&
    a.getUint32(0) === 0x89504e47 &&
    a.getUint32(4) === 0x0d0a1a0a &&
    a.getUint32(8) === 13 &&
    at(12, 4) === 'IHDR'
  )
    return dimensions(a.getUint32(16), a.getUint32(20))
  if (
    (!mime || mime === 'image/webp') &&
    buffer.byteLength >= 30 &&
    at(0, 4) === 'RIFF' &&
    a.getUint32(4, true) === buffer.byteLength - 8 &&
    at(8, 4) === 'WEBP'
  ) {
    const type = at(12, 4)
    if (type === 'VP8X' && !(a.getUint8(20) & 2))
      return dimensions(
        1 + a.getUint16(24, true) + (a.getUint8(26) << 16),
        1 + a.getUint16(27, true) + (a.getUint8(29) << 16),
      )
    if (type === 'VP8 ' && at(23, 3) === '\x9d\x01\x2a')
      return dimensions(a.getUint16(26, true) & 16383, a.getUint16(28, true) & 16383)
    if (type === 'VP8L' && a.getUint8(20) === 0x2f) {
      const n = a.getUint32(21, true)
      return dimensions(1 + (n & 16383), 1 + ((n >>> 14) & 16383))
    }
  }
  if ((!mime || mime === 'image/jpeg') && a.getUint16(0) === 0xffd8) {
    let p = 2
    while (p + 9 < buffer.byteLength && a.getUint8(p++) === 0xff) {
      while (p + 9 < buffer.byteLength && a.getUint8(p) === 0xff) p++
      if (p + 9 >= buffer.byteLength) break
      const marker = a.getUint8(p++),
        len = a.getUint16(p)
      if (len < 2 || p + len > buffer.byteLength) break
      if ([0xc0, 0xc1, 0xc2].includes(marker) && len >= 8)
        return dimensions(a.getUint16(p + 5), a.getUint16(p + 3))
      if (marker === 0xda || marker === 0xd9) break
      p += len
    }
  }
  throw Error(invalid)
}

export function fitted(s: Size, cap: Limits): Size {
  const ratio = Math.min(
    1,
    cap.edge / s.width,
    cap.edge / s.height,
    Math.sqrt(cap.pixels / (s.width * s.height)),
  )
  const width = Math.floor(s.width * ratio),
    height = Math.floor(s.height * ratio)
  if (!Number.isFinite(width + height) || Math.min(width, height) < 2)
    throw Error('Immagine non valida per la lettura')
  return { width, height }
}
export function areaOf(s: Size, x1: number, y1: number, x2: number, y2: number): Area {
  const x = clamp(Math.floor(Math.min(x1, x2)), 0, s.width - 1),
    y = clamp(Math.floor(Math.min(y1, y2)), 0, s.height - 1)
  return {
    x,
    y,
    width: clamp(Math.ceil(Math.max(x1, x2)) - x, 1, s.width - x),
    height: clamp(Math.ceil(Math.max(y1, y2)) - y, 1, s.height - y),
  }
}
export function adjust(s: Size, a: Area, key: keyof Area, n: number): Area {
  if (!Number.isFinite(n)) return a
  const b = { ...a, [key]: n }
  const x = clamp(b.x, 0, s.width - 1),
    y = clamp(b.y, 0, s.height - 1)
  return { x, y, width: clamp(b.width, 1, s.width - x), height: clamp(b.height, 1, s.height - y) }
}
function context(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!ctx) throw Error('Immagine non valida per la lettura')
  return ctx
}
function blank({ width, height }: Size) {
  const out = document.createElement('canvas')
  out.width = width
  out.height = height
  const ctx = context(out)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  return out
}
export function fromPixels(source: CanvasImageSource, width: number, height: number) {
  const result = blank(dimensions(width, height))
  context(result).drawImage(source, 0, 0)
  return result
}
export function discard(canvas: HTMLCanvasElement) {
  // Release the backing store. This is not a secure erase guarantee.
  canvas.width = 0
  canvas.height = 0
  canvas.remove()
}
export async function fileImage(file: File, signal: AbortSignal) {
  if (file.size > maxBytes) throw Error(sizeError)
  if (!/\.(png|jpe?g|webp)$/i.test(file.name)) throw Error(invalid)
  const buffer = await file.arrayBuffer()
  let source: Blob
  try {
    signal.throwIfAborted()
    readHeader(buffer, file.type)
    source = new Blob([buffer], { type: file.type })
  } finally {
    new Uint8Array(buffer).fill(0)
  }
  const bitmap = await createImageBitmap(source).catch(() => {
    throw Error(invalid)
  })
  try {
    signal.throwIfAborted()
    return fromPixels(bitmap, bitmap.width, bitmap.height)
  } finally {
    bitmap.close()
  }
}
export function applyArea(input: ImageFrame, a: Area, operation: 'crop' | 'cover'): ImageFrame {
  const { canvas } = input
  const { x, y, width, height } = a
  if (
    ![x, y, width, height].every(Number.isInteger) ||
    x < 0 ||
    y < 0 ||
    width < 1 ||
    height < 1 ||
    x + width > canvas.width ||
    y + height > canvas.height
  )
    throw Error('Immagine non valida per la lettura')
  if (operation === 'cover') {
    // Replace the source pixels now. There is deliberately no undo buffer.
    const ctx = context(canvas)
    ctx.fillStyle = '#111'
    ctx.fillRect(x, y, width, height)
    return { ...input, covers: input.covers + 1 }
  }
  dimensions(width, height)
  const out = blank(a)
  context(out).drawImage(canvas, x, y, width, height, 0, 0, width, height)
  discard(canvas)
  return { ...input, canvas: out }
}
export async function grayPixels(canvas: HTMLCanvasElement, cap: Limits, signal: AbortSignal) {
  signal.throwIfAborted()
  if (!globalThis.crypto?.subtle) throw Error('Riconoscimento OCR non disponibile')
  const size = fitted(canvas, cap)
  let pixels = canvas
  if (size.width !== canvas.width || size.height !== canvas.height) {
    pixels = blank(size)
    const ctx = context(pixels)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(canvas, 0, 0, size.width, size.height)
  }
  const gray = new Uint8Array(size.width * size.height)
  try {
    const ctx = context(pixels)
    // Work in strips to keep the temporary RGBA allocation bounded.
    for (let y = 0; y < size.height; y += 128) {
      const values = ctx.getImageData(0, y, size.width, Math.min(128, size.height - y)).data
      for (let p = 0, k = y * size.width; p < values.length; p += 4)
        gray[k++] = (77 * values[p] + 150 * values[p + 1] + 29 * values[p + 2] + 128) >> 8
      values.fill(0)
    }
    // Freeze the exact post-crop, post-cover bytes before requesting a ticket.
    // Only the fingerprint and shape go to desktop.begin. The pixels follow once.
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', gray))
    signal.throwIfAborted()
    const sha256 = Array.from(digest, (n) => n.toString(16).padStart(2, '0')).join('')
    const chunks: string[] = []
    for (let i = 0; i < gray.length; i += 0x6000)
      chunks.push(btoa(String.fromCharCode(...gray.subarray(i, i + 0x6000))))
    return { ...size, sha256, gray: chunks.join('') }
  } finally {
    gray.fill(0)
    if (pixels !== canvas) discard(pixels)
  }
}
