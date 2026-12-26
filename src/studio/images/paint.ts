import { Ellipse, FabricImage, FabricText, Rect } from 'fabric'
import { clamp, INVALID_RASTER, toneValue, type Layer, type Sheet, type ImageFormat } from './model.ts'
import { encode, htmlCanvas, type Stock } from './raster.ts'

type Context = CanvasRenderingContext2D
const toneCache = new WeakMap<HTMLImageElement, { tag: string; canvas: HTMLCanvasElement }>()
const textCache = new WeakMap<Layer, FabricText>()

function toned(img: HTMLImageElement, l: Layer, preview: boolean) {
  const { exposure, shadows, midtones, highlights, saturation, contrast } = l
  if (!shadows && !midtones && !highlights && !exposure && !contrast && !saturation) return img
  const factor = preview ? Math.min(1, 1120 / Math.max(img.naturalWidth, img.naturalHeight)) : 1
  const tag = [exposure, shadows, midtones, highlights, saturation, contrast, factor].join('/')
  const cached = toneCache.get(img)
  if (cached?.tag === tag) return cached.canvas
  if (cached) {
    cached.canvas.width = cached.canvas.height = 1
    toneCache.delete(img)
  }
  const { canvas, ctx } = htmlCanvas(
    Math.max(1, Math.round(img.naturalWidth * factor)),
    Math.max(1, Math.round(img.naturalHeight * factor)),
  )
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const lookup = new Uint8ClampedArray(256)
  for (let n = 0; n < 256; n++) lookup[n] = toneValue(n, l)
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const data = pixels.data
  for (let i = 0; i < data.length; i += 4) {
    const r = lookup[data[i]],
      g = lookup[data[i + 1]],
      b = lookup[data[i + 2]]
    const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b
    data[i] = r + ((r - gray) * saturation) / 100
    data[i + 1] = g + ((g - gray) * saturation) / 100
    data[i + 2] = b + ((b - gray) * saturation) / 100
  }
  ctx.putImageData(pixels, 0, 0)
  if (preview) toneCache.set(img, { tag, canvas })
  return canvas
}
function textObject(l: Layer) {
  let item = textCache.get(l)
  if (!item) {
    item = new FabricText(l.text || ' ', {
      fill: l.color,
      fontFamily: l.font,
      fontWeight: l.bold ? 700 : 400,
      fontSize: 100,
      textAlign: 'center',
      originX: 'center',
      originY: 'center',
      strokeWidth: 0,
      objectCaching: false,
    })
    textCache.set(l, item)
  }
  return item
}
export function lineWidth(text: string, font: string, bold: boolean) {
  const { ctx } = htmlCanvas(1, 1)
  ctx.font = (bold ? '700' : '400') + ' 100px ' + font
  const lines = text.split('\n')
  return Math.max(0.25, ...lines.map((x) => ctx.measureText(x || ' ').width / 100)) / (lines.length * 1.18)
}
export function autoText(l: Layer, width: number) {
  const ratio = lineWidth(l.text, l.font, l.bold)
  l.width = Math.min(width * 0.92, l.height * ratio)
  l.height = Math.min(Math.max(1, l.width / ratio), width * 1.8)
  return l
}
function stroke(ctx: Context, l: Layer) {
  const [first, ...rest] = l.points
  if (!first) return
  ctx.beginPath()
  ctx.lineWidth = l.stroke
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.strokeStyle = l.color
  ctx.moveTo(first.x * l.width, first.y * l.height)
  if (rest.length === 0) ctx.lineTo(first.x * l.width + 0.01, first.y * l.height + 0.01)
  for (const p of rest) ctx.lineTo(p.x * l.width, p.y * l.height)
  ctx.stroke()
}
function renderLayer(ctx: Context, l: Layer, images: Stock, preview: boolean) {
  if (!l.visible || l.opacity === 0) return
  ctx.save()
  try {
    ctx.translate(l.x, l.y)
    ctx.rotate((l.angle * Math.PI) / 180)
    ctx.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1)
    if (l.mask !== 'none') {
      ctx.beginPath()
      if (l.mask === 'circle') ctx.ellipse(0, 0, l.width / 2, l.height / 2, 0, 0, Math.PI * 2)
      else ctx.roundRect(-l.width / 2, -l.height / 2, l.width, l.height, Math.min(l.width, l.height) * 0.14)
      ctx.clip()
    }
    ctx.globalAlpha = l.opacity / 100
    const globalCompositeOperation = l.kind === 'erase' ? 'destination-out' : l.blend
    if (l.kind === 'ink' || l.kind === 'erase') {
      ctx.globalCompositeOperation = globalCompositeOperation
      stroke(ctx, l)
      return
    }
    const opts = {
      left: 0,
      top: 0,
      originX: 'center' as const,
      originY: 'center' as const,
      objectCaching: false,
      strokeWidth: 0,
      globalCompositeOperation: globalCompositeOperation as GlobalCompositeOperation,
    }
    if (l.kind === 'photo') {
      const src = images.get(l.source)
      if (!src) throw Error(INVALID_RASTER)
      const photo = toned(src, l, preview)
      const img = new FabricImage(photo, opts)
      ctx.scale(l.width / img.width, l.height / img.height)
      img.render(ctx)
      if (!preview && photo instanceof HTMLCanvasElement) {
        photo.width = photo.height = 1
      }
    } else if (l.kind === 'text') {
      const object = textObject(l)
      object.globalCompositeOperation = globalCompositeOperation
      ctx.scale(l.width / Math.max(0.01, object.width), l.height / Math.max(0.01, object.height))
      object.render(ctx)
    } else if (l.kind === 'ellipse') {
      new Ellipse({ ...opts, rx: l.width / 2, ry: l.height / 2, fill: l.color }).render(ctx)
    } else {
      new Rect({ ...opts, width: l.width, height: l.height, fill: l.color }).render(ctx)
    }
  } finally {
    ctx.restore()
  }
}

