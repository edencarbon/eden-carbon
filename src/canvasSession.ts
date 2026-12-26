import { readBoard, type Board } from './canvasData.ts'

export type Page = { name: string; data: Board }
export type SavedPage = Page & { id: string; rev: number }
export type Persist = (page: SavedPage) => Promise<{ id: string; rev: number }>
export type CanvasState = SavedPage & {
  dirty: boolean
  saving: boolean
  error: string
  back: boolean
  forward: boolean
}
export function blankPage(name: string): SavedPage {
  return { id: '', rev: 0, name, data: { nodes: [], edges: [] } }
}
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const clean = (page: Page) => ({ name: page.name, data: page.data })

// One writer for each open project. When input arrives during an IPC write, only
// the most recent snapshot is queued and it gets the returned revision number.
export class CanvasSession {
  private view: CanvasState
  private write: Persist
  private past: Page[] = []
  private future: Page[] = []
  private group = ''
  private last = 0
  private observers = new Set<() => void>()
  private task?: Promise<void>
  private generation = 0

  constructor(initial: SavedPage, write: Persist) {
    this.view = { ...initial, dirty: false, saving: false, error: '', back: false, forward: false }
    this.write = write
  }
  subscribe = (fn: () => void) => {
    this.observers.add(fn)
    return () => {
      this.observers.delete(fn)
    }
  }
  get = () => this.view
  private update(patch: Partial<CanvasState>) {
    this.view = { ...this.view, ...patch, back: !!this.past.length, forward: !!this.future.length }
    this.observers.forEach((fn) => fn())
  }
  open(page: SavedPage, imported = false) {
    if (this.view.saving || this.view.dirty) throw Error('Salva le modifiche prima di continuare.')
    const data = readBoard(page.data)
    this.past = []
    this.future = []
    this.group = ''
    this.generation++
    this.update({ ...page, data, dirty: imported, error: '' })
  }
  edit(patch: Partial<Page>, group = '') {
    if (!group || this.group !== group || (!group.startsWith('drag:') && Date.now() - this.last > 850)) {
      this.past = [...this.past.slice(-39), clean(this.view)]
    }
    this.last = Date.now()
    this.group = group
    this.future = []
    this.generation++
    this.update({ ...patch, dirty: true, error: '' })
  }
  history(forward = false) {
    const stack = forward ? this.future : this.past,
      page = stack.pop()
    if (!page) return
    const to = forward ? this.past : this.future
    to.push(clean(this.view))
    this.group = ''
    this.generation++
    this.update({ ...page, dirty: true, error: '' })
  }
  // Creating a copy is a recovery path after an optimistic revision conflict.
  fork(name: string) {
    if (this.view.saving) throw Error('Salvataggio in corso')
    this.generation++
    this.update({ id: '', rev: 0, name, error: '', dirty: true })
  }
  async save(): Promise<void> {
    if (this.task) {
      await this.task
      if (this.view.dirty) return this.save()
      return
    }
    if (!this.view.dirty) return
    this.task = this.drain()
    try {
      await this.task
    } finally {
      this.task = undefined
    }
  }
  private async drain() {
    this.update({ saving: true })
    try {
      while (this.view.dirty) {
        const { id, rev, data, name } = this.view,
          step = this.generation
        if (!name.trim() || new TextEncoder().encode(name.trim()).length > 200)
          throw Error('Scegli un nome più breve per il Canvas.')
        const result = await this.write({ id, rev, name: name.trim(), data: readBoard(data) })
        this.update({ ...result, dirty: step !== this.generation, error: '' })
      }
    } catch (e) {
      this.update({ error: message(e) })
      throw e
    } finally {
      this.update({ saving: false })
    }
  }
}
