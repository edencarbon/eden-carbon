import type { Citation } from '../research/sources'
import type { Note } from '../types'

export const decisions = {
  pending: 'Da verificare',
  support: 'A favore',
  challenge: 'In contrasto',
  background: 'Contesto',
  skip: 'Scartata',
} as const
export type Decision = keyof typeof decisions
export type Step = { aim: string; terms: string; language: string; done: boolean }
export type LocalSource = { type: 'note'; id: string; rev: number }
export type WebSource = { type: 'result'; item: Citation }
export type Source = LocalSource | WebSource
export type Evidence = { n: number; source: Source; decision: Decision; finding: string; location: string; reason: string }
export type NoteSummary = Pick<Note, 'id' | 'rev' | 'title' | 'archived' | 'excluded' | 'excerpt' | 'modified'>
export type Draft = {
  schema: 1
  project: string
  question: string
  steps: Step[]
  entries: Evidence[]
  next: number
  summary: string
  uncertainty: string
}
export type Translate = (key: string, values?: Record<string, string | number>) => string

export const step = (language: string, aim = ''): Step => ({ aim, language, terms: '', done: false })

export function blank(project: string, language: string, t: Translate): Draft {
  return {
    project, schema: 1, question: '', next: 1, entries: [], summary: '', uncertainty: '',
    steps: [
      step(language, t('Trova la fonte primaria.')),
      step(language, t('Cerca una conferma indipendente.')),
      step(language, t('Cerca prove contrarie e limiti.')),
    ],
  }
}

const noise = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u
const uuid = (x: unknown): x is string => typeof x === 'string' && /^[a-f0-9]{32}$/i.test(x)
const pos = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0
const text = (x: unknown, limit: number): x is string =>
  typeof x === 'string' && x.length <= limit && !noise.test(x)
const shape = (x: unknown, keys: string): x is Record<string, unknown> => {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return false
  const fields = keys.split(' ')
  return Object.keys(x).length === fields.length && fields.every(k => Object.hasOwn(x, k))
}

// A restored draft is untrusted. Only the exact URLs built by the two existing
// connectors are eligible for a Markdown link. No URL is visited by this module.
export function validResult(x: unknown): x is Citation {
  if (!shape(x, 'provider title url venue author published excerpt identifier at host')) return false
  if (!text(x.title, 900) || !x.title.trim() || !text(x.excerpt, 1000) || !text(x.venue, 600) ||
      !text(x.author, 1700) || !text(x.identifier, 240) || !text(x.published, 10) ||
      (x.published && !/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(x.published)) ||
      !pos(x.at) || x.at > 253402300799999 || !text(x.host, 64)) return false
  if (x.provider === 'wikipedia') {
    return /^(it|en|de|es|fr)\.wikipedia\.org$/.test(x.host) && /^[1-9]\d{0,19}$/.test(x.identifier)
      && x.url === 'https://' + x.host + '/?curid=' + x.identifier
  }
  if (x.provider !== 'crossref' || x.host !== 'api.crossref.org') return false
  const doi = x.identifier
  return /^10\.\d{4,9}\/[A-Za-z0-9._;()+:/-]{1,200}$/.test(doi) &&
    doi.split('/').every(part => !!part && part !== '.' && part !== '..') &&
    x.url === 'https://doi.org/' + doi.replaceAll('(', '%28').replaceAll(')', '%29')
}

export function sameNote(ref: LocalSource, note: NoteSummary | undefined): note is NoteSummary {
  return !!note && note.id === ref.id && note.rev === ref.rev && !note.archived && !note.excluded
}
export function localNotes(notes: readonly NoteSummary[]) {
  return new Map(notes.filter(n => !n.excluded && !n.archived).map(n => [n.id, n]))
}
export function sourceKey(s: Source) {
  return s.type === 'note' ? 'note.' + s.id : s.item.url.toLowerCase()
}

function validSource(x: unknown): x is Source {
  if (shape(x, 'type id rev')) return x.type === 'note' && uuid(x.id) && pos(x.rev)
  return shape(x, 'type item') && x.type === 'result' && validResult(x.item)
}
const languageCodes = new Set(['it', 'en', 'es', 'fr', 'de'])
export function validPlan(x: unknown, project: string): x is Draft {
  if (!shape(x, 'schema project question steps entries next summary uncertainty') ||
      x.schema !== 1 || x.project !== project || !uuid(project) || !pos(x.next) ||
      !text(x.question, 1200) || !text(x.summary, 12000) || !text(x.uncertainty, 6000) ||
      !Array.isArray(x.steps) || !Array.isArray(x.entries)) return false
  for (const item of x.steps) {
    if (!shape(item, 'aim terms language done') || !text(item.aim, 300) ||
        !text(item.terms, 180) || typeof item.done !== 'boolean' ||
        typeof item.language !== 'string' || !languageCodes.has(item.language)) return false
  }
  const sources = new Set<string>()
  let last = 0
  for (const item of x.entries) {
    if (!shape(item, 'n source decision finding location reason') || !pos(item.n) ||
        item.n <= last || item.n >= x.next || !validSource(item.source) ||
        !text(item.finding, 3000) || !text(item.location, 320) || !text(item.reason, 3000) ||
        typeof item.decision !== 'string' || !Object.hasOwn(decisions, item.decision)) return false
    const key = sourceKey(item.source)
    if (sources.has(key)) return false
    sources.add(key)
    last = item.n
  }
  return true
}

export function addSources(draft: Draft, sources: Source[]): Draft {
  let next = draft.next
  const seen = new Set(draft.entries.map(e => sourceKey(e.source)))
  const entries = [...draft.entries]
  for (const source of sources) {
    if (!validSource(source)) continue
    const key = sourceKey(source)
    if (seen.has(key)) continue
    seen.add(key)
    entries.push({ n: next++, source, decision: 'pending', finding: '', location: '', reason: '' })
  }
  return next === draft.next ? draft : { ...draft, next, entries }
}

export function alias(question: string) {
  const clean = question.trim().replace(/\s+/g, ' ')
  const letters = Array.from(clean)
  return letters.length > 44 ? letters.slice(0, 43).join('') + '…' : clean
}

export function lineRange(body: string, start: number, end: number) {
  if (start < 0 || end <= start || end > body.length || !body.slice(start, end).trim()) return
  const a = body.slice(0, start).split('\n').length
  const b = a + body.slice(start, end).trimEnd().split('\n').length - 1
  return { a, b }
}

export function complete(entry: Evidence) {
  return entry.decision === 'skip' ? !!entry.reason.trim() : entry.decision !== 'pending' && !!entry.finding.trim()
}
export function refreshPair(entries: Evidence[], selected: [number, number]): [number, number] {
  const [a, b] = selected
  const has = (n: number) => entries.some(s => s.n === n)
  const first = has(a) ? a : entries.find(s => s.n !== b)?.n ?? entries[0]?.n ?? 0
  return [first, b !== first && has(b) ? b : entries.find(s => s.n !== first)?.n ?? 0]
}
