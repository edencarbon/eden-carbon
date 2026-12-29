import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {ArrowRight,MessageSquare,Notebook,Plus,ScrollText,Search} from 'lucide-react'
import {api,current,date,go,route,useStateData} from '../client'
import {tr,localTitle} from '../i18n'
import {Button,PageHead,SearchBox,Empty} from '../ui'
import {chatCaption,chatPositions} from '../chat-layout/chatTitles'
import type {Note,Chat} from '../types'
import {editorDrafts} from './drafts'
import {filterLibrary,openChatResult,takeSearch} from './historySearch'
import {LibraryNav} from './LibraryNav'
import './hud.css'

type Results = {
  notes: Pick<Note, 'id' | 'kind' | 'title' | 'excluded' | 'excerpt'>[]
  chats: (Pick<Chat, 'id' | 'title'> & {matchSeq: number | null})[]
}

function useFind(query: string, project: string, catalog: string) {
  const [attempt, retry] = useState(0)
  const [response, receive] = useState<{key: symbol; hits?: Results}>()
  const q = query.trim()
  // The local search endpoint accepts 250 UTF-8 bytes, not 250 code points.
  const long = q.length > 250 || new TextEncoder().encode(q).byteLength > 250
  const key = useMemo(() => q && !long ? Symbol() : undefined, [q, project, catalog, long, attempt])
  useEffect(() => {
    if (!key) {
      receive(undefined)
      return
    }
    let stale = false
    const timer = window.setTimeout(async () => {
      try {
        const hits = await api<Results>('search', {q, project})
        if (!stale && current().project === project) receive({key, hits})
      } catch {
        if (!stale && current().project === project) receive({key})
      }
    }, 150)
    return () => { stale = true; window.clearTimeout(timer) }
  }, [key, project, q])
  const result = response?.key === key ? response : undefined
  return {
    hits: result?.hits, pending: !!key && !result, failed: !!result && !result.hits,
    long, retry: () => retry(previous => previous + 1),
  }
}

