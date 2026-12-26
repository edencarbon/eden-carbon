// Decode bounded, self-contained glTF 2.0 data only. Convert buffers into one
// in-memory GLB and decoded images into checked raster data URLs. This avoids
// resolving filesystem paths and keeps loading independent of network policy.
import { bad, bytesOf, check, encoded, maxBytes, maxTriangles, objectRef } from './model.ts'

const decoder = new TextDecoder('utf-8', { fatal: true })
type Dict = Record<string, unknown>
const jsonChunk = 0x4e4f534a,
  binChunk = 0x004e4942,
  magic = 0x46546c67
function integer(v: unknown, upper: number, lower = 0): number {
  check(typeof v === 'number' && Number.isInteger(v) && v >= lower && v <= upper)
  return v
}
const at = (list: Dict[], i: unknown) => list[integer(i, list.length - 1)]
function entries(v: unknown, maximum: number): Dict[] {
  if (v === undefined) return []
  check(Array.isArray(v) && v.length <= maximum)
  return v.map(objectRef)
}
function inspect(doc: unknown) {
  let left = 200_000
  function visit(v: unknown, depth: number) {
    check(--left >= 0 && depth < 36)
    if (typeof v === 'number') check(Number.isFinite(v) && Math.abs(v) < 1e10)
    if (v && typeof v === 'object') {
      const obj = v as Dict
      for (const key of Object.keys(obj)) {
        check(key !== '__proto__' && key !== 'constructor' && key !== 'prototype')
        if (key === 'extras') {
          delete obj[key]
          continue
        }
        if (key === 'uri' && (typeof obj[key] !== 'string' || !(obj[key] as string).startsWith('data:')))
          throw Error('Sono ammessi solo file 3D autonomi con risorse incorporate')
        if (key === 'extensions' && Object.keys(objectRef(obj[key])).length)
          throw Error('Questa estensione glTF non è supportata')
        if (key === 'name') check(typeof obj[key] === 'string' && (obj[key] as string).length <= 256)
        visit(obj[key], depth + 1)
      }
    }
  }
  visit(doc, 0)
}
export function imageInfo(bytes: Uint8Array) {
  check(bytes.length >= 24)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const side = (n: number) => integer(n, 2048, 1)
  if (
    view.getUint32(0) === 0x89504e47 &&
    view.getUint32(4) === 0x0d0a1a0a &&
    view.getUint32(12) === 0x49484452
  ) {
    return { type: 'png', width: side(view.getUint32(16)), height: side(view.getUint32(20)) }
  }
  check(view.getUint16(0) === 0xffd8)
  let offset = 2
  while (offset + 9 < bytes.length) {
    check(bytes[offset++] === 255)
    while (bytes[offset] === 255) offset++
    const code = bytes[offset++],
      len = view.getUint16(offset)
    check(len > 1 && offset + len <= bytes.length)
    if (code === 0xc0 || code === 0xc1 || code === 0xc2) {
      check(len >= 8)
      return {
        type: 'jpeg',
        width: side(view.getUint16(offset + 5)),
        height: side(view.getUint16(offset + 3)),
      }
    }
    check(code !== 0xda && code !== 0xd9)
    offset += len
  }
  throw bad()
}
function inline(uri: unknown, image = false) {
  if (typeof uri !== 'string') throw bad()
  const prefix = uri.slice(0, uri.indexOf(',') + 1)
  if (
    !(
      image
        ? ['data:image/png;base64,', 'data:image/jpeg;base64,']
        : ['data:application/octet-stream;base64,', 'data:application/gltf-buffer;base64,']
    ).includes(prefix)
  )
    throw Error('Sono ammessi solo file 3D autonomi con risorse incorporate')
  return bytesOf(uri.slice(prefix.length))
}
function resolve(data: Uint8Array<ArrayBuffer>, binary: boolean) {
  check(data.byteLength <= maxBytes)
  if (!binary) return { doc: objectRef(JSON.parse(decoder.decode(data))), body: null }
  const u = new DataView(data.buffer, data.byteOffset, data.byteLength)
  check(
    data.length >= 28 &&
      u.getUint32(0, true) === magic &&
      u.getUint32(4, true) === 2 &&
      u.getUint32(8, true) === data.length,
  )
  const jsonEnd = 20 + u.getUint32(12, true)
  check(u.getUint32(16, true) === jsonChunk && jsonEnd % 4 === 0 && jsonEnd + 8 <= data.length)
  const doc = objectRef(JSON.parse(decoder.decode(data.subarray(20, jsonEnd))))
  check(
    u.getUint32(jsonEnd + 4, true) === binChunk && jsonEnd + 8 + u.getUint32(jsonEnd, true) === data.length,
  )
  return { doc, body: data.subarray(jsonEnd + 8) }
}
function build(doc: Dict, body: Uint8Array) {
  const data = new TextEncoder().encode(JSON.stringify(doc))
  const jsonLen = Math.ceil(data.length / 4) * 4
  const binLen = Math.ceil(body.length / 4) * 4
  const output = new Uint8Array(28 + jsonLen + binLen)
  const header = new DataView(output.buffer)
  ;[magic, 2, output.length, jsonLen, jsonChunk].forEach((value, i) => header.setUint32(i * 4, value, true))
  output.fill(32, 20, 20 + jsonLen)
  output.set(data, 20)
  header.setUint32(20 + jsonLen, binLen, true)
  header.setUint32(24 + jsonLen, binChunk, true)
  output.set(body, 28 + jsonLen)
  return output.buffer
}
export function safeGLB(data: Uint8Array<ArrayBuffer>, binary: boolean) {
  const { doc, body } = resolve(data, binary)
  inspect(doc)
  check(objectRef(doc.asset).version === '2.0')
  if (
    [doc.extensionsRequired, doc.extensionsUsed].some((v) => v != null && (!Array.isArray(v) || v.length > 0))
  )
    throw Error('Questa estensione glTF non è supportata')
  // One embedded vertex buffer only. Never hand a file URL to the decoder.
  const buffers = entries(doc.buffers, 1)
  check(buffers.length === 1)
  const buffer = buffers[0]
  if (body) check(buffer.uri == null)
  const raw = body ?? inline(buffer.uri)
  const length = integer(buffer.byteLength, raw.length, 1)
  check(raw.length - length < 4)
  doc.buffers = [{ byteLength: length }]
  const views = entries(doc.bufferViews, 4096)
  for (const view of views) {
    check(view.buffer === 0)
    const offset = integer(view.byteOffset ?? 0, length)
    integer(view.byteLength, length - offset, 1)
    if (view.byteStride !== undefined) check(integer(view.byteStride, 252, 4) % 4 === 0)
  }
  let pixels = 0,
    encodedImageBytes = 0
  const images = entries(doc.images, 24)
  doc.images = images.map((img) => {
    let bytes
    if (img.bufferView !== undefined) {
      const view = at(views, img.bufferView)
      const start = Number(view.byteOffset ?? 0)
      bytes = raw.subarray(start, start + Number(view.byteLength))
    } else bytes = inline(img.uri, true)
    const { type, width, height } = imageInfo(bytes)
    pixels += width * height
    encodedImageBytes += bytes.length
    check(pixels <= 8_000_000 && encodedImageBytes <= maxBytes)
    return { uri: 'data:image/' + type + ';base64,' + encoded(bytes) }
  })
  for (const texture of entries(doc.textures, 32)) at(images, texture.source)
  entries(doc.samplers, 32)
  entries(doc.materials, 128)
  entries(doc.cameras, 32)
  check(views.reduce((sum, v) => sum + Number(v.byteLength), 0) <= 48_000_000)
  const accessors = entries(doc.accessors, 4096)
  let allocation = 0
  for (const a of accessors) {
    check(!a.sparse)
    const view = at(views, a.bufferView)
    const comp = Number(a.componentType)
    const bytes = ({ 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 } as Record<number, number>)[comp]
    const width = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 } as Record<string, number>)[
      String(a.type)
    ]
    check(bytes && Number.isInteger(width))
    const count = integer(a.count, 900000, 1),
      offset = integer(a.byteOffset ?? 0, length)
    const stride = Number(view.byteStride ?? bytes * width)
    check(stride >= bytes * width && offset + (count - 1) * stride + bytes * width <= Number(view.byteLength))
    allocation += count * stride
    check(allocation <= 48_000_000)
  }
  let parts = 0
  const meshes = entries(doc.meshes, 256).map((mesh) => {
    let triangles = 0
    const primitives = entries(mesh.primitives, 128)
    check(primitives.length > 0)
    for (const p of primitives) {
      check((p.mode ?? 4) === 4 && p.targets === undefined && ++parts <= 256)
      const attrs = objectRef(p.attributes)
      const positions = at(accessors, attrs.POSITION)
      check(positions.type === 'VEC3' && positions.componentType === 5126)
      for (const [key, value] of Object.entries(attrs)) {
        check(/^(POSITION|NORMAL|COLOR_0|TEXCOORD_[0-3]|TANGENT|JOINTS_0|WEIGHTS_0)$/.test(key))
        const ref = at(accessors, value)
        check(ref.count === positions.count)
        if (key === 'NORMAL') check(ref.type === 'VEC3')
        if (key.startsWith('TEXCOORD_')) check(ref.type === 'VEC2')
      }
      if (p.indices !== undefined) {
        const indices = at(accessors, p.indices)
        check(indices.type === 'SCALAR' && [5121, 5123, 5125].includes(Number(indices.componentType)))
      }
      const count = Number(p.indices !== undefined ? at(accessors, p.indices).count : positions.count)
      check(count % 3 === 0)
      triangles += count / 3
    }
    return triangles
  })
  const nodes = entries(doc.nodes, 512),
    scenes = entries(doc.scenes, 12)
  check(nodes.length > 0 && scenes.length > 0)
  const roots = new Set<number>(),
    parents = new Set<number>()
  let triangles = 0
  for (const node of nodes) {
    if (node.mesh !== undefined) triangles += meshes[integer(node.mesh, meshes.length - 1)]
    for (const prop of ['matrix', 'translation', 'rotation', 'scale']) {
      const v = node[prop]
      if (v !== undefined)
        check(
          Array.isArray(v) &&
            v.length === (prop === 'matrix' ? 16 : prop === 'rotation' ? 4 : 3) &&
            v.every((n) => typeof n === 'number'),
        )
    }
    if (node.children) {
      check(Array.isArray(node.children) && node.children.length <= 512)
      for (const id of node.children) {
        const n = integer(id, nodes.length - 1)
        check(!parents.has(n))
        parents.add(n)
      }
    }
  }
  check(triangles > 0 && triangles <= maxTriangles)
  const marked = new Set<number>()
  function visit(id: number, depth: number) {
    check(depth <= 48 && !marked.has(id))
    marked.add(id)
    const children = (nodes[id].children ?? []) as number[]
    for (const child of children) visit(child, depth + 1)
  }
  nodes.forEach((_, i) => {
    if (!parents.has(i)) {
      roots.add(i)
      visit(i, 1)
    }
  })
  check(marked.size === nodes.length)
  const chosen = at(scenes, doc.scene ?? 0)
  check(Array.isArray(chosen.nodes) && chosen.nodes.length > 0 && chosen.nodes.every((i) => roots.has(i)))
  check(new Set(chosen.nodes).size === chosen.nodes.length)
  doc.scenes = [chosen]
  doc.scene = 0
  for (const skin of entries(doc.skins, 32)) {
    const joints = skin.joints
    check(Array.isArray(joints) && joints.length > 0 && joints.length <= 128)
    for (const n of joints) at(nodes, n)
  }
  let keyframes = 0
  for (const animation of entries(doc.animations, 24)) {
    const samplers = entries(animation.samplers, 256)
    for (const channel of entries(animation.channels, 256)) {
      const target = objectRef(channel.target)
      at(nodes, target.node)
      check(['translation', 'rotation', 'scale'].includes(String(target.path)))
      const s = at(samplers, channel.sampler)
      const input = at(accessors, s.input),
        output = at(accessors, s.output)
      check(input.type === 'SCALAR' && input.componentType === 5126 && output.componentType === 5126)
      check(['LINEAR', 'STEP', 'CUBICSPLINE'].includes(String(s.interpolation ?? 'LINEAR')))
      check(output.type === (target.path === 'rotation' ? 'VEC4' : 'VEC3'))
      check(output.count === Number(input.count) * (s.interpolation === 'CUBICSPLINE' ? 3 : 1))
      keyframes += Number(input.count)
      check(keyframes <= 100_000)
    }
  }
  return { data: build(doc, raw), pixels, triangles }
}
