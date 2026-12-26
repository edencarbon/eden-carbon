import { api, refresh, fail } from '../../client'
import {
  blank,
  INVALID,
  MAX_SOURCE,
  SAVE_LIMIT,
  validateSheet,
  wirePrefix,
  type FileState,
  type Scene,
  type Sheet,
} from './model.ts'
import { openStock, type Stock } from './raster.ts'
import type { ObjectRow } from '../../types'

export type Content = Scene & { images: Stock; name: string }
export type Recovery = { data: unknown; at: number }
type SessionView = Content &
  FileState & { dirty: boolean; undo: boolean; redo: boolean; draft: boolean; warning: string; busy: boolean }
export function fits(sheet: Sheet) {
  // Mirror the SQLite IPC size budget, leaving room for the draft envelope.
  if (Object.values(sheet.sources).reduce((sum, url) => sum + url.length, 0) > 7_990_000) return false
  return new TextEncoder().encode(JSON.stringify(sheet)).length < 7_990_000
}
export function packageTitle(name: string) {
  return wirePrefix + name.trim().slice(0, 48)
}
export const unpack = (name: string) => name.slice(wirePrefix.length)
export function humanMessage(err: unknown) {
  return err instanceof Error ? err.message : String(err)
}
const historySize = (pages: Content[]) => {
  const refs = new Map<string, number>()
  for (const entry of pages)
    for (const [id, source] of entry.images)
      if (!refs.has(id))
        refs.set(id, source.naturalWidth * source.naturalHeight * 4 + (entry.sheet.sources[id]?.length || 0))
  return [...refs.values()].reduce((a, b) => a + b, 0)
}
const inFlight = new Map<string, Promise<void>>()
const prune = (sheet: Sheet, stock: Stock) => {
  const keys = new Set(Object.keys(sheet.sources))
  return new Map([...stock].filter(([key]) => keys.has(key)))
}
const recipe = (view: Content): Content => ({
  selection: view.selection,
  sheet: view.sheet,
  images: view.images,
  name: view.name,
})

