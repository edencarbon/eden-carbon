import {go, modal, route, selectChat, snapshot} from '../client'

// Only an opaque ID goes through navigation. Keep the text for one destination
// in this window, including while a navigation confirmation is still open.
let serial = 0
type Destination = 'search' | 'library'
let pending: {
  view: Destination
  target: string
  profile: string
  project: string
  query: string
  first?: string
  release: () => void
} | undefined

export function searchHistory(profile: string, project: string, query: string) {
  if (modal.get().at(-1)?.name !== 'history') return
  transfer('search', profile, project, query)
}

export function filterLibrary(profile: string, project: string, query: string, first: string) {
  if (route.get().view !== 'search' || modal.get().length) return
  transfer('library', profile, project, query, first)
}

// Never put search text into the route, a preference or a chat draft.
// Associate it only with the navigation that actually opened this result.
type Page = ReturnType<typeof route.get>
type Jump = {profile: string; project: string; chat: string; seq?: number; query: string}
const jumps = new WeakMap<Page, Jump>()

export function openChatResult(hit: Jump) {
  const s = snapshot.get()
  if (route.get().view !== 'search' || s?.profile.id !== hit.profile || s.project !== hit.project) return
  return selectChat(hit.chat, hit.seq, page => {
    const target = hit.seq === undefined ? undefined : 'message:' + hit.seq
    if (page.view === 'chat' && page.target === target) jumps.set(page, hit)
  })
}

export function messageQuery(page: Page, seq?: number) {
  const hit = jumps.get(page), s = snapshot.get()
  if (hit && page === route.get() && (seq === undefined || hit.seq === seq) && s?.profile.id === hit.profile &&
      s.project === hit.project && s.chat === hit.chat) return hit.query
}

export function searchAgain(page: Page, seq?: number) {
  if (route.get() !== page || modal.get().length) return
  const query = messageQuery(page, seq), s = snapshot.get()
  if (query && s) transfer('search', s.profile.id, s.project, query)
  else go('search')
}

function transfer(view: Destination, profile: string, project: string, query: string, first?: string) {
  const origin = route.get()
  const sender = modal.get().at(-1)
  const sameScope = () => {
    const s = snapshot.get()
    return !!s && s.profile.id === profile && s.project === project
  }
  if (!sameScope()) return
  pending?.release()
  const target = (view === 'search' ? 'history-search-' : 'library-filter-') + ++serial
  function release() {
    if (pending?.target === target) pending = undefined
    for (const unsubscribe of subscriptions) unsubscribe()
  }
  function retire() {
    const page = route.get()
    const stack = modal.get()
    const waiting = page === origin && stack.at(-1)?.name === 'confirm' && (!sender || stack.includes(sender))
    if (!sameScope() || (!waiting && (page.view !== view || page.target !== target))) release()
  }
  // go() closes the dialog before updating the route. Observe the settled pair.
  const subscriptions = [
    snapshot.subscribe(retire),
    route.subscribe(retire),
    modal.subscribe(() => queueMicrotask(retire)),
  ]
  pending = {view, target, profile, project, query, first, release}
  try { go(view, target) } finally { retire() }
}

export function takeSearch(view: Destination, profile: string, project: string) {
  const page = route.get()
  if (!pending || page.view !== view || pending.view !== view || page.target !== pending.target) return
  const item = pending
  item.release()
  if (profile === item.profile && project === item.project) return {query: item.query, first: item.first}
}
