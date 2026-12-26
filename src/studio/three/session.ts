import { api, refresh } from '../../client'
import type { ObjectRow } from '../../types'
import { addSource, assetFor, pivotFor, prepare, release, releaseBank, resources, summary } from './assets.ts'
import type { Bank } from './assets.ts'
import { bad, blank, check, example, freshId, make, objectRef, pack, readScene, rounded } from './model.ts'
import type { Item, SceneData, Source } from './model.ts'

export type Entry = { name: string; id: string; rev: number; scene: SceneData }
export type Draft = { at: number; data: unknown }
export type Revision = { modified: number; rev: number; data: unknown }
type Current = Entry & {
  dirty: boolean
  previous: boolean
  next: boolean
  loading: boolean
  draft?: Draft
  issue?: string
  draftSaved: boolean
}
const writes = new Map<string, Promise<void>>()
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))
function trimResources(bank: Bank, scenes: SceneData[]) {
  const keep = new Set(scenes.flatMap((s) => Object.keys(s.sources)))
  for (const [id, asset] of bank.models)
    if (id.length === 32 && !keep.has(id)) {
      release(asset.model)
      bank.models.delete(id)
    }
  for (const [id, tex] of bank.textures)
    if (!keep.has(id)) {
      tex.dispose()
      bank.textures.delete(id)
    }
}
export class Session {
  private state: Current
  bank = resources()
  private before: Entry[] = []
  private after: Entry[] = []
  private listeners = new Set<() => void>()
  private last = ''
  private lastAt = 0
  private timer = 0
  private generation = 0
  readonly project: string
  private label: (key: string) => string
  constructor(project: string, label: (key: string) => string) {
    this.project = project
    this.label = label
    this.state = {
      name: label('Orbita'),
      scene: example(label),
      id: '',
      rev: 0,
      dirty: false,
      previous: false,
      next: false,
      loading: true,
      draftSaved: false,
    }
    summary(this.state.scene, this.bank)
  }
  get = () => this.state
  subscribe = (cb: () => void) => {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }
  private view(patch: Partial<Current>) {
    this.state = { ...this.state, ...patch, previous: !!this.before.length, next: !!this.after.length }
    this.listeners.forEach((cb) => cb())
  }
  async start(saved?: string) {
    const n = ++this.generation
    this.view({ loading: true })
    try {
      await writes.get(this.project)?.catch(() => {})
      const value = await api<Draft | null>('studio.recover', { type: 'three', project: this.project })
      if (n !== this.generation) return
      if (value) this.view({ draft: value })
      if (saved) {
        const entry = await this.read(saved)
        if (n === this.generation) await this.install(entry, n)
      }
    } catch (error) {
      if (n === this.generation) this.view({ issue: reason(error) })
    } finally {
      if (n === this.generation) this.view({ loading: false })
    }
  }
  private snapshot(): Entry {
    const { name, id, rev, scene } = this.state
    return { name, id, rev, scene }
  }
  private write(draft: Entry | null) {
    const project = this.project
    const prior = writes.get(project)
    const task = (prior ?? Promise.resolve())
      .catch(() => {})
      .then(async () => {
        const data = draft ? { ...draft, scene: pack(draft.scene), type: 'three', version: 1 } : null
        await api('studio.draft', { project, type: 'three', data })
      })
    writes.set(project, task)
    task
      .finally(() => {
        if (task === writes.get(project)) writes.delete(project)
      })
      .catch(() => {})
    return task
  }
  private planDraft() {
    clearTimeout(this.timer)
    const generation = this.generation
    this.timer = window.setTimeout(() => {
      void this.write(this.snapshot())
        .then(() => {
          if (generation === this.generation) this.view({ draftSaved: true })
        })
        .catch((e) => {
          if (generation === this.generation) this.view({ issue: reason(e) })
        })
    }, 1300)
  }
  async dropDraft() {
    await this.write(null)
    this.view({ draft: undefined })
  }
  private async read(id: string): Promise<Entry> {
    const row = await api<ObjectRow>('object.read', { id, project: this.project })
    check(row.kind === 'studio' && row.id === id)
    return { name: row.name, scene: pack(readScene(row.data)), id, rev: row.rev }
  }
  private async install(entry: Entry, n: number, dirty = false) {
    const bank = await prepare(entry.scene)
    if (this.generation !== n) {
      releaseBank(bank)
      return
    }
    this.before = []
    this.after = []
    this.last = ''
    releaseBank(this.bank)
    this.bank = bank
    this.view({ ...entry, dirty, issue: undefined, draftSaved: dirty })
  }
  async load(target: 'draft' | 'blank' | 'example' | { id: string } | { revision: Revision }) {
    if (this.state.loading) return
    if (this.state.dirty && !(typeof target === 'object' && 'revision' in target))
      throw Error('Salva la scena prima di aprirne un’altra')
    const n = ++this.generation
    this.view({ loading: true })
    try {
      if (target === 'draft') {
        const e = objectRef(this.state.draft?.data)
        check(e.type === 'three' && e.version === 1 && typeof e.name === 'string' && e.name.length <= 100)
        check(typeof e.id === 'string' && (!e.id || /^[0-9a-f]{32}$/.test(e.id)) && Number.isInteger(e.rev))
        await this.install(
          { id: e.id, rev: Number(e.rev), name: e.name, scene: pack(readScene(e.scene)) },
          n,
          true,
        )
        this.view({ draft: undefined })
      } else if (target === 'blank' || target === 'example') {
        await this.install(
          {
            id: '',
            rev: 0,
            name: this.label(target === 'blank' ? 'Nuova scena' : 'Orbita'),
            scene: target === 'blank' ? blank() : example(this.label),
          },
          n,
        )
      } else if ('revision' in target) {
        if (this.state.dirty) throw Error('Salva la scena prima di aprirne un’altra')
        await this.install({ ...this.snapshot(), scene: pack(readScene(target.revision.data)) }, n, true)
        this.view({ draftSaved: false })
        this.planDraft()
      } else await this.install(await this.read(target.id), n)
    } finally {
      if (n === this.generation) this.view({ loading: false })
    }
  }
  async save(name: string, copy = false) {
    if (this.state.loading || this.state.draft) return
    const p = this.snapshot()
    if (!name.trim() || name.trim().length > 90 || new TextEncoder().encode(name.trim()).length > 195)
      throw Error('Scegli un nome breve per la scena')
    this.view({ loading: true })
    clearTimeout(this.timer)
    try {
      const saved = await api<{ id: string; rev: number }>('object.save', {
        project: this.project,
        kind: 'studio',
        data: pack(p.scene),
        name: name.trim(),
        id: copy ? '' : p.id,
        rev: copy ? 0 : p.rev,
      })
      this.last = ''
      this.view({ ...saved, name: name.trim(), dirty: false, issue: undefined, draftSaved: false })
      await this.dropDraft()
      await refresh()
    } catch (error) {
      if (this.state.dirty) this.planDraft()
      throw error
    } finally {
      this.view({ loading: false })
    }
  }
  edit(patch: Partial<SceneData>, group = '') {
    if (this.state.loading || this.state.draft) return
    const scene = { ...this.state.scene, ...patch }
    const used = new Set(scene.items.flatMap((it) => [it.asset, it.finish.map]))
    scene.sources = Object.fromEntries(Object.entries(scene.sources).filter(([id]) => used.has(id)))
    const bytes = Object.values(scene.sources).reduce(
      (sum, src) => sum + src.data.length + (src.mtl?.length ?? 0),
      0,
    )
    if (bytes > 6_850_000 || scene.items.length > 64) throw bad()
    summary(scene, this.bank)
    const now = performance.now()
    if (!group || group !== this.last || now - this.lastAt > 650)
      this.before = [...this.before.slice(-31), this.snapshot()]
    this.last = group
    this.lastAt = now
    this.after = []
    // Shared immutable source data appears only once per history entry. Release
    // assets when their last reference drops out of both undo stacks.
    let cost = 0
    for (const [id, asset] of this.bank.models) if (id.length === 32) cost += asset.stats.bytes
    cost += this.bank.textures.size * 16_777_216
    if (cost > 145_000_000) this.before = []
    trimResources(this.bank, [scene, ...this.before.map((row) => row.scene)])
    ++this.generation
    this.view({ scene, dirty: true, draftSaved: false, issue: undefined })
    this.planDraft()
  }
  patch(id: string, patch: Partial<Item>, group = '') {
    this.edit(
      { items: this.state.scene.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) },
      group ? id + group : '',
    )
  }
  undo(redo = false) {
    if (this.state.loading || this.state.draft) return
    const saved = (redo ? this.after : this.before).pop()
    if (!saved) return
    ;(redo ? this.before : this.after).push(this.snapshot())
    this.last = ''
    ++this.generation
    this.view({ scene: saved.scene, dirty: true, draftSaved: false, issue: undefined })
    this.planDraft()
  }
  async insert(src: Source, name: string, current?: Item) {
    if (this.state.loading || this.state.draft) return
    const token = ++this.generation
    const key = freshId()
    this.view({ loading: true })
    try {
      await addSource(this.bank, key, src)
      if (token !== this.generation) {
        releaseBank(this.bank)
        return
      }
      this.view({ loading: false })
      const { scene, dirty, id } = this.state
      if (src.format === 'png' || src.format === 'jpg') {
        if (!current) throw bad()
        this.edit({
          sources: { ...scene.sources, [key]: src },
          items: scene.items.map((it) =>
            it.id === current.id
              ? { ...it, original: false, finish: { ...it.finish, color: '#ffffff', map: key } }
              : it,
          ),
        })
        return current.id
      }
      const item = make('asset', name.slice(0, 90), { asset: key })
      item.position = pivotFor(assetFor(this.bank, item), 'center').toArray().map(rounded) as Item['position']
      const reset = !id && !dirty
      this.edit(
        { sources: { ...scene.sources, [key]: src }, items: [...(reset ? [] : scene.items), item] },
        'insert' + item.id,
      )
      return item.id
    } catch (e) {
      trimResources(this.bank, [
        this.state.scene,
        ...this.before.map((row) => row.scene),
        ...this.after.map((row) => row.scene),
      ])
      throw e
    } finally {
      if (this.generation === token) this.view({ loading: false })
    }
  }
  dispose() {
    ++this.generation
    clearTimeout(this.timer)
    if (this.state.dirty && !this.state.loading) void this.write(this.snapshot()).catch(() => {})
    releaseBank(this.bank)
  }
}
