import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Square, Volume2 } from 'lucide-react'
import { api, modal, route, snapshot, stopping, useStateData } from '../client'
import { labelIn, language, languages, tr } from '../i18n'
import { Button, Dialog, Select } from '../ui'
import { SpeechControls, useSpeechOutput } from './SpeechControls'
import { Session } from './session'
import { readingPages } from './readingPages'
import { useVoiceUpdate } from './useVoiceUpdate'
import { VoiceCheckHint, VoiceSetup, voiceInventoryError } from './VoiceSetup'
import { canUseSpeech, reviewedSpeech } from '../setup/voice-recheck'
import { hasSpeechText, type Grant, type Inventory, type Language, type Stage } from './signal'

export type Reading = { message: string; source: string; text: string }
type Request = { session?: Session; expiry?: number }
type Props = { item: Reading; clear: (next: undefined) => void }
const rights = { input: false, output: true }
const release = (request?: Request) => {
  window.clearTimeout(request?.expiry)
  request?.session?.revoke()
}

export function ReadReply({ item, clear }: Props) {
  const s = useStateData()
  const [{ profile, locale, project, chat, page }] = useState(() => ({
    profile: s.profile.id, locale: s.profile.locale, project: s.project, chat: s.chat, page: route.get(),
  }))
  const pages = useMemo(() => readingPages(item.text), [item.text])
  const [index, setIndex] = useState(0)
  const section = pages[index] ?? ''
  const [position, setPosition] = useState<number>()
  const [lang, setLang] = useState<Language>(language)
  const [inv, setInventory] = useState<Inventory>()
  const [failed, setFailed] = useState(false)
  const [version, reload] = useState(0)
  const [stage, setStage] = useState<Stage | 'grant' | 'done'>('ready')
  const [caption, setCaption] = useState(''), [error, setError] = useState('')
  const request = useRef<Request | undefined>(undefined)
  const passage = useRef<HTMLDivElement>(null)
  useEffect(() => { if (passage.current) passage.current.scrollTop = 0 }, [caption, index])
  const live = stage !== 'ready' && stage !== 'done'
  const paused = !live && position !== undefined
  const { readers, reader, rate, volume, change } = useSpeechOutput(profile, lang, inv)
  const next = () => reload(n => n + 1)
  useVoiceUpdate(s, !live, next)

  function inScope() {
    const now = snapshot.get()
    return !!now && page === route.get() && page.view === 'chat' && !stopping.get() &&
      !now.stopped && !now.paused && !modal.get().length && now.profile.id === profile && now.profile.locale === locale &&
      now.project === project && now.chat === chat && now.messages.some(m =>
        m.id === item.message && m.role === 'assistant' && m.status === 'done' && m.text === item.source)
  }
  function stop(message = '', complete = false) {
    const previous = request.current
    request.current = undefined
    release(previous)
    if (complete) setPosition(undefined)
    setStage(complete ? 'done' : 'ready')
    setError(message)
    setCaption('')
  }
  function close() { stop(); clear(undefined) }

  useEffect(() => {
    let current = true
    setFailed(false)
    setInventory(undefined)
    void api<Inventory>('voice.inventory', { project, chat }).then(result => {
      if (current) setInventory(reviewedSpeech(profile, result))
    }, () => { if (current) setFailed(true) })
    return () => { current = false }
  }, [profile, project, chat, version])

  useEffect(() => {
    const interrupt = () => { if (request.current) stop() }
    const hidden = () => { if (document.hidden) interrupt() }
    const device = () => { if (request.current) stop('I dispositivi audio sono cambiati. Riavvia la sessione.') }
    const check = () => { if (!inScope()) close() }
    const remove = [snapshot, stopping, modal, route].map(store => store.subscribe(check))
    window.addEventListener('blur', interrupt)
    window.addEventListener('pagehide', interrupt)
    document.addEventListener('visibilitychange', hidden)
    navigator.mediaDevices?.addEventListener('devicechange', device)
    check()
    return () => {
      remove.forEach(fn => fn())
      window.removeEventListener('blur', interrupt)
      window.removeEventListener('pagehide', interrupt)
      document.removeEventListener('visibilitychange', hidden)
      navigator.mediaDevices?.removeEventListener('devicechange', device)
      const previous = request.current
      request.current = undefined
      release(previous)
    }
  }, [profile, locale, project, chat, page, item, clear])

  function changeSection(next: number) {
    stop()
    setPosition(undefined)
    setIndex(next)
  }

  async function listen(start = 0) {
    const text = section.slice(start)
    const allowed = () => inScope() && !document.hidden && document.hasFocus() && canUseSpeech(profile, reader)
    if (request.current || !reader || !text || !allowed()) return
    const action: Request = {}
    request.current = action
    const active = () => request.current === action && allowed()
    setError('')
    setStage('grant')
    let cursor = start
    const sentAt = performance.now()
    try {
      const grant = await api<Grant>('voice.begin', { project, chat, consent: true, ...rights })
      if (!active()) {
        void api('voice.revoke', { project, chat, session: grant.session }).catch(() => {})
        return
      }
      const session = new Session(project, grant, rights, {
        inScope: active, level: () => {}, timing: () => {},
        status: phase => { if (phase !== 'ready' && active()) setStage(phase) },
        caption: value => {
          if (!active()) return
          // Only a playing phrase receives a caption. Ignore prefetch and
          // follow repeated phrases in order within this normalized section.
          if (value) {
            const at = section.indexOf(value, cursor)
            if (at >= 0) {
              setPosition(at)
              cursor = at + value.length
            }
          }
          setCaption(value)
        },
      }, sentAt, chat)
      action.session = session
      if (!session.valid) return stop('Sessione vocale scaduta')
      action.expiry = window.setTimeout(() => {
        if (request.current === action) stop('Sessione vocale scaduta')
      }, session.remainingMs)
      // Keep the selected text and resume offsets intact. Only the spoken
      // phrase changes when Kokoro cannot read any word in this section.
      const phrase = reader.startsWith('kokoro:') && !hasSpeechText(text)
        ? labelIn(lang, 'Puoi leggere la risposta nella chat.') : text
      await session.read({ reader, recognizer: '', input: '', output: '', rate, volume, language: lang }, phrase)
      if (active()) {
        if (session.valid) stop('', true)
        else stop('Sessione vocale scaduta')
      }
    } catch (reason) {
      if (active()) stop(reason instanceof Error ? reason.message : String(reason))
    } finally {
      if (request.current === action) stop()
    }
  }

  return createPortal(<Dialog newNoticesOnly title={tr('Leggi risposta')} onClose={close} footer={<>
    {paused && position > 0 && <Button data-read-restart="" disabled={!reader} onClick={event => {
      event.currentTarget.closest('dialog')?.querySelector<HTMLButtonElement>('[data-read-action]')?.focus()
      void listen()
    }}>{tr('Da capo')}</Button>}
    <Button primary data-read-action="" disabled={!live && (!reader || !section)}
      onKeyDown={event => { if (event.repeat && event.key === 'Enter') event.preventDefault() }}
      onClick={() => { if (live) stop(); else void listen(position) }}>
      {live ? <Square size={16} aria-hidden/> : <Volume2 size={16} aria-hidden/>}
      {tr(live ? 'Interrompi' : paused ? 'Riprendi' : 'Avvia la lettura')}
    </Button></>}>
    <div className="cv-review" data-read-phase={stage}>
      <p>{tr('Ascolta solo questa risposta sull’uscita predefinita di Windows. Il microfono resta spento.')}</p>
      {failed ? <>
        <p role="alert">{tr(voiceInventoryError)}</p>
        <Button onClick={next}>{tr('Riprova')}</Button>
      </> : !inv ? <small role="status">{tr('Caricamento…')}</small> :
        <div className="cv-options">
          <label>{tr('Lingua')}<Select value={lang} disabled={live} label={tr('Lingua')}
            items={languages.map(([id, name]): [string, string] => [id, name])}
            onChange={v => { setLang(v as Language); stop() }}/></label>
          {reader && <label>{tr('Voce di lettura')}<Select value={reader} disabled={live} label={tr('Voce di lettura')}
            items={readers.map(e => [e.id, e.name] as [string, string])}
            onChange={value => { change({ reader: value }); stop() }}/></label>}
        </div>}
      {reader && <SpeechControls rate={rate} volume={volume} change={change} disabled={live}/>}
      {inv && <VoiceCheckHint disabled={live} onLeave={close}/>}
      {inv && !reader && <VoiceSetup language={lang} readerMissing inputMissing={false} onLeave={close}/>}
      {pages.length > 1 && <div className="actions wrap">
        <Button className="icon" label={tr('Parte precedente')} disabled={live || !index}
          onClick={() => changeSection(index - 1)}><ChevronLeft size={17}/></Button>
        <span>{tr('Parte {index} di {total}', { index: index + 1, total: pages.length })}</span>
        <Button className="icon" label={tr('Parte successiva')} disabled={live || index + 1 >= pages.length}
          onClick={() => changeSection(index + 1)}><ChevronRight size={17}/></Button>
      </div>}
      <div className="cv-passage" ref={passage} tabIndex={0} lang={lang} dir="auto">{caption || section.slice(position)}</div>
      {paused && <small role="status">{tr('Riprendi dall’ultima frase iniziata.')}</small>}
      {stage !== 'ready' && <small role="status">{tr(stage === 'grant' ? 'Autorizzazione in corso' :
        stage === 'done' ? 'Lettura completata' : stage === 'reading' ? 'Lettura in corso' : 'Preparazione della voce')}</small>}
      {error && <div role="alert">{tr(error)}</div>}
    </div>
  </Dialog>, document.body)
}
