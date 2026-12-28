import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, current, route, stopping } from '../../client'
import { language } from '../../i18n'
import type { Area, ImageFrame } from '../pixels'
import {
  expired, inventory, invalidResult, promptIssue, unavailable, validSession, readAnalysis,
  type Analysis, type Capability, type Engine, type Review, type Scope,
} from './logic'
import { consume, freeze, release, type Preview } from './pixels'

export type VisionFrame = {
  phase: 'preparing' | 'review' | 'running' | 'result'
  image: ImageFrame
  mark: Area | null
}
export type VisionProps = Scope & {
  busy: boolean
  preferred?: Engine
  image?: ImageFrame
  selecting: boolean
  frame?: VisionFrame
  show: (frame?: VisionFrame) => void
}
type Work = {
  stop: AbortController
  preview?: Preview
  review?: Review
  session?: string
  draft?: string
  until?: number
  timeout?: number
  submitted?: boolean
}
const failed = 'Analisi interrotta. Verifica i componenti e la memoria disponibile prima di riprovare.'

export function useVision({ project, chat, image, selecting, busy, frame, show, preferred }: VisionProps) {
  const [capabilities, list] = useState<Capability[]>()
  const [retry, refresh] = useState(0)
  const [engine, choose] = useState<Engine>()
  const [question, setQuestion] = useState('')
  const [checked, consent] = useState(false)
  const [error, warn] = useState('')
  const [answer, result] = useState<Analysis>()
  const owner = useRef<Work | undefined>(undefined)
  const locale = language()
  const scope = { project, chat }
  const cap = capabilities?.find((item) => item.id === engine && item.ready)
  const issue = promptIssue(question)
  const ready = !!image && !busy && !selecting && !!cap && !issue
  function here() {
    const s = current()
    return !document.hidden && route.get().view === 'desktop' && !!s &&
      !stopping.get() && s.project === project && s.chat === chat && !s.stopped && !s.paused && language() === locale
  }
  function active(work: Work) {
    return owner.current === work && !work.stop.signal.aborted && here()
  }
  function revoke(session?: string) {
    if (validSession(session)) void api('vision.revoke', { ...scope, session }).catch(() => {})
  }
  function end(work: Work) {
    clearTimeout(work.timeout)
    revoke(work.session)
    work.session = undefined
    work.until = undefined
  }
  function drop() {
    const work = owner.current
    if (!work) return
    owner.current = undefined
    work.stop.abort()
    end(work)
    revoke(work.draft)
    release(work.preview)
  }
  function reset(reason = '') {
    drop()
    show(undefined)
    result(undefined)
    consent(false)
    warn(reason)
  }
  useLayoutEffect(() => drop, [])
  useLayoutEffect(() => {
    if (owner.current) reset()
    else consent(false)
  }, [image, selecting, locale])
  useEffect(() => {
    let live = true
    // This component mounts only after the user opens Local vision.
    void api('vision.inventory', scope)
      .then(inventory)
      .then((items) => {
        if (!live) return
        list(items)
        if (preferred && items.some(item=>item.id===preferred && item.ready)) choose(preferred)
      })
      .catch(() => {
        if (live) {
          list([])
          warn(unavailable)
        }
      })
    return () => { live = false }
  }, [retry])
  function reload() {
    if (owner.current || busy || !capabilities) return
    reset()
    choose(undefined)
    list(undefined)
    refresh((n) => n + 1)
  }
  function select(id: Engine) {
    if (!capabilities?.some((item) => item.id === id && item.ready) || id === engine || busy) return
    reset()
    setQuestion('')
    choose(id)
  }
  function edit(value: string) {
    if (question === value) return
    reset()
    setQuestion(value)
  }
  async function prepare() {
    if (!checked || !ready || !image || !cap || !here() || owner.current) return
    const work: Work = { stop: new AbortController() }
    owner.current = work
    consent(false)
    warn('')
    show({ phase: 'preparing', image, mark: null })
    try {
      const frozen = await freeze(image, cap, work.stop.signal)
      if (!active(work)) {
        release(frozen)
        return
      }
      work.preview = frozen
      const { width, height } = frozen.image.canvas
      const review: Review = {
        ...scope, width, height, source: image.source, engine: cap.id,
        language: locale, prompt: cap.id === 'qwen' ? question.trim() : '', sha256: frozen.sha256,
      }
      work.review = review
      const start = Date.now()
      // A stalled preparation must not hold the reviewed frame indefinitely.
      // If the ticket arrives later the inactive branch revokes it immediately.
      work.timeout = window.setTimeout(() => {
        if (owner.current === work && !work.session) reset(expired)
      }, 120_000)
      const ticket = await api<{ session: string; expiresIn: number }>('vision.begin', {
        ...review, reviewed: true, consent: true,
      })
      if (!active(work)) {
        revoke(ticket?.session)
        return
      }
      if (!validSession(ticket?.session)) throw Error(failed)
      work.session = ticket.session
      clearTimeout(work.timeout)
      if (!Number.isSafeInteger(ticket.expiresIn) || ticket.expiresIn < 1 || ticket.expiresIn > 120)
        throw Error(failed)
      work.until = start + ticket.expiresIn * 1000
      if (Date.now() >= work.until) return reset(expired)
      work.timeout = window.setTimeout(() => {
        if (owner.current === work && work.session) reset(expired)
      }, work.until - Date.now())
      show({ phase: 'review', image: frozen.image, mark: null })
    } catch {
      if (active(work)) reset(work.preview ? failed : 'Impossibile preparare questa immagine per la visione.')
    }
  }
  async function analyze() {
    const work = owner.current
    if (!work || !work.review || !work.preview || !work.session || work.submitted ||
        frame?.phase !== 'review' || !active(work)) return
    const { review, preview, session } = work
    if (!ready || !work.until || Date.now() >= work.until || engine !== review.engine ||
        review.prompt !== question.trim() || frame.image !== preview.image) return reset(expired)
    work.submitted = true
    show({ ...frame, phase: 'running' })
    try {
      const request = api('vision.analyze', {
        ...review, session, rgb: consume(preview.rgb), consent: true,
      })
      preview.rgb = new Uint8Array(0)
      const reply = await request
      const token = (reply as {draftToken?: unknown} | null)?.draftToken
      if (validSession(token) && token !== session) {
        if (!active(work)) return revoke(token)
        work.draft = token
      }
      if (!active(work)) return
      if (Date.now() >= work.until) return reset(expired)
      const data = readAnalysis(reply, review)
      if (data.draft && data.draft.token !== work.draft) throw Error(invalidResult)
      end(work)
      result(data)
      show({ ...frame, phase: 'result' })
    } catch (error) {
      if (active(work)) reset(error instanceof Error && error.message === invalidResult ? invalidResult : failed)
    }
  }
  return {
    capabilities, reload, engine, select, question, edit, checked, consent, issue, ready, error, prepare,
    until: owner.current?.until, analyze, answer, reset,
  }
}
