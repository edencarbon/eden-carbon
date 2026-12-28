import { activeChat, api, dialogOpening, inProgress, modal, refresh, route, snapshot, stopping } from '../client'
import type { State } from '../types'
import { speechText } from './speechText'
import { callReply, callTarget, grantFields, sameTarget, type CallRequest, type Turn } from './call'
import { Session, type Selection } from './session'
import type { Grant, Stage } from './signal'

export type Phase = Exclude<Stage, 'ready' | 'checking'> | 'grant' | 'thinking' | 'muting' | 'muted'
export type Activity = { phase: Phase; level: number; seconds: number; caption?: string; muted: boolean }
type Hooks = {
  draftUnchanged: () => boolean
  status: (activity: Activity) => void
  end: (reason?: string, draft?: string) => void
}
const scopeChanged = 'Le impostazioni della chat sono cambiate. Verifica e conferma di nuovo.'
const stopped = 'Attività vocale interrotta'

// One instance per explicit consent. Each turn waits for the previous player
// to release its output before the microphone can be opened again.
export class Conversation {
  private readonly origin = route.get()
  private readonly ids: { project: string; chat: string }
  private readonly profile: string
  private readonly request: CallRequest
  private readonly selection: Selection
  private readonly hooks: Hooks
  private room?: Session
  private turn?: Turn
  private submitting = false
  private closed = false
  private started = false
  private phase: Phase = 'grant'
  private level = 0
  private caption = ''
  private muted = false
  private drain?: Promise<boolean>
  private resumeListening?: () => void
  private clock = 0
  private timeout = 0
  private release?: () => void
  private interruption?: Promise<boolean>
  private cancelWait?: () => void
  private cleanup: Array<() => void> = []

  constructor(s: State, request: CallRequest, selection: Selection, hooks: Hooks) {
    this.ids = { project: s.project, chat: s.chat }
    this.profile = s.profile.id
    this.request = request
    this.selection = selection
    this.hooks = hooks
  }

  private allowed = () => {
    const s = snapshot.get()
    if (this.closed || !s || document.hidden || !document.hasFocus() ||
      s.paused || s.stopped || stopping.get() || modal.get().length ||
      this.origin !== route.get() || this.origin.view !== 'chat' || this.profile !== s.profile.id ||
      this.ids.chat !== s.chat || this.ids.project !== s.project) return false
    if (!this.hooks.draftUnchanged()) return false
    const active = activeChat(s)
    if (active && !this.submitting && active.id !== this.turn?.id) return false
    const chat = s.chats.find((row) => row.id === s.chat)
    if (!chat) return false
    return this.request.mode === 'dictate' ||
      (!chat.draft && !chat.refs.length && (!s.previousManaged || !!s.connection?.active) &&
        sameTarget(this.request.target, callTarget(s)))
  }

  private check = () => {
    if (!this.allowed()) this.end(scopeChanged)
    else if (this.room && !this.room.valid) this.end('Sessione vocale scaduta')
    return !this.closed
  }

  private update = () => {
    if (this.closed) return
    this.hooks.status({
      phase: this.phase, level: this.level, seconds: Math.ceil((this.room?.remainingMs || 0) / 1000),
      caption: this.phase === 'reading' ? this.caption : undefined, muted: this.muted,
    })
  }

  private status = (phase: Stage | 'thinking' | 'muting' | 'muted') => {
    if (this.closed || phase === 'ready' || phase === 'checking') return
    this.phase = phase
    if (phase !== 'reading') this.caption = ''
    this.level = 0
    this.update()
  }

  private watch() {
    // Listen directly to changes, including while React is switching views.
    this.cleanup.push(...[snapshot, route, modal, stopping].map((store) => store.subscribe(this.check)))
    const away = () => this.end()
    const hidden = () => { if (document.hidden) away() }
    const change = () => {
      if (!this.room?.awaitingInitialInput) this.end('I dispositivi audio sono cambiati. Riavvia la sessione.')
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      this.end()
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', away)
    window.addEventListener(dialogOpening, away)
    window.addEventListener('pagehide', away)
    document.addEventListener('visibilitychange', hidden)
    navigator.mediaDevices?.addEventListener('devicechange', change)
    this.cleanup.push(() => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', away)
      window.removeEventListener(dialogOpening, away)
      window.removeEventListener('pagehide', away)
      document.removeEventListener('visibilitychange', hidden)
      navigator.mediaDevices?.removeEventListener('devicechange', change)
    })
  }

  private cancel(turn: Turn) {
    // Even a late receipt belongs to the old chat. Never target a newer job
    // or issue a second cancel after the user stopped it in the task list.
    const known = snapshot.get()?.jobs.find((job) => job.id === turn.id)
    if (known && (!inProgress(known) || known.kind !== 'chat' || known.spec.message !== turn.message)) return
    void api('job.action', { ...this.ids, id: turn.id, action: 'cancel' })
      .then(() => refresh()).catch(() => {})
  }

  end = (reason?: string, draft?: string) => {
    if (this.closed) return
    this.closed = true
    for (const unsubscribe of this.cleanup.splice(0)) unsubscribe()
    window.clearInterval(this.clock)
    window.clearTimeout(this.timeout)
    this.room?.revoke()
    this.release?.()
    this.cancelWait?.()
    this.resumeListening?.()
    if (this.turn) this.cancel(this.turn)
    this.hooks.end(reason, draft)
  }

