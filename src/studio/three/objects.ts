import * as THREE from 'three'
import { assetFor, cloneMesh, eachMesh, keyFor, pivotFor } from './assets.ts'
import type { Bank, Asset } from './assets.ts'
import { limit, rounded, tween, check } from './model.ts'
import type { Item, Pose, Vec, SceneData, Finish } from './model.ts'

const deg = THREE.MathUtils.degToRad,
  rad = THREE.MathUtils.radToDeg
export function applyPose(root: THREE.Object3D, pose: Pose) {
  root.position.fromArray(pose.position)
  root.rotation.set(deg(pose.rotation[0]), deg(pose.rotation[1]), deg(pose.rotation[2]))
  root.scale.fromArray(pose.scale)
  root.updateMatrixWorld(true)
}
export function readPose(group: THREE.Object3D): Pose {
  const { position: p, rotation: r, scale: s } = group
  const axis = (v: number) => limit(rounded(v), -10000, 10000)
  const size = (v: number) => limit(rounded(v), 0.001, 1000)
  const rotation = (v: number) => rounded(rad(v) % 360)
  return {
    position: [axis(p.x), axis(p.y), axis(p.z)],
    rotation: [rotation(r.x), rotation(r.y), rotation(r.z)],
    scale: [size(s.x), size(s.y), size(s.z)],
  }
}
export function pivotPatch(bank: Bank, item: Item, pivot: Item['pivot']): Partial<Item> {
  const model = assetFor(bank, item)
  const delta = pivotFor(model, pivot).sub(pivotFor(model, item.pivot))
  const moved = (pose: Pose): Vec => {
    const vector = delta.clone().multiply(new THREE.Vector3(...pose.scale))
    vector.applyEuler(new THREE.Euler(...(pose.rotation.map(deg) as Vec)))
    return vector
      .add(new THREE.Vector3(...pose.position))
      .toArray()
      .map(rounded) as Vec
  }
  return {
    pivot,
    position: moved(item),
    end: item.end ? { ...item.end, position: moved(item.end) } : undefined,
  }
}
export class Instance {
  readonly asset: Asset
  readonly ref: string
  readonly root: THREE.Group
  readonly model: THREE.Object3D
  private material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide })
  private mixer?: THREE.AnimationMixer
  private materials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>()
  private last?: Finish
  private original?: boolean
  constructor(item: Item, bank: Bank) {
    this.ref = keyFor(item)
    this.asset = assetFor(bank, item)
    this.root = cloneMesh(this.asset)
    this.model = this.root.children[0].children[0]
    eachMesh(this.model, (m) => this.materials.set(m, m.material))
    if (this.asset.clips.length) {
      this.mixer = new THREE.AnimationMixer(this.model)
      this.mixer.clipAction(this.asset.clips[0]).play()
    }
    this.update(item, bank)
  }
  update(item: Item, bank: Bank) {
    this.root.name = item.name
    this.root.visible = item.visible
    this.root.children[0].position.copy(pivotFor(this.asset, item.pivot)).negate()
    if (this.last !== item.finish) {
      const paint = item.finish
      const m = this.material
      m.color.set(paint.color)
      m.roughness = paint.rough
      m.metalness = paint.metal
      m.opacity = paint.opacity
      const texture = paint.map ? (bank.textures.get(paint.map) ?? null) : null
      if (!!texture !== !!m.map || m.transparent !== paint.opacity < 1) m.needsUpdate = true
      m.map = texture
      m.transparent = paint.opacity < 1
      m.depthWrite = !m.transparent
      this.last = paint
    }
    if (this.original !== item.original) {
      this.original = item.original
      for (const [object, material] of this.materials) {
        object.material = item.original
          ? material
          : Array.isArray(material)
            ? material.map(() => this.material)
            : this.material
      }
    }
    applyPose(this.root, item)
  }
  animate(item: Item, t: number, seconds: number) {
    this.mixer?.setTime(seconds)
    applyPose(this.root, tween(item, t))
  }
  dispose() {
    this.mixer?.stopAllAction()
    this.mixer?.uncacheRoot(this.model)
    this.root.removeFromParent()
    this.material.dispose()
  }
}
export class Collection {
  readonly root = new THREE.Group()
  readonly nodes = new Map<string, Instance>()
  sync(data: SceneData, bank: Bank) {
    for (const [id, node] of this.nodes) {
      const item = data.items.find((row) => row.id === id)
      if (!item || node.ref !== keyFor(item) || node.asset !== assetFor(bank, item)) {
        node.dispose()
        this.nodes.delete(id)
      }
    }
    for (const item of data.items) {
      let node = this.nodes.get(item.id)
      if (!node) {
        node = new Instance(item, bank)
        this.nodes.set(item.id, node)
        this.root.add(node.root)
      } else node.update(item, bank)
    }
    this.root.updateMatrixWorld(true)
  }
  animate(data: SceneData, fraction: number, seconds: number) {
    for (const item of data.items) this.nodes.get(item.id)?.animate(item, fraction, seconds)
  }
  dispose() {
    for (const node of this.nodes.values()) node.dispose()
    this.nodes.clear()
    this.root.removeFromParent()
  }
}
export type MeshFormat = 'glb' | 'obj' | 'stl'
export async function exportScene(
  data: SceneData,
  bank: Bank,
  format: MeshFormat,
): Promise<Uint8Array<ArrayBuffer>> {
  const scene = new Collection()
  try {
    const items = data.items.filter((i) => i.visible)
    if (!items.length) throw Error('Mostra almeno un oggetto 3D')
    scene.sync({ ...data, items }, bank)
    const root = scene.root
    if (format === 'stl') {
      const { STLExporter } = await import('three/addons/exporters/STLExporter.js')
      const view = new STLExporter().parse(root, { binary: true })
      return new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
    }
    if (format === 'obj') {
      const { OBJExporter } = await import('three/addons/exporters/OBJExporter.js')
      // Exclude user strings from lines in the text file.
      let index = 0
      root.traverse((o) => {
        o.name = 'Mesh_' + ++index
      })
      eachMesh(root, (m) => {
        if (!Array.isArray(m.material)) m.material = new THREE.MeshStandardMaterial()
      })
      return new TextEncoder().encode(new OBJExporter().parse(root))
    }
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
    const tracks: THREE.KeyframeTrack[] = []
    for (const item of items) {
      const instance = scene.nodes.get(item.id)!
      if (item.end) {
        const id = instance.root.uuid
        const times = [0, 6]
        const q = (v: Vec) =>
          new THREE.Quaternion().setFromEuler(new THREE.Euler(...(v.map(deg) as Vec))).toArray()
        tracks.push(
          new THREE.VectorKeyframeTrack(id + '.position', times, [...item.position, ...item.end.position]),
        )
        tracks.push(new THREE.VectorKeyframeTrack(id + '.scale', times, [...item.scale, ...item.end.scale]))
        // Keep intentional full rotations when a player uses the shortest quaternion path.
        const turns = item.end.rotation.map((n, i) => n - item.rotation[i])
        const steps = Math.max(1, Math.ceil(Math.max(...turns.map(Math.abs)) / 15))
        const ticks = Array.from({ length: steps + 1 }, (_, i) => (6 * i) / steps)
        const rotations = ticks.flatMap((t) => q(item.rotation.map((n, i) => n + (turns[i] * t) / 6) as Vec))
        tracks.push(new THREE.QuaternionKeyframeTrack(id + '.quaternion', ticks, rotations))
      }
      for (const track of instance.asset.clips[0]?.tracks ?? []) {
        const binding = THREE.PropertyBinding.parseTrackName(track.name)
        const node = THREE.PropertyBinding.findNode(instance.model, binding.nodeName)
        if (
          !(node instanceof THREE.Object3D) ||
          !['position', 'scale', 'quaternion'].includes(binding.propertyName)
        )
          continue
        const copy = track.clone()
        copy.name = node.uuid + '.' + binding.propertyName
        tracks.push(copy)
      }
    }
    const animations = tracks.length ? [new THREE.AnimationClip('Motion', -1, tracks)] : []
    const glb = await new GLTFExporter().parseAsync(root, { binary: true, animations, onlyVisible: true })
    check(glb instanceof ArrayBuffer)
    return new Uint8Array(glb)
  } finally {
    scene.dispose()
  }
}