export class ImageSession {
  private version = 0
  private latest = 0
  private writes: Promise<void> = Promise.resolve()
  private view: SessionView
  private readonly listeners = new Set<() => void>()
  private back: Content[] = []
  private forward: Content[] = []
  private last = ''
  private at = 0
  readonly project: string
  constructor(project: string, name: string) {
    this.project = project
    this.view = {
      sheet: blank(),
      selection: '',
      images: new Map(),
      name,
      rev: 0,
      id: '',
      dirty: false,
      draft: false,
      undo: false,
      redo: false,
      warning: '',
      busy: false,
    }
  }
  get = () => this.view
  subscribe = (listen: () => void) => {
    this.listeners.add(listen)
    return () => {
      this.listeners.delete(listen)
    }
  }
  private update(patch: Partial<SessionView>) {
    this.view = { ...this.view, ...patch, undo: !!this.back.length, redo: !!this.forward.length }
    for (const listener of this.listeners) listener()
  }
  setBusy(state: boolean) {
    this.update({ busy: state })
  }
  select(id: string) {
    this.update({ selection: id })
  }
  private push(list: Content[]) {
    list.push(recipe(this.view))
    if (list.length > 48) list.shift()
    while (list.length > 1 && historySize(list) > MAX_SOURCE * 6) list.shift()
  }
  edit(content: Partial<Content>, group = '') {
    if (this.view.busy) return
    if (!group || group !== this.last || performance.now() - this.at > 700) this.push(this.back)
    this.last = group
    this.at = performance.now()
    this.forward = []
    this.version++
    const page = { ...recipe(this.view), ...content }
    page.images = prune(page.sheet, page.images)
    this.update({ ...page, dirty: true, draft: false, warning: '' })
  }
  travel(forward = false) {
    if (this.view.busy) return
    const to = (forward ? this.forward : this.back).pop()
    if (!to) return
    this.push(forward ? this.back : this.forward)
    this.last = ''
    this.version++
    this.update({ ...to, dirty: true, draft: false, warning: '' })
  }
  private reset(page: Content & FileState, dirty = false) {
    this.last = ''
    this.back = []
    this.forward = []
    this.version++
    this.latest = this.version
    this.update({ ...page, dirty, draft: dirty, warning: '' })
  }
  private queueDraft(data: unknown) {
    const pendingWrites = inFlight.get(this.project) || this.writes
    const run = pendingWrites.then(async () => {
      await api('studio.draft', { project: this.project, type: 'image', data })
    })
    this.writes = run.catch(() => {})
    inFlight.set(this.project, this.writes)
    const pending = this.writes
    void pending.then(() => {
      if (inFlight.get(this.project) === pending) inFlight.delete(this.project)
    })
    return run
  }
  async flush() {
    const rev = this.version
    const { dirty, id, rev: sourceRev, sheet, name } = this.view
    if (!dirty || rev <= this.latest) return
    this.latest = rev
    if (!fits(sheet)) {
      this.update({ warning: SAVE_LIMIT })
      return
    }
    try {
      await this.queueDraft({ id, rev: sourceRev, sheet, name })
      if (rev === this.version) this.update({ draft: true, warning: '' })
    } catch (e) {
      if (rev === this.version) {
        this.latest = rev - 1
        this.update({ warning: humanMessage(e) })
      }
    }
  }
  async findDraft() {
    await inFlight.get(this.project)
    return api<Recovery | null>('studio.recover', { type: 'image', project: this.project })
  }
  async recover(data: unknown) {
    const page = data as { name: string; id: string; rev: number; sheet: unknown }
    if (
      !page ||
      typeof page.name !== 'string' ||
      page.name.length > 48 ||
      typeof page.id !== 'string' ||
      !Number.isInteger(page.rev)
    )
      throw Error(INVALID)
    const sheet = validateSheet(page.sheet)
    const images = await openStock(sheet)
    let id = '',
      rev = 0
    if (/^[a-f\d]{32}$/.test(page.id))
      try {
        const row = await api<ObjectRow>('object.read', { id: page.id, project: this.project })
        if (
          row.kind === 'studio' &&
          row.name.startsWith(wirePrefix) &&
          row.rev === page.rev &&
          row.data?.type === 'image'
        ) {
          id = page.id
          rev = page.rev
        }
      } catch {
        /* Deleted or stale source. The draft can still be saved as a new document. */
      }
    this.reset({ sheet, images, id, rev, name: page.name, selection: sheet.layers.at(-1)?.id || '' }, true)
  }
  async clearDraft() {
    await this.queueDraft(null)
  }
  async create(name: string, w: number, h: number, bg: string) {
    const next = blank(w, h)
    next.background = bg
    await this.clearDraft()
    this.reset({ sheet: next, name, id: '', rev: 0, images: new Map(), selection: '' })
  }
  async open(id: string) {
    const row = await api<ObjectRow>('object.read', { id, project: this.project })
    if (row.kind !== 'studio' || !row.name.startsWith(wirePrefix)) throw Error(INVALID)
    const sheet = validateSheet(row.data)
    const images = await openStock(sheet)
    await this.clearDraft()
    this.reset({
      sheet,
      images,
      id: row.id,
      rev: row.rev,
      name: unpack(row.name),
      selection: sheet.layers.at(-1)?.id || '',
    })
  }
  async restoreVersion(data: unknown) {
    const sheet = validateSheet(data)
    const images = await openStock(sheet)
    this.push(this.back)
    this.forward = []
    this.version++
    this.last = ''
    this.update({ sheet, images, selection: sheet.layers.at(-1)?.id || '', dirty: true, draft: false, warning: '' })
  }
  async save(copy = false) {
    const { sheet, name, id, rev } = this.view
    if (!name.trim()) throw Error('Inserisci un nome')
    if (!fits(sheet)) {
      this.update({ warning: SAVE_LIMIT })
      throw Error(SAVE_LIMIT)
    }
    validateSheet(sheet)
    const title = packageTitle(name)
    const value = await api<{ id: string; rev: number }>('object.save', {
      project: this.project,
      kind: 'studio',
      id: copy ? '' : id,
      rev: copy ? 0 : rev,
      name: title,
      data: sheet,
    })
    this.latest = ++this.version
    this.last = ''
    this.update({ ...value, name: unpack(title), dirty: false, draft: false, warning: '' })
    await this.clearDraft().catch((e) => this.update({ warning: humanMessage(e) }))
    void refresh().catch(fail)
  }
}
