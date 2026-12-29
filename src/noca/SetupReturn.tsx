import { useLayoutEffect, useSyncExternalStore } from 'react'
import { ArrowLeft } from 'lucide-react'
import { confirmAction, go, notify, route, snapshot, stopping } from '../client'
import { tr } from '../i18n'
import type { State } from '../types'
import { Button } from '../ui'
import { cardRoute, offerControl } from './command'
import { validGoal } from './plan'
import { isSlot } from './screens/protocol'
import { basaltStep, setupOwner } from './setupSteps'

// An explicit visit remembers a text draft OR a desktop number.
// No launch, input, image, model, route parameter or native ticket goes along.
type Return = {kind:'plan'; goal:string} | {kind:'desktop'; slot:number}
type Page = ReturnType<typeof route.get>
type Visit = {scope:string; page:Page; back:Return; next?:Page}
const listeners = new Set<() => void>()
const subscribe = (fn:()=>void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
let visit: Visit | undefined
let release: (() => void) | undefined
const read = () => visit
const changed = () => listeners.forEach(fn => fn())
function scope() {
  const s = snapshot.get()
  return s && s.project && s.chat && !s.stopped && !stopping.get()
    ? setupOwner(s) : undefined
}
function discard(expected:Visit) {
  if (visit !== expected) return
  release?.()
  release = undefined
  visit = undefined
  changed()
}
function current(item:Visit) {
  return visit === item && item.page === route.get() && item.scope === scope()
}

// Only the mounted chat card can offer its latest edit. The coordinator's
// original goal, review tickets and results are deliberately not consulted.
const plans = new WeakMap<Page,{owner:string; goal?:string; busy:boolean}>()
export function usePlanCard(page:Page, state:State, goal:string, busy:boolean) {
  const owner = setupOwner(state)
  useLayoutEffect(()=>{
    if (page.view!=='chat' || page.target!==cardRoute || !goal.trim()) return
    const card = {owner,goal:validGoal(goal.trim()) ? goal : undefined,busy}
    plans.set(page,card)
    return ()=>{ if (plans.get(page)===card) plans.delete(page) }
  },[page,owner,goal,busy])
}

export function openNocaPanel(section?:'screens',slot?:number) {
  if (slot!==undefined && (section!=='screens' || !isSlot(slot))) return
  const target = slot===undefined ? section : 'screens:'+slot
  const from = route.get(), card = plans.get(from), state = snapshot.get()
  if (!card) return target===undefined ? go('noca') : go('noca',target)
  if (!state || card.owner!==setupOwner(state) || card.busy || stopping.get())
    return notify('Operazione in corso',true)
  const owner = scope()
  if (!owner || !card.goal) {
    const reason = card.goal ? '' : tr('Usa un obiettivo di massimo 1.024 byte senza credenziali.')+' '
    return confirmAction(tr('Scartare la bozza in memoria?'),
      reason+tr('L’obiettivo NOCA verrà eliminato. La bozza della chat resterà invariata.'),
      tr('Scarta bozza'),()=>{
        const now = snapshot.get()
        if (now && setupOwner(now)===card.owner && scope()===owner && !stopping.get() &&
            route.get()===from && plans.get(from)===card) go('noca',target)
      })
  }
  go('noca',target)
  const page = route.get()
  if (page.view==='noca' && page.target===target && scope()===owner)
    remember(page,owner,{kind:'plan',goal:card.goal})
}

// Only an explicit setup button can continue this visit. A palette shortcut
// to the same page, a deferred navigation or a different scope must drop it.
export function followBasalt(...[view,target]:['components'|'connections'|'hub',string]|['noca']) {
  const item = visit, s = snapshot.get(), next = {view,target}
  if (!item || !s || item.back.kind!=='plan' || !current(item) || !basaltStep(item.page,next,s.transfers))
    return go(view,target)
  item.next = next
  try { go(view,target) } finally { item.next = undefined }
}

export function nocaSetup(target:'basalt'|'managed'|'noca', back:Return) {
  const from = route.get()
  const chat = from.view === 'chat' && from.target === cardRoute
  const grid = from.view === 'noca' && /^screens(?::[1-8])?$/.test(from.target ?? '')
  const allowed = back.kind === 'desktop'
    ? target === 'noca' && isSlot(back.slot) && (chat || grid)
    : chat && (!back.goal.trim() || validGoal(back.goal.trim()))
  const owner = scope()
  const view = target === 'managed' ? 'connections' : 'components'
  // The text may have been edited after parsing /noca plan. Never pass an
  // invalid edit to another screen or silently discard it on a setup click.
  if (chat && back.kind === 'plan' && !allowed) {
    confirmAction(tr('Scartare la bozza in memoria?'),
      tr('Usa un obiettivo di massimo 1.024 byte senza credenziali.') + ' ' +
      tr('L’obiettivo NOCA verrà eliminato. La bozza della chat resterà invariata.'),
      tr('Scarta bozza'),()=>{
        if (owner && owner === scope() && from === route.get()) go(view,target)
      })
    return
  }
  go(view,target)
  const page = route.get()
  if (!allowed || !owner || scope() !== owner || page === from || page.view !== view || page.target !== target) return
  remember(page,owner,back)
}

function remember(page:Page,owner:string,back:Return) {
  if (visit) discard(visit)
  const item:Visit = {scope:owner,page,back}
  visit = item
  function check() {
    if (item.scope !== scope()) return discard(item)
    const next = route.get()
    if (next === item.page) return
    // The overview and its virtual screen picker are two views of NOCA.
    // Leaving NOCA (including an ordinary return to Chat) ends this visit.
    if (back.kind==='plan' && item.page.view==='noca' && next.view==='noca' &&
        (!next.target || /^screens(?::[1-8])?$/.test(next.target))) {
      item.page = next
      return
    }
    if (item.next && item.next.view === next.view && item.next.target === next.target) {
      item.next = undefined
      item.page = next
      return
    }
    discard(item)
  }
  const leave = () => discard(item)
  const off = [route.subscribe(check),snapshot.subscribe(check),stopping.subscribe(check)]
  window.addEventListener('pagehide',leave)
  release = () => { off.forEach(f => f()); window.removeEventListener('pagehide',leave) }
  changed()
}

function resume(item:Visit) {
  if (!current(item)) return
  const {back} = item
  // Selecting a desktop does not start it, even if Windows is now ready.
  if (back.kind === 'desktop') return go('noca','screens:' + back.slot)
  go('chat',cardRoute)
  const page = route.get(), state = snapshot.get()
  if (state && page !== item.page && scope() === item.scope)
    offerControl(page,state,{action:'plan',goal:back.goal})
}

export function useDesktopReturn() {
  const item = useSyncExternalStore(subscribe,read,read)
  if (item && current(item) && item.back.kind === 'desktop')
    return {slot:item.back.slot,open:()=>resume(item)}
}

export function NocaReturn() {
  const item = useSyncExternalStore(subscribe,read,read)
  if (!item || !current(item)) return null
  const {back} = item
  const label = back.kind === 'desktop' ? tr('Torna al desktop {n}',{n:back.slot}) : tr('Torna al piano NOCA')
  const hint = back.kind === 'desktop'
    ? tr('Tornerai alla selezione. Avvio, anteprima e controllo richiedono scelte separate.')
    : item.page.view==='noca' ? tr('Torna al piano prima di lasciare NOCA per conservare le modifiche. Il ritorno non invia nulla.')
    : back.goal.trim() ? tr('Obiettivo in memoria solo durante la configurazione. Il ritorno non invia nulla al modello.')
    : tr('Torna al piano per scrivere il tuo obiettivo.')
  return <aside className="prep-return" aria-label={label} data-noca-return={back.kind}>
    <Button className="small" data-noca-back="" onClick={()=>resume(item)}>
      <ArrowLeft size={16} aria-hidden/>{label}
    </Button>
    <small role="status">{hint}</small>
    {back.kind === 'plan' && back.goal.trim()
      ? <Button className="small plain" onClick={()=>confirmAction(tr('Scartare la bozza in memoria?'),
          tr('L’obiettivo NOCA verrà eliminato. La bozza della chat resterà invariata.'),
          tr('Scarta bozza'),()=>discard(item))}>{tr('Scarta bozza')}</Button>
      : <Button className="small plain" onClick={()=>discard(item)}>{tr('Chiudi')}</Button>}
  </aside>
}
