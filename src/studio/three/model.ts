// Scene documents are data. Only the known fields below survive a restore.
export type Vec = [number, number, number]
export const shapes = ['cube', 'sphere', 'ring', 'cylinder', 'cone', 'gem', 'capsule', 'knot'] as const
export type Shape = (typeof shapes)[number]
export type Kind = Shape | 'asset'
export const tools = ['orbit', 'translate', 'rotate', 'scale'] as const
export type Tool = (typeof tools)[number]
export type FileKind = 'glb' | 'gltf' | 'obj' | 'stl' | 'png' | 'jpg'
export type Source = { format: FileKind; data: string; mtl?: string }
export type Pose = { position: Vec; rotation: Vec; scale: Vec }
export type Finish = { color: string; metal: number; rough: number; opacity: number; map?: string }
export type Item = Pose & {
  id: string
  name: string
  kind: Kind
  asset?: string
  visible: boolean
  pivot: 'base' | 'center'
  finish: Finish
  original: boolean
  end?: Pose
}
export type CameraPose = { eye: Vec; target: Vec; ortho: boolean; zoom: number }
export type SceneData = {
  type: 'three'
  version: 1
  items: Item[]
  sources: Record<string, Source>
  camera: CameraPose
  endCamera?: CameraPose
  light: number
  rotation: number
  ambient: number
  shadows: boolean
  background: string
  floor: boolean
}
export const maxBytes = 5_000_000,
  maxDocument = 7_000_000,
  maxItems = 64,
  maxTriangles = 300_000
