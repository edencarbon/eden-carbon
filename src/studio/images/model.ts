// The project format is a closed list of editable layer types. In particular,
// saved data is never fed to Fabric's class registry or its SVG/URL loaders.
export type Point = { x: number; y: number }
export type Size = { width: number; height: number }
export type Box = Point & Size
export type ImageFormat = 'png' | 'jpg' | 'webp'
export type Kind = 'photo' | 'rect' | 'ellipse' | 'text' | 'ink' | 'erase'
export const tools = ['move', 'ink', 'erase', 'crop'] as const
export type Tool = (typeof tools)[number]
export const blends = ['source-over', 'multiply', 'screen', 'overlay', 'difference', 'lighter'] as const
export const fonts = ['Inter', 'Georgia', 'Consolas', 'Arial'] as const
export const masks = ['none', 'circle', 'round'] as const
export const layerNames = {
  photo: 'Foto',
  rect: 'Rettangolo',
  ellipse: 'Ellisse',
  text: 'Testo',
  ink: 'Pennello',
  erase: 'Gomma',
} as const
export const formats: [string, number, number][] = [
  ['1:1', 1080, 1080],
  ['4:5', 1080, 1350],
  ['9:16', 1080, 1920],
  ['16:9', 1920, 1080],
]
export const wirePrefix = 'IMG · '
export const MAX_DIM = 8192,
  MAX_PIXELS = 16777216,
  MAX_LAYERS = 64,
  MAX_POINTS = 4096,
  MAX_SOURCE = 32 * 1024 * 1024,
  MAX_FILES = 12,
  MAX_ALL = 33554432