export default function SearchPage() {
  const s = useStateData()
  const page = route.use()
  const [query, search] = useState('')
  // Search snippets belong to the last saved revision, never the draft.
  // A note can be archived or excluded without incrementing its revision.
  const searching = !!query.trim()
  const {catalog, sources, conversations, positions} = useMemo(() => {
    const sources = new Map<string, Note>()
    const conversations = new Map<string, Chat>()
    const stamps: string[] = []
    if (searching) for (const note of s.notes) {
      if (note.archived) continue
      sources.set(note.id, note)
      stamps.push(note.id + ':' + note.rev + ':' + note.excluded)
    }
    // History stays available over Search. Invalidate the old result set
    // immediately, even when removing the final chat creates a replacement.
    if (searching) for (const chat of s.chats) {
      conversations.set(chat.id, chat)
      stamps.push('chat:' + chat.id + ':' + chat.modified)
    }
    return {catalog: stamps.join('|'), sources, conversations, positions: chatPositions(searching ? s.chats : [])}
  }, [s.notes, s.chats, searching, s.profile.locale])
  const drafts = useMemo(() => editorDrafts(s.project, false).ids(), [s.profile.id, s.project])
  const {hits, pending, failed, long, retry} = useFind(query, s.project, catalog)
  const notes = hits?.notes.flatMap(hit => {
    const saved = sources.get(hit.id)
    return saved && saved.title === hit.title ? [{saved, excerpt: hit.excerpt}] : []
  }) ?? []
  const searchRoot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const transfer = takeSearch('search', s.profile.id, s.project)
    if (transfer) search(transfer.query)
  }, [page, s.profile.id, s.project])
  useEffect(() => {
    if (!document.querySelector('dialog[open]')) searchRoot.current?.querySelector('input')?.focus()
  }, [])
  return <>
    <PageHead title={tr('Ricerca nel progetto')}>
      <Button onClick={() => go('library', 'new')}><Plus size={16} />{tr('Nuova nota')}</Button>
    </PageHead>
    <LibraryNav mode="search" />
    <div className="library-search" ref={searchRoot}>
      <SearchBox placeholder={tr('Cerca nel testo, nei titoli e nelle chat…')} value={query} onChange={search} />
      <small>{tr('La ricerca è limitata al progetto attivo. I documenti non vengono inviati in rete.')}</small>
      {pending ? <p role="status">{tr('Ricerca in corso…')}</p> : long ? (
        <p role="alert">{tr('Ricerca troppo lunga. Prova con meno parole.')}</p>
      ) : failed ? (
        <div className="inline wrap" role="alert">
          {tr('La ricerca locale non è riuscita.')}
          <Button className="small" onClick={retry}>{tr('Riprova')}</Button>
        </div>
      ) : hits ? (
        <div className="library-results">
          <section aria-label={tr('Note e report')}>
            <h2>{tr('Note e report')} <small>{notes.length}</small></h2>
            {hits.notes.length >= 80 && notes.length > 0 && (
              <div className="library-limit">
                <small>{tr('Qui vedi fino a 80 note, in ordine di pertinenza.')}</small>
                <Button className="small" onClick={() => filterLibrary(s.profile.id, s.project, query.trim(), notes[0].saved.id)}>
                  {tr('Cerca in Biblioteca')} <ArrowRight size={14} aria-hidden />
                </Button>
              </div>
            )}
            {notes.map(({saved: n, excerpt}) => (
              <Button
                key={n.id}
                className="listrow"
                onClick={() => go(n.kind === 'report' ? 'reports' : 'library', n.id)}
              >
                {n.kind === 'report' ? <ScrollText size={17} /> : <Notebook size={17} />}
                <span>
                  <strong><bdi>{n.title}</bdi></strong>
                  <small>
                    {n.kind === 'report' && <>{tr('Report del progetto')} · </>}
                    {tr('Versione')} {n.rev} · {date(n.modified)}
                    {!!n.excluded && <> · {tr('Esclusa dalla memoria')}</>}
                  </small>
                  {excerpt && <small><bdi>{excerpt}</bdi></small>}
                  {drafts.has(n.id) && <small>{tr('Estratto salvato. Aprirai la bozza di questa sessione.')}</small>}
                </span>
                <ArrowRight size={15} aria-hidden />
              </Button>
            ))}
            {!notes.length && <p className="muted">{tr('Nessuna nota trovata.')}</p>}
          </section>
          <section aria-label={tr('Chat')}>
            <h2>{tr('Chat')} <small>{hits.chats.length}</small></h2>
            {hits.chats.length >= 50 && (
              <div className="library-limit">
                <small>{tr('Qui vedi fino a 50 chat. Aggiungi parole per restringere la ricerca.')}</small>
              </div>
            )}
            {hits.chats.map(c => {
              const chat = conversations.get(c.id)
              const seq = c.matchSeq !== null && Number.isSafeInteger(c.matchSeq) && c.matchSeq > 0
                ? c.matchSeq : undefined
              return (
                <Button key={c.id} className="listrow" onClick={() =>
                  openChatResult({profile: s.profile.id, project: s.project, chat: c.id, seq, query: query.trim()})}>
                  <MessageSquare size={17} />
                  <span>
                    <bdi>{chat ? chatCaption(chat, positions.get(chat.id)) : localTitle(c.title)}</bdi>
                    {seq !== undefined && <small>{tr('Vai al messaggio corrispondente')}</small>}
                  </span>
                  <ArrowRight size={15} aria-hidden />
                </Button>
              )
            })}
            {!hits.chats.length && <p className="muted">{tr('Nessuna conversazione trovata.')}</p>}
          </section>
        </div>
      ) : <Empty icon={Search} title={tr('Cerca qui, anche offline')} />}
    </div>
  </>
}
