import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { bytesOf, check, encoded, maxBytes, maxTriangles, bad, limit } from './model.ts'
import type { Source, Shape, Item, FileKind, SceneData, Vec } from './model.ts'
import { safeGLB, imageInfo } from './gltf.ts'

export const formats = ['glb', 'gltf', 'stl', 'obj', 'png', 'jpg'] as const
const decoder = new TextDecoder('utf-8', { fatal: true })
type Stats = {
  meshes: number
  triangles: number
  bytes: number
  maps: number
  normalFixes: number
  noUV: number
  missing: number
}
export type Asset = { model: THREE.Object3D; clips: THREE.AnimationClip[]; bounds: THREE.Box3; stats: Stats }
export type Bank = { models: Map<string, Asset>; textures: Map<string, THREE.Texture> }
export const resources = (): Bank => ({ models: new Map(), textures: new Map() })
export const stats = (): Stats => ({
  meshes: 0,
  triangles: 0,
  bytes: 0,
  maps: 0,
  normalFixes: 0,
  noUV: 0,
  missing: 0,
})
export async function readSource(file: File, mtl?: File): Promise<Source> {
  const suffix = file.name.split('.').at(-1)?.toLowerCase()
  const format = (suffix === 'jpeg' ? 'jpg' : suffix) as FileKind
  if (!formats.includes(format) || file.size === 0) throw Error('Formato 3D non supportato')
  if (file.size > maxBytes || (mtl && mtl.size > 340_000)) throw bad()
  const data = encoded(new Uint8Array(await file.arrayBuffer()))
  return { format, data, ...(mtl ? { mtl: encoded(new Uint8Array(await mtl.arrayBuffer())) } : {}) }
}
const float = (s: string) => {
  const n = Number(s)
  check(Number.isFinite(n) && Math.abs(n) < 100_000)
  return n
}
function triple(values: string[], start = 0): Vec {
  return [float(values[start]), float(values[start + 1]), float(values[start + 2])]
}
function mesh(
  points: number[],
  normal: number[] = [],
  uv: number[] = [],
  finish?: THREE.MeshStandardMaterial,
) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  if (normal.length === points.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  if (uv.length === (2 * points.length) / 3) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  const obj = new THREE.Mesh(
    g,
    finish ??
      new THREE.MeshStandardMaterial({
        color: 0xbfc4cb,
        roughness: 0.48,
        metalness: 0.1,
        side: THREE.DoubleSide,
      }),
  )
  obj.userData.noMaterial = !finish
  return obj
}
function* boundedLines(text: string) {
  let start = 0,
    lines = 0
  while (start < text.length) {
    const end = text.indexOf('\n', start),
      stop = end < 0 ? text.length : end
    check(++lines <= 550000 && stop - start < 8192)
    yield text.slice(start, stop)
    start = stop + 1
  }
}
function parseStl(data: Uint8Array<ArrayBuffer>) {
  const view = new DataView(data.buffer)
  const points: number[] = []
  if (data.length >= 84 && view.getUint32(80, true) * 50 + 84 === data.length) {
    for (let p = 84; p < data.byteLength; p += 50) {
      for (let i = 12; i < 48; i += 4) points.push(view.getFloat32(p + i, true))
    }
  } else {
    const source = decoder.decode(data)
    check(/^\s*solid\b/i.test(source) && /\bendsolid\b/i.test(source))
    for (const line of boundedLines(source)) {
      const tokens = line.trim().split(/\s+/)
      if (tokens[0].toLowerCase() === 'vertex') points.push(...triple(tokens, 1))
    }
  }
  check(points.length > 0 && points.length % 9 === 0)
  return mesh(points)
}
// OBJ references never resolve paths. The optional sibling MTL must have been
// selected in the same gesture. Read numeric diffuse and surface factors only.
function materials(text: string) {
  const output = new Map<string, THREE.MeshStandardMaterial>()
  let next: THREE.MeshStandardMaterial | undefined
  for (const raw of boundedLines(text)) {
    const [key, ...v] = raw.split('#', 1)[0].trim().split(/\s+/)
    if (key === 'newmtl') {
      check(output.size < 128)
      next = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide })
      next.name = v.join(' ').slice(0, 100)
      output.set(next.name, next)
    } else if (next && key === 'Kd') next.color.setRGB(...triple(v), THREE.SRGBColorSpace)
    else if (next && key === 'Pm') next.metalness = limit(float(v[0]), 0, 1)
    else if (next && key === 'Pr') next.roughness = limit(float(v[0]), 0, 1)
    else if (next && key === 'Ns') next.roughness = Math.sqrt(2 / (limit(float(v[0]), 0, 1000) + 2))
    else if (next && (key === 'd' || key === 'Tr')) {
      next.opacity = limit(key === 'd' ? float(v[0]) : 1 - float(v[0]), 0, 1)
      next.transparent = next.opacity < 1
    }
  }
  return output
}
function parseObj(source: string, mtl: string) {
  const vertices: number[] = [],
    normals: number[] = [],
    coords: number[] = []
  const root = new THREE.Group(),
    library = materials(mtl)
  let faces = 0,
    frame = '',
    use = ''
  let points: number[] = [],
    uv: number[] = [],
    perVertex: number[] = []
  const flush = () => {
    if (!points.length) return
    check(root.children.length < 256)
    const obj = mesh(points, perVertex, uv, library.get(use))
    obj.name = frame
    root.add(obj)
    points = []
    uv = []
    perVertex = []
  }
  function index(token: string, list: number[], n: number) {
    const ref = float(token)
    check(Number.isInteger(ref) && ref !== 0)
    const i = ref < 0 ? list.length + n * ref : n * (ref - 1)
    check(i >= 0 && i + n <= list.length)
    return i
  }
  const push = (ref: string) => {
    const [vi, ti, ni] = ref.split('/')
    const i = index(vi, vertices, 3)
    points.push(vertices[i], vertices[i + 1], vertices[i + 2])
    if (ti) {
      const j = index(ti, coords, 2)
      uv.push(coords[j], coords[j + 1])
    }
    if (ni) {
      const j = index(ni, normals, 3)
      perVertex.push(normals[j], normals[j + 1], normals[j + 2])
    }
  }
  for (const raw of boundedLines(source)) {
    check(raw.length < 8192)
    const [key, ...v] = raw.split('#', 1)[0].trim().split(/\s+/)
    if (key === 'v') vertices.push(...triple(v))
    if (key === 'vn') normals.push(...triple(v))
    if (key === 'vt') coords.push(float(v[0]), float(v[1]))
    if (key === 'o' || key === 'g') {
      flush()
      frame = v.join(' ').slice(0, 100)
    }
    if (key === 'usemtl') {
      flush()
      use = v.join(' ').slice(0, 100)
    }
    if (key === 'f') {
      check(v.length >= 3 && v.length <= 256)
      for (let j = 2; j < v.length; j++) {
        check(++faces <= maxTriangles)
        push(v[0])
        push(v[j - 1])
        push(v[j])
      }
    }
  }
  flush()
  check(faces > 0)
  return root
}