export function paint(ctx: Context, sheet: Sheet, images: Stock, preview: boolean) {
  const { width: w, height: h } = ctx.canvas
  ctx.save()
  try {
    ctx.setTransform(w / sheet.width, 0, 0, h / sheet.height, 0, 0)
    ctx.clearRect(0, 0, sheet.width, sheet.height)
    ctx.imageSmoothingQuality = preview ? 'medium' : 'high'
    if (sheet.background) {
      ctx.fillStyle = sheet.background
      ctx.fillRect(0, 0, sheet.width, sheet.height)
    }
    for (const l of sheet.layers) renderLayer(ctx, l, images, preview)
  } finally {
    ctx.restore()
  }
}
// Compare applies only to the preview and always follows the source raster.
// Selection, transparency checker, grid and guides never enter the export.
export function compareBefore(ctx: Context, sheet: Sheet, stock: Stock, split: number) {
  const first = sheet.layers.find((l) => l.kind === 'photo')
  const photo = first && stock.get(first.source)
  if (!photo) return
  const { width, height } = ctx.canvas
  const scale = Math.min(width / photo.naturalWidth, height / photo.naturalHeight)
  const w = photo.naturalWidth * scale,
    h = photo.naturalHeight * scale
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, width * clamp(split / 100, 0, 1), height)
  ctx.clip()
  ctx.clearRect(0, 0, width, height)
  ctx.drawImage(photo, (width - w) / 2, (height - h) / 2, w, h)
  ctx.restore()
}
export async function exportImage(
  sheet: Sheet,
  images: Stock,
  format: ImageFormat,
  quality: number,
  width = sheet.width,
  height = sheet.height,
) {
  await document.fonts.ready
  const { canvas, ctx } = htmlCanvas(width, height)
  try {
    paint(ctx, sheet, images, false)
    if (format === 'jpg') {
      ctx.globalCompositeOperation = 'destination-over'
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, width, height)
    }
    const url = await encode(canvas, format, quality)
    return url.slice(url.indexOf(',') + 1)
  } finally {
    canvas.width = canvas.height = 1
  }
}
