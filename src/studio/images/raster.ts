import {
  dimension,
  IMAGE_LIMIT,
  INVALID_RASTER,
  MAX_ALL,
  MAX_SOURCE,
  type ImageFormat,
  type Sheet,
} from './model.ts'

export type Stock = Map<string, HTMLImageElement>
interface Source {
  image: HTMLImageElement
  url: string
}
const byURL = async (url: string) => {
  const image = new Image()
  image.src = url
  try {
    await image.decode()
  } catch {
    throw Error(INVALID_RASTER)
  }
  dimension(image.naturalWidth, image.naturalHeight)
  return image
}

function four(b: Uint8Array, i: number) {
  return String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3])
}
function reject(): never {
  throw Error(INVALID_RASTER)
}

// Check dimensions before handing input to an image decoder. The browser then
// parses and validates the whole still image and accounts for EXIF orientation.
export function inspectRaster(bytes: Uint8Array) {
  if (bytes.length > MAX_SOURCE) throw Error(IMAGE_LIMIT)
  if (bytes.length < 24) reject()
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const read = (n: number) => view.getUint16(n)
  const u24 = (p: number) => bytes[p] + bytes[p + 1] * 256 + bytes[p + 2] * 65536
  if (view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a && four(bytes, 12) === 'IHDR') {
    const size = dimension(view.getUint32(16), view.getUint32(20))
    for (let at = 8; at + 12 <= bytes.length;) {
      const kind = four(bytes, at + 4)
      if (kind === 'acTL') reject()
      const end = at + 12 + view.getUint32(at)
      if (end > bytes.length) reject()
      if (kind === 'IDAT') return { mime: 'image/png', ...size }
      at = end
    }
    reject()
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    for (let at = 2; at + 8 <= bytes.length;) {
      if (bytes[at++] !== 0xff) reject()
      while (bytes[at] === 0xff) at++
      const marker = bytes[at++]
      if (at + 2 > bytes.length || marker === 0xda || marker === 0xd9) reject()
      const length = read(at)
      if (length < 2 || at + length > bytes.length) reject()
      if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8)
        return { mime: 'image/jpeg', ...dimension(read(at + 5), read(at + 3)) }
      at += length
    }
    reject()
  }
  if (four(bytes, 0) === 'RIFF' && four(bytes, 8) === 'WEBP') {
    let outer
    for (let at = 12; at + 8 <= bytes.length;) {
      const kind = four(bytes, at)
      const size = view.getUint32(at + 4, true)
      const i = at + 8
      if (size > bytes.length - i || kind === 'ANIM' || kind === 'ANMF') reject()
      if (kind === 'VP8X' && size >= 10) {
        if (bytes[i] & 2) reject()
        outer = dimension(u24(i + 4) + 1, u24(i + 7) + 1)
      }
      if ((kind === 'VP8 ' && size >= 10) || (kind === 'VP8L' && size >= 5)) {
        const packed = view.getUint32(i + 1, true)
        const actual =
          kind === 'VP8 '
            ? dimension(view.getUint16(i + 6, true) & 0x3fff, view.getUint16(i + 8, true) & 0x3fff)
            : dimension((packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1)
        if (outer && (outer.width !== actual.width || outer.height !== actual.height)) reject()
        return { mime: 'image/webp', ...actual }
      }
      at = i + size + (size & 1)
    }
  }
  return reject()
}
function dataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(Error(INVALID_RASTER))
    r.readAsDataURL(blob)
  })
}
function unbase(url: string) {
  const src = atob(url.slice(url.indexOf(',') + 1))
  const bytes = new Uint8Array(src.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = src.charCodeAt(i)
  return bytes
}
export function htmlCanvas(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { alpha: true, colorSpace: 'srgb' })
  if (!ctx) throw Error('Anteprima non disponibile. Riduci la risoluzione.')
  return { canvas, ctx }
}
export async function encode(canvas: HTMLCanvasElement, format: ImageFormat, quality: number) {
  const mime = 'image/' + (format === 'jpg' ? 'jpeg' : format)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality / 100))
  if (!blob || blob.type !== mime || !blob.size || blob.size > 64 * 1024 * 1024)
    throw Error('Impossibile esportare. Riduci le dimensioni o cambia formato.')
  return dataURL(blob)
}
export async function importRaster(file: File, used = 0): Promise<Source> {
  if (file.size > MAX_SOURCE) throw Error(IMAGE_LIMIT)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const { mime, width, height } = inspectRaster(bytes)
  if (used + width * height > MAX_ALL) throw Error(IMAGE_LIMIT)
  const ref = URL.createObjectURL(new Blob([bytes], { type: mime }))
  try {
    const origin = await byURL(ref)
    const { canvas, ctx } = htmlCanvas(origin.naturalWidth, origin.naturalHeight)
    try {
      ctx.drawImage(origin, 0, 0)
      // Embed a metadata-free raster in the project. Exports never contain the
      // source file itself, its filename, geolocation, or the user's local path.
      const url = await encode(canvas, 'png', 100)
      return { image: origin, url }
    } finally {
      canvas.width = canvas.height = 1
    }
  } finally {
    URL.revokeObjectURL(ref)
  }
}
export async function openStock(sheet: Sheet): Promise<Stock> {
  const images: Stock = new Map()
  let seen = 0
  for (const [id, url] of Object.entries(sheet.sources)) {
    const { mime, width, height } = inspectRaster(unbase(url))
    seen += width * height
    if (!url.startsWith('data:' + mime + ';base64,') || seen > MAX_ALL) throw Error(INVALID_RASTER)
    const image = await byURL(url)
    if (image.naturalWidth * image.naturalHeight !== width * height) throw Error(INVALID_RASTER)
    images.set(id, image)
  }
  return images
}
export function pixels(s: Sheet, stock: Stock) {
  return Object.keys(s.sources).reduce((n, k) => {
    const image = stock.get(k)
    return image ? n + image.naturalWidth * image.naturalHeight : n
  }, 0)
}
// Optional optimisation replaces the source on this composition only.
// The previous source remains available through Undo.
export async function optimize(sheet: Sheet, stock: Stock) {
  const count = Object.keys(sheet.sources).length
  if (!count) return { sheet, images: stock }
  const result: Sheet = { ...sheet, layers: sheet.layers.slice(), sources: {} }
  const images: Stock = new Map()
  const ceiling = Math.floor(7_150_000 / count)
  for (const [id, source] of Object.entries(sheet.sources)) {
    const img = stock.get(id)
    if (!img) throw Error(INVALID_RASTER)
    if (source.length <= ceiling) {
      images.set(id, img)
      result.sources[id] = source
      continue
    }
    const key = crypto.randomUUID()
    const { canvas, ctx } = htmlCanvas(img.naturalWidth, img.naturalHeight)
    try {
      let scale = 1
      for (let n = 0; n < 12; n++) {
        canvas.width = Math.max(1, Math.floor(img.naturalWidth * scale))
        canvas.height = Math.max(1, Math.floor(img.naturalHeight * scale))
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        const src = await encode(canvas, 'webp', 92)
        if (src.length <= ceiling) {
          result.sources[key] = src
          break
        }
        scale *= Math.min(0.85, Math.sqrt(ceiling / src.length) * 0.94)
      }
      if (!result.sources[key]) throw Error(IMAGE_LIMIT)
      result.layers = result.layers.map((l) => (l.source === id ? { ...l, source: key } : l))
      images.set(key, await byURL(result.sources[key]))
    } finally {
      canvas.width = canvas.height = 1
    }
  }
  return { sheet: result, images }
}
