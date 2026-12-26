import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { Collection, readPose } from './objects.ts'
import { eachMesh } from './assets.ts'
import type { Bank } from './assets.ts'
import { home, limit, blend, rounded } from './model.ts'
import type { CameraPose, SceneData, Tool, Pose, Vec } from './model.ts'
import { captureWebm, webmMime } from './video.ts'
import { sequence } from './sequence.ts'

type Camera = THREE.PerspectiveCamera | THREE.OrthographicCamera
type Callbacks = {
  select: (id: string) => void
  move: (id: string, pose: Pose) => void
  view: (camera: CameraPose) => void
  fault: () => void
}
export type Options = { tool: Tool; snap: boolean; guides: boolean; selected: string; playing: boolean }
const size = 2.2
const deg = THREE.MathUtils.degToRad
function lightBox() {
  // Procedural studio reflections. No texture files, HDR downloads or image URLs.
  const w = 256,
    h = 128
  const map = new Float32Array(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x / w,
        v = y / h
      const strip = (center: number, width: number) => Math.exp(-((u - center) ** 2) / width)
      const softbox =
        (strip(0.24, 0.006) + strip(0.68, 0.0008) + strip(0.96, 0.0016)) *
        Math.exp(-((v - 0.67) ** 2) / 0.027)
      const light = 0.075 + 0.28 * v + softbox * 6 + (v > 0.95 ? 1.5 : 0)
      map.set([light * 0.98, light, light * 1.03, 1], (x + y * w) * 4)
    }
  const t = new THREE.DataTexture(map, w, h, THREE.RGBAFormat, THREE.FloatType)
  t.mapping = THREE.EquirectangularReflectionMapping
  t.needsUpdate = true
  return t
}
function poseAt(data: SceneData, fraction: number, turn: boolean): CameraPose {
  const { camera: c, endCamera: end } = data
  if (turn) {
    const pos = new THREE.Vector3(...c.eye),
      center = new THREE.Vector3(...c.target)
    const eye = pos
      .sub(center)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), fraction * Math.PI * 2)
      .add(center)
    return { ...c, eye: eye.toArray() }
  }
  if (end)
    return {
      ...c,
      eye: blend(c.eye, end.eye, fraction),
      target: blend(c.target, end.target, fraction),
      zoom: c.zoom + (end.zoom - c.zoom) * fraction,
    }
  return c
}
function vec(v: THREE.Vector3): Vec {
  return v.toArray().map(rounded) as Vec
}