export const INVALID = 'Documento immagine non valido'
export const INVALID_RASTER = 'Usa un file PNG, JPEG o WebP statico valido.'
export const IMAGE_LIMIT = 'Limite per immagine di 32 MB, 8192 px per lato e 16,7 MP.'
export const SAVE_LIMIT = 'Progetto oltre 8 MB. Riduci le sorgenti o esporta una copia.'
export const RESOURCE_LIMIT = 'Questa composizione ha raggiunto il limite di livelli o di memoria.'
export interface Tone {
  exposure: number
  contrast: number
  saturation: number
  shadows: number
  midtones: number
  highlights: number
}
export const neutral: Tone = { exposure: 0, contrast: 0, saturation: 0, shadows: 0, midtones: 0, highlights: 0 }
export function toneValue(n: number, tone: Tone) {
  const { exposure, shadows, midtones, highlights, contrast } = tone
  const t = n / 255
  const shape = 4 * t * (1 - t) * ((1 - t) * shadows + t * highlights + 4 * t * (1 - t) * midtones)
  return clamp(((n + shape) * 2 ** (exposure / 50) - 128) * (1 + contrast / 100) + 128, 0, 255)
}
export interface Layer extends Box, Tone {
  id: string
  kind: Kind
  color: string
  angle: number
  opacity: number
  flipX: boolean
  flipY: boolean
  visible: boolean
  locked: boolean
  blend: (typeof blends)[number]
  mask: (typeof masks)[number]
  group: string
  source: string
  text: string
  font: (typeof fonts)[number]
  bold: boolean
  points: Point[]
  stroke: number
}
export interface Sheet extends Size {
  type: 'image'
  version: 1
  background: string
  layers: Layer[]
  sources: Record<string, string>
}
export type Scene = { sheet: Sheet; selection: string }
export type FileState = { id: string; name: string; rev: number }
export function dimension(w: number, h: number) {
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    w < 1 ||
    h < 1 ||
    w > MAX_DIM ||
    h > MAX_DIM ||
    w * h > MAX_PIXELS
  )
    throw Error(IMAGE_LIMIT)
  return { width: w, height: h }
}
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
export const makeId = () => crypto.randomUUID()
export function blank(width = 1080, height = 1080): Sheet {
  return { ...dimension(width, height), type: 'image', version: 1, background: '', layers: [], sources: {} }
}
export function newLayer(kind: Kind, size: Size, color = '#141414'): Layer {
  const edge = Math.min(size.width, size.height)
  return {
    id: makeId(),
    kind,
    color,
    visible: true,
    opacity: 100,
    locked: false,
    flipX: false,
    flipY: false,
    x: size.width / 2,
    y: size.height / 2,
    width: kind === 'text' ? edge * 0.58 : edge * 0.44,
    height: kind === 'text' ? edge * 0.15 : edge * 0.44,
    angle: 0,
    group: '',
    source: '',
    mask: 'none',
    text: '',
    font: 'Inter',
    bold: true,
    points: [],
    stroke: Math.max(1, Math.round(edge / 55)),
    blend: 'source-over',
    ...neutral,
  }
}
export function append(sheet: Sheet, ...layers: Layer[]): Sheet {
  if (sheet.layers.length + layers.length > MAX_LAYERS) throw Error(RESOURCE_LIMIT)
  return { ...sheet, layers: [...sheet.layers, ...layers] }
}
export function addPhoto(sheet: Sheet, src: string, size: Size, fill = false): Scene {
  const layer = newLayer('photo', sheet)
  const fit = fill ? Math.max : Math.min
  const scale = fit(sheet.width / size.width, sheet.height / size.height)
  layer.width = size.width * scale
  layer.height = size.height * scale
  layer.source = makeId()
  const sources = { ...sheet.sources, [layer.source]: src }
  if (Object.keys(sources).length > MAX_FILES) throw Error(RESOURCE_LIMIT)
  return { sheet: { ...append(sheet, layer), sources }, selection: layer.id }
}
export function compact(sheet: Sheet): Sheet {
  const keys = new Set(sheet.layers.map((l) => l.source))
  return { ...sheet, sources: Object.fromEntries(Object.entries(sheet.sources).filter(([id]) => keys.has(id))) }
}
export function remove(sheet: Sheet, id: string) {
  const layers = sheet.layers.filter((l) => l.id !== id)
  return compact({ ...sheet, layers })
}
export function reorder(sheet: Sheet, id: string, shift: number) {
  const at = sheet.layers.findIndex((l) => l.id === id)
  if (at < 0 || at + shift < 0 || at + shift >= sheet.layers.length) return sheet
  const layers = sheet.layers.slice()
  const layer = layers.splice(at, 1)[0]
  layers.splice(at + shift, 0, layer)
  return { ...sheet, layers }
}
export function edit(sheet: Sheet, id: string, patch: Partial<Layer>) {
  return { ...sheet, layers: sheet.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }
}
export function move(sheet: Sheet, id: string, x: number, y: number) {
  const origin = sheet.layers.find((l) => l.id === id)
  if (!origin || origin.locked) return sheet
  return {
    ...sheet,
    layers: sheet.layers.map((l) =>
      l.id === id || (origin.group && origin.group === l.group && !l.locked)
        ? {
            ...l,
            x: clamp(l.x + x - origin.x, -MAX_DIM * 4, MAX_DIM * 4),
            y: clamp(l.y + y - origin.y, -MAX_DIM * 4, MAX_DIM * 4),
          }
        : l,
    ),
  }
}
export function crop(sheet: Sheet, box: Box): Sheet {
  const x = clamp(Math.round(box.x), 0, sheet.width - 1),
    y = clamp(Math.round(box.y), 0, sheet.height - 1)
  const size = dimension(
    clamp(Math.round(box.width), 1, sheet.width - x),
    clamp(Math.round(box.height), 1, sheet.height - y),
  )
  return { ...sheet, ...size, layers: sheet.layers.map((l) => ({ ...l, x: l.x - x, y: l.y - y })) }
}
export function resize(sheet: Sheet, w: number, h: number, mode: 'fit' | 'canvas' | 'fill' | 'stretch'): Sheet {
  const next = dimension(w, h)
  const sx = w / sheet.width,
    sy = h / sheet.height
  const scale = mode === 'canvas' ? 1 : mode === 'fill' ? Math.max(sx, sy) : Math.min(sx, sy)
  const fx = mode === 'stretch' ? sx : scale,
    fy = mode === 'stretch' ? sy : scale
  const layers = sheet.layers.map((l) => ({
    ...l,
    x: (l.x - sheet.width / 2) * fx + w / 2,
    y: (l.y - sheet.height / 2) * fy + h / 2,
    width: l.width * fx,
    height: l.height * fy,
    stroke: l.stroke * Math.min(fx, fy),
  }))
  if (
    layers.some(
      (l) =>
        Math.max(l.width, l.height, Math.abs(l.x), Math.abs(l.y), l.stroke) > MAX_DIM * 8 ||
        Math.min(l.width, l.height, l.stroke) < 0.00001,
    )
  )
    throw Error(RESOURCE_LIMIT)
  return { ...sheet, ...next, layers }
}
export function localPoint(l: Layer, p: Point) {
  const r = (l.angle * Math.PI) / 180,
    dx = p.x - l.x,
    dy = p.y - l.y
  return { x: Math.cos(r) * dx + Math.sin(r) * dy, y: -Math.sin(r) * dx + Math.cos(r) * dy }
}
export function hit(l: Layer, p: Point) {
  if (!l.visible || l.locked) return false
  const q = localPoint(l, p),
    x = (2 * q.x) / l.width,
    y = (2 * q.y) / l.height
  return l.kind === 'ellipse' || l.mask === 'circle' ? x * x + y * y <= 1 : Math.abs(x) <= 1 && Math.abs(y) <= 1
}
export function finishPath(
  points: Point[],
  kind: 'ink' | 'erase',
  size: Size,
  stroke: number,
  color: string,
): Layer {
  const l = newLayer(kind, size, color)
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y)
  const left = Math.min(...xs) - stroke / 2,
    top = Math.min(...ys) - stroke / 2
  l.width = Math.max(...xs) - left + stroke / 2
  l.height = Math.max(...ys) - top + stroke / 2
  l.x = left + l.width / 2
  l.y = top + l.height / 2
  l.stroke = stroke
  l.points = points.map((p) => ({ x: (p.x - l.x) / l.width, y: (p.y - l.y) / l.height }))
  return l
}
const ok = (pass: boolean) => {
  if (!pass) throw Error(INVALID)
}
const hex = (s: unknown) => typeof s === 'string' && /^#[a-f\d]{6}$/i.test(s)
const uid = (s: unknown) => typeof s === 'string' && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(s)
const num = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max
export function validateSheet(input: unknown): Sheet {
  const s = input as Sheet
  ok(
    !!s &&
      s.type === 'image' &&
      s.version === 1 &&
      Array.isArray(s.layers) &&
      s.layers.length <= MAX_LAYERS &&
      !!s.sources &&
      typeof s.sources === 'object' &&
      !Array.isArray(s.sources) &&
      (s.background === '' || hex(s.background)),
  )
  dimension(s.width, s.height)
  const entries = Object.entries(s.sources)
  ok(entries.length <= MAX_FILES)
  for (const [id, url] of entries)
    ok(
      uid(id) &&
        typeof url === 'string' &&
        url.length < MAX_SOURCE * 1.5 &&
        /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(url),
    )
  const ids = new Set<string>()
  for (const l of s.layers) {
    ok(
      !!l &&
        uid(l.id) &&
        !ids.has(l.id) &&
        typeof l.kind === 'string' &&
        Object.hasOwn(layerNames, l.kind) &&
        (l.group === '' || uid(l.group)),
    )
    ids.add(l.id)
    ok(
      hex(l.color) &&
        fonts.includes(l.font) &&
        masks.includes(l.mask) &&
        blends.includes(l.blend) &&
        [l.visible, l.locked, l.bold, l.flipX, l.flipY].every((v) => typeof v === 'boolean'),
    )
    ok(
      num(l.x, -MAX_DIM * 9, MAX_DIM * 9) &&
        num(l.y, -MAX_DIM * 9, MAX_DIM * 9) &&
        num(l.width, 0.00001, MAX_DIM * 8) &&
        num(l.height, 0.00001, MAX_DIM * 8) &&
        num(l.angle, -360, 360) &&
        num(l.opacity, 0, 100),
    )
    ok(Object.keys(neutral).every((k) => num(l[k as keyof Tone], -100, 100)))
    ok(typeof l.text === 'string' && l.text.length <= 640 && l.text.split('\n').length <= 24)
    ok(l.kind === 'photo' ? uid(l.source) && Object.hasOwn(s.sources, l.source) : l.source === '')
    ok(Array.isArray(l.points) && l.points.length <= MAX_POINTS && num(l.stroke, 0.00001, MAX_DIM * 8))
    if (l.kind === 'ink' || l.kind === 'erase')
      ok(l.points.length > 0 && l.points.every((p) => !!p && num(p.x, -0.51, 0.51) && num(p.y, -0.51, 0.51)))
    else ok(!l.points.length)
  }
  return compact(s)
}
