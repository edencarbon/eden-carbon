export type Provider = 'wikipedia' | 'crossref'
export interface RequestPlan {
  query: string
  providers: Provider[]
  limit: number
  language: string
  from?: number | null
  to?: number | null
}
export interface Preview {
  ticket: string
  request: RequestPlan
  destinations: Array<{ provider: Provider; host: string; path: string }>
  expiresIn: number
}
export interface Entry {
  title: string
  excerpt: string
  url: string
  venue: string
  author: string
  published: string
  identifier: string
}
export interface Batch {
  provider: Provider
  host: string
  at: number
  results: Entry[]
  discarded: number
  issue?: string
  retryAfter?: number
}
export interface Report {
  request: RequestPlan
  providers: Batch[]
}
export type Citation = Entry & { provider: Provider; at: number; host: string }
export const names: Record<Provider, string> = { wikipedia: 'Wikipedia', crossref: 'Crossref' }
export const labels: Record<Provider, string> = { wikipedia: 'Estratto di ricerca', crossref: 'Dati bibliografici' }
export const author = (s: Citation, t: (v: string) => string) =>
  s.provider === 'wikipedia' ? t('Autori di Wikipedia') : s.author
export const keyOf = (s: Citation) => s.url.toLowerCase()

export function allEntries(report: Report) {
  // Interleave independent result lists. Provider order is never presented as
  // an overall relevance score or as verification by the second provider.
  const merged: Citation[] = []
  const seen = new Set<string>()
  const count = Math.max(0, ...report.providers.map((b) => b.results.length))
  for (let i = 0; i < count; i++)
    for (const p of report.providers) {
      const item = p.results[i]
      if (!item) continue
      const ref = { ...item, at: p.at, provider: p.provider, host: p.host }
      const k = keyOf(ref)
      if (!seen.has(k)) {
        merged.push(ref)
        seen.add(k)
      }
    }
  return merged
}
export function localFilter(rows: Citation[], filter: string, provider: 'all' | Provider, sort: 'rank' | 'newest') {
  const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  const terms = fold(filter).split(/\s+/).filter(Boolean)
  const found = rows.filter((s) => {
    if (provider !== 'all' && s.provider !== provider) return false
    if (!terms.length) return true
    const body = fold([s.title, s.author, s.excerpt, s.venue, s.url, s.published].join(' '))
    return terms.every((t) => body.includes(t))
  })
  return sort === 'newest' ? found.sort((a, b) => b.published.localeCompare(a.published)) : found
}
function safeText(value: string) {
  // Escape punctuation that could form markup, a transclusion, or a link.
  // A provider field is always plain text; only the backend's URL is linked.
  return value.replace(/[\\\r\n<>#|!~*_[\]()`@:&]/g, (ch) => '&#' + ch.charCodeAt(0) + ';')
}
export function bibliography(sources: Citation[], t: (v: string) => string) {
  const lines = [t('Riferimenti raccolti da risultati di ricerca. I testi integrali non sono stati consultati.'), '']
  for (const [i, s] of sources.entries()) {
    const who = author(s, t)
    const date = s.published
      ? (s.provider === 'wikipedia' ? t('Ultima modifica') : t('Pubblicazione')) + ' · ' + s.published
      : t('Data non indicata')
    lines.push('### ' + (i + 1) + '. ' + safeText(s.title), '')
    lines.push('- ' + [names[s.provider], t(labels[s.provider]), safeText(s.venue)].filter(Boolean).join(' · '))
    lines.push('- ' + safeText(who || t('Autore non indicato')) + ' · ' + date)
    lines.push('- ' + t('Rilevato il') + ' ' + new Date(s.at).toISOString().slice(0, 10) + ' UTC')
    lines.push('- <' + s.url + '>', '')
  }
  return lines.join('\n')
}
