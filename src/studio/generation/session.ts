import type { Clip } from '../media/edit'
import type { Format, Inspection, Options, Progress, RecipeId, Result } from './recipe'

type Method = 'inspect' | 'run' | 'save'
type Job = { request: string; method: Method; cancelling?: boolean; progress?: Progress }
type State = { check?: Inspection; result?: Result; job?: Job; error?: string; notice?: string }
type Bridge = (method: string, args: Record<string, unknown>) => Promise<unknown>
type Saved = { saved: unknown; clip: Clip | null }
type Handles = { ticket?: string; result?: string }

export const errorText = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)) || 'Operazione non riuscita'
export function closeClip(call: Bridge, project: string, clip: Clip) {
  if (typeof clip?.ticket !== 'string' || !clip.ticket) return
  void call('media.close', { project, ticket: clip.ticket }).catch(() => {})
}

// Each Studio tab owns a single request. Late results belong to the old project,
// even if React has mounted another tab or the active project has changed.
export class Session {
  private state: State = {}
  private readonly project: string
  private readonly call: Bridge
  private readonly live: () => boolean
  private readonly listeners = new Set<() => void>()
  private polling?: ReturnType<typeof setInterval>
  private expiry?: ReturnType<typeof setTimeout>

  constructor(project: string, call: Bridge, live: () => boolean) {
    this.project = project
    this.call = call
    this.live = live
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }
  get = () => this.state
  private update(patch: Partial<State>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach(fn => fn())
  }
  private invoke<T>(method: string, args: Record<string, unknown>) {
    return this.call('generation.' + method, { ...args, project: this.project }) as Promise<T>
  }
  private close(handles: Handles) {
    if (handles.ticket || handles.result) void this.invoke('close', handles).catch(() => {})
  }
  private stop(request: string) {
    void this.invoke('cancel', { request }).catch(() => {})
  }
  cancel = () => {
    const { job } = this.state
    if (!job || job.cancelling) return
    clearInterval(this.polling)
    this.update({ job: { ...job, cancelling: true } })
    this.stop(job.request)
  }
  clear = () => {
    clearInterval(this.polling)
    clearTimeout(this.expiry)
    const { job, check, result } = this.state
    if (job && !job.cancelling) this.stop(job.request)
    if (check) this.close({ ticket: check.ticket })
    if (result) this.close({ result: result.result })
    if (Object.keys(this.state).length) {
      this.state = {}
      this.listeners.forEach(fn => fn())
    }
  }
  private async request<T>(
    method: Method,
    args: Record<string, unknown>,
    release: (response: T) => void,
    accept: (response: T) => void,
  ) {
    if (this.get().job || !this.live()) return
    const request = crypto.randomUUID().replaceAll('-', '')
    const job = { request, method }
    const owns = () => this.state.job?.request === request
    this.update({ job, error: undefined, notice: undefined })
    let reading = false
    this.polling = setInterval(async () => {
      if (reading || !owns() || !this.live() || this.state.job?.cancelling) return
      reading = true
      try {
        const progress = await this.invoke<Progress | null>('progress', { request })
        if (progress && owns() && this.live() && !this.state.job?.cancelling)
          this.update({ job: { ...job, progress } })
      } catch {
        // Only the operation may report success or failure.
      } finally { reading = false }
    }, 650)
    try {
      const response = await this.invoke<T>(method, { ...args, request, consent: true })
      if (owns() && !this.state.job?.cancelling && this.live()) accept(response)
      else release(response)
    } catch (error) {
      if (owns() && !this.state.job?.cancelling && this.live()) this.update({ error: errorText(error) })
    } finally {
      if (owns()) {
        clearInterval(this.polling)
        if (this.state.job?.cancelling) this.update({
          notice: method === 'run' ? 'Verifica la coda in ComfyUI. Il lavoro potrebbe continuare.' :
            method === 'save' ? 'Controlla la destinazione. Il file potrebbe essere già stato salvato.' : 'Verifica annullata.',
        })
        this.update({ job: undefined })
      }
    }
  }
  inspect(recipe: RecipeId, port: number, session?: string) {
    if (this.state.check || this.state.result || !Number.isInteger(port) || port < 1024 || port > 65535) return
    const target = session === undefined ? { recipe, port } : { recipe, port, session }
    return this.request<Inspection | null>('inspect', target,
      check => { if (check) this.close({ ticket: check.ticket }) },
      check => {
        if (!check) return
        if (check.recipe !== recipe || check.port !== port) {
          this.close({ ticket: check.ticket })
          this.update({ error: 'Controlla il modello e la porta e ripeti la verifica.' })
          return
        }
        this.expiry = setTimeout(() => {
          if (this.state.check !== check) return
          this.close({ ticket: check.ticket })
          this.update({ check: undefined, notice: session ? 'Verifica scaduta. Controlla di nuovo il modello.' :
            'Verifica scaduta. Seleziona di nuovo la cartella models.' })
        }, 10 * 60 * 1000)
        this.update({ check })
      })
  }
  run(check: Inspection, options: Options) {
    if (!this.live() || this.state.job || check !== this.state.check || !check) return
    clearTimeout(this.expiry)
    this.update({ check: undefined })
    return this.request<Result>('run', { ticket: check.ticket, options, reviewed: true },
      output => { if (typeof output?.result === 'string') this.close({ result: output.result }) },
      output => {
        if (!output || typeof output.result !== 'string' || !output.result ||
            output.recipe !== check.recipe || output.width !== options.width ||
            output.height !== options.height || output.frames !== options.frames ||
            output.fps !== (check.recipe === 'sd15.1' ? 0 : 16)) {
          if (typeof output?.result === 'string') this.close({ result: output.result })
          this.update({ error: 'Formato del risultato inatteso.' })
          return
        }
        this.update({ result: output })
      }).finally(() => this.close({ ticket: check.ticket }))
  }
  async frame(result: Result, index: number) {
    if (!this.live() || result !== this.state.result || !Number.isInteger(index) ||
        index < 0 || index >= result.frames) return
    const png = await this.invoke<string>('frame', { result: result.result, index })
    if (this.live() && result === this.state.result) return png
  }
  async save(result: Result, format: Format, edit: boolean, open: (clip: Clip) => void) {
    if (result !== this.state.result || (edit && format !== 'webm') ||
        (result.frames === 1 ? format !== 'png' : format !== 'webm' && format !== 'zip')) return
    await this.request<Saved | null>('save', { result: result.result, format, edit },
      response => { if (response?.clip) closeClip(this.call, this.project, response.clip) },
      response => {
        if (response === null) return // Windows picker dismissed
        const clip = response?.clip
        if (response?.saved !== true ||
            (clip !== null && (!edit || typeof clip?.ticket !== 'string' || !clip.ticket))) {
          if (clip) closeClip(this.call, this.project, clip)
          this.update({ error: 'Formato del risultato inatteso.' })
          return
        }
        this.update({ notice: edit && !clip
          ? 'WebM salvato. Apri il file in «Modifica video e audio» per montarlo.'
          : 'Copia salvata sul PC.' })
        if (clip) open(clip)
      })
  }
}
