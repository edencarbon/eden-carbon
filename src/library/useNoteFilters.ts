import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {api, current, route} from '../client'
import type {Note, State} from '../types'

type MatchReply = {project: string; ids: string[]; partial: boolean}
type Hits = {key: symbol; ids?: Set<string>; partial?: boolean}
type Revision = {id: string; rev: number}
type Entry = Revision & {tags: string[]; partial: boolean}
type Properties = {project: string; entries: Entry[]}
type Index = Map<string, Entry>
type Panel =
  | {stage: 'running'; done: number; total: number}
  | {stage: 'stale' | 'error'}
  | {stage: 'ready'; entries: Index; missing: number; partial: number}

const validId = (id: string) => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id)
const batchSize = 96

// This query belongs to the editor only. Keep the project's ranked search and
// chat results separate. Archive search deliberately stays title-only.
function useMatches(project: string, version: string, query: string, archived: boolean) {
  const [results, setResults] = useState<Hits>()
  const [attempt, retry] = useState(0)
  const long = query.length > 1024 || query.length > 512 && Array.from(query).length > 512
  const enabled = !!query && !archived && !long
  const key = useMemo(() => enabled ? Symbol() : undefined, [enabled, project, version, query, attempt])
  useEffect(() => {
    if (!key) { setResults(undefined); return }
    let stale = false
    const handle = window.setTimeout(async () => {
      try {
        const reply = await api<MatchReply>('note.matches', {project, q: query})
        if (stale) return
        if (reply.project !== project || !Array.isArray(reply.ids) || reply.ids.length > 20000 ||
          !reply.ids.every(validId) || typeof reply.partial !== 'boolean') throw Error()
        setResults({key, ids: new Set(reply.ids), partial: reply.partial})
      } catch {
        if (!stale) setResults({key})
      }
    }, 150)
    return () => { stale = true; window.clearTimeout(handle) }
  }, [key, project, query])
  const match = results?.key === key ? results : undefined
  return {
    pending: enabled && !match, long: long && !archived, failed: !!match && !match.ids,
    ids: match?.ids, partial: !!match?.partial, retry: () => retry(n => n + 1),
  }
}

// A response can omit stale entries but must preserve order and revision.
// No note text, path, arbitrary property or draft is sent to this command.
function merge(index: Index, project: string, asked: Revision[], reply: Properties) {
  if (reply.project !== project || !Array.isArray(reply.entries) || reply.entries.length > asked.length) throw Error()
  let cursor = 0
  for (const entry of reply.entries) {
    while (cursor < asked.length && asked[cursor].id !== entry.id) cursor++
    if (cursor === asked.length || asked[cursor].rev !== entry.rev || typeof entry.partial !== 'boolean' ||
      !Array.isArray(entry.tags) || entry.tags.length > 32 || !entry.tags.every(tag => typeof tag === 'string' &&
        !!tag.trim() && Array.from(tag).length <= 64 && !/[\p{Cc}\p{Cf}]/u.test(tag))) throw Error()
    cursor++
    index.set(entry.id, {id: entry.id, rev: entry.rev, tags: [...new Set(entry.tags)], partial: entry.partial})
  }
}

function useIndex(s: State, notes: Note[], version: string) {
  const [panel, show] = useState<Panel | null>(null)
  const [selected, select] = useState('')
  const serial = useRef(0)
  const owner = route.use()
  const cache = useRef<Index>(new Map())
  function close() {
    serial.current++
    cache.current = new Map()
    select('')
    show(null)
  }

  // A revision change invalidates visible tags immediately. A subsequent click
  // reuses only rows still belonging to this project, scope and exact revision.
  useLayoutEffect(() => {
    if (cache.current.size) {
      const currentOnly: Index = new Map()
      for (const n of notes) {
        const saved = cache.current.get(n.id)
        if (saved?.rev === n.rev) currentOnly.set(n.id, saved)
      }
      cache.current = currentOnly
    }
    select('')
    show(previous => previous ? {stage: 'stale'} : null)
    return () => { serial.current++ }
  }, [version, owner])
  useLayoutEffect(() => {
    if ((s.paused || s.stopped) && panel?.stage === 'running') close()
  }, [s.paused, s.stopped])

  function start() {
    const run = ++serial.current
    const project = s.project
    const live = () => serial.current === run && current().project === project && route.get() === owner
    const entries: Index = new Map()
    const missing: Revision[] = []
    for (const {id, rev} of notes) {
      const known = cache.current.get(id)
      if (known?.rev === rev) entries.set(id, known)
      else missing.push({id, rev})
    }
    cache.current = entries
    select('')
    const total = notes.length
    const reused = entries.size
    show({stage: 'running', done: reused, total})
    async function read() {
      try {
        for (let offset = 0; offset < missing.length; offset += batchSize) {
          if (!live()) return
          const batch = missing.slice(offset, offset + batchSize)
          const reply = await api<Properties>('note.properties', {project, entries: batch})
          if (!live()) return
          merge(entries, project, batch, reply)
          const done = reused + offset + batch.length
          if (done < total) {
            show({stage: 'running', done, total})
            await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
          }
        }
        if (!live()) return
        let partial = 0
        for (const item of entries.values()) if (item.partial) partial++
        show({stage: 'ready', entries, missing: total - entries.size, partial})
      } catch {
        if (live()) {
          cache.current = new Map()
          show({stage: 'error'})
        }
      }
    }
    void read()
  }
  return {panel, selected, select, start, close}
}

export function useNoteFilters(s: State, reports: boolean) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('Tutte')
  const archived = filter === 'Archivio'
  const term = query.trim()
  const scope = useMemo(() => s.notes.filter(n => (!reports || n.kind === 'report') && !!n.archived === archived),
    [s.notes, reports, archived])
  // Favourites are a view of the same active collection. Reordering the note
  // list or toggling a star does not invalidate an index of saved revisions.
  const version = useMemo(() => JSON.stringify([s.project, reports, archived, scope.map(n => n.id + ':' + n.rev).sort()]),
    [s.project, reports, archived, scope])
  const search = useMatches(s.project, version, term, archived)
  const tags = useIndex(s, scope, version)
  const entries = tags.panel?.stage === 'ready' ? tags.panel.entries : undefined
  const activeTag = entries ? tags.selected : ''
  const base = useMemo(() => {
    const lower = term.toLowerCase()
    return scope.filter(n => (filter !== 'Preferite' || n.favorite) &&
      (!lower || n.title.toLowerCase().includes(lower) || search.ids?.has(n.id)))
  }, [scope, filter, term, search.ids])
  const list = useMemo(() => activeTag
    ? base.filter(n => entries?.get(n.id)?.tags.includes(activeTag))
    : base, [base, entries, activeTag])
  function choose(value: string) {
    if ((value === 'Archivio') !== archived) tags.close()
    setFilter(value)
  }
  return {
    query, setQuery, filter, choose, archived, tags, entries, activeTag, search, base, list,
    pageKey: JSON.stringify([term, filter, activeTag]),
  }
}

export type NoteFilterState = ReturnType<typeof useNoteFilters>
