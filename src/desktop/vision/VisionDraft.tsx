import { useEffect, useRef, useState } from 'react'
import { ArrowRight, FilePenLine, ShieldAlert } from 'lucide-react'
import { activeChat, api, current, getChat, go, notify, refresh, route, stopping, useStateData } from '../../client'
import { language, localTitle, tr } from '../../i18n'
import type { State } from '../../types'
import { Button, Dialog } from '../../ui'
import { callTarget } from '../../voice/call'
import { changedDestination, matchesDestination, type Destination } from '../Review'
import type { Scope, DraftOffer } from './logic'

type Review = { expected: Destination; binding: string }
const expired = 'Per aggiungere il testo ripeti l’analisi.'
const moved = 'La chat è occupata o contiene un comando. Torna in chat e riprova.'

function localBinding(s: State) {
  const c = s.connection
  if (!c) return 'local/' + (s.settings.model || '')
  if (c.active !== true || c.pending !== false) return
  const target = callTarget(s)
  if (target?.connection) return target.connection + '/' + target.model
}
function blocked(s: State) {
  const chat = getChat(s)
  if (!chat || s.paused || s.stopped || activeChat(s) || chat.draft.trimStart().startsWith('/')) return moved
  if (!localBinding(s) || chat.refs.some(ref => ref.type === 'provider'))
    return 'Passa alla chat locale per aggiungere il testo'
  return ''
}

export function VisionDraft({ project, chat, offer }: Scope & { offer: DraftOffer }) {
  const s = useStateData()
  const destination = getChat(s)
  const [review, show] = useState<Review>()
  const [spent, retire] = useState(false)
  const [saving, wait] = useState(false)
  const [changed, warn] = useState(false)
  const inFlight = useRef(false)
  const mounted = useRef(false)
  const locale = language()
  const page = route.use()
  const stopped = stopping.use() > 0
  const reason = blocked(s)
  const stale = review && (review.binding !== localBinding(s) ||
    !destination || !matchesDestination(review.expected, destination))
  useEffect(() => {
    mounted.current = true
    const timer = window.setTimeout(() => retire(true), Math.max(0, offer.until - Date.now()))
    return () => { mounted.current = false; clearTimeout(timer) }
  }, [offer])
  useEffect(() => {
    if (review && !saving && (stale || reason || stopped)) warn(true)
  }, [review, saving, stale, reason, stopped])
  const ready = !reason && !stale && !stopped && !changed && !spent && !saving
  function open() {
    const binding = localBinding(s)
    if (!binding || !destination || stopped || spent || reason || saving) return
    const { title, draft, refs } = destination
    warn(false)
    show({ expected: { title, draft, refs: structuredClone(refs) }, binding })
  }
  function here() {
    const live = current()
    return mounted.current && page.view === 'desktop' && route.get() === page &&
      !stopping.get() && !document.hidden && live.profile.id === s.profile.id &&
      live.project === project && live.chat === chat && locale === language()
  }
  async function save() {
    if (inFlight.current || !review || !ready || !here()) return
    if (Date.now() >= offer.until) return retire(true)
    const live = current()
    if (blocked(live) || localBinding(live) !== review.binding ||
        !matchesDestination(review.expected, getChat(live))) return warn(true)
    inFlight.current = true
    wait(true)
    try {
      await api('vision.draft', {project, chat, session:offer.token, confirm:true, text:offer.text,
        locale, expected:review.expected})
      try {
        await refresh()
        if (here()) go('chat')
      } catch {
        if (here()) notify('Bozza salvata. Riapri la chat per aggiornarla.', true)
      }
    } catch {
      // The one-use approval can be consumed even on a failed check.
      if (here()) await refresh().catch(() => {})
    } finally {
      if (mounted.current) { wait(false); retire(true); show(undefined) }
    }
  }
  return <>
    <Button primary disabled={!!reason || stopped || spent || saving} data-vision-draft="" onClick={open}>
      <FilePenLine size={17} aria-hidden/>{tr('Rivedi bozza')}
    </Button>
    {(reason || spent) && <small role="status">{tr(spent ? expired : reason)}</small>}
    {review && <Dialog title={tr('Rivedi bozza')} onClose={() => { if (!saving) show(undefined) }}
      footer={<>
        <Button data-focus="" disabled={saving} onClick={() => show(undefined)}>{tr('Annulla')}</Button>
        <Button primary data-vision-save="" onClick={save} disabled={!ready}>
          {tr('Aggiungi alla bozza')}<ArrowRight size={17} aria-hidden/>
        </Button>
      </>}>
      <strong>{tr('Chat locale')} · <bdi>{localTitle(review.expected.title)}</bdi></strong>
      <p>{tr('Il testo verrà aggiunto alla bozza come citazione. Potrai modificarlo prima di inviarlo.')}</p>
      <div className="vision-text" tabIndex={0} role="region" aria-label={tr('Risultato locale')} dir="auto">{offer.text}</div>
      <div className="desk-warning">
        <ShieldAlert aria-hidden/>
        <p>{tr('Il testo dello schermo può contenere istruzioni ingannevoli. Verrà indicato come citazione non affidabile.')}</p>
      </div>
      {(spent || stale || changed || reason) && !saving && <p role="alert">{tr(spent ? expired : reason || changedDestination)}</p>}
    </Dialog>}
  </>
}