export function eachMesh(root: THREE.Object3D, fn: (m: THREE.Mesh) => void) {
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) fn(o as THREE.Mesh)
  })
}
export function materialList(obj: THREE.Mesh) {
  return Array.isArray(obj.material) ? obj.material : [obj.material]
}
function textureList(material: THREE.Material) {
  return Object.values(material).filter((value): value is THREE.Texture => !!value?.isTexture)
}
function inspect(model: THREE.Object3D, clips: THREE.AnimationClip[] = []): Asset {
  const info = stats()
  const textures = new Set<THREE.Texture>()
  const excluded: THREE.Object3D[] = []
  model.traverse((o) => {
    if ((o as THREE.Camera).isCamera || (o as THREE.Light).isLight) excluded.push(o)
    check(
      [...o.position, ...o.quaternion, ...o.scale].every((n) => Number.isFinite(n) && Math.abs(n) < 50_000),
    )
  })
  for (const object of excluded) object.removeFromParent()
  eachMesh(model, (m) => {
    const g = m.geometry
    const positions = g.getAttribute('position')
    check(positions && positions.itemSize === 3 && positions.count > 0)
    for (const attribute of Object.values(g.attributes)) {
      info.bytes += attribute.count * attribute.itemSize * attribute.array.BYTES_PER_ELEMENT
      check(info.bytes < 80_000_000)
      for (const value of attribute.array) check(Number.isFinite(value))
    }
    if (g.index) {
      check(g.index.count % 3 === 0)
      for (const i of g.index.array) check(i >= 0 && i < positions.count)
      info.bytes += g.index.array.byteLength
    } else check(positions.count % 3 === 0)
    const normal = g.getAttribute('normal')
    let fix = !normal
    if (normal) {
      check(normal.count === positions.count && normal.itemSize === 3)
      const n = new THREE.Vector3()
      for (let i = 0; i < normal.count; i++)
        if (Math.abs(n.fromBufferAttribute(normal, i).lengthSq() - 1) > 0.0005) {
          fix = true
          break
        }
    }
    if (fix) {
      g.deleteAttribute('normal')
      g.computeVertexNormals()
      info.normalFixes++
    }
    if (!g.getAttribute('uv')) info.noUV++
    if (m.userData.noMaterial) info.missing++
    info.triangles += (g.index?.count ?? positions.count) / 3
    info.meshes++
    check(info.triangles <= maxTriangles && info.meshes <= 256)
    for (const mat of materialList(m)) for (const t of textureList(mat)) textures.add(t)
  })
  info.maps = textures.size
  for (const t of textures) {
    const im = t.image as HTMLImageElement | undefined
    info.bytes += 4 * (im?.width ?? 0) * (im?.height ?? 0)
  }
  check(info.meshes > 0)
  const box = new THREE.Box3().setFromObject(model)
  const extent = box.getSize(new THREE.Vector3()).length()
  check(
    Number.isFinite(extent) &&
      extent >= 0.001 &&
      extent <= 5000 &&
      box.getCenter(new THREE.Vector3()).length() < 9000,
  )
  for (const clip of clips) {
    check(Number.isFinite(clip.duration) && clip.duration <= 3600)
    for (const track of clip.tracks) {
      for (const n of track.times) check(Number.isFinite(n))
      for (const n of track.values)
        check(typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 100_000)
    }
  }
  return { model, clips, bounds: box, stats: info }
}
async function loadModel(src: Source): Promise<Asset> {
  const bytes = bytesOf(src.data)
  check(bytes.length <= maxBytes)
  if (src.format === 'obj')
    return inspect(parseObj(decoder.decode(bytes), src.mtl ? decoder.decode(bytesOf(src.mtl)) : ''))
  if (src.format === 'stl') return inspect(parseStl(bytes))
  check(src.format === 'gltf' || src.format === 'glb')
  const { data } = safeGLB(bytes, src.format === 'glb')
  const manager = new THREE.LoadingManager()
  manager.setURLModifier((url) => {
    if (!/^data:image\/(?:jpeg|png);base64,/.test(url)) throw bad()
    return url
  })
  manager.addHandler(/^data:image\//, new THREE.TextureLoader(manager))
  let failed = false
  manager.onError = () => {
    failed = true
  }
  const file = await new GLTFLoader(manager).parseAsync(data, '')
  check(!failed)
  return inspect(file.scene, file.animations)
}
async function image(src: Source) {
  const { type } = imageInfo(bytesOf(src.data))
  const el = new Image()
  el.src = 'data:image/' + type + ';base64,' + src.data
  await el.decode()
  check(el.naturalWidth <= 2048 && el.naturalHeight <= 2048)
  const texture = new THREE.Texture(el)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}
export function primitive(kind: Shape): Asset {
  const g =
    kind === 'cube'
      ? new RoundedBoxGeometry(1, 1, 1, 4, 0.09)
      : kind === 'sphere'
        ? new THREE.SphereGeometry(0.55, 48, 32)
        : kind === 'ring'
          ? new THREE.TorusGeometry(0.635, 0.087, 28, 96)
          : kind === 'gem'
            ? new THREE.IcosahedronGeometry(0.66, 0)
            : kind === 'cone'
              ? new THREE.ConeGeometry(0.54, 1.26, 48)
              : kind === 'cylinder'
                ? new THREE.CylinderGeometry(0.55, 0.55, 1.2, 64)
                : kind === 'capsule'
                  ? new THREE.CapsuleGeometry(0.39, 0.57, 12, 48)
                  : new THREE.TorusKnotGeometry(0.43, 0.14, 144, 20)
  return inspect(new THREE.Mesh(g, new THREE.MeshStandardMaterial()))
}
export function keyFor(item: Item) {
  return item.asset || item.kind
}
export function assetFor(bank: Bank, item: Item): Asset {
  const key = keyFor(item)
  let asset = bank.models.get(key)
  if (!asset && item.kind !== 'asset') {
    asset = primitive(item.kind)
    bank.models.set(key, asset)
  }
  if (!asset) throw bad()
  return asset
}
export function summary(data: SceneData, bank: Bank) {
  const total = stats()
  const included = new Set<string>()
  for (const item of data.items) {
    const meta = assetFor(bank, item).stats
    for (const k of ['meshes', 'triangles', 'normalFixes', 'noUV', 'missing'] as const) total[k] += meta[k]
    if (!included.has(keyFor(item))) {
      included.add(keyFor(item))
      total.bytes += meta.bytes
      total.maps += meta.maps
    }
    const map = item.finish.map
    if (map && !included.has(map)) {
      const image = bank.textures.get(map)?.image as HTMLImageElement | undefined
      if (image) {
        total.maps++
        total.bytes += 4 * image.width * image.height
      }
      included.add(map)
    }
  }
  check(total.triangles <= maxTriangles && total.bytes < 116_000_000 && total.meshes <= 512)
  return total
}
export async function addSource(bank: Bank, key: string, src: Source) {
  if (src.format === 'png' || src.format === 'jpg') bank.textures.set(key, await image(src))
  else bank.models.set(key, await loadModel(src))
}
export async function prepare(data: SceneData) {
  const bank = resources()
  let bytes = 0
  try {
    for (const [key, src] of Object.entries(data.sources)) {
      await addSource(bank, key, src)
      const image = bank.textures.get(key)?.image as HTMLImageElement | undefined
      bytes += image ? 4 * image.width * image.height : (bank.models.get(key)?.stats.bytes ?? 0)
      check(bytes < 116_000_000)
    }
    summary(data, bank)
    return bank
  } catch (error) {
    releaseBank(bank)
    throw error
  }
}
export function pivotFor(asset: Asset, pivot: Item['pivot']) {
  const center = asset.bounds.getCenter(new THREE.Vector3())
  if (pivot === 'base') center.y = asset.bounds.min.y
  return center
}
export function cloneMesh(asset: Asset) {
  const group = new THREE.Group(),
    offset = new THREE.Group()
  const obj = clone(asset.model)
  group.add(offset)
  offset.add(obj)
  eachMesh(obj, (m) => {
    m.castShadow = true
    m.receiveShadow = true
  })
  return group
}
export function release(root: THREE.Object3D) {
  eachMesh(root, (m) => {
    m.geometry.dispose()
    for (const mat of materialList(m)) {
      for (const t of textureList(mat)) t.dispose()
      mat.dispose()
    }
  })
}
export function releaseBank(bank: Bank) {
  for (const obj of bank.models.values()) release(obj.model)
  for (const texture of bank.textures.values()) texture.dispose()
}
