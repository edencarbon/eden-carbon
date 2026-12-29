import { useEffect, useRef, useState } from 'react'
import { acceptChoice, confirmedFields, pendingSwitch } from './model-memory/chatSession'
import { useVoiceUpdate } from './voice/useVoiceUpdate'
import { VoiceCheckHint, VoiceSetup, voiceInventoryError } from './voice/VoiceSetup'
import { canUseSpeech, needsVoiceCheck, reviewedSpeech } from './setup/voice-recheck'
import { speechText } from './voice/speechText'
import { openVoiceModelRoute, voiceModelRoute } from './voice/modelRoute'
import {
  ArrowRight,
  Check,
  Clock3,
  Mic,
  MicOff,
  Phone,
  RefreshCw,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react'
import {
  action,
  activeChat,
  api,
  chunks,
  dialogOpening,
  modal,
  open,
  current,
  getChat,
  go,
  inProgress,
  refresh,
  route,
  snapshot,
  stopping,
  useStateData,
} from './client'
import { Button, PageHead, Select } from './ui'
import { language, languages, localTitle, tr } from './i18n'
import type { State } from './types'
import type { ServicePreview } from './chatcontext/ConversationPreview'
import { Session, type Measurements } from './voice/session'
import { callTarget, selectSpeech, type Turn } from './voice/call'
import { DeviceControls, ResponseTime, useVoiceDevices } from './voice/Devices'
import { type Grant, type Inventory, type Meter, type Stage } from './voice/signal'
import './voice.css'

const phases: Record<Stage, string> = {
  ready: 'Microfono spento',
  asking: 'In attesa del microfono',
  listening: 'Microfono attivo',
  decoding: 'Trascrizione sul PC',
  preparing: 'Preparazione della voce',
  reading: 'Lettura in corso',
  checking: 'Prova audio in memoria',
}
const clock = (s: number) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
const message = (e: unknown) => tr(e instanceof Error ? e.message : String(e))
const locale = (locale: string) => languages.find(([code]) => code === locale)?.[1] || locale
const emptyMeter: Meter = { ms: 0, level: 0 }
const supportsCapture = () => !!navigator.mediaDevices?.getUserMedia && !!window.AudioWorkletNode

// Only EDEN's own local Basalt instance may receive a reviewed transcript.
// A manual connector can use the same engine name or loopback address.
function voiceTarget(s: State) {
  const target = callTarget(s)
  return target && { name: target.label, id: target.model, binding: target.connection || '' }
}

function VoiceWorkspace({ s }: { s: State }) {
  const { project, chat } = s
  const [inventory, inventorySet] = useState<Inventory>()
  const [error, warn] = useState(''),
    [loading, wait] = useState(false)
  const [readerChoice, selectReader] = useState(''),
    [engineChoice, selectRecognizer] = useState('')
  const [lang, localize] = useState(language)
  const [rate, setRate] = useState(0),
    [volume, setVolume] = useState(85)
  const [starting, setStarting] = useState(false)
  const pendingGrant = useRef(false)
  const pendingPreview = useRef<(() => boolean) | undefined>(undefined)
  const inventoryRequest = useRef(0)
  const review = useRef({})
  const [read, enableRead] = useState(false),
    [listen, enableListen] = useState(false)
  const [autoEnd, detect] = useState(true),
    [session, opened] = useState<Session>()
  const owner = useRef<Session | undefined>(undefined)
  const devices = useVoiceDevices(session, warn)
  const [seconds, remaining] = useState(0)
  const [stage, setStage] = useState<Stage>('ready')
  const [meter, level] = useState(emptyMeter),
    [caption, subtitle] = useState('')
  const [timing, timings] = useState<Measurements>({})
  const [draft, write] = useState('')
  const draftField = useRef<HTMLTextAreaElement>(null)
  const [diagnosis, report] = useState<{ text: string; source: string }>()
  const [response, answer] = useState<Turn>()
  const [queued, setQueued] = useState(false)
  const [recovering, setRecovering] = useState(false)
  const jobRef = useRef<Turn | undefined>(undefined),
    revision = useRef(0),
    alive = useRef(true)
  type HoldTrigger = `pointer:${number}` | `key:${string}`
  const hold = useRef<HoldTrigger | null>(null)
  const heading = useRef<HTMLElement>(null)
  const setupHeading = useRef<HTMLHeadingElement>(null)
  const readFrom = useRef<HTMLButtonElement | null>(null)
  const partial = chunks.use()
  const job = response && s.jobs.find((j) => j.id === response.id && j.kind === 'chat' && j.spec.message === response.message)
  const visible = !!job
  const active = !!job && inProgress(job)
  const generated = job && s.messages.find((m) => m.id === response?.message && m.role === 'assistant')
  const text = job && active ? partial[job.id] || '' : generated?.text || ''
  const busy = stage !== 'ready'
  const voices = inventory?.engines.filter((x) => x.mode === 'voice') || []
  const recognizers = inventory?.engines.filter((x) => x.mode === 'dictation') || []
  // An installed Windows engine is not a request to change language. Use
  // recommendations until the user picks a specific reader or recognizer.
  const availableSpeech = inventory && selectSpeech(inventory, lang, engineChoice)
  const reader = voices.find((e) => e.id === readerChoice)?.id || availableSpeech?.reader || ''
  const recognizer = recognizers.find((e) => e.id === engineChoice)?.id || availableSpeech?.recognizer || ''
  const selected = recognizers.find((r) => r.id === recognizer)
  const options = { reader, recognizer, language: lang, rate, input: devices.input, output: devices.output, volume }
  const authorized = !!session
  const configureVoice = !authorized && availableSpeech && (!availableSpeech.reader || !availableSpeech.recognizer)
  const checkNeeded = !!inventory && needsVoiceCheck(s.profile.id)
  useVoiceUpdate(s, !starting && !authorized && !busy, () => { void load() })
  function changeLanguage(id: string) {
    const code = languages.find(([key]) => key === id)?.[0]
    if (!code || !inventory || code === lang) return
    localize(code)
    if (!voices.some((e) => e.lang === code && e.id === readerChoice)) selectReader('')
    if (engineChoice !== 'whisper') selectRecognizer('')
    const next = selectSpeech(inventory, code)
    if (!next.reader) enableRead(false)
    if (!next.recognizer) enableListen(false)
  }
  function changeRecognizer(id: string) {
    changeLanguage(recognizers.find((e) => e.id === id)?.lang || lang)
    selectRecognizer(id)
  }
  const micReady = supportsCapture()
  useEffect(() => {
    if (!authorized && !micReady) enableListen(false)
  }, [authorized, micReady])
  const voice = voices.find((x) => x.id === reader)
  const matchingLocale =
    voice?.lang === (selected?.lang || lang) && languages.some(([code]) => code === voice.lang)
  const target = voiceTarget(s)
  const nextModel = !target && !authorized ? voiceModelRoute(s) : undefined
  const sendAllowed =
    !!session?.valid &&
    !s.stopped &&
    !s.paused &&
    !!target &&
    !activeChat(s) &&
    !getChat(s).draft &&
    !getChat(s).refs.length
  const title = localTitle(getChat(s).title)
  const model = target?.name
  const receiving = stage === 'listening' || stage === 'asking'
  const jobBusy = active || queued || recovering
  const status = starting ? 'Autorizzazione in corso' : jobBusy && !busy ? 'Risposta locale in corso' : phases[stage]
  const toRead = (session?.rights.output ?? read) && !!reader
  const canListen = (session?.rights.input ?? (micReady && listen)) && !!recognizer
  const voiceState = s.stopped ? 'Non disponibile' : s.paused ? 'In pausa'
    : loading ? 'Verifica in corso' : !inventory ? (error ? 'Verifica non riuscita' : 'Da verificare') : undefined
  const availability = (present: boolean) => tr(voiceState || (present ? 'Disponibile' : 'Da configurare'))
  // Chat reviews its own language, model and permissions. This page can
  // explain missing prerequisites, but it never grants access for a call.
  function callStatus() {
    if (voiceState) return voiceState
    if (!micReady) return 'Acquisizione audio non disponibile su questo PC'
    if (!availableSpeech?.recognizer) return availableSpeech?.reader
      ? 'Per chiamare, configura la dettatura in {language}.'
      : 'Per parlare in {language} servono sia la dettatura sia una voce di lettura.'
    if (!availableSpeech.reader) return 'Puoi già dettare. Per chiamare, aggiungi una voce di lettura in {language}.'
    if (activeChat(s)) return 'Attendi la fine della risposta in chat.'
    if (s.connection?.pending) return 'Attendi la fine dell’operazione in corso'
    if (!target) return s.connection?.active ? 'Disconnetti il servizio collegato per usare la chat locale.' : 'Modello richiesto'
    if (s.previousManaged && !s.connection?.active) return 'Basalt è scollegato. Conferma il modello prima di avviare la chiamata.'
    if (getChat(s).draft || getChat(s).refs.length) return 'Completa prima la bozza esistente nella chat.'
    return 'Chiamata disponibile in {language}.'
  }
  async function load() {
    if (pendingGrant.current || owner.current) return
    const serial = ++inventoryRequest.current
    const valid = () => alive.current && inventoryRequest.current === serial
    wait(true)
    warn('')
    try {
      const next = reviewedSpeech(s.profile.id, await api<Inventory>('voice.inventory', { project, chat }))
      if (!valid()) return
      inventorySet(next)
      const preferred = selectSpeech(next, lang, engineChoice)
      if (!preferred.reader && !next.engines.some((e) => e.mode === 'voice' && e.id === readerChoice))
        enableRead(false)
      if (!preferred.recognizer && !next.engines.some((e) => e.mode === 'dictation' && e.id === engineChoice))
        enableListen(false)
    } catch (e) {
      if (valid()) {
        inventorySet(undefined)
        selectReader('')
        selectRecognizer('')
        enableListen(false)
        enableRead(false)
        warn(message(e))
      }
    } finally {
      if (valid()) wait(false)
    }
  }
  function cancelTurn(turn: Turn, detached = false) {
    const known = snapshot.get()?.jobs.find((j) => j.id === turn.id)
    if (known && (!inProgress(known) || known.kind !== 'chat' || known.spec.message !== turn.message)) return
    // The receipt can precede the very first snapshot of this job. Always
    // cancel in its original chat, never the chat that happens to be open.
    const args = { id: turn.id, project, chat, action: 'cancel' }
    if (detached) {
      // The old job may already have finished. Do not surface its errors to
      // a replacement session or project. Refresh even if it won that race.
      void api('job.action', args).catch(() => {}).then(refresh).catch(() => {})
    } else void action('job.action', args)
  }
  function cancelJob() {
    const turn = jobRef.current
    if (!turn) return
    jobRef.current = undefined
    setRecovering(false)
    answer(undefined)
    cancelTurn(turn, !owner.current)
  }
  function discardPreview() {
    if (!pendingPreview.current) return
    pendingPreview.current = undefined
    setQueued(false)
  }
  function cancel() {
    if (pendingGrant.current) return revoke()
    ++revision.current
    pendingPreview.current = undefined
    timings({})
    hold.current = null
    owner.current?.stop()
    cancelJob()
    setQueued(false)
  }
  function revoke() {
    ++revision.current
    pendingGrant.current = false
    pendingPreview.current = undefined
    readFrom.current = null
    setStarting(false)
    // The global confirmation contains the full review text. Do not leave it
    // behind when hiding the window, expiring the session or changing projects.
    const dialogs = modal.get()
    const keep = dialogs.filter((entry) => entry.name !== 'confirm' || entry.data?.voiceRef !== review.current)
    if (keep.length !== dialogs.length) modal.set(keep)
    hold.current = null
    owner.current?.revoke()
    owner.current = undefined
    cancelJob()
    setQueued(false)
    opened(undefined)
    enableRead(false)
    enableListen(false)
    devices.clear()
    level(emptyMeter)
    subtitle('')
    write('')
    timings({})
    report(undefined)
    answer(undefined)
    warn('')
  }
  // Route and project can change before React unmounts a suspended view.
  function inScope() {
    const now = current()
    return alive.current && !document.hidden && !stopping.get() && route.get().view === 'voice' &&
      now?.profile.id === s.profile.id && now.project === project && now.chat === chat && !now.stopped && !now.paused
  }
  async function begin() {
    // Capture support can disappear between selecting dictation and granting access.
    const rights = { input: canListen && supportsCapture(), output: toRead }
    if (canListen && !rights.input) enableListen(false)
    if ((!rights.output && !rights.input) || !inScope() || !document.hasFocus() || modal.get().length ||
      !inventory || loading || pendingGrant.current || owner.current ||
      !canUseSpeech(s.profile.id, rights.input ? recognizer : '', rights.output ? reader : '')) return
    const token = ++revision.current
    const requestedAt = performance.now()
    warn('')
    pendingGrant.current = true
    setStarting(true)
    try {
      const result = await api<Grant>('voice.begin', { project, chat, consent: true, ...rights })
      if (token !== revision.current || !inScope() || !document.hasFocus() || performance.now() - requestedAt >= result.seconds * 1000) {
        void api('voice.revoke', { project, chat, session: result.session }).catch(() => {})
        return
      }
      const room = new Session(project, result, rights, {
        inScope,
        status: (stage) => {
          if (stage === 'ready') hold.current = null
          setStage(stage)
        },
        level,
        caption: subtitle,
        timing: (key, value) => timings((prev) => ({ ...prev, [key]: value })),
      }, requestedAt, chat)
      owner.current = room
      opened(room)
      remaining(Math.ceil(room.remainingMs / 1000))
    } catch (e) {
      if (alive.current && token === revision.current) warn(message(e))
    } finally {
      if (token === revision.current) {
        pendingGrant.current = false
        setStarting(false)
      }
    }
  }
  useEffect(() => {
    alive.current = true
    void load()
    const hidden = () => {
      if (document.hidden) revoke()
    }
    const keyboard = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) cancel()
    }
    const blur = () => {
      if (pendingGrant.current) return revoke()
      // The result contains the full transcript. It must not open over
      // another task, even if the user returns before the response arrives.
      discardPreview()
      // Another app can take focus while this window is still visible on a
      // second display. Retire queued speech as well as an audible phrase.
      // Keep the draft and the session, but require a new click to play.
      if (owner.current?.device?.kind === 'output') {
        readFrom.current = null
        void owner.current.stop()
        return
      }
      if (hold.current || owner.current?.device?.kind === 'input') {
        hold.current = null
        owner.current?.stop()
        warn(tr('Dettatura interrotta. Torna nella finestra e riavviala quando vuoi.'))
      }
    }
    const unsubscribe = route.subscribe(() => {
      discardPreview()
      if (route.get().view !== 'voice' && (pendingGrant.current || owner.current)) revoke()
    })
    const unsubscribeStop = stopping.subscribe(() => {
      if (stopping.get() && (pendingGrant.current || owner.current)) revoke()
    })
    const unsubscribeScope = snapshot.subscribe(() => {
      if ((pendingGrant.current || owner.current) && !inScope()) return revoke()
      if (pendingPreview.current && !pendingPreview.current()) discardPreview()
    })
    const unsubscribeModal = modal.subscribe(() => {
      // The command palette and Help can cover an active microphone without
      // blurring the application window. Require a fresh click to record.
      if (modal.get().length) blur()
    })
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', revoke)
    window.addEventListener('keydown', keyboard)
    window.addEventListener('blur', blur)
    window.addEventListener(dialogOpening, blur)
    return () => {
      alive.current = false
      inventoryRequest.current++
      unsubscribe()
      unsubscribeStop()
      unsubscribeScope()
      unsubscribeModal()
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', revoke)
      window.removeEventListener('keydown', keyboard)
      window.removeEventListener('blur', blur)
      window.removeEventListener(dialogOpening, blur)
      revoke()
    }
  }, [])
  useEffect(() => {
    if (s.stopped || s.paused) revoke()
  }, [s.stopped, s.paused])
  useEffect(() => {
    if (!session) return
    const tick = () => {
      if (owner.current !== session) return
      if (!session.valid) revoke()
      else remaining(Math.ceil(session.remainingMs / 1000))
    }
    const timer = window.setInterval(tick, 500)
    const expiry = window.setTimeout(tick, Math.ceil(session.remainingMs))
    return () => {
      window.clearInterval(timer)
      window.clearTimeout(expiry)
    }
  }, [session])
  useEffect(() => {
    if (stage === 'listening') void devices.refresh()
  }, [stage, devices.refresh])
  useEffect(() => {
    if (!response || jobRef.current !== response) return
    if (visible) {
      setRecovering(false)
      if (!active) {
        jobRef.current = undefined
        return
      }
    }
    // A snapshot may fail or be superseded, including the final notification.
    // Retry only local reads while we still own this exact receipt.
    let closed = false, retry: number | undefined
    const tracking = () => !closed && jobRef.current === response && owner.current === session && session?.valid && inScope()
    const recheck = async () => {
      if (!tracking()) return
      try { await refresh() } catch { /* The original submission was already accepted. */ }
      if (tracking()) retry = window.setTimeout(recheck, visible ? 2200 : 800)
    }
    const deadline = !visible ? window.setTimeout(() => {
      if (!tracking()) return
      closed = true
      window.clearTimeout(retry)
      setRecovering(false)
      warn(tr('Risposta interrotta. Controlla la chat.'))
    }, 10000) : undefined
    if (visible) retry = window.setTimeout(recheck, 2200)
    else void recheck()
    return () => {
      closed = true
      window.clearTimeout(retry)
      window.clearTimeout(deadline)
    }
  }, [response, visible, active, session])
  function handle(task: Promise<void> | undefined) {
    warn('')
    timings({})
    report(undefined)
    const epoch = revision.current
    void task?.catch((e) => {
      if (alive.current && epoch === revision.current) warn(message(e))
    })
  }
  // A read button is disabled for the duration of playback. Keep its stop
  // action and return point accessible, including after a headset disconnect.
  function readAloud(button: HTMLButtonElement, value: string) {
    if (!session?.valid || !document.hasFocus() || !devices.outputReady || session.busy || jobBusy) return
    readFrom.current = button
    handle(session.read(options, value))
  }
  useEffect(() => {
    const trigger = readFrom.current
    if (!trigger) return
    if (!busy) readFrom.current = null
    if (document.hidden || !document.hasFocus() || document.querySelector('dialog[open]')) return
    if (document.activeElement !== document.body && document.activeElement !== trigger) return
    if (busy) heading.current?.querySelector<HTMLButtonElement>('[data-voice-stop]')?.focus({ preventScroll: true })
    else if (trigger.isConnected && !trigger.disabled) trigger.focus({ preventScroll: true })
    else document.getElementById('voice-draft')?.focus({ preventScroll: true })
  }, [busy])
  function record(trigger: HoldTrigger | null = null) {
    if (!session?.valid || owner.current !== session || !document.hasFocus() || modal.get().length || !canListen || !micReady ||
      !devices.inputReady || hold.current || session.busy || jobBusy || document.hidden) return
    hold.current = trigger
    handle(
      session.record(options, trigger ? false : autoEnd, (text) => {
        const next = draft + (draft && !draft.endsWith('\n') ? '\n' : '') + text
        if (next.length > 16000) return warn(tr('La frase non entra nella bozza. Prova con un testo più breve.'))
        write((prev) => prev === draft ? next : prev)
      }),
    )
  }
  function releaseHold(trigger: HoldTrigger, discard = false) {
    // A second pointer or a different key cannot finish another press.
    // Clear ownership before the browser delivers lostpointercapture.
    if (trigger !== hold.current) return
    if (discard) return cancel()
    hold.current = null
    owner.current?.finish()
  }
  async function send() {
    const reviewHere = () => document.hasFocus() && !document.hidden &&
      !modal.get().length && !document.querySelector('dialog[open]')
    if (!draft.trim() || !sendAllowed || !session?.valid || !target || busy || jobBusy ||
      pendingPreview.current || !reviewHere()) return
    const prompt = draft.trim()
    const generation = revision.current
    const { id, binding } = target
    const reviewed = binding ? undefined : pendingSwitch(s)
    const request = { project, chat, text: prompt, refs: [], history: false }
    function sameDestination() {
      if (!inScope()) return false
      const now = current()
      const latest = voiceTarget(now)
      const row = now.chats.find((entry) => entry.id === chat)
      return owner.current === session && !!session?.valid && generation === revision.current &&
        now.profile.locale === s.profile.locale && latest?.id === id && latest?.binding === binding &&
        now.settings.task === s.settings.task && now.settings.instructions === s.settings.instructions &&
        (!!binding || pendingSwitch(now) === reviewed && now.previousManaged?.ticket === s.previousManaged?.ticket) &&
        !activeChat(now) && !!row && !row.draft && !row.refs.length
    }
    function checkTarget() {
      if (!document.hasFocus() || !sameDestination())
        throw Error('Le impostazioni della chat sono cambiate. Verifica e conferma di nuovo.')
    }
    checkTarget()
    let approval: {connection:string; digest:string; consent:true} | undefined
    let instructions = ''
    if (binding) {
      const currentPreview = () => reviewHere() && sameDestination()
      pendingPreview.current = currentPreview
      setQueued(true)
      try {
        // Native preview only. A transcript never expands to prior messages,
        // reference material, audio samples or a provider selected elsewhere.
        const preview = await api<Omit<ServicePreview, 'connection'>>('connection.preview', {
          ...request, connection: binding,
        })
        if (pendingPreview.current !== currentPreview || !currentPreview()) return
        const rows = preview.messages
        if (!Array.isArray(rows) || rows.length !== 2 ||
          rows[0]?.role !== 'system' || typeof rows[0].content !== 'string' || !rows[0].content.trim() ||
          rows[1]?.role !== 'user' || rows[1].content !== prompt ||
          preview.historyIncluded !== 0 || preview.historyOmitted !== 0 || preview.edenTools !== false ||
          typeof preview.digest !== 'string' || !/^[a-f0-9]{64}$/.test(preview.digest))
          throw Error('Le impostazioni della chat sono cambiate. Verifica e conferma di nuovo.')
        instructions = rows[0].content
        approval = { connection: binding, digest: preview.digest, consent: true }
      } catch (error) {
        if (pendingPreview.current !== currentPreview || !currentPreview()) return
        throw error
      } finally {
        if (pendingPreview.current === currentPreview) discardPreview()
      }
    }
    let submitted = false
    open('confirm', {
      voiceRef: review.current,
      title: tr('Inviare alla chat locale?'),
      details: <>
        {tr('Il messaggio verrà salvato nella chat {chat}. {model} lo riceverà su questo PC senza audio né messaggi precedenti.', {
          chat: title, model: model || '',
        })}
        <span className="voice-review-part">
          <strong>{tr('Messaggio')}</strong>
          <span data-voice-review="message">{prompt}</span>
        </span>
        {instructions && <span className="voice-review-part">
          <strong>{tr('Istruzioni effettive del modello')}</strong>
          <span data-voice-review="instructions">{instructions}</span>
        </span>}
      </>,
      ok: tr('Invia alla chat locale'),
      onAccept: async () => {
        if (submitted) return
        checkTarget()
        submitted = true
        setQueued(true)
        let sent: Turn
        try {
          // A receipt commits the send. A later state read must never reopen
          // the confirmation or invite the user to submit the same text twice.
          sent = await api<Turn>('chat.send', {
            ...request, ...approval, ...confirmedFields(reviewed, id),
          })
        } catch (error) {
          submitted = false
          throw error
        } finally {
          if (generation === revision.current) setQueued(false)
        }
        if (owner.current !== session || !session.valid || generation !== revision.current || !inScope()) {
          cancelTurn(sent, true)
          return
        }
        jobRef.current = sent
        setRecovering(true)
        answer(sent)
        write('')
        if (reviewed) acceptChoice(current(), reviewed, id)
      },
    })
  }
  return (
    <>
      <PageHead title={tr('Voce locale')}>
        {authorized || starting ? (
          <Button onClick={revoke} data-voice-stop={starting ? '' : undefined} aria-keyshortcuts={starting ? 'Escape' : undefined}>
            <X size={17} />
            {tr('Revoca sessione')}
          </Button>
        ) : (
          <Button disabled={loading} onClick={load}>
            <RefreshCw size={17} />
            {tr(!inventory && error ? 'Riprova' : 'Aggiorna voci')}
          </Button>
        )}
      </PageHead>
      <section className="voice-desk">
        {!authorized && inventory && <VoiceCheckHint disabled={loading || starting}/>}
        {error && (
          <div className="voice-alert" role="alert">
            {!inventory && <p>{tr(voiceInventoryError)}</p>}
            {error}
          </div>
        )}
        {s.stopped && (
          <div className="voice-alert" role="alert">
            {tr('Arresto globale attivo. Riabilita le richieste')}
          </div>
        )}
        {s.paused && !s.stopped && (
          <div className="voice-alert" role="status">{tr('Riprendi le attività per usare la voce.')}</div>
        )}
        <div className="voice-layout">
          <article className="voice-main">
            <header ref={heading} className="voice-heading">
              <div className="voice-title" role="status" aria-atomic="true" data-active={stage === 'listening'}>
                {stage === 'listening' ? <Mic size={22} /> : <MicOff size={22} />}
                <strong>{tr(status)}</strong>
              </div>
              {authorized ? (
                <div className="voice-clock" role="timer" aria-live="off" aria-label={tr('Tempo rimasto · {time}', { time: clock(seconds) })}>
                  <Clock3 size={15} />
                  {clock(seconds)}
                </div>
              ) : (
                <small>{tr('Sessione non attiva')}</small>
              )}
              {authorized && (busy || jobBusy) && (
                <Button className="small" data-voice-stop="" aria-keyshortcuts="Escape" onClick={cancel}>
                  <Square size={15} />
                  {tr('Ferma tutto')}
                </Button>
              )}
            </header>
            {!authorized ? (
              <div className="voice-intro">
                <h2>{tr('Dettatura e lettura')}</h2>
                <p>
                  {tr(
                    'Scegli cosa autorizzare per 20 minuti. Il microfono parte solo quando premi un pulsante di registrazione.',
                  )}
                </p>
                <div className="voice-permissions">
                  <label>
                    <input
                      type="checkbox"
                      checked={canListen}
                      disabled={!micReady || !recognizer || starting || s.stopped || s.paused}
                      onChange={(e) => enableListen(e.target.checked)}
                    />
                    <span className="voice-purpose">
                      <strong>{tr('Riconoscimento audio locale')}</strong>
                      <small>{tr('Trascrivi la voce e correggi il testo prima di inviarlo.')}</small>
                    </span>
                    <span className="voice-availability" data-voice-input-state="">
                      {micReady ? availability(!!recognizer) : tr('Non disponibile')}
                    </span>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={read}
                      disabled={!reader || starting || s.stopped || s.paused}
                      onChange={(e) => enableRead(e.target.checked)}
                    />
                    <span className="voice-purpose">
                      <strong>{tr('Lettura a voce alta')}</strong>
                      <small>{tr('Ascolta solo il testo o la risposta che scegli.')}</small>
                    </span>
                    <span className="voice-availability" data-voice-output-state="">{availability(!!reader)}</span>
                  </label>
                </div>
                {configureVoice && !checkNeeded && <Button className="small voice-setup-jump" disabled={loading || starting}
                  onClick={() => setupHeading.current?.focus()}>
                  {tr('Configura voce')}<ArrowRight size={15} aria-hidden/>
                </Button>}
                <Button primary disabled={(!toRead && !canListen) || s.stopped || s.paused || loading || starting} onClick={begin}>
                  <ShieldCheck size={18} />
                  {tr('Autorizza sessione')}
                </Button>
                <small>
                  {tr('Se lasci o nascondi questa schermata, la sessione termina e il testo non inviato si cancella. EDEN non salva l’audio.')}
                </small>
                <section className="voice-block voice-call" aria-labelledby="voice-call-heading">
                  <div className="voice-row">
                    <h2 id="voice-call-heading"><Phone size={17} aria-hidden/>{tr('Chiamata locale')}</h2>
                    <Button className="small" disabled={starting} onClick={() => go('chat')} data-open-voice-chat=""
                      aria-describedby="voice-call-status">
                      {tr('Apri chat')}<ArrowRight size={16} aria-hidden/>
                    </Button>
                  </div>
                  <div className="voice-availability" id="voice-call-status" role="status" aria-atomic="true">
                    {tr(callStatus(), { language: locale(lang) })}
                  </div>
                  <p>{tr('Per conversare a voce, scegli «Chiamata» in Chat. La chiamata richiede un consenso separato.')}</p>
                  {lang !== language() && !voiceState && !configureVoice && micReady &&
                    <small>{tr('Nella finestra della chiamata scegli {language}.', { language: locale(lang) })}</small>}
                  {nextModel ? <div className="voice-model" data-voice-model="">
                    <small id="voice-model-info" data-voice-route-hint="">
                      {tr(nextModel.hint || 'Per inviare una trascrizione scegli prima un modello locale. Puoi provare la voce anche senza modello.')}
                    </small>
                    <div className="voice-row">
                      <Button className="small" disabled={loading || starting} aria-describedby="voice-model-info"
                        data-voice-route={nextModel.to} onClick={() => openVoiceModelRoute(nextModel.to)}>
                        {tr(nextModel.label)}
                      </Button>
                      {nextModel.to === 'memory' && s.managedInstalled && <Button className="small" disabled={loading || starting}
                        data-voice-managed="" onClick={() => go('connections', 'managed')}>{tr('Gestisci Basalt')}</Button>}
                    </div>
                  </div> : model && <small>{tr('Modello locale')} · {model}</small>}
                </section>
              </div>
            ) : (
              <>
                <DeviceControls devices={devices} listen={canListen} read={toRead} busy={busy} />
                {canListen && (
                  <section className="voice-record">
                    {!micReady && <p role="alert">{tr('Acquisizione audio non disponibile su questo PC')}</p>}
                    <div className="voice-row">
                      <Button
                        primary
                        disabled={!micReady || !!hold.current || (!receiving && (!devices.inputReady || busy || jobBusy))}
                        onKeyDown={(e) => { if (e.key === 'Enter' && e.repeat) e.preventDefault() }}
                        onClick={() => (stage === 'asking' ? cancel() : receiving ? session.finish() : record())}
                      >
                        {receiving ? <Square size={16} /> : <Mic size={17} />}
                        {tr(stage === 'asking' ? 'Annulla richiesta' : receiving ? 'Termina e trascrivi' : 'Avvia dettatura')}
                      </Button>
                      <button
                        type="button"
                        className="button voice-hold"
                        disabled={!micReady || ((busy || !devices.inputReady) && !hold.current) || jobBusy}
                        onPointerDown={(e) => {
                          if (e.button !== 0 || !e.isPrimary || hold.current || session.busy) return
                          e.currentTarget.setPointerCapture(e.pointerId)
                          record(`pointer:${e.pointerId}`)
                        }}
                        onPointerUp={(e) => releaseHold(`pointer:${e.pointerId}`)}
                        onPointerCancel={(e) => releaseHold(`pointer:${e.pointerId}`, true)}
                        onLostPointerCapture={(e) => releaseHold(`pointer:${e.pointerId}`, true)}
                        onKeyDown={(e) => {
                          if (e.key === ' ' || e.key === 'Enter') {
                            e.preventDefault()
                            if (!e.repeat && !e.nativeEvent.isComposing) record(`key:${e.code || e.key}`)
                          }
                        }}
                        onKeyUp={(e) => {
                          if (e.key === ' ' || e.key === 'Enter') {
                            e.preventDefault()
                            releaseHold(`key:${e.code || e.key}`)
                          }
                        }}
                        onBlur={() => {
                          if (hold.current) cancel()
                        }}
                      >
                        {tr(hold.current && stage === 'listening' ? 'Rilascia per trascrivere' : 'Tieni premuto per parlare')}
                      </button>
                    </div>
                    <div className="voice-level">
                      <meter
                        aria-label={tr('Livello microfono')}
                        value={stage === 'listening' ? meter.level : 0}
                        max="1"
                      />
                      <small>{clock(Math.floor(meter.ms / 1000))} / 0:30</small>
                    </div>
                  </section>
                )}
                <ResponseTime timing={timing} />
                <div className="voice-compose">
                  <div className="voice-row">
                    <label htmlFor="voice-draft">{tr('Testo da rivedere')}</label>
                    <Button className="small plain" data-voice-select-text="" aria-controls="voice-draft"
                      disabled={!draft || busy || jobBusy} onClick={() => {
                        const field = draftField.current
                        if (!field || !session?.valid || owner.current !== session || document.hidden) return
                        field.focus()
                        field.select()
                      }}>{tr('Seleziona testo')}</Button>
                    <Button
                      className="icon plain"
                      disabled={!draft || busy || jobBusy}
                      label={tr('Svuota testo vocale')}
                      onClick={() => write('')}
                    >
                      <Trash2 size={16} />
                    </Button>
                  </div>
                  <small id="voice-draft-note" data-voice-volatile="">
                    {tr('Il testo si cancella quando esci, nascondi la finestra o termini la sessione. Per conservarne una copia, selezionalo e premi Ctrl+C.')}
                  </small>
                  <textarea
                    ref={draftField}
                    id="voice-draft"
                    aria-describedby="voice-draft-note"
                    spellCheck={false}
                    autoCorrect="off"
                    autoComplete="off"
                    rows={6}
                    maxLength={16000}
                    readOnly={busy || jobBusy}
                    placeholder={tr('Scrivi qui o detta un messaggio…')}
                    value={draft}
                    onChange={(e) => write(e.target.value)}
                  />
                  <div className="voice-row">
                    {toRead && (
                      <Button
                        disabled={!draft.trim() || busy || jobBusy || !devices.outputReady}
                        onClick={(event) => readAloud(event.currentTarget, draft)}
                      >
                        <Volume2 size={17} />
                        {tr('Leggi testo')}
                      </Button>
                    )}
                    <Button
                      primary
                      disabled={!sendAllowed || !draft.trim() || busy || jobBusy}
                      onClick={send}
                    >
                      <Send size={17} />
                      {tr('Invia alla chat locale')}
                    </Button>
                  </div>
                  <small>
                    {s.connection?.active && !target
                      ? tr('Disconnetti il servizio collegato per usare la chat locale.')
                      : !model
                        ? tr('Per scegliere il modello locale, torna alla configurazione con Revoca sessione.')
                        : getChat(s).draft || getChat(s).refs.length
                          ? tr('Completa prima la bozza esistente nella chat.')
                          : s.paused
                            ? tr('Riprendi le attività per inviare il testo.')
                            : model + ' · ' + title}
                  </small>
                </div>
                {response && (
                  <section className="voice-answer">
                    <h3>{tr('Risposta locale')}</h3>
                    <p>
                      {text ||
                        job?.result?.error ||
                        (active || recovering ? tr('Risposta locale in corso') : tr('Nessuna risposta disponibile'))}
                    </p>
                    {toRead && (
                      <Button
                        disabled={!text.trim() || busy || jobBusy || !devices.outputReady}
                        onClick={(event) => readAloud(event.currentTarget, speechText(text, lang))}
                      >
                        <Volume2 size={17} />
                        {tr('Leggi risposta')}
                      </Button>
                    )}
                  </section>
                )}
                {caption && <p className="voice-caption">{caption}</p>}
                <small>
                  {tr(
                    'Le bozze rimangono in memoria fino alla revoca. I messaggi inviati restano nella chat.',
                  )}
                </small>
              </>
            )}
          </article>
          <aside className="voice-options">
            <h2>{tr(authorized ? 'Dispositivi e lingua' : 'Lingua e voci')}</h2>
            {(!authorized || session?.rights.input) && (
              <>
                {inventory && (
                  <div className="voice-block">
                    <label>
                      {tr('Lingua della dettatura')}
                      <Select
                        label={tr('Lingua della dettatura')}
                        disabled={busy || jobBusy || loading || starting}
                        value={lang}
                        items={languages.map(([k, n]) => [k, n])}
                        onChange={changeLanguage}
                      />
                    </label>
                    {recognizers.length || inventory.whisper ? (
                      <label>
                        {tr('Motore di dettatura')}
                        <Select
                          label={tr('Motore di dettatura')}
                          disabled={busy || jobBusy || loading || starting}
                          value={recognizer}
                          onChange={changeRecognizer}
                          items={[
                            ...(!recognizer ? [['', tr('Scegli un motore in un’altra lingua')] as [string, string]] : []),
                            ...(inventory.whisper
                              ? [['whisper', 'Whisper Tiny · CPU'] as [string, string]]
                              : []),
                            ...recognizers.map(
                              (e) => [e.id, e.id.startsWith('whisper-turbo:') ?
                                e.name + ' · ' + locale(e.lang) :
                                'Windows · ' + locale(e.lang) + ' · ' + e.name] as [string, string],
                            ),
                          ]}
                        />
                      </label>
                    ) : (
                      <p>
                        {tr(reader ? 'Nessun riconoscitore compatibile. Puoi scrivere e usare la lettura locale.'
                          : 'Dettatura locale non disponibile per questa lingua')}
                      </p>
                    )}
                    {authorized && canListen && (
                      <>
                        <label className="voice-check">
                          <input
                            type="checkbox"
                            checked={autoEnd}
                            onChange={(e) => detect(e.target.checked)}
                            disabled={busy}
                          />
                          {tr('Termina dopo una pausa di 1,3 s')}
                        </label>
                      </>
                    )}
                  </div>
                )}
              </>
            )}
            {(!authorized || session?.rights.output) && (
              <div className="voice-block">
                <h3>{tr('Voce di lettura')}</h3>
                {voices.length ? (
                  <Select
                    label={tr('Voce di lettura')}
                    value={reader}
                    disabled={busy || jobBusy || loading || starting}
                    onChange={selectReader}
                    items={[
                      ...(!reader ? [['', tr('Scegli una voce in un’altra lingua')] as [string, string]] : []),
                      ...voices.map((v): [string, string] => [v.id, v.name + ' · ' + locale(v.lang)]),
                    ]}
                  />
                ) : (
                  <p>{tr(loading ? 'Verifica in corso' : !inventory ? 'Da verificare' :
                    'Nessuna voce di lettura disponibile per la lingua scelta.')}</p>
                )}
                {authorized && reader && (
                  <>
                    <label>
                      {tr('Velocità di lettura')} · {rate > 0 ? '+' : ''}
                      {rate}
                      <input
                        type="range"
                        min={-4}
                        max={4}
                        step={1}
                        value={rate}
                        disabled={busy}
                        onChange={(e) => setRate(+e.target.value)}
                      />
                    </label>
                    <label>
                      {tr('Volume di lettura')} · {volume}%
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={volume}
                        disabled={busy}
                        onChange={(e) => setVolume(+e.target.value)}
                      />
                    </label>
                  </>
                )}
              </div>
            )}
            {configureVoice && <div className="voice-block voice-missing">
              <h3 ref={setupHeading} tabIndex={-1}>{tr('Configura voce')}</h3>
              <VoiceSetup language={lang} inputMissing={!availableSpeech.recognizer} whisperRepair={inventory?.whisperRepair}
                readerMissing={!availableSpeech.reader} disabled={loading || starting}/>
            </div>}
            {!authorized && inventory && !configureVoice && !checkNeeded && !loading && <Button className="small plain voice-components" disabled={starting}
              onClick={() => go('components', 'voice')}>
              {tr('Componenti vocali')}<ArrowRight size={15} aria-hidden/>
            </Button>}
            {authorized && ((canListen && toRead) || timing.input != null || timing.output != null) && (
              <div className="voice-block">
                {canListen && toRead && (
                  <>
                    <Button
                      className="small"
                      disabled={busy || jobBusy || !matchingLocale}
                      onClick={() => {
                        handle(
                          session.diagnose(
                            options,
                            report,
                          ),
                        )
                      }}
                    >
                      <Check size={16} />
                      {tr('Prova senza microfono')}
                    </Button>
                    <small>
                      {!matchingLocale
                        ? tr('Scegli la stessa lingua per voce e dettatura.')
                        : tr('Confronta sintesi e trascrizione in memoria. Nessuna riproduzione.')}
                    </small>
                  </>
                )}
                {diagnosis && (
                  <output data-voice-test="">
                    <strong>{tr('Frase originale')}</strong>
                    <span>{diagnosis.source}</span>
                    <strong>{tr('Trascrizione locale')}</strong>
                    <span>{diagnosis.text}</span>
                  </output>
                )}
                {(timing.input != null || timing.output != null) && (
                  <small>
                    {timing.input != null ? tr('Trascrizione locale') + ' · ' + timing.input + ' ms ' : ''}
                    {timing.output != null ? tr('Sintesi locale') + ' · ' + timing.output + ' ms' : ''}
                  </small>
                )}
              </div>
            )}
          </aside>
        </div>
      </section>
    </>
  )
}
export default function Voice() {
  const s = useStateData()
  return <VoiceWorkspace key={[s.profile.id, s.project, s.chat].join('/')} s={s} />
}
