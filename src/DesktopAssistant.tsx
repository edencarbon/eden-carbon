import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import {
  AppWindow,
  Check,
  ChevronRight,
  ClipboardPaste,
  FileImage,
  LayoutGrid,
  LockKeyhole,
  Monitor,
  RefreshCw,
  ScanEye,
  ScanText,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react'
import { api, current, getChat, go, notify, refresh, route, stopping, useStateData } from './client'
import { language, regional, tr } from './i18n'
import { Button, Dialog, PageHead, Select } from './ui'
import type { State } from './types'
import ImagePanel from './desktop/ImagePanel'
import Vision, { type VisionFrame } from './desktop/vision'
import Review, { changedDestination, matchesDestination, type Destination } from './desktop/Review'
import {
  applyArea,
  discard,
  fileImage,
  fitted,
  grayPixels,
  type Area,
  type ImageFrame,
  type Limits,
} from './desktop/pixels'
import { canCapture, windowImage } from './desktop/window'
import { ScreenDesk } from './desktop/screens'
import { watchMinimize } from './desktop/screens/minimize'
import './desktop.css'

type Running = 'file' | 'window' | 'ocr' | 'save'
type Work = { job?: AbortController; canvas?: HTMLCanvasElement; session?: string; timeout?: number }
const labels: Record<Running, string> = {
  file: 'Apertura immagine…',
  window: 'Selezione finestra in corso…',
  ocr: 'Lettura locale in corso…',
  save: 'Salvataggio bozza…',
}
const expired = 'Autorizzazione per l’immagine scaduta'
function friendly(tag: string) {
  try {
    return (new Intl.DisplayNames([regional()], { type: 'language' }).of(tag) || tag) + ' · ' + tag
  } catch {
    return tag
  }
}
function ScreenChoices({paused, openWindows}: {paused: boolean; openWindows: () => void}) {
  const id = useId()
  return <nav className="desk-destinations" aria-label={tr('Schermi')}>
    <Button className="plain" data-desk-screens="" disabled={paused} onClick={openWindows}
      aria-labelledby={id+'-windows'} aria-describedby={id+'-windows-help'}>
      <Monitor aria-hidden/>
      <span>
        <strong id={id+'-windows'}>{tr('Questo PC')} · Windows</strong>
        <small id={id+'-windows-help'}>{tr('Passa tra le app, organizza le finestre o autorizza un’anteprima dello schermo.')}</small>
      </span>
      <ChevronRight aria-hidden/>
    </Button>
    <Button className="plain" data-desk-virtual="" disabled={paused} onClick={()=>go('noca','screens')}
      aria-labelledby={id+'-linux'} aria-describedby={id+'-linux-help'}>
      <LayoutGrid aria-hidden/>
      <span>
        <strong id={id+'-linux'}>{tr('Schermi virtuali NOCA')} · Linux</strong>
        <small id={id+'-linux-help'}>{tr('Controlla fino a 8 desktop temporanei separati da Windows. Servono NOCA e WSL2.')}</small>
      </span>
      <ChevronRight aria-hidden/>
    </Button>
  </nav>
}

function ImageGuide() {
  return <details className="desk-requirements">
    <summary>{tr('Quale strumento mi serve?')}</summary>
    <dl>
      <dt>Windows OCR</dt>
      <dd>{tr('Estrae il testo usando le lingue di Windows. Non serve un modello IA.')}</dd>
      <dt>Qwen3-VL</dt>
      <dd>{tr('Descrive foto e schermate. Servono il modello e il file immagini mmproj della stessa versione.')}</dd>
      <dt>OmniParser</dt>
      <dd>{tr('Individua pulsanti e icone. Servono il rilevatore e OmniVision-2.')}</dd>
    </dl>
    <p>{tr('Seleziona Visione locale per verificare i componenti di Qwen3-VL e OmniParser.')}</p>
  </details>
}

function Workspace({ s, entry }: { s: State; entry?:string }) {
  const { project, chat } = s
  const scope = { project, chat }
  const pendingStop = stopping.use() > 0
  const paused = pendingStop || s.stopped || s.paused
  // The global banner distinguishes pause from stop and owns the resume button.
  const pauseNotice = s.paused ? tr('Per continuare, premi «Riattiva coda». L’anteprima resta spenta.')
    : s.stopped ? tr('Arresto globale attivo') : tr('Interruzione in corso')
  const [view, setView] = useState<'screens' | 'return' | 'frame' | 'editor'>(entry === 'screens' ? 'screens' : 'editor')
  const screens = view === 'screens' || view === 'return'
  const fromPreview = view === 'frame'
  const frameTitle = useRef<HTMLHeadingElement>(null)
  const [ask, askWindow] = useState(false)
  const [limits, available] = useState<Limits>()
  const [locale, setLocale] = useState('')
  const [loading, wait] = useState(true)
  const [image, show] = useState<ImageFrame>()
  const [area, select] = useState<Area | null>(null)
  const [lines, result] = useState<string[]>()
  const [vision, setVision] = useState(entry === 'vision' || entry === 'vision:general' || entry === 'vision:hud')
  const [preferred, prefer] = useState<'omni'|'qwen'|undefined>(entry === 'vision:hud' ? 'omni' : entry === 'vision:general' ? 'qwen' : undefined)
  const [frame, setFrame] = useState<VisionFrame>()
  const [checked, consent] = useState(false)
  const [stage, busy] = useState<Running>()
  const [error, warn] = useState('')
  const [reload, attempt] = useState(0)
  const file = useRef<HTMLInputElement>(null)
  const owner = useRef<Work>({})
  const mounted = useRef(false)
  const capture = canCapture()
  function revoke(session = owner.current.session) {
    if (session) void api('desktop.revoke', { ...scope, session }).catch(() => {})
    if (owner.current.session === session) owner.current.session = undefined
  }
  function dispose() {
    const w = owner.current
    w.job?.abort()
    clearTimeout(w.timeout)
    revoke()
    if (w.canvas) discard(w.canvas)
    owner.current = {}
  }
  function clear(reason = '') {
    dispose()
    setView(previous => previous === 'frame' ? 'editor' : previous)
    setVision(false)
    prefer(undefined)
    setFrame(undefined)
    show(undefined)
    result(undefined)
    select(null)
    consent(false)
    busy(undefined)
    askWindow(false)
    warn(reason)
  }
  function here() {
    const state = current()
    return !stopping.get() && state.project === project && state.chat === chat && !state.stopped && !state.paused
  }
  function start(kind: Running) {
    if (owner.current.job || !here()) return
    const task = new AbortController()
    owner.current.job = task
    busy(kind)
    warn('')
    return task
  }
  function active(task: AbortController) {
    return owner.current.job === task && !task.signal.aborted && here()
  }
  function finish(task: AbortController) {
    if (owner.current.job !== task) return
    owner.current.job = undefined
    busy(undefined)
  }
  useLayoutEffect(() => {
    if (!fromPreview) return
    // The stream has stopped. Keep only the minimize check for this still,
    // including after edits replace its canvas. A late reply cannot clear a new job.
    const work = owner.current
    const watch = new AbortController()
    watchMinimize(watch.signal, () => {
      if (owner.current === work && work.canvas) clear()
    })
    return () => watch.abort()
  }, [fromPreview])
  useLayoutEffect(() => {
    if (!fromPreview || document.hidden || document.activeElement !== document.body) return
    // Repeated Enter after a handoff must never tick consent or start analysis.
    frameTitle.current?.focus({ preventScroll: true })
    frameTitle.current?.scrollIntoView({ block: 'center', inline: 'nearest' })
  }, [fromPreview])
  useEffect(() => {
    let live = true
    if (!paused && !screens) {
      wait(true)
      api<Limits>('desktop.inventory', scope)
        .then((info) => {
          if (!live) return
          available(info)
          setLocale(info.languages.find((tag) => tag.toLowerCase().split('-')[0] === language()) || '')
        })
        .catch(() => {
          if (live) available(undefined)
        })
        .finally(() => {
          if (live) wait(false)
        })
    }
    return () => {
      live = false
    }
  }, [reload, paused, screens])
  useEffect(() => {
    mounted.current = true
    const hide = () => {
      if (document.hidden) clear()
    }
    const leave = () => clear()
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', leave)
    return () => {
      mounted.current = false
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', leave)
      dispose()
    }
  }, [])
  useEffect(() => {
    if (paused) clear()
  }, [paused])
  async function open(source: File | 'window') {
    askWindow(false)
    if (owner.current.canvas) return
    const kind = source === 'window' ? 'window' : 'file'
    const task = start(kind)
    if (!task) return
    owner.current.timeout = window.setTimeout(() => clear(expired), 90_000)
    try {
      const canvas = await (source === 'window' ? windowImage(task.signal) : fileImage(source, task.signal))
      if (!active(task)) {
        discard(canvas)
        return
      }
      owner.current.canvas = canvas
      show({ source: kind, canvas, covers: 0 })
    } catch (e) {
      if (active(task)) warn(e instanceof Error ? e.message : 'Immagine non valida per la lettura')
    } finally {
      if (owner.current.job === task) {
        clearTimeout(owner.current.timeout)
        if (owner.current.canvas) owner.current.timeout = window.setTimeout(() => clear(expired), 600_000)
      }
      finish(task)
    }
  }
  function switchMode(next: boolean) {
    if (stage || lines || paused || next === vision) return
    consent(false)
    warn('')
    setFrame(undefined)
    setVision(next)
  }
  function edit(selection: Area | null) {
    if (stage || lines || frame) return
    select(selection)
    consent(false)
    warn('')
  }
  function apply(action: 'cover' | 'crop') {
    if (!image || !area || stage || lines || frame) return
    const next = applyArea(image, area, action)
    owner.current.canvas = next.canvas
    show(next)
    edit(null)
  }
  function revise() {
    revoke()
    result(undefined)
    warn('')
    consent(false)
  }
  async function recognize() {
    if (vision || !image || !limits || area || !checked || !locale || lines || stage) return
    const task = start('ocr')
    if (!task) return
    consent(false)
    try {
      const { gray, width, height, sha256 } = await grayPixels(image.canvas, limits, task.signal)
      if (!active(task)) return
      const approved = { ...scope, source: image.source, language: locale, width, height, consent: true }
      const { session } = await api<{ session: string }>('desktop.begin', {
        ...approved,
        sha256,
        reviewed: true,
      })
      if (!active(task)) {
        revoke(session)
        return
      }
      owner.current.session = session
      const { lines } = await api<{ lines: string[] }>('desktop.recognize', {
        ...approved,
        session,
        gray,
      })
      if (active(task)) result(lines)
    } catch (e) {
      if (active(task)) {
        revoke()
        warn(e instanceof Error ? e.message : String(e))
      }
    } finally {
      finish(task)
    }
  }
  async function save(text: string, expected: Destination) {
    const session = owner.current.session
    if (!session || !lines || stage || !text.trim() || current().connection?.active) return
    const task = start('save')
    if (!task) return
    try {
      if (!matchesDestination(expected, getChat(current()))) throw Error(changedDestination)
      try {
        await api('desktop.draft', { ...scope, session, confirm: true, text, locale: language(), expected })
      } catch (e) {
        // A title, draft or attachment can change after the last React render.
        // Refresh for a new review. Never retry a write on the user's behalf.
        if (active(task)) await refresh().catch(() => {})
        throw e
      }
      if (!active(task)) return
      owner.current.session = undefined
      clear()
      try {
        await refresh()
        if (mounted.current && here()) go('chat')
      } catch {
        notify('Bozza salvata. Riapri la chat per aggiornarla.', true)
      }
    } finally {
      finish(task)
    }
  }
  const ready = !!limits?.languages.length && !loading
  const notes = ['Scegli una sola immagine', 'Copri i dati riservati', vision ? 'Controlla il risultato' : 'Controlla il testo']
  const processing = stage || frame?.phase === 'preparing' || frame?.phase === 'running'
  let scaled
  if (image && limits && ready)
    try {
      scaled = fitted(image.canvas, limits)
    } catch {}
  const step = lines || frame?.phase === 'result' ? 2 : image ? 1 : 0
  if(screens)return <ScreenDesk project={project} chat={chat} paused={paused} pauseNotice={pauseNotice}
    returning={view === 'return'} assistant={()=>setView('editor')}
    onFrame={(value, task)=>{
      if(!mounted.current||!here()||document.hidden||owner.current.canvas){discard(value.canvas);return}
      owner.current.canvas=value.canvas
      owner.current.timeout=window.setTimeout(()=>clear(expired),600000)
      setView('frame')
      consent(false)
      prefer(task === 'ocr' ? undefined : task)
      setVision(task !== 'ocr')
      show(value)
    }}/>
  return (
    <>
      <PageHead title={tr('Assistente desktop')}>
        {(image || stage) && (
          <Button disabled={stage === 'save'} data-desk-clear="" onClick={() => {
            clear()
            if (fromPreview) setView('return')
          }}>
            {processing ? <Square /> : <Trash2 />}
            {tr(processing ? 'Interrompi e cancella' : fromPreview ? 'Cancella e torna a Schermi' : 'Cancella anteprima')}
          </Button>
        )}
      </PageHead>
      <div className="desk-root" aria-label={tr('Assistente desktop')} role="region">
        {!image&&!stage&&<ScreenChoices paused={paused} openWindows={()=>{clear();setView('screens')}}/>}
        {(image||stage)&&<div className="desk-steps">
          <ol>
            {notes.map((title, i) => (
              <li key={title} aria-current={i === step ? 'step' : undefined}>
                <span>{step > i ? <Check /> : i + 1}</span>
                {fromPreview && i === 0
                  ? <h2 className="screen-frame-title" data-screen="review" ref={frameTitle} tabIndex={-1}>{tr('Video interrotto')}</h2>
                  : tr(title)}
              </li>
            ))}
          </ol>
          <div>
            <LockKeyhole />
            {tr('Solo lettura')}
          </div>
        </div>}
        {(error || paused) && (
          <p role={paused ? 'status' : 'alert'} className="desk-alert">
            {paused ? pauseNotice : tr(error)}
          </p>
        )}
        {stage && (
          <div className="desk-alert" role="status">
            <span className="desk-dot" />
            {tr(labels[stage])}
          </div>
        )}
        <div className="desk-layout" data-vision-phase={frame?.phase}>
          {!image ? (
            <section className="desk-card desk-start">
              {!stage&&<div className="desk-image-mode">
                <LockKeyhole aria-hidden/>
                {tr('Una sola immagine · Solo lettura')}
              </div>}
              <h2>{tr(vision ? 'Esamina un’immagine sul PC' : 'Leggi il testo da un’immagine')}</h2>
              <p>
                {tr(vision
                  ? 'Scegli una foto o una singola finestra. Potrai ritagliare l’immagine e coprire i dati riservati prima dell’analisi.'
                  : 'Apri un’immagine o scegli una finestra. Vedrai l’anteprima prima di avviare il riconoscimento su questo PC.',
                )}
              </p>
              <div className="desk-actions">
                <input
                  ref={file}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp"
                  hidden
                  data-desk-file=""
                  disabled={paused || !!stage}
                  onChange={(e) => {
                    const f = e.currentTarget.files?.[0]
                    e.currentTarget.value = ''
                    if (f) void open(f)
                  }}
                />
                <Button
                  primary
                  disabled={paused || !!stage}
                  data-desk-open=""
                  onClick={() => file.current?.click()}
                >
                  <FileImage />
                  {tr('Apri immagine')}
                </Button>
                <Button
                  disabled={!capture || paused || !!stage}
                  data-desk-window=""
                  onClick={() => askWindow(true)}
                >
                  <AppWindow />
                  {tr('Scegli una finestra')}
                </Button>
              </div>
              <small>{tr('PNG, JPEG o WebP fino a 32 MB')}</small>
              <label className="desk-paste">
                <ClipboardPaste aria-hidden="true" />
                <input
                  type="text"
                  data-desk-paste=""
                  disabled={paused || !!stage}
                  aria-label={tr('Incolla qui un’immagine con Ctrl+V')}
                  placeholder={tr('Incolla qui un’immagine con Ctrl+V')}
                  inputMode="none"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value=""
                  onChange={() => {}}
                  onDrop={(e) => e.preventDefault()}
                  onPaste={(e) => {
                    // This focused field receives a user paste event. Never query
                    // the clipboard, read plain text, or follow pasted URLs.
                    e.preventDefault()
                    const files = e.clipboardData.files
                    if (
                      files.length !== 1 ||
                      !['image/png', 'image/jpeg', 'image/webp'].includes(files[0].type)
                    ) {
                      warn('Incolla una sola immagine PNG, JPEG o WebP.')
                      return
                    }
                    void open(files[0])
                  }}
                />
              </label>
              {!capture && (
                <small>{tr('Il selettore di finestre non è disponibile. Apri un’immagine.')}</small>
              )}
            </section>
          ) : (
            <ImagePanel
              image={frame?.image || image}
              selection={frame ? frame.mark : area}
              choose={edit}
              apply={apply}
              editable={!stage && !lines && !frame}
            />
          )}
          <aside className="desk-card desk-side">
            {!lines && (
              <div className="vision-modes" role="group" aria-label={tr('Come esaminare l’immagine')}>
                <Button data-vision-ocr="" aria-pressed={!vision} disabled={paused || !!stage} onClick={() => switchMode(false)}>
                  <ScanText aria-hidden />{tr('Testo')} · OCR
                </Button>
                <Button data-vision-open="" aria-pressed={vision} disabled={paused || !!stage} onClick={() => switchMode(true)}>
                  <ScanEye aria-hidden />{tr('Visione locale')}
                </Button>
              </div>
            )}
            {vision && !paused ? (
              <Vision
                project={project}
                chat={chat}
                preferred={preferred}
                image={image}
                selecting={!!area}
                busy={!!stage}
                frame={frame}
                show={setFrame}
              />
            ) : lines ? (
              <Review
                lines={lines}
                connected={!!s.connection?.active}
                busy={!!stage}
                destination={getChat(s)}
                revise={revise}
                save={save}
              />
            ) : (
              <>
                <div className="desk-row">
                  <h2>{tr('Lettura del testo')}</h2>
                  <Button
                    className="icon"
                    label={tr('Rileva lingue OCR')}
                    disabled={paused || !!stage || loading}
                    onClick={() => {
                      consent(false)
                      attempt(reload + 1)
                    }}
                  >
                    <RefreshCw />
                  </Button>
                </div>
                {paused ? null : loading ? (
                  <p role="status">{tr('Controllo lingue di Windows…')}</p>
                ) : ready && limits ? (
                  <div className="desk-fields">
                    <span>{tr('Lingua del testo')}</span>
                    <Select
                      label={tr('Lingua del testo')}
                      disabled={!!stage}
                      value={locale}
                      onChange={(tag) => {
                        setLocale(tag)
                        consent(false)
                        warn('')
                      }}
                      items={[
                        ['', tr('Scegli una lingua')],
                        ...limits.languages.map((tag) => [tag, friendly(tag)] as [string, string]),
                      ]}
                    />
                    <small>{tr('Sono disponibili solo le lingue OCR installate in Windows.')}</small>
                  </div>
                ) : (
                  <p role="status">
                    {tr('Nessuna lingua OCR disponibile. Controlla i pacchetti lingua di Windows e riprova.')}
                  </p>
                )}
                <div className="desk-rule" />
                <div className="desk-guidance">
                  <ShieldCheck />
                  <div>
                    <h3>{tr('Prima della lettura')}</h3>
                    <p>
                      {tr(
                        'Ritaglia ciò che ti serve e copri nomi, codici e altri dati personali. Windows leggerà solo i pixel rimasti visibili.',
                      )}
                    </p>
                  </div>
                </div>
                {image && (
                  <>
                    {area ? (
                      <p className="desk-alert">{tr('Applica o deseleziona l’area prima della lettura.')}</p>
                    ) : ready && !scaled ? (
                      <p role="alert">{tr('Immagine non valida per la lettura')}</p>
                    ) : (
                      <>
                        {scaled &&
                          (scaled.width !== image.canvas.width || scaled.height !== image.canvas.height) && (
                            <small>
                              {tr('Dimensioni per la lettura')} · {scaled.width} × {scaled.height} px
                            </small>
                          )}
                        <label className="desk-check">
                          <input
                            type="checkbox"
                            data-desk-consent=""
                            checked={checked}
                            disabled={!ready || !locale || !!stage}
                            onChange={(e) => consent(e.target.checked)}
                          />
                          {tr('Ho controllato l’anteprima e autorizzo questa lettura.')}
                        </label>
                      </>
                    )}
                    <Button
                      primary
                      data-desk-read=""
                      disabled={paused || !ready || !scaled || !checked || !!area || !locale || !!stage}
                      onClick={recognize}
                    >
                      <ScanText />
                      {tr('Leggi testo sul PC')}
                    </Button>
                  </>
                )}
                <small>
                  {tr(
                    'L’anteprima si cancella quando esci o dopo 10 minuti. Solo il testo che confermi viene salvato in bozza.',
                  )}
                </small>
              </>
            )}
            {!image&&!paused&&!stage&&<ImageGuide/>}
          </aside>
        </div>
      </div>
      {ask && (
        <Dialog
          title={tr('Scegli una finestra')}
          onClose={() => askWindow(false)}
          footer={
            <>
              <Button onClick={() => askWindow(false)}>{tr('Annulla')}</Button>
              <Button
                primary
                data-desk-allow=""
                onClick={() => {
                  void open('window')
                }}
              >
                {tr('Autorizza una sola acquisizione')}
              </Button>
            </>
          }
        >
          <p>
            {tr(
              'Il selettore di sistema può mostrare più sorgenti. Scegli una finestra autorizzata, senza password o altre informazioni riservate.',
            )}
          </p>
          <p>
            {tr(
              'EDEN conserva un fotogramma, senza audio, e interrompe la condivisione. Puoi annullare nel selettore. Nessun programma verrà controllato.',
            )}
          </p>
        </Dialog>
      )}
    </>
  )
}

export default function DesktopAssistant() {
  const s = useStateData()
  const page=route.use()
  const [visit, setVisit] = useState({page, index:0})
  // A fresh command, even for the same route, ends the previous capture.
  // A local handoff to the crop editor keeps the current owner.
  if(visit.page!==page)setVisit({page,index:visit.index+1})
  return <Workspace s={s} entry={page.target} key={JSON.stringify([s.project,s.chat,visit.index])} />
}
