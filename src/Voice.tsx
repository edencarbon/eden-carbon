import { useEffect, useRef, useState } from 'react'
import {
  AudioLines,
  Check,
  Clock3,
  Download,
  Mic,
  MicOff,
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
  change,
  chunks,
  confirmAction,
  current,
  getChat,
  getModel,
  go,
  inProgress,
  useStateData,
} from './client'
import { Button, PageHead, Select } from './ui'
import { language, languages, localTitle, tr } from './i18n'
import type { State } from './types'
import { Session } from './voice/session'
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

function VoiceWorkspace({ s }: { s: State }) {
  const { project, chat } = s
  const [inventory, inventorySet] = useState<Inventory>()
  const [error, warn] = useState(''),
    [loading, wait] = useState(false)
  const [reader, selectReader] = useState(''),
    [recognizer, selectRecognizer] = useState('')
  const [lang, localize] = useState(language)
  const [rate, setRate] = useState(0),
    [volume, setVolume] = useState(85)
  const [input, setInput] = useState(''),
    [output, setOutput] = useState('')
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [read, enableRead] = useState(false),
    [listen, enableListen] = useState(false)
  const [autoEnd, detect] = useState(true),
    [session, opened] = useState<Session>()
  const owner = useRef<Session | undefined>(undefined)
  const [seconds, remaining] = useState(0)
  const [stage, setStage] = useState<Stage>('ready')
  const [meter, level] = useState(emptyMeter),
    [caption, subtitle] = useState('')
  const [timing, timings] = useState<{ input?: number; output?: number }>({})
  const [draft, write] = useState('')
  const [diagnosis, report] = useState<{ text: string; source: string }>()
  const [response, answer] = useState<{ id: string; message: string }>()
  const [queued, setQueued] = useState(false)
  const jobRef = useRef(''),
    revision = useRef(0),
    alive = useRef(true)
  const hold = useRef(false)
  const partial = chunks.use()
  const job = s.jobs.find((j) => j.id === response?.id)
  const active = !!job && inProgress(job)
  const generated = s.messages.find((m) => m.id === response?.message)
  const text = job && active ? partial[job.id] || '' : generated?.text || ''
  const busy = stage !== 'ready'
  const voices = inventory?.engines.filter((x) => x.mode === 'voice') || []
  const recognizers = inventory?.engines.filter((x) => x.mode === 'dictation') || []
  const selected = recognizers.find((r) => r.id === recognizer)
  const options = { reader, recognizer, language: lang, rate, input, output, volume }
  const hard = s.profile.mode === 'advanced'
  const micReady = !!navigator.mediaDevices?.getUserMedia && !!window.AudioWorkletNode
  const inputs = devices.filter((x) => x.kind === 'audioinput' && x.deviceId && x.deviceId !== 'default')
  const outputs = devices.filter((x) => x.kind === 'audiooutput' && x.deviceId && x.deviceId !== 'default')
  const voice = voices.find((x) => x.id === reader)
  const matchingLocale =
    voice?.lang === (selected?.lang || lang) && languages.some(([code]) => code === voice.lang)
  const sendAllowed =
    !!session?.valid &&
    !s.stopped &&
    !s.paused &&
    !s.connection?.active &&
    !!getModel(s) &&
    !activeChat(s) &&
    !getChat(s).draft &&
    !getChat(s).refs.length
  const authorized = !!session
  const title = localTitle(getChat(s).title)
  const model = getModel(s)?.name
  const receiving = stage === 'listening' || stage === 'asking'
  const jobBusy = active || queued
  const status = jobBusy && !busy ? 'Risposta locale in corso' : phases[stage]
  const toRead = (session?.rights.output ?? read) && !!reader
  const canListen = (session?.rights.input ?? listen) && !!recognizer
  async function load() {
    wait(true)
    warn('')
    try {
      const next = await api<Inventory>('voice.inventory', { project })
      if (!alive.current) return
      inventorySet(next)
      const voiceList = next.engines.filter((e) => e.mode === 'voice')
      const first = voiceList.find((e) => e.lang === lang) || voiceList[0]
      const stt = next.engines.find((e) => e.mode === 'dictation' && e.lang === lang)
      selectReader(first?.id || '')
      selectRecognizer(
        stt?.id || (next.whisper ? 'whisper' : next.engines.find((e) => e.mode === 'dictation')?.id || ''),
      )
    } catch (e) {
      if (alive.current) warn(message(e))
    } finally {
      if (alive.current) wait(false)
    }
  }
  async function enumerate(room: Session) {
    if (!navigator.mediaDevices?.enumerateDevices) return
    try {
      const list = await navigator.mediaDevices.enumerateDevices()
      if (room === owner.current && room.valid) setDevices(list)
    } catch {
      /* Device labels may be unavailable until the system grants access. */
    }
  }
  function cancelJob() {
    const id = jobRef.current
    jobRef.current = ''
    if (id && current().jobs.some((j) => j.id === id && inProgress(j)))
      void action('job.action', { id, project, action: 'cancel' })
  }
  function cancel() {
    ++revision.current
    hold.current = false
    owner.current?.stop()
    cancelJob()
    setQueued(false)
  }
  function revoke() {
    ++revision.current
    hold.current = false
    owner.current?.revoke()
    owner.current = undefined
    cancelJob()
    setQueued(false)
    opened(undefined)
    enableRead(false)
    enableListen(false)
    setDevices([])
    setInput('')
    setOutput('')
    level(emptyMeter)
    subtitle('')
    write('')
    timings({})
    report(undefined)
    answer(undefined)
    warn('')
  }
  async function begin() {
    if ((!toRead && !canListen) || s.stopped || owner.current) return
    const token = ++revision.current
    warn('')
    const rights = { input: canListen, output: toRead }
    const result = await api<Grant>('voice.begin', { project, consent: true, ...rights })
    if (token !== revision.current || !alive.current || document.hidden || current().stopped) {
      void api('voice.revoke', { project, session: result.session }).catch(() => {})
      return
    }
    const room = new Session(project, result, rights, {
      status: setStage,
      level,
      caption: subtitle,
      timing: (key, value) => timings((prev) => ({ ...prev, [key]: value })),
    })
    owner.current = room
    opened(room)
    remaining(result.seconds)
    void enumerate(room)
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
      if (hold.current || owner.current?.capturing) {
        hold.current = false
        owner.current?.stop()
      }
    }
    const deviceChange = () => {
      if (owner.current) void enumerate(owner.current)
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', revoke)
    window.addEventListener('keydown', keyboard)
    window.addEventListener('blur', blur)
    navigator.mediaDevices?.addEventListener('devicechange', deviceChange)
    return () => {
      alive.current = false
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', revoke)
      window.removeEventListener('keydown', keyboard)
      window.removeEventListener('blur', blur)
      navigator.mediaDevices?.removeEventListener('devicechange', deviceChange)
      revoke()
    }
  }, [])
  useEffect(() => {
    if (s.stopped || s.paused) revoke()
  }, [s.stopped, s.paused])
  useEffect(() => {
    if (!session) return
    const timer = window.setInterval(() => {
      if (!session.valid) {
        revoke()
        return
      }
      remaining(Math.ceil((session.end - Date.now()) / 1000))
    }, 500)
    return () => window.clearInterval(timer)
  }, [session])
  useEffect(() => {
    if (stage === 'listening' && session) void enumerate(session)
  }, [stage, session])
  useEffect(() => {
    if (job && !active && job.id === jobRef.current) jobRef.current = ''
  }, [job, active])
  function handle(task: Promise<void> | undefined) {
    warn('')
    const epoch = revision.current
    void task?.catch((e) => {
      if (alive.current && epoch === revision.current) warn(message(e))
    })
  }
  function record(held = false) {
    if (!session?.valid || !canListen || !micReady || session.busy || jobBusy) return
    hold.current = held
    handle(
      session.record(options, held ? false : autoEnd, (text) =>
        write((prev) => (prev.trim() ? prev.trim() + '\n' : '') + text),
      ),
    )
  }
  function releaseHold() {
    if (!hold.current) return
    hold.current = false
    owner.current?.finish()
  }
  function send() {
    if (!draft.trim() || !sendAllowed || !session?.valid) return
    const prompt = draft.trim()
    const generation = revision.current
    const modelId = getModel(s)?.id
    confirmAction(
      tr('Inviare alla chat locale?'),
      tr('Solo il testo verrà salvato nella chat {chat} e inviato a {model} su questo PC.', {
        chat: title,
        model: model || '',
      }) +
        '\n\n' +
        prompt,
      tr('Invia alla chat locale'),
      async () => {
        const now = current()
        if (
          owner.current !== session ||
          !session.valid ||
          generation !== revision.current ||
          now.connection?.active ||
          now.project !== project ||
          now.chat !== chat ||
          getModel(now)?.id !== modelId ||
          now.stopped ||
          now.paused ||
          activeChat(now) ||
          getChat(now).draft ||
          getChat(now).refs.length
        )
          throw Error('Le impostazioni della chat sono cambiate. Verifica e conferma di nuovo.')
        setQueued(true)
        try {
          // This call never carries connection, remote history, or provider consent.
          // The native chat handler fails closed if a provider is activated.
          const sent = await change<{ id: string; message: string }>('chat.send', {
            project,
            chat,
            text: prompt,
            refs: [],
          })
          if (owner.current !== session || !session.valid || generation !== revision.current) {
            if (current().jobs.some((j) => j.id === sent.id && inProgress(j)))
              void action('job.action', { project, id: sent.id, action: 'cancel' })
            return
          }
          jobRef.current = sent.id
          answer(sent)
          write('')
        } finally {
          if (generation === revision.current) setQueued(false)
        }
      },
    )
  }
  return (
    <>
      <PageHead title={tr('Voce locale')}>
        {authorized ? (
          <Button onClick={revoke}>
            <X size={17} />
            {tr('Revoca sessione')}
          </Button>
        ) : (
          <Button disabled={loading} onClick={load}>
            <RefreshCw size={17} />
            {tr('Aggiorna voci')}
          </Button>
        )}
      </PageHead>
      <section className="voice-desk">
        {error && (
          <div className="voice-alert" role="alert">
            {error}
          </div>
        )}
        {s.stopped && (
          <div className="voice-alert" role="alert">
            {tr('Arresto globale attivo. Riabilita le richieste')}
          </div>
        )}
        <div className="voice-layout">
          <article className="voice-main">
            <header className="voice-heading">
              <div className="voice-title" role="status" data-active={stage === 'listening'}>
                {stage === 'listening' ? <Mic size={22} /> : <MicOff size={22} />}
                <strong>{tr(status)}</strong>
              </div>
              {authorized ? (
                <div className="voice-clock">
                  <Clock3 size={15} />
                  {clock(seconds)}
                </div>
              ) : (
                <small>{tr('Sessione non attiva')}</small>
              )}
              {authorized && (busy || jobBusy) && (
                <Button className="small" onClick={cancel}>
                  <Square size={15} />
                  {tr('Ferma tutto')}
                </Button>
              )}
            </header>
            {!authorized ? (
              <div className="voice-intro">
                <div className="voice-symbol">
                  <AudioLines size={31} />
                </div>
                <h2>{tr('Parla o ascolta sul tuo PC')}</h2>
                <p>
                  {tr(
                    'Scegli cosa autorizzare per 20 minuti. Il microfono parte solo quando premi un pulsante di registrazione.',
                  )}
                </p>
                <div className="voice-permissions">
                  <label>
                    <input
                      type="checkbox"
                      checked={listen}
                      disabled={!recognizer}
                      onChange={(e) => enableListen(e.target.checked)}
                    />
                    <span>
                      <strong>{tr('Riconoscimento audio locale')}</strong>
                      <small>{tr('Trascrivi la voce e correggi il testo prima di inviarlo.')}</small>
                    </span>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={read}
                      disabled={!reader}
                      onChange={(e) => enableRead(e.target.checked)}
                    />
                    <span>
                      <strong>{tr('Lettura a voce alta')}</strong>
                      <small>{tr('Ascolta solo il testo o la risposta che scegli.')}</small>
                    </span>
                  </label>
                </div>
                <Button primary disabled={(!toRead && !canListen) || s.stopped || loading} onClick={begin}>
                  <ShieldCheck size={18} />
                  {tr('Autorizza sessione')}
                </Button>
                <small>
                  {tr('La sessione termina se lasci o nascondi questa schermata. EDEN non salva l’audio.')}
                </small>
                {inventory && !recognizer && !reader && (
                  <Button onClick={() => go('chat')}>{tr('Apri chat')}</Button>
                )}
              </div>
            ) : (
              <>
                {canListen && (
                  <section className="voice-record">
                    {!micReady && <p role="alert">{tr('Acquisizione audio non disponibile su questo PC')}</p>}
                    <div className="voice-row">
                      <Button
                        primary
                        disabled={!micReady || (!receiving && (busy || jobBusy))}
                        onClick={() => (receiving ? session.finish() : record())}
                      >
                        {receiving ? <Square size={16} /> : <Mic size={17} />}
                        {tr(receiving ? 'Termina e trascrivi' : 'Avvia dettatura')}
                      </Button>
                      <button
                        type="button"
                        className="button voice-hold"
                        disabled={!micReady || (busy && !hold.current) || jobBusy}
                        onPointerDown={(e) => {
                          if (e.button !== 0 || !e.isPrimary) return
                          e.currentTarget.setPointerCapture(e.pointerId)
                          record(true)
                        }}
                        onPointerUp={releaseHold}
                        onPointerCancel={() => {
                          if (hold.current) cancel()
                        }}
                        onLostPointerCapture={releaseHold}
                        onKeyDown={(e) => {
                          if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) {
                            e.preventDefault()
                            record(true)
                          }
                        }}
                        onKeyUp={(e) => {
                          if (e.key === ' ' || e.key === 'Enter') {
                            e.preventDefault()
                            releaseHold()
                          }
                        }}
                        onBlur={() => {
                          if (hold.current) cancel()
                        }}
                      >
                        {tr('Tieni premuto per parlare')}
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
                <div className="voice-compose">
                  <div className="voice-row">
                    <label htmlFor="voice-draft">{tr('Testo da rivedere')}</label>
                    <Button
                      className="icon plain"
                      disabled={!draft || busy || jobBusy}
                      label={tr('Svuota testo vocale')}
                      onClick={() => write('')}
                    >
                      <Trash2 size={16} />
                    </Button>
                  </div>
                  <textarea
                    id="voice-draft"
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
                        disabled={!draft.trim() || busy || jobBusy}
                        onClick={() => handle(session.read(options, draft))}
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
                    {s.connection?.active
                      ? tr('Disconnetti il servizio collegato per usare la chat locale.')
                      : !model
                        ? tr('Scegli un modello locale per inviare il testo.')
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
                        (active ? tr('Risposta locale in corso') : tr('Nessuna risposta disponibile'))}
                    </p>
                    {toRead && (
                      <Button
                        disabled={!text.trim() || busy || jobBusy}
                        onClick={() => handle(session.read(options, text))}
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
            <h2>{tr('Dispositivi e lingua')}</h2>
            {(!authorized || canListen) && (
              <>
                {inventory && (
                  <div className="voice-block">
                    <h3>{tr('Dettatura offline')}</h3>
                    {recognizers.length || inventory.whisper ? (
                      <Select
                        label={tr('Motore di dettatura')}
                        disabled={busy || jobBusy}
                        value={recognizer}
                        onChange={selectRecognizer}
                        items={[
                          ...(inventory.whisper
                            ? [['whisper', 'Whisper Tiny · CPU'] as [string, string]]
                            : []),
                          ...recognizers.map(
                            (e) => [e.id, 'Windows · ' + locale(e.lang) + ' · ' + e.name] as [string, string],
                          ),
                        ]}
                      />
                    ) : (
                      <p>
                        {tr('Nessun riconoscitore compatibile. Puoi scrivere e usare la lettura locale.')}
                      </p>
                    )}
                    {recognizer === 'whisper' && (
                      <label>
                        {tr('Lingua della dettatura')}
                        <Select
                          label={tr('Lingua della dettatura')}
                          disabled={busy || jobBusy}
                          value={lang}
                          items={languages.map(([k, n]) => [k, n])}
                          onChange={(v) => localize(v as typeof lang)}
                        />
                      </label>
                    )}
                    {!inventory.whisper && !authorized && (
                      <Button className="small" onClick={() => go('components', 'whisper')}>
                        <Download size={16} />
                        {tr('Configura Whisper')}
                      </Button>
                    )}
                    {authorized && canListen && (
                      <>
                        <label>
                          {tr('Microfono')}
                          <Select
                            label={tr('Microfono')}
                            value={input}
                            disabled={busy}
                            onChange={setInput}
                            items={[
                              ['', tr('Predefinito di Windows')],
                              ...inputs.map(
                                (d, i) =>
                                  [d.deviceId, d.label || tr('Microfono') + ' ' + (i + 1)] as [
                                    string,
                                    string,
                                  ],
                              ),
                            ]}
                          />
                        </label>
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
            {(!authorized || toRead) && (
              <div className="voice-block">
                <h3>{tr('Lettura di Windows')}</h3>
                {voices.length ? (
                  <Select
                    label={tr('Voce di lettura')}
                    value={reader}
                    disabled={busy}
                    onChange={selectReader}
                    items={voices.map((v) => [v.id, v.name + ' · ' + locale(v.lang)])}
                  />
                ) : (
                  <p>{tr('Nessuna voce locale. Aggiungi una voce dalle impostazioni vocali di Windows.')}</p>
                )}
                {authorized && reader && (
                  <>
                    <label>
                      {tr('Uscita audio')}
                      <Select
                        label={tr('Uscita audio')}
                        value={output}
                        disabled={busy}
                        onChange={setOutput}
                        items={[
                          ['', tr('Predefinito di Windows')],
                          ...outputs.map(
                            (d, i) =>
                              [d.deviceId, d.label || tr('Uscita audio') + ' ' + (i + 1)] as [string, string],
                          ),
                        ]}
                      />
                    </label>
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
            {authorized && (
              <div className="voice-block">
                {hard && (
                  <small>{tr('I nomi dei dispositivi possono comparire dopo il consenso di Windows.')}</small>
                )}
                {canListen && toRead && (
                  <>
                    <Button
                      className="small"
                      disabled={busy || jobBusy || !matchingLocale}
                      onClick={() => {
                        report(undefined)
                        handle(
                          session.diagnose(
                            { ...options, language: (selected?.lang || lang) as typeof lang },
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
  return <VoiceWorkspace key={s.project + '/' + s.chat} s={s} />
}