export const home: CameraPose = { eye: [3.8, 3.15, 5.25], target: [0, 1.3, 0], ortho: false, zoom: 1 }
export const freshId = () => crypto.randomUUID().replaceAll('-', '')
export const limit = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
export const rounded = (n: number) => Math.round(n * 10000) / 10000
export const bad = () => Error('Scena 3D non valida o troppo complessa')
export function check(condition: unknown): asserts condition {
  if (!condition) throw bad()
}
export function bytesOf(data: string): Uint8Array<ArrayBuffer> {
  check(
    typeof data === 'string' &&
      data.length <= Math.ceil(maxBytes / 3) * 4 &&
      data.length > 0 &&
      data.length % 4 === 0 &&
      !/[^A-Za-z0-9+/=]/.test(data),
  )
  let raw: string
  try {
    raw = atob(data)
  } catch {
    throw bad()
  }
  const buffer = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) buffer[i] = raw.charCodeAt(i)
  return buffer
}
export function encoded(bytes: Uint8Array) {
  if ('toBase64' in bytes && typeof bytes.toBase64 === 'function') return bytes.toBase64() as string
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += 32766)
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 32766))))
  return chunks.join('')
}
export function objectRef(v: unknown): Record<string, unknown> {
  check(v && typeof v === 'object' && !Array.isArray(v))
  return v as Record<string, unknown>
}
export const palette = [
  '#d6d8da',
  '#343944',
  '#bf8754',
  '#e9dfce',
  '#808e83',
  '#51769e',
  '#a35554',
  '#8978a1',
]
export const finishes: Finish[] = [
  { color: '#dadfe5', metal: 0.91, rough: 0.24, opacity: 1 },
  { color: '#e4ded2', metal: 0.04, rough: 0.54, opacity: 1 },
  { color: '#b8875c', metal: 0.88, rough: 0.28, opacity: 1 },
  { color: '#32363c', metal: 0.33, rough: 0.43, opacity: 1 },
]
export function make(kind: Kind, name: string, extra: Partial<Item> = {}): Item {
  return {
    id: freshId(),
    name,
    kind,
    visible: true,
    original: kind === 'asset',
    pivot: 'center',
    position: [0, 0.62, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    finish: finishes[1],
    ...extra,
  }
}
export function blank(): SceneData {
  return {
    type: 'three',
    version: 1,
    items: [],
    sources: {},
    camera: home,
    light: 3.05,
    rotation: -26,
    ambient: 0.64,
    shadows: true,
    background: '#25282d',
    floor: true,
  }
}
export function example(label: (key: string) => string): SceneData {
  const s = blank()
  s.items = [
    make('ring', label('Orbita'), {
      position: [0, 1.52, 0],
      rotation: [12, 56, 24],
      scale: [1.76, 1.73, 0.63],
      finish: { ...finishes[2], color: '#bd8856', rough: 0.22 },
    }),
    make('ring', label('Equatore'), {
      position: [0, 1.52, 0],
      rotation: [64, -24, 0],
      scale: [1.35, 1.35, 0.49],
      finish: finishes[0],
    }),
    make('sphere', label('Nucleo'), {
      position: [0, 1.52, 0],
      scale: [1.12, 1.12, 1.12],
      finish: { color: '#2e485b', metal: 0.64, rough: 0.21, opacity: 1 },
    }),
    make('sphere', label('Satellite'), {
      position: [0.55, 2.19, -0.7],
      scale: [0.34, 0.34, 0.34],
      finish: finishes[1],
    }),
    make('cylinder', label('Base superiore'), {
      position: [0, 0.235, 0],
      scale: [1.66, 0.08, 1.66],
      finish: finishes[2],
    }),
    make('cylinder', label('Piedistallo'), {
      position: [0, 0.09, 0],
      scale: [1.88, 0.15, 1.88],
      finish: finishes[3],
    }),
  ]
  return s
}
const bounded = (value: unknown, min: number, max: number) => {
  check(typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max)
  return value
}
const boolean = (v: unknown) => {
  check(typeof v === 'boolean')
  return v
}
const hex = (v: unknown) => {
  check(typeof v === 'string' && /^#[a-fA-F0-9]{6}$/.test(v))
  return v
}
const uid = (v: unknown) => {
  check(typeof v === 'string' && /^[a-f0-9]{32}$/.test(v))
  return v
}
function vec(v: unknown, min = -10000, max = 10000): Vec {
  check(Array.isArray(v) && v.length === 3)
  return [bounded(v[0], min, max), bounded(v[1], min, max), bounded(v[2], min, max)]
}
function pose(v: unknown): Pose {
  const p = objectRef(v)
  return {
    position: vec(p.position),
    rotation: vec(p.rotation, -3600, 3600),
    scale: vec(p.scale, 0.001, 1000),
  }
}
function camera(v: unknown): CameraPose {
  const c = objectRef(v)
  const eye = vec(c.eye, -50000, 50000),
    target = vec(c.target, -50000, 50000)
  check(Math.hypot(...eye.map((n, i) => n - target[i])) > 0.0001)
  return { eye, target, ortho: boolean(c.ortho), zoom: bounded(c.zoom, 0.0001, 5000) }
}
export function readScene(input: unknown): SceneData {
  const v = objectRef(input)
  check(v.type === 'three' && v.version === 1 && Array.isArray(v.items) && v.items.length <= maxItems)
  const lookup = objectRef(v.sources)
  const ids = new Set<string>()
  const sources: Record<string, Source> = {}
  let size = 0
  function source(id: unknown, map: boolean): string | undefined {
    if (id == null) return
    const ref = uid(id)
    const record = objectRef(lookup[ref])
    const fmt = record.format as FileKind
    check((map ? ['png', 'jpg'] : ['glb', 'gltf', 'stl', 'obj']).includes(fmt))
    if (!sources[ref]) {
      check(typeof record.data === 'string' && record.data.length > 0)
      const mtl = record.mtl
      check(mtl == null || (fmt === 'obj' && typeof mtl === 'string' && mtl.length < 500_000))
      size += record.data.length + (mtl?.length ?? 0)
      check(size < maxDocument - 50_000)
      sources[ref] = { format: fmt, data: record.data, ...(mtl ? { mtl } : {}) }
    }
    return ref
  }
  const items: Item[] = v.items.map((row: unknown) => {
    const it = objectRef(row),
      id = uid(it.id)
    check(!ids.has(id))
    ids.add(id)
    const kind = it.kind as Kind
    check(kind === 'asset' || shapes.includes(kind))
    const asset = source(it.asset, false)
    check(!!asset === (kind === 'asset'))
    check(typeof it.name === 'string' && it.name.length <= 100)
    check(it.pivot === 'base' || it.pivot === 'center')
    const m = objectRef(it.finish)
    return {
      id,
      kind,
      name: it.name,
      asset,
      visible: boolean(it.visible),
      pivot: it.pivot,
      ...pose(it),
      finish: {
        color: hex(m.color),
        metal: bounded(m.metal, 0, 1),
        rough: bounded(m.rough, 0, 1),
        opacity: bounded(m.opacity, 0.01, 1),
        map: source(m.map, true),
      },
      original: kind === 'asset' && boolean(it.original),
      end: it.end ? pose(it.end) : undefined,
    }
  })
  return {
    type: 'three',
    version: 1,
    items,
    sources,
    camera: camera(v.camera),
    endCamera: v.endCamera ? camera(v.endCamera) : undefined,
    light: bounded(v.light, 0, 10),
    rotation: bounded(v.rotation, -360, 360),
    ambient: bounded(v.ambient, 0, 4),
    shadows: boolean(v.shadows),
    floor: boolean(v.floor),
    background: hex(v.background),
  }
}
export function pack(scene: SceneData): SceneData {
  const clean = readScene(scene)
  if (new TextEncoder().encode(JSON.stringify(clean)).length > maxDocument) throw bad()
  return clean
}
export function blend(a: Vec, b: Vec, t: number): Vec {
  return a.map((n, i) => n + (b[i] - n) * t) as Vec
}
export function tween(item: Item, t: number): Pose {
  if (!item.end || !t) return item
  return {
    position: blend(item.position, item.end.position, t),
    rotation: blend(item.rotation, item.end.rotation, t),
    scale: blend(item.scale, item.end.scale, t),
  }
}
export function poseOf(i: Pose): Pose {
  return { position: i.position, rotation: i.rotation, scale: i.scale }
}
