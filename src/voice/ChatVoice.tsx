import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AudioLines, Captions, Mic, MicOff, Phone, PhoneOff, SlidersHorizontal, Square, Volume2 } from 'lucide-react'
import { activeChat, api, current, dialogOpening, go, modal, notify, route, snapshot, stopping, toast, useStateData } from '../client'
import { language, languages, localTitle, tr } from '../i18n'
import { Button, Dialog, Select } from '../ui'
import type { State } from '../types'
import { callTarget, sameTarget, selectSpeech, setupDestination, type CallTarget, type VoiceMode } from './call'
import { confirmLocalChoice } from '../model-memory/chatChoice'
import { pendingSwitch } from '../model-memory/chatSession'
import { Conversation, type Activity, type Phase } from './Conversation'
import { openVoiceModelRoute, voiceModelRoute } from './modelRoute'
import { VoiceCheckHint, VoiceSetup, voiceInventoryError } from './VoiceSetup'
import { canUseSpeech, needsVoiceCheck, reviewedSpeech } from '../setup/voice-recheck'
import { SpeechControls, useSpeechOutput } from './SpeechControls'
import { useVoiceUpdate } from './useVoiceUpdate'
import type { Inventory, Language } from './signal'
import './chat-voice.css'

type Props = {
  stage: React.RefObject<HTMLDivElement | null>
  blocked: boolean
  empty: boolean
  prepare: (mode: VoiceMode) => Promise<(() => boolean) | undefined>
  onDictate: (transcript: string) => void
  onActiveChange: (active: boolean) => void
}
type Review = {
  mode: VoiceMode
  target?: CallTarget
  inventory?: Inventory
  recognizer?: string
  captions?: boolean
  error?: boolean
  language: Language
  page: ReturnType<typeof route.get>
}
type Live = Activity & { mode: VoiceMode; target?: string }
const phases: Record<Phase, string> = {
  grant: 'Autorizzazione in corso',
  asking: 'In attesa del microfono',
  listening: 'Microfono attivo',
  muting: 'Disattivazione microfono…',
  muted: 'Microfono spento',
  decoding: 'Trascrizione sul PC',
  thinking: 'Risposta locale in corso',
  preparing: 'Preparazione della voce',
  reading: 'Lettura in corso',
}
const clock = (s: number) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
const emptyInventory: Inventory = { engines: [], whisper: false }

export function ChatVoice(props: Props) {
  const s = useStateData()
  return <Controls key={[s.profile.id, s.project, s.chat].join('/')} {...props} s={s}/>
}

function CallCaption({ text, onFocus }: { text: string; onFocus: (node: HTMLElement) => void }) {
  const region = useRef<HTMLDivElement>(null)
  const id = useId()
  const [overflow, setOverflow] = useState(false)
  useLayoutEffect(() => {
    const node = region.current
    if (!node) return
    node.scrollTop = 0
    const measure = () => setOverflow(node.scrollHeight > node.clientHeight)
    measure()
    // Both the viewport and line wrapping can change during a phrase.
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    if (node.firstElementChild) observer.observe(node.firstElementChild)
    return () => observer.disconnect()
  }, [text])
  // Describe the phrase on demand. A live region would speak over the reader.
  return <div ref={region} className="cv-caption-scroll" role="region" aria-live="off"
    aria-label={tr('Sottotitoli')} aria-describedby={id} tabIndex={overflow ? 0 : -1}
    onFocus={event => onFocus(event.currentTarget)}>
    <div id={id} data-voice-caption="" aria-hidden="true" dir="auto">{text}</div>
  </div>
}