export class Viewport {
  private scene = new THREE.Scene()
  private ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.0005, 75000)
  private perspective = new THREE.PerspectiveCamera(36, 1, 0.0005, 75000)
  private active: Camera = this.perspective
  private library = new Collection()
  private renderer?: THREE.WebGLRenderer
  private soft?: CanvasRenderingContext2D
  private orbit: OrbitControls<Camera>
  private gizmo?: TransformControls
  private floor = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.ShadowMaterial({ opacity: 0.29 }),
  )
  private grid = new THREE.GridHelper(16, 32, 0x646873, 0x4b4d57)
  private axes = new THREE.AxesHelper(0.72)
  private sky = new THREE.HemisphereLight(0xfff9f2, 0xb7c9e6, 1)
  private keyLight = new THREE.DirectionalLight(0xfff3e4, 3.8)
  private edge = new THREE.DirectionalLight(0xc3ddff, 2)
  private request = 0
  private drawSize: [number, number] = [0, 0]
  private data?: SceneData
  private opts?: Options
  private previousCam?: CameraPose
  private start = 0
  private disposed = false
  private pending = false
  private gesture?: [number, number]
  private canvas: HTMLCanvasElement
  private events: Callbacks
  private resize: ResizeObserver
  private gpuLost = false
  constructor(canvas: HTMLCanvasElement, events: Callbacks) {
    this.canvas = canvas
    this.events = events
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
    })
    this.active.position.set(...home.eye)
    if (gl) {
      const renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true })
      this.renderer = renderer
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.02
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = THREE.PCFShadowMap
      this.scene.environment = lightBox()
      this.keyLight.castShadow = true
      this.keyLight.shadow.mapSize.set(1024, 1024)
      Object.assign(this.keyLight.shadow.camera, {
        left: -4,
        right: 4,
        top: 4,
        bottom: -4,
        near: 0.25,
        far: 16,
      })
      this.keyLight.shadow.camera.updateProjectionMatrix()
      this.keyLight.shadow.radius = 4
      this.keyLight.shadow.normalBias = 0.012
      this.keyLight.shadow.bias = -0.0002
      this.floor.rotation.x = -Math.PI * 0.5
      this.floor.position.y = -0.012
      this.floor.receiveShadow = true
      this.grid.material.opacity = 0.33
      this.grid.material.transparent = true
      this.grid.material.depthWrite = false
      this.edge.position.set(-4, 3, -4)
      this.scene.add(this.sky, this.keyLight, this.edge, this.grid, this.axes, this.floor)
      this.gizmo = new TransformControls(this.active, canvas)
      this.gizmo.setSize(0.75)
      this.scene.add(this.gizmo.getHelper())
      this.gizmo.addEventListener('change', this.invalidate)
      this.gizmo.addEventListener('dragging-changed', (ev) => {
        this.orbit.enabled = !ev.value
        this.gesture = undefined
      })
      this.gizmo.addEventListener('mouseUp', () => {
        const root = this.gizmo?.object
        if (root && this.opts?.selected) this.events.move(this.opts.selected, readPose(root))
      })
    } else {
      this.soft = canvas.getContext('2d') ?? undefined
      if (!this.soft) throw Error('WebGL 2 non disponibile')
    }
    this.scene.add(this.library.root)
    this.orbit = new OrbitControls<Camera>(this.active, canvas)
    this.orbit.target.fromArray(home.target)
    this.orbit.minDistance = 0.01
    this.orbit.maxDistance = 20000
    this.orbit.minZoom = 0.001
    this.orbit.maxZoom = 1000
    this.orbit.update()
    this.orbit.addEventListener('change', this.invalidate)
    this.orbit.addEventListener('end', this.saveCamera)
    this.resize = new ResizeObserver(this.resizeToView)
    this.resize.observe(canvas)
    canvas.addEventListener('pointerdown', this.pointerDown)
    canvas.addEventListener('pointerup', this.pointerUp)
    canvas.addEventListener('pointercancel', this.cancel)
    canvas.addEventListener('webglcontextlost', this.lost)
    canvas.addEventListener('webglcontextrestored', this.restored)
    this.resizeToView()
  }
  get gpu() {
    return !!this.renderer && !this.gpuLost
  }
  get video() {
    return this.gpu && !!webmMime()
  }
  get camera(): CameraPose {
    return {
      eye: vec(this.active.position),
      target: vec(this.orbit.target),
      ortho: this.active === this.ortho,
      zoom: this.active.zoom,
    }
  }
  private saveCamera = () => {
    if (this.pending || this.opts?.playing || this.gizmo?.dragging) return
    const p = this.camera
    if (JSON.stringify(p) !== JSON.stringify(this.previousCam)) {
      this.previousCam = p
      this.events.view(p)
    }
  }
  private lost = (e: Event) => {
    e.preventDefault()
    this.gpuLost = true
    this.events.fault()
  }
  private restored = () => {
    this.gpuLost = false
    this.events.fault()
    this.invalidate()
  }
  private cancel = () => {
    this.gesture = undefined
  }
  private pointerDown = (e: PointerEvent) => {
    this.gesture = e.button === 0 && !this.gizmo?.dragging ? [e.clientX, e.clientY] : undefined
  }
  private pointerUp = (e: PointerEvent) => {
    const start = this.gesture
    this.cancel()
    if (
      !start ||
      this.pending ||
      this.opts?.playing ||
      Math.hypot(start[0] - e.clientX, start[1] - e.clientY) > 5
    )
      return
    const rect = this.canvas.getBoundingClientRect()
    const ray = new THREE.Raycaster()
    ray.setFromCamera(
      new THREE.Vector2(
        ((e.clientX - rect.left) * 2) / rect.width - 1,
        1 - ((e.clientY - rect.top) * 2) / rect.height,
      ),
      this.active,
    )
    const hits = ray.intersectObjects(
      this.library.root.children.filter((o) => o.visible),
      true,
    )
    if (!hits.length) return
    let node = hits[0].object
    while (node.parent && node.parent !== this.library.root) node = node.parent
    for (const [id, obj] of this.library.nodes)
      if (node === obj.root) {
        this.events.select(id)
        return
      }
  }
  private resizeToView = () => {
    if (this.pending || this.disposed) return
    const w = Math.max(this.canvas.clientWidth, 1),
      h = Math.max(this.canvas.clientHeight, 1)
    const scale = Math.min(devicePixelRatio || 1, 2, 2600 / Math.max(w, h), Math.sqrt(3_200_000 / (w * h)))
    this.setSize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)))
    this.invalidate()
  }
  private setSize(width: number, height: number) {
    this.drawSize = [width, height]
    if (this.renderer) this.renderer.setSize(width, height, false)
    else {
      this.canvas.width = width
      this.canvas.height = height
    }
    const aspect = width / height
    this.perspective.aspect = aspect
    this.perspective.updateProjectionMatrix()
    Object.assign(this.ortho, { left: -size * aspect, right: size * aspect, top: size, bottom: -size })
    this.ortho.updateProjectionMatrix()
  }
  private cameraFrom(c: CameraPose, sync = false) {
    const next = c.ortho ? this.ortho : this.perspective
    if (next !== this.active) {
      this.active = next
      this.orbit.object = next
      if (this.gizmo) this.gizmo.camera = next
    }
    this.active.position.fromArray(c.eye)
    this.active.up.set(0, 1, 0)
    this.active.zoom = c.zoom
    this.active.lookAt(...c.target)
    this.active.updateProjectionMatrix()
    this.active.updateMatrixWorld()
    if (sync) {
      this.orbit.target.fromArray(c.target)
      this.orbit.update()
      this.previousCam = c
    }
  }
  fit(selectedOnly = false, view = 'fit') {
    const box = new THREE.Box3()
    for (const [id, node] of this.library.nodes) {
      if (!node.root.visible || (selectedOnly && id !== this.opts?.selected)) continue
      box.expandByObject(node.root)
    }
    const center = box.isEmpty() ? new THREE.Vector3(0, 0.8, 0) : box.getCenter(new THREE.Vector3())
    const radius = box.isEmpty() ? 1.5 : Math.max(0.002, box.getBoundingSphere(new THREE.Sphere()).radius)
    const aspect = Math.min(1, this.perspective.aspect)
    const presets: Record<string, Vec> = {
      front: [0, 0, 1],
      side: [1, 0, 0],
      top: [0, 1, 0.0001],
      perspective: [0.6, 0.32, 1],
    }
    const dir = presets[view]
      ? new THREE.Vector3(...presets[view])
      : this.active.position.clone().sub(this.orbit.target)
    const distance = limit((radius * 1.12) / Math.sin(deg(this.perspective.fov / 2)) / aspect, 0.02, 19990)
    const eye = dir.normalize().multiplyScalar(distance).add(center)
    const ortho = view === 'fit' ? this.active === this.ortho : view !== 'perspective'
    return {
      eye: eye.toArray(),
      target: center.toArray(),
      ortho,
      zoom: ortho ? limit((size * aspect) / (radius * 1.1), 0.001, 1000) : 1,
    }
  }
  private controls(visible: boolean) {
    if (!this.opts || !this.data) return
    const { guides, selected, tool, playing, snap } = this.opts
    this.axes.visible = this.grid.visible = guides && visible && !playing
    this.floor.visible = this.data.floor && this.data.shadows
    this.orbit.enabled = visible && !playing
    if (this.gizmo) {
      const root = this.library.nodes.get(selected)?.root
      if (visible && !playing && tool !== 'orbit' && root?.visible) {
        this.gizmo.setMode(tool)
        this.gizmo.setTranslationSnap(snap ? 0.1 : null)
        this.gizmo.setScaleSnap(snap ? 0.1 : null)
        this.gizmo.setRotationSnap(snap ? deg(15) : null)
        this.gizmo.attach(root)
      } else this.gizmo.detach()
    }
  }
  update(data: SceneData, bank: Bank, opts: Options) {
    if (this.pending || this.disposed) return
    const previous = this.opts
    if (this.data !== data) {
      this.library.sync(data, bank)
      this.scene.environmentIntensity = data.ambient * 0.62
      this.sky.intensity = data.ambient
      this.keyLight.intensity = data.light
      const angle = deg(data.rotation)
      this.keyLight.position.set(Math.sin(angle) * 4.2, 5, Math.cos(angle) * 4.2)
      this.keyLight.castShadow = data.shadows
    }
    this.opts = opts
    this.data = data
    if (!opts.playing) {
      if (previous?.playing) this.library.animate(data, 0, 0)
      if (previous?.playing || this.previousCam !== data.camera) this.cameraFrom(data.camera, true)
    } else if (!previous?.playing) this.start = performance.now()
    this.controls(true)
    this.invalidate()
  }
  private invalidate = () => {
    if (!this.request && !this.pending && !this.disposed && !this.gpuLost)
      this.request = requestAnimationFrame(this.paint)
  }
  private paint = (now: number) => {
    this.request = 0
    const { data, opts } = this
    if (!data || !opts || this.pending || this.disposed || this.gpuLost) return
    if (opts.playing) {
      const dt = (now - this.start) / 1000,
        t = (dt / 6) % 1
      const keyframes = !!data.endCamera || data.items.some((i) => i.end)
      const frame = t
      this.cameraFrom(poseAt(data, frame, !keyframes))
      this.library.animate(data, frame, dt)
      this.invalidate()
    }
    this.draw(false)
  }
  private draw(alpha: boolean) {
    if (this.renderer && this.data) {
      this.renderer.setClearColor(this.data.background, alpha ? 0 : 1)
      this.renderer.render(this.scene, this.active)
    } else if (this.soft && this.data) {
      const ctx = this.soft
      const [w, h] = this.drawSize
      ctx.fillStyle = this.data.background
      ctx.fillRect(0, 0, w, h)
      this.active.updateMatrixWorld()
      const projection = new THREE.Matrix4().multiplyMatrices(
        this.active.projectionMatrix,
        this.active.matrixWorldInverse,
      )
      const vertex = new THREE.Vector3()
      ctx.lineWidth = 0.85 * (devicePixelRatio || 1)
      for (const [id, node] of this.library.nodes) {
        if (!node.root.visible) continue
        const step = Math.max(1, Math.ceil(node.asset.stats.triangles / 10000))
        ctx.strokeStyle = this.opts?.selected === id ? '#e1ba7d' : '#bcbfc7'
        ctx.globalAlpha = 0.6
        eachMesh(node.root, (m) => {
          const mesh = projection.clone().multiply(m.matrixWorld)
          const g = m.geometry,
            points = g.getAttribute('position'),
            index = g.index
          const n = index?.count ?? points.count
          ctx.beginPath()
          for (let i = 0; i + 2 < n; i += 3 * step) {
            for (let j = 0; j <= 3; j++) {
              const p = i + (j % 3)
              vertex.fromBufferAttribute(points, index ? index.getX(p) : p).applyMatrix4(mesh)
              if (vertex.z < -1 || vertex.z > 1) break
              const x = ((vertex.x + 1) * w) / 2,
                y = ((1 - vertex.y) * h) / 2
              if (!j) ctx.moveTo(x, y)
              else ctx.lineTo(x, y)
            }
          }
          ctx.stroke()
        })
      }
      ctx.globalAlpha = 1
    }
  }
  async render(
    format: 'png' | 'webm' | 'zip',
    width: number,
    height: number,
    alpha: boolean,
    signal: AbortSignal,
    progress: (value: number) => void,
    frames = 24,
  ) {
    const doc = this.data
    if (!doc || !this.gpu || this.pending) throw Error('WebGL 2 non disponibile')
    if (!doc.items.some((i) => i.visible)) throw Error('Mostra almeno un oggetto 3D')
    this.pending = true
    cancelAnimationFrame(this.request)
    this.request = 0
    try {
      this.controls(false)
      this.setSize(width, height)
      if (alpha) this.floor.visible = false
      const draw = (t: number) => {
        if (this.disposed || signal.aborted || this.gpuLost) throw Error('Render interrotto')
        const keys = !!doc.endCamera || doc.items.some((i) => i.end)
        this.cameraFrom(poseAt(doc, t, !keys))
        this.library.animate(doc, t, t * 6)
        this.draw(alpha)
      }
      const still = (t: number) => {
        draw(t)
        return new Promise<Blob>((ok, no) =>
          this.canvas.toBlob((b) => (b ? ok(b) : no(Error('Render interrotto'))), 'image/png'),
        )
      }
      if (format === 'png') return new Uint8Array(await (await still(0)).arrayBuffer())
      if (format === 'zip') return await sequence(frames, still, progress, signal)
      draw(0)
      return await captureWebm(this.canvas, draw, progress, signal)
    } finally {
      this.pending = false
      if (!this.disposed) {
        this.library.animate(doc, 0, 0)
        this.cameraFrom(doc.camera, true)
        this.controls(true)
        this.resizeToView()
      }
    }
  }
  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.request)
    this.resize.disconnect()
    const c = this.canvas
    c.removeEventListener('pointerdown', this.pointerDown)
    c.removeEventListener('pointerup', this.pointerUp)
    c.removeEventListener('pointercancel', this.cancel)
    c.removeEventListener('webglcontextlost', this.lost)
    c.removeEventListener('webglcontextrestored', this.restored)
    this.orbit.dispose()
    this.gizmo?.dispose()
    this.library.dispose()
    this.scene.environment?.dispose()
    this.grid.dispose()
    this.axes.dispose()
    this.floor.geometry.dispose()
    this.floor.material.dispose()
    this.keyLight.shadow.dispose()
    this.renderer?.dispose()
  }
}
