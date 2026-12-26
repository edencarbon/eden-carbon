import type { Action, Host, Invitation } from './protocol'
import { acceptsPassword, endpoint, idOK } from './protocol.ts'

type Mutation = Action['method'] | 'start' | 'stop' | 'invite' | 'cancelInvite' | 'revoke'
type State = { host?: Host; invite?: Invitation; busy?: Mutation; error?: string; stale?: boolean }
type Bridge = (method: string, args: Record<string, unknown>) => Promise<unknown>

// Only user-facing native diagnostics may reach the rendered panel. Bridge or
// platform errors can include arguments or file paths and are never reflected.
const diagnostics = new Set([
  'Controlla i parametri di EDEN Remote',
  'Sblocca Windows e verifica progetto, pausa e modalità offline',
  'Questa sessione di EDEN Remote non è più attiva',
  'Richiesta scaduta o già gestita',
  'Controlla e conferma i dati sul PC',
  'EDEN Remote è già attivo o in fase di avvio',
  'Avvio di EDEN Remote non riuscito. Verifica indirizzo, porta e certificato',
  'Scegli un certificato PFX o P12 locale valido e verifica la password',
  'Scegli 127.0.0.1 o un indirizzo IPv4 privato di questo PC',
  'Seleziona almeno un permesso richiesto dal dispositivo',
  'Scegli un lavoro locale idoneo e verifica il suo stato',
  'Scegli un modello locale installato con almeno 4096 token di contesto',
  'La risposta è cambiata. Controllala sul PC prima di condividerla',
  'Revoca un dispositivo prima di aggiungerne un altro',
  'Crea un nuovo codice di abbinamento.',
])

// Private to one mounted project. The listener remains under host control when
// leaving the page. A code is shown once and withdrawn when the view is left.
export class Panel {
  private readonly project: string
  private readonly call: Bridge
  private readonly changed: () => void
  private readonly listeners = new Set<() => void>()
  private epoch = 0
  private sequence = 0
  private mounted = false
  private timer?: ReturnType<typeof setTimeout>
  private state: State = {}
  constructor(project: string, call: Bridge, changed: () => void) {
    this.project = project
    this.call = call
    this.changed = changed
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
  private invoke(method: Mutation | 'status', args: Record<string, unknown> = {}) {
    return this.call('remote.' + method, { ...args, project: this.project })
  }
  mount = () => {
    this.mounted = true
    this.epoch++
    void this.read()
    return () => {
      this.mounted = false
      this.epoch++
      this.sequence++
      clearTimeout(this.timer)
      if (this.state.invite && this.state.busy !== 'cancelInvite') this.release('cancelInvite')
      this.state = {}
    }
  }
  private release(method: 'stop' | 'cancelInvite') {
    void this.invoke(method).catch(() => {}).finally(this.changed)
  }
  read = async (keepError = false) => {
    if (!this.mounted || this.state.busy) return
    clearTimeout(this.timer)
    const sequence = ++this.sequence
    try {
      const host = await this.invoke('status') as Host
      if (sequence !== this.sequence || !this.mounted) return
      const issued = this.state.invite
      const invite = issued && host.running && host.pairing?.expires === issued.expires &&
        issued.expires > Date.now() ? issued : undefined
      this.update({ host, invite, stale: false, error: keepError ? this.state.error : undefined })
      if (host.running) this.timer = setTimeout(() => { void this.read(true) }, 2800)
    } catch {
      if (sequence !== this.sequence || !this.mounted) return
      // An unknown state is never represented as a stopped host.
      if (this.state.invite) this.release('cancelInvite')
      this.update({ host: undefined, invite: undefined, stale: true, error: 'Impossibile verificare lo stato di EDEN Remote.' })
    }
  }
  private async mutate(method: Mutation, args: Record<string, unknown> = {}) {
    if (!this.mounted || this.state.busy) return
    if (method !== 'stop' && (!this.state.host || this.state.stale)) return
    const epoch = this.epoch
    clearTimeout(this.timer)
    this.sequence++
    this.update({ busy: method, error: undefined })
    try {
      const pending = this.invoke(method, args)
      if (method === 'start') args.password = ''
      const value = await pending
      if (epoch !== this.epoch || !this.mounted) {
        if (method === 'invite' && value) this.release('cancelInvite')
        if (method === 'start' && value) this.release('stop')
        return
      }
      if (method === 'invite') {
        const issued = value as Invitation
        if (!issued || !idOK(issued.code) || issued.expires <= Date.now()) {
          this.release('cancelInvite')
          throw Error('Crea un nuovo codice di abbinamento.')
        }
        this.update({ invite: issued })
      } else if (method === 'start' && value) {
        this.update({ host: value as Host })
      } else if (method === 'cancelInvite' || method === 'stop') {
        this.update({ invite: undefined })
      }
    } catch (error) {
      if (epoch === this.epoch && this.mounted) {
        const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
        this.update({ error: diagnostics.has(message) ? message : 'Richiesta remota non riuscita', invite: undefined })
      }
    } finally {
      this.changed()
      if (epoch === this.epoch && this.mounted) {
        this.update({ busy: undefined, stale: true })
        await this.read(true)
      }
    }
  }
  start(ip: string, port: string, password: string, consent: boolean) {
    const target = endpoint(ip, port)
    if (!consent || !target || !acceptsPassword(password) || this.state.host?.running) return
    return this.mutate('start', { ...target, password, consent: true, keyNotice: true })
  }
  stop = () => this.mutate('stop')
  invite = () => {
    if (!this.state.host?.running || this.state.host.pairing) return
    return this.mutate('invite', { consent: true })
  }
  cancelInvite = () => this.mutate('cancelInvite')
  revoke(id: string) {
    if (idOK(id) && this.state.host?.sessions.some(device => device.id === id))
      return this.mutate('revoke', { session: id })
  }
  submit(action: Action) {
    if (action.method === 'pair' || action.method === 'decide' || action.method === 'reply')
      return this.mutate(action.method, action.args)
  }
}