function Controls({ s, stage, blocked, empty, prepare, onDictate, onActiveChange }: Props & { s: State }) {
  const [review, setReview] = useState<Review>()
  const [live, setLive] = useState<Live>()
  const [preparing, setPreparing] = useState(false)
  const [needsSetup, setup] = useState<{
    mode: VoiceMode; language: Language; destination: NonNullable<ReturnType<typeof setupDestination>>; retry: boolean
  }>()
  const owner = useRef<Conversation | undefined>(undefined)
  const pauseHint = useId()
  const actions = useRef<HTMLDivElement>(null)
  const endButton = useRef<HTMLDivElement>(null)
  const lastAction = useRef<HTMLElement | null>(null)
  const mounted = useRef(false)
  const sequence = useRef(0)
  const previousError = useRef<ReturnType<typeof toast.get>>(null)
  const page = route.use()
  const pendingStop = stopping.use() > 0
  const unavailable = blocked || s.stopped || s.paused || pendingStop || !!activeChat(s)
  const call = review?.mode === 'call'
  const inventory = review?.inventory || emptyInventory
  const settings = selectSpeech(inventory, review?.language || language(), review?.recognizer)
  const recognizers: [string, string][] = inventory.engines
    .filter(e => e.mode === 'dictation' && e.lang === settings.language && e.id && e.id !== 'whisper')
    .map(e => [e.id, e.name])
  if (inventory.whisper) recognizers.push(['whisper', 'Whisper Tiny · CPU'])
  const { readers, reader, rate, volume, change } = useSpeechOutput(s.profile.id, settings.language, call ? inventory : undefined)
  const dictation = inventory.engines.find((e) => e.id === settings.recognizer)?.name ||
    (settings.recognizer === 'whisper' ? 'Whisper Tiny' : '')
  const missingSetup = !!review?.inventory && (!settings.recognizer || call && !reader)
  const setupLabel = tr(needsSetup?.retry ? 'Aggiorna voci' : 'Configura voce')
  const localModel = callTarget(s)
  const awaitingChoice = call && !!s.previousManaged && !s.connection?.active
  const nextModel = call && !localModel ? voiceModelRoute(s) : undefined
  const chat = s.chats.find((row) => row.id === s.chat)
  const hasDraft = !empty || !!chat?.draft || !!chat?.refs?.length
  const changed = call && (review?.target ? !sameTarget(review.target, localModel) : !!localModel)
  const supported = !!navigator.mediaDevices?.getUserMedia && !!window.AudioWorkletNode
  const ready = !preparing && !!review?.inventory && !unavailable && !missingSetup && supported && !!chat &&
    (!call || !!review?.target && !changed && !hasDraft && !awaitingChoice)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      sequence.current++
      owner.current?.end()
    }
  }, [])
  useEffect(() => {
    if (review && review.page !== page) setReview(undefined)
  }, [page, review])
  useEffect(() => {
    if (live?.mode) endButton.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [live?.mode])
  useEffect(() => {
    // When the speaking or listening action disappears, keep keyboard focus
    // inside the controls, without taking it from another task or dialog.
    const action = lastAction.current
    if (!action || action.isConnected) return
    lastAction.current = null
    if (live?.phase && document.hasFocus() && document.activeElement === document.body && !document.querySelector('dialog[open]'))
      endButton.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [live?.phase, live?.muted, live?.caption])

  useEffect(() => {
    if (blocked) owner.current?.end('Le impostazioni della chat sono cambiate. Verifica e conferma di nuovo.')
  }, [blocked])
  const dismiss = () => { sequence.current++; setPreparing(false); setReview(undefined) }
  useEffect(() => {
    if (!review) return
    const {mode, language, inventory} = review
    const destination = review.error ? 'review' : inventory &&
      (needsVoiceCheck(s.profile.id) ? 'voice' : setupDestination(mode, inventory, language))
    setup(destination ? {mode, language, destination, retry: !!review.error} : undefined)
  }, [review, s.profile.id])
  function configure() {
    if (!needsSetup || !mounted.current || review || owner.current || route.get() !== page) return
    if (needsSetup.destination === 'review') inspect(needsSetup.mode, needsSetup.language)
    else go('components', needsSetup.destination)
  }
  useVoiceUpdate(s, !live && !preparing, () => {
    if (owner.current) return
    if (!review) { setup(undefined); return }
    if (review.page === route.get()) readInventory({ ...review, error: false, inventory: undefined })
  })
  function inspect(mode: VoiceMode, preferredLanguage: Language = language()) {
    if (unavailable || owner.current || review || page.view !== 'chat') return
    // Do not carry an old capture error into a new approval. Leave any
    // notification from a different action untouched.
    if (previousError.current && previousError.current === toast.get()) toast.set(null)
    previousError.current = null
    readInventory({ mode, page, target: mode === 'call' ? localModel : undefined, language: preferredLanguage })
  }
  function readInventory(initial: Review) {
    const serial = ++sequence.current
    setReview(initial)
    // This local inventory contains engine names only. We do not enumerate
    // microphones and do not request audio until the user approves.
    void api<Inventory>('voice.inventory', { project: s.project, chat: s.chat }).then((inventory) => {
      if (!mounted.current || sequence.current !== serial || route.get() !== page) return
      setReview({ ...initial, inventory: reviewedSpeech(s.profile.id, inventory) })
    }).catch(() => {
      if (!mounted.current || sequence.current !== serial || route.get() !== page) return
      setReview({ ...initial, error: true })
    })
  }
  async function start() {
    if (!review || !ready || review.page !== route.get() || owner.current ||
      document.hidden || !document.hasFocus()) return
    // Persist the exact reviewed composer first. Losing focus, cancelling the
    // dialog or navigating during that write invalidates this click.
    const applicable = () => {
      const now = current()
      return !!now && review.page === route.get() && !modal.get().length && !stopping.get() &&
        now.project === s.project && now.chat === s.chat && now.profile.id === s.profile.id &&
        !now.stopped && !now.paused && !activeChat(now) &&
        canUseSpeech(s.profile.id, settings.recognizer, review.mode === 'call' ? reader : '') &&
        (review.mode !== 'call' || !!review.target && (now.connection?.active || !now.previousManaged) &&
          sameTarget(review.target, callTarget(now)))
    }
    if (!applicable()) return
    const serial = sequence.current
    const cancel = () => { if (mounted.current && serial === sequence.current) dismiss() }
    const hidden = () => { if (document.hidden) cancel() }
    // A dialog, global stop or target change can come and go during a slow
    // autosave. Rechecking only the final snapshot would reuse that consent.
    const unwatch = [modal, stopping, route, snapshot].map((store) =>
      store.subscribe(() => { if (!applicable()) cancel() }))
    setPreparing(true)
    window.addEventListener('blur', cancel)
    window.addEventListener(dialogOpening, cancel)
    window.addEventListener('pagehide', cancel)
    document.addEventListener('visibilitychange', hidden)
    // Device changes during the draft write precede getUserMedia. Do not
    // use an approval for a different default microphone or speaker.
    navigator.mediaDevices?.addEventListener('devicechange', cancel)
    let prepared: (() => boolean) | undefined
    try {
      prepared = await prepare(review.mode)
    } finally {
      unwatch.forEach((remove) => remove())
      window.removeEventListener('blur', cancel)
      window.removeEventListener(dialogOpening, cancel)
      window.removeEventListener('pagehide', cancel)
      document.removeEventListener('visibilitychange', hidden)
      navigator.mediaDevices?.removeEventListener('devicechange', cancel)
      if (mounted.current && serial === sequence.current) setPreparing(false)
    }
    if (!mounted.current || sequence.current !== serial || review.page !== route.get() ||
      owner.current || document.hidden || !document.hasFocus()) return
    const draftUnchanged = prepared
    if (!draftUnchanged || !draftUnchanged()) {
      dismiss()
      notify('Le impostazioni della chat sono cambiate. Verifica e conferma di nuovo.', true)
      return
    }
    if (!applicable()) return
    const now = current()
    const request = review.mode === 'call' && review.target ?
      { mode: 'call' as const, target: review.target } : { mode: 'dictate' as const }
    dismiss()
    const conversation = new Conversation(now, request,
      { ...settings, reader, rate, volume, input: '', output: '' }, {
        draftUnchanged,
        status: (activity) => {
          if (!mounted.current || owner.current !== conversation) return
          const caption = request.mode === 'call' && review.captions && activity.phase === 'reading'
            ? activity.caption?.trim() || undefined : undefined
          setLive({ ...activity, caption, mode: request.mode, target: review.target?.label })
        },
        end: (reason, transcript) => {
          if (owner.current !== conversation) return
          owner.current = undefined
          onActiveChange(false)
          if (!mounted.current) return
          setLive(undefined)
          if (route.get() !== page || current().chat !== s.chat || current().project !== s.project ||
            current().profile.id !== s.profile.id) return
          if (reason) {
            notify(reason, true)
            previousError.current = toast.get()
          }
          if (transcript && request.mode === 'dictate' && draftUnchanged()) onDictate(transcript)
          else requestAnimationFrame(() => {
            if (document.hasFocus() && page === route.get() && !document.querySelector('dialog[open]') &&
              (document.activeElement === document.body || !document.activeElement?.isConnected))
              actions.current?.querySelector<HTMLButtonElement>('[data-voice="' + request.mode + '"]')?.focus({ preventScroll: true })
          })
        },
      })
    owner.current = conversation
    onActiveChange(true)
    void conversation.start()
  }
  // Closing a session restores focus to its launcher. Holding Enter through
  // that transition must not reopen an approval or activate a different tool.
  const ignoreRepeat = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' && event.repeat) event.preventDefault()
  }
  if (live) {
    const isCall = live.mode === 'call'
    const speaking = live.phase === 'reading' || live.phase === 'preparing'
    const listening = live.phase === 'listening'
    const canMute = isCall && !live.muted && (listening || speaking || live.phase === 'decoding' || live.phase === 'thinking')
    const afterReply = live.muted && (speaking || live.phase === 'thinking')
    const muteLabel = tr(listening ? 'Spegni microfono' : live.phase === 'decoding' ? 'Scarta frase e silenzia' : 'Tieni spento il microfono')
    const Icon = listening ? Mic : speaking ? Volume2 : MicOff
    const presence = !s.messages.length ? stage.current : null
    return <div data-chat-voice="live" data-phase={live.phase} role="group"
      onKeyDownCapture={ignoreRepeat}
      aria-describedby={presence && listening ? pauseHint : undefined}
      aria-label={tr(isCall ? 'Chiamata' : 'Detta')}>
      {presence && createPortal(
        <div className="cv-presence" data-voice-presence={live.phase}>
          <div className="cv-voice-symbol" aria-hidden="true">
            <span style={{ transform: 'scale(' + (1.3 + .55 * (listening ? Math.min(1, live.level) : 0)) + ')' }}/>
            <span style={{ transform: 'scale(' + (1.16 + .22 * (listening ? Math.min(1, live.level) : 0)) + ')' }}/>
            <Icon size={34} strokeWidth={1.6} aria-hidden/>
          </div>
          <h3>{tr(listening ? 'Parla pure' : phases[live.phase])}</h3>
          {listening && <p id={pauseHint}>{tr(isCall ? 'Fai una pausa per ricevere la risposta.' :
            'Fai una pausa per trascrivere la frase nella bozza.')}</p>}
          <small><kbd>Esc</kbd> {tr(isCall ? 'Termina chiamata' : 'Annulla')}</small>
        </div>, presence)}
      {live.caption && <CallCaption text={live.caption} onFocus={node => { lastAction.current = node }}/>}
      <div className="cv-status">
        <Icon size={19} aria-hidden/>
        <div>
          <strong role="status" aria-atomic="true">{tr(phases[live.phase])}</strong>
          <small title={afterReply ? tr('Il microfono resterà spento.') : live.target}>
            <span aria-live="polite">{afterReply && tr('Il microfono resterà spento.')}</span>
            {!afterReply && (live.target || tr('Aggiungi alla bozza'))}
          </small>
        </div>
      </div>
      {listening && <meter aria-label={tr('Livello microfono')} min={0} max={1} value={live.level}/>}
      {isCall && live.seconds > 0 && <span className="cv-clock" role="timer" aria-live="off" aria-label={tr('Tempo rimasto · {time}', { time: clock(live.seconds) })}>
        {clock(live.seconds)}
      </span>}
      <div className="cv-toolbar">
        {canMute && <Button className="small" data-voice-mute=""
          label={muteLabel} hint={tr(listening || live.phase === 'decoding' ?
            'Spegni il microfono e scarta la frase in corso' : 'Mantieni spento il microfono dopo la risposta')}
          onFocus={event => { lastAction.current = event.currentTarget }} onClick={() => owner.current?.mute()}>
          <MicOff size={16} aria-hidden/><span>{muteLabel}</span>
        </Button>}
        {isCall && live.phase === 'muted' && <Button className="small" data-voice-resume=""
          onFocus={event => { lastAction.current = event.currentTarget }}
          onClick={() => owner.current?.resume()}>
          <Mic size={16} aria-hidden/>{tr('Riattiva microfono')}
        </Button>}
        {listening && <Button className="small" data-voice-finish=""
          onFocus={(event) => { lastAction.current = event.currentTarget }} onClick={() => owner.current?.finish()}>
          {tr(isCall ? 'Fine frase' : 'Termina e trascrivi')}
        </Button>}
        {speaking && <Button className="small" data-voice-interrupt=""
          hint={tr(live.muted ? 'Il microfono resterà spento.' : 'Attendi «Microfono attivo» prima di parlare.')}
          onFocus={(event) => { lastAction.current = event.currentTarget }} onClick={() => owner.current?.interrupt()}>
          {live.muted ? <Square size={15} aria-hidden/> : <Mic size={16} aria-hidden/>}
          {tr(live.muted ? 'Interrompi lettura' : 'Interrompi e parla')}
        </Button>}
        <div ref={endButton}>
          <Button className="small" data-voice-end="" aria-keyshortcuts="Escape" onClick={() => owner.current?.end()}>
            {isCall ? <PhoneOff size={16} aria-hidden/> : <Square size={15} aria-hidden/>}
            {tr(isCall ? 'Termina chiamata' : 'Annulla')}
          </Button>
        </div>
      </div>
    </div>
  }
  return <>
    <div data-chat-voice="idle" ref={actions} role="group" onKeyDownCapture={ignoreRepeat} aria-label={tr('Voce locale')}>
      {needsSetup && <Button className="plain" data-voice="configure" data-voice-config-for={needsSetup.destination}
        disabled={unavailable} label={setupLabel} onClick={configure}>
        <SlidersHorizontal size={17} aria-hidden/><span>{setupLabel}</span>
      </Button>}
      <Button className="plain" data-voice="dictate" aria-haspopup="dialog" disabled={unavailable}
        label={tr('Detta')} onClick={() => inspect('dictate')}><Mic size={17} aria-hidden/><span>{tr('Detta')}</span></Button>
      <Button className="plain" data-voice="call" aria-haspopup="dialog" disabled={unavailable}
        label={tr('Chiamata')} onClick={() => inspect('call')}><Phone size={17} aria-hidden/><span>{tr('Chiamata')}</span></Button>
    </div>
    {review && page === review.page && <Dialog title={tr(call ? 'Chiamata locale' : 'Dettatura nella chat')} onClose={dismiss}
      footer={<>
        <Button data-focus="" onClick={dismiss}>{tr('Annulla')}</Button>
        {review.error ? <Button primary data-voice-retry="" onClick={() =>
          readInventory({...review,error:false,inventory:undefined})}>{tr('Riprova')}</Button> :
          changed && localModel ?
            <Button primary data-voice-recheck="" disabled={preparing} onClick={() =>
              readInventory({...review, target:localModel, inventory:undefined, error:false})}>
              {tr('Rivedi modello')}
            </Button> :
          nextModel ?
            <Button primary data-voice-local="" data-voice-route={nextModel.to}
              onClick={() => { dismiss(); openVoiceModelRoute(nextModel.to) }}>
              {tr(nextModel.label)}
            </Button> : missingSetup ? null :
            <Button primary disabled={!ready} data-voice-start="" onClick={start}>
              {tr(call ? 'Consenti e avvia la chiamata' : 'Avvia dettatura')}
            </Button>}
      </>}>
      <div className="cv-review" data-review-mode={review.mode}>
        <div className="cv-target">
          <AudioLines size={22} aria-hidden/>
          <div>
            <strong>{review.target?.label || tr(call ? 'Scegli il modello per la chat' : 'Aggiungi alla bozza')}</strong>
            <small>{localTitle(chat?.title || '')}</small>
          </div>
        </div>
        {awaitingChoice && !changed && localModel && <div className="cv-information" data-voice-choice="">
          <small>{tr('Basalt è scollegato. Conferma il modello prima di avviare la chiamata.')}</small>
          <div className="inline wrap">
            <Button className="small" data-voice-confirm-model="" disabled={unavailable || preparing} onClick={async e => {
              const dialog = e.currentTarget.closest('dialog')
              if (review.page !== route.get() || !review.target || !sameTarget(review.target, callTarget(current()))) return
              await confirmLocalChoice(s, pendingSwitch(s), localModel.model)
              // Do not move focus to the microphone approval on a held key.
              if (dialog?.open && document.activeElement === document.body)
                dialog.querySelector<HTMLButtonElement>('[data-focus]')?.focus()
            }}>{tr('Usa {model} in chat', {model: localModel.label})}</Button>
            {s.managedInstalled && <Button className="small plain" onClick={() => {
              const id = s.previousManaged?.model
              dismiss()
              go('connections', id ? 'managed:' + id : 'managed')
            }}>{tr('Torna a Basalt')}</Button>}
          </div>
        </div>}
        {call ? <>
          <p>{tr('Per 20 minuti al massimo, EDEN invia automaticamente ogni frase al modello locale e legge la risposta. Conserva solo il testo nella chat.')}</p>
          <div className="cv-information">
            {review.target && <small><AudioLines size={17} aria-hidden/><span>{tr(review.target.connection ?
              'Basalt riceve soltanto la frase appena detta.' :
              'Il modello GGUF usa anche il contesto di questa chat.')}</span></small>}
            <small><Volume2 size={17} aria-hidden/><span>{tr('EDEN usa il microfono e l’audio predefiniti di Windows. Se cambi dispositivo o finestra, la chiamata termina.')}</span></small>
            <small><Mic size={17} aria-hidden/><span>{tr('Se non lo disattivi, il microfono si riapre dopo ogni risposta. Premi Esc per terminare.')}</span></small>
          </div>
        </> : <p>{tr('Il microfono registra una frase sul PC. Il testo entra nella bozza e decidi tu se inviarlo.')}</p>}
        {review.inventory && <div className="cv-options">
          <label>{tr('Lingua della dettatura')}
            <Select disabled={preparing} value={review.language} label={tr('Lingua della dettatura')}
              items={languages.map(([id, name]): [string, string] => [id, name])}
              onChange={(v) => setReview({ ...review, language: v as Language, recognizer: '' })}/>
          </label>
          {recognizers.length > 1 && <label data-chat-recognizer="">{tr('Motore di dettatura')}
            <Select disabled={preparing} value={settings.recognizer} label={tr('Motore di dettatura')} items={recognizers}
              onChange={(recognizer) => setReview({ ...review, recognizer })}/>
          </label>}
          {call && readers.length > 0 && <label>{tr('Voce di lettura')}
            <Select disabled={preparing} value={reader} label={tr('Voce di lettura')} items={readers.map((e): [string, string] => [e.id, e.name])}
              onChange={reader => change({ reader })}/>
          </label>}
        </div>}
        {call && reader && <SpeechControls rate={rate} volume={volume} change={change} disabled={preparing}/>}
        {call && reader && <label className="check cv-caption-option">
          <input type="checkbox" data-voice-captions="" disabled={preparing} checked={!!review.captions}
            onChange={event => setReview({ ...review, captions: event.currentTarget.checked })}/>
          <Captions size={17} aria-hidden/>
          <span>{tr('Mostra i sottotitoli per questa chiamata')}</span>
        </label>}
        {dictation && recognizers.length <= 1 && <small>{tr('Motore di dettatura')} · {dictation}</small>}
        {review.inventory && <VoiceCheckHint disabled={preparing} onLeave={dismiss}/>}
        {!review.inventory && !review.error && <p role="status">{tr('Caricamento…')}</p>}
        {review.error && <p role="alert">{tr(voiceInventoryError)}</p>}
        {missingSetup && review.inventory && <div data-voice-setup="">
          <VoiceSetup language={review.language} inputMissing={!settings.recognizer} whisperRepair={inventory.whisperRepair}
            readerMissing={call ? !reader : undefined} disabled={preparing} onLeave={dismiss}/>
        </div>}
        {!supported && <p role="alert">{tr('Acquisizione audio non disponibile su questo PC')}</p>}
        {call && hasDraft && <p role="alert">{tr('Completa prima la bozza esistente nella chat.')}</p>}
        {nextModel && <p role="alert" data-voice-route-hint="">
          {tr(nextModel.hint || 'Per chiamare scegli un GGUF locale o Basalt gestito da EDEN.')}
        </p>}
        {nextModel?.to === 'memory' && s.managedInstalled && <Button className="small" data-voice-managed=""
          onClick={() => { dismiss(); go('connections', 'managed') }}>{tr('Gestisci Basalt')}</Button>}
        {nextModel?.to === 'recommended' && <Button className="small" data-voice-existing=""
          onClick={() => { dismiss(); go('hub','installed') }}>{tr('Ho già un modello')}</Button>}
        {changed && <p role="alert">{tr('Le impostazioni della chat sono cambiate. Verifica e conferma di nuovo.')}</p>}
        {changed && localModel && <strong><bdi>{localModel.label}</bdi></strong>}
      </div>
    </Dialog>}
  </>
}