  mute = () => {
    if (this.request.mode !== 'call' || this.muted || !this.room || !this.check()) return
    if (this.phase === 'listening' || this.phase === 'decoding') {
      // Retire this capture synchronously, including any pending transcription.
      // The next track must wait for both the recorder and the native stop.
      this.muted = true
      this.drain = this.room.stop()
      this.status('muting')
    } else if (['reading','preparing','thinking'].includes(this.phase)) {
      // A sent turn can finish. Prevent the next automatic microphone request.
      this.muted = true
      this.update()
    }
  }

  resume = () => {
    if (this.phase !== 'muted' || !this.resumeListening || !this.check()) return
    this.muted = false
    this.resumeListening()
    this.resumeListening = undefined
  }

  finish = () => {
    if (this.phase === 'listening' && this.check()) this.room?.finish()
  }

  interrupt = () => {
    if (!this.room || this.interruption || !this.release ||
      !['reading', 'preparing'].includes(this.phase) || !this.check()) return
    this.interruption = this.room.stop()
    this.release()
  }

  private reply(turn: Turn): Promise<string> {
    return new Promise((resolve, reject) => {
      let seen = false
      let settled = false
      let retry: number | undefined
      const finish = (text?: string) => {
        if (settled) return
        settled = true
        window.clearTimeout(notSeen)
        window.clearTimeout(retry)
        unsubscribe()
        this.cancelWait = undefined
        if (text) resolve(text)
        else reject(Error('Risposta interrotta. Controlla la chat.'))
      }
      const inspect = () => {
        if (settled || this.turn !== turn) return
        const s = snapshot.get()
        if (!s || this.closed) return finish()
        const result = callReply(s, turn)
        if (result.state === 'missing') {
          // A job removed after queued/running should not leave the call
          // waiting until permission expires or play a later unrelated reply.
          if (seen) finish()
          return
        }
        seen = true
        window.clearTimeout(notSeen)
        if (result.state === 'pending') return
        if (result.state === 'done') {
          this.turn = undefined
          finish(result.text)
        } else if (result.state === 'error') finish()
      }
      // A newer refresh can supersede ours and return before publishing the
      // receipt. Give it time to arrive, without timing out running inference.
      const notSeen = window.setTimeout(() => finish(), 10000)
      const unsubscribe = snapshot.subscribe(inspect)
      this.cancelWait = () => finish()
      // Inspect a response that arrived before the receipt. Then read local
      // state again if a final notification is lost. No retry resubmits speech,
      // and the next read is armed only when the previous one has finished.
      const recheck = async () => {
        if (settled || this.turn !== turn || !this.check()) return
        inspect()
        if (settled) return
        try { await refresh() } catch { /* A transient read must not resend or cancel a turn. */ }
        if (settled || this.turn !== turn || !this.check()) return
        inspect()
        if (!settled) retry = window.setTimeout(recheck, seen ? 2200 : 800)
      }
      void recheck()
    })
  }

  private async converse(session: Session) {
    const request = this.request
    while (this.check()) {
      if (this.muted) {
        if (this.drain && !await this.drain) throw Error(stopped)
        this.drain = undefined
        if (!this.check()) return
        await new Promise<void>(resolve => {
          this.resumeListening = resolve
          this.status('muted')
        })
        if (!this.check()) return
      }
      let text = ''
      await session.record(this.selection, true, (value) => { text = value.trim() }, request.mode === 'call')
      if (!this.check()) return
      if (this.muted) continue
      if (!text) throw Error('Non ho rilevato la voce')
      if (request.mode === 'dictate') return this.end(undefined, text)

      this.status('thinking')
      this.submitting = true
      try {
        this.turn = await session.callTurn(request.target)
      } finally {
        this.submitting = false
      }
      if (this.closed) return this.cancel(this.turn)
      if (!this.check()) return
      const response = await this.reply(this.turn)
      if (!this.check()) return
      const skip = new Promise<void>((resolve) => { this.release = resolve })
      try {
        const spoken = session.read(this.selection, speechText(response, this.selection.language))
        if (!spoken) throw Error('Lettura non disponibile con questa voce')
        await Promise.race([spoken, skip])
      } finally {
        this.release = undefined
      }
      if (this.interruption) {
        const acknowledged = await this.interruption
        this.interruption = undefined
        if (!acknowledged) throw Error(stopped)
      }
    }
  }

  async start() {
    if (this.started || !this.check()) return
    this.started = true
    this.watch()
    const started = performance.now()
    const fields = grantFields(this.request)
    this.update()
    try {
      const grant = await api<Grant>('voice.begin', { ...this.ids, ...fields })
      if (!this.check()) {
        void api('voice.revoke', { ...this.ids, session: grant.session }).catch(() => {})
        return
      }
      this.room = new Session(this.ids.project, grant, { input: true, output: fields.output }, {
        inScope: this.allowed,
        status: this.status,
        level: (meter) => { this.level = meter.level; this.update() },
        caption: value => {
          if (this.closed) return
          this.caption = value
          this.update()
        },
        timing: () => {},
      }, started, this.ids.chat)
      if (!this.check()) return
      this.timeout = window.setTimeout(() => this.end('Sessione vocale scaduta'), this.room.remainingMs)
      this.clock = window.setInterval(() => { if (this.check()) this.update() }, 1000)
      await this.converse(this.room)
    } catch (error) {
      this.end(error instanceof Error ? error.message : String(error || stopped))
    }
  }
}
