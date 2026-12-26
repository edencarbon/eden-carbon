import {useEffect, useId, useRef, useState} from 'react'
import {ChartNoAxesColumn, ChevronRight, CircleAlert, RefreshCw} from 'lucide-react'
import {api, getProject, useStateData} from '../client'
import {regional, tr} from '../i18n'
import {Button, Select} from '../ui'
import './activity.css'

const coverage = {
  input: 'inputKnown', output: 'outputKnown', cacheRead: 'cacheReadKnown',
  cacheWrite: 'cacheWriteKnown', cachedPrompt: 'cachedPromptKnown', reasoning: 'reasoningKnown',
} as const
type Observed = keyof typeof coverage
const observedFields = Object.keys(coverage) as Observed[]
const fields = [
  'requests', 'reportedRequests', 'estimatedRequests', 'uncounted', 'interrupted',
  ...observedFields, ...Object.values(coverage),
  'reportedTokens', 'estimatedTokens', 'budgetTokens',
] as const
type Counts = Record<typeof fields[number], number>
type Row = Counts & {provider: string; model: string | null}
type Period = 'today' | '7d' | '30d' | 'all'
type Scope = 'chat' | 'arena' | 'all'
type Query = {period: Period; scope: Scope}
type Report = Query & {
  project: string
  from: number | null
  asOf: number
  partial: boolean
  totals: Counts
  rows: Row[]
}
const services = ['Anthropic', 'Azure OpenAI', 'Gemini', 'OpenAI', 'OpenRouter']
const pageSize = 12
const serviceName = (name: string) => name === 'Gemini' ? 'Google Gemini' : name
const number = (n: number) => n.toLocaleString(regional())

function sum(rows: Row[]) {
  const result = {} as Counts
  for (const k of fields) result[k] = rows.reduce((acc, row) => acc + row[k], 0)
  return result
}

function validCounts(c: Counts) {
  return c && fields.every(k => Number.isSafeInteger(c[k]) && c[k] >= 0)
    && c.reportedRequests + c.estimatedRequests + c.uncounted === c.requests && c.interrupted <= c.requests
    && c.reportedTokens + c.estimatedTokens === c.budgetTokens
    && c.cachedPrompt <= c.input && c.reasoning <= c.output
    && observedFields.every(field => {
      const known = c[coverage[field]]
      return known <= c.requests && (known > 0 || c[field] === 0)
    })
}
function validDate(ms: number) {
  return Number.isSafeInteger(ms) && ms >= 0 && Number.isFinite(new Date(ms).getTime())
}
function matches(data: Report, project: string, {period, scope}: Query) {
  if (!data || data.project !== project || data.period !== period || data.scope !== scope || typeof data.partial !== 'boolean'
    || !validDate(data.asOf) || !validCounts(data.totals) || !Array.isArray(data.rows)) return false
  if (period === 'all' ? data.from !== null : data.from === null || !validDate(data.from) || data.from > data.asOf) return false
  const seen = new Set<string>()
  for (const row of data.rows) {
    if (!validCounts(row) || !services.includes(row.provider)) return false
    if (row.model !== null && (typeof row.model !== 'string' || row.model.includes('..')
      || !/^[a-z0-9][a-z0-9._:/-]{0,179}$/i.test(row.model))) return false
    const key = row.provider + '/' + (row.model ?? '')
    if (seen.has(key)) return false
    seen.add(key)
  }
  const combined = sum(data.rows)
  return fields.every(k => combined[k] === data.totals[k])
}

function range(data: Report) {
  const date = new Intl.DateTimeFormat(regional(), {timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric'})
  const clock = new Intl.DateTimeFormat(regional(), {timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'})
  const first = data.from === null ? tr('Tutto lo storico') : date.format(data.from)
  const last = date.format(data.asOf)
  return (first === last ? last : first + ' – ' + last) + ' · ' + clock.format(data.asOf) + ' UTC'
}

function Metric({field, value, label, caption}: {
  field: keyof Counts
  value: number | null
  label: string
  caption?: string
}) {
  return <div data-activity-value={field}>
    <dt>{label}</dt>
    <dd>{value === null ? tr('Non disponibile') : number(value)}</dd>
    {caption && <dd className="act-caption">{caption}</dd>}
  </div>
}

function Overview({totals: t}: {totals: Counts}) {
  return <>
    <dl className="act-overview" data-activity="totals">
      <Metric field="requests" label={tr('Richieste')} value={t.requests}
        caption={tr('Senza conteggio') + ' · ' + number(t.uncounted)}/>
      <Metric field="reportedTokens" label={tr('Token comunicati')} value={t.reportedTokens}
        caption={tr('Richieste') + ' · ' + number(t.reportedRequests)}/>
      <Metric field="estimatedTokens" label={tr('Token stimati')} value={t.estimatedTokens}
        caption={tr('Richieste') + ' · ' + number(t.estimatedRequests)}/>
      <Metric field="budgetTokens" label={tr('Token del budget locale')} value={t.budgetTokens}
        caption={tr('Consumo registrato da EDEN')}/>
    </dl>
    {t.interrupted > 0 && <p className="act-note" data-activity="interrupted">
      {tr('Richieste interrotte già incluse nel totale · {count}', {count: number(t.interrupted)})}
    </p>}
  </>
}

function Breakdown({row}: {row: Row}) {
  const details: [keyof Counts, string][] = [
    ['reportedRequests', tr('Con totale comunicato')],
    ['estimatedRequests', tr('Con totale stimato')],
    ['uncounted', tr('Senza conteggio')],
    ['interrupted', tr('Richieste interrotte')],
  ]
  // Input and output form a pair. Extra counters only apply when the service supplied them.
  const observed: [Observed, string][] = [['input', tr('Token in ingresso')]]
  if (row.cachedPromptKnown) observed.push(['cachedPrompt', tr('Di cui prompt in cache')])
  observed.push(['output', tr('Token in uscita')])
  if (row.reasoningKnown) observed.push(['reasoning', tr('Di cui ragionamento')])
  if (row.cacheReadKnown) observed.push(['cacheRead', tr('Letture cache')])
  if (row.cacheWriteKnown) observed.push(['cacheWrite', tr('Scritture cache')])
  return <div className="act-breakdown">
    <section>
      <h4>{tr('Richieste')}</h4>
      <dl>{details.map(([key, label]) => <Metric key={key} field={key} label={label} value={row[key]}/>)}</dl>
    </section>
    <section>
      <h4>{tr('Dettagli del servizio in token')}</h4>
      {observed.some(([field]) => row[coverage[field]] > 0) ? <>
        <dl>{observed.map(([field, label]) => {
          const known = row[coverage[field]]
          const caption = known > 0 && known < row.requests
            ? tr('Somma parziale · {count} su {total} richieste', {count: number(known), total: number(row.requests)})
            : undefined
          return <Metric key={field} field={field} label={label} value={known ? row[field] : null} caption={caption}/>
        })}</dl>
        {(row.cachedPromptKnown > 0 || row.reasoningKnown > 0) &&
          <small>{tr('Prompt in cache e ragionamento sono già inclusi nei conteggi del servizio.')}</small>}
      </> : <small>{tr('Nessun altro dettaglio registrato per i token.')}</small>}
    </section>
  </div>
}

function Models({rows}: {rows: Row[]}) {
  const [limit, show] = useState(pageSize)
  const list = useRef<HTMLElement>(null)
  function more() {
    show(limit + pageSize)
    requestAnimationFrame(() => list.current?.querySelectorAll('summary')[limit]?.focus())
  }
  const columns: [keyof Counts, string][] = [
    ['requests', tr('Richieste')], ['reportedTokens', tr('Token comunicati')],
    ['estimatedTokens', tr('Token stimati')], ['budgetTokens', tr('Token del budget locale')],
  ]
  return <section className="panel act-models" data-activity="models" ref={list}>
    <header>
      <h3>{tr('Servizio e modello')}</h3>
      <small>{tr('Apri una riga per vedere i dettagli.')}</small>
    </header>
    <div className="act-grid act-cols" aria-hidden="true">
      <span>{tr('Modello')}</span>
      {columns.map(([field, label]) => <span key={field}>{label}</span>)}
    </div>
    {rows.slice(0, limit).map(row => <details key={row.provider + '/' + (row.model ?? '')}>
      <summary className="act-grid">
        <span className="act-model">
          <ChevronRight size={18} aria-hidden="true"/>
          <span>
            <small>{serviceName(row.provider)}{row.provider === 'Azure OpenAI' && ' · ' + tr('Deployment Azure')}</small>
            <bdi>{row.model ?? tr('Altri modelli o nome non disponibile')}</bdi>
          </span>
        </span>
        {columns.map(([field, label]) => <span key={field} className="act-stat" data-activity-value={field}>
          <span>{label}</span>{number(row[field])}
        </span>)}
      </summary>
      <Breakdown row={row}/>
    </details>)}
    {limit < rows.length && <Button className="act-more" onClick={more}>
      {tr('Mostra altre righe')} · {number(limit)} / {number(rows.length)}
    </Button>}
  </section>
}

function Dashboard({project, name}: {project: string; name: string}) {
  const title = useId()
  const [query, request] = useState<Query>({period: '7d', scope: 'all'})
  const [response, receive] = useState<{query: typeof query; data?: Report}>()
  const [provider, filter] = useState('')
  useEffect(() => {
    let closed = false
    api<Report>('connection.activity', {project, ...query}).then(result => {
      if (!closed) receive({query, data: matches(result, project, query) ? result : undefined})
    }).catch(() => { if (!closed) receive({query}) })
    return () => { closed = true }
  }, [project, query])
  const loading = response?.query !== query
  const data = loading ? undefined : response?.data
  const rows = data?.rows.filter(row => !provider || row.provider === provider) ?? []
  const choices = services.filter(p => p === provider || data?.rows.some(row => row.provider === p))
  const periods: [Period, string][] = [['today', tr('Oggi')], ['7d', tr('Ultimi 7 giorni')],
    ['30d', tr('Ultimi 30 giorni')], ['all', tr('Tutto lo storico')]]
  const scopes: [Scope, string][] = [['all', tr('Chat e Arena')], ['chat', tr('Chat')], ['arena', tr('Arena')]]
  const reload = () => request({...query})
  return <section className="api-activity" data-activity="root" aria-labelledby={title}>
    <div className="panel act-panel">
      <header className="act-head">
        <div>
          <h2 id={title}><ChartNoAxesColumn size={23} aria-hidden="true"/>{tr('Utilizzo API')}</h2>
          <p>{tr('Cronologia del progetto')} · <bdi>{name}</bdi></p>
        </div>
        <div className="act-filters">
          <label>{tr('Periodo')}
            <Select items={periods} value={query.period} label={tr('Periodo')} onChange={p => request({...query, period: p as Period})}/>
          </label>
          <label>{tr('Ambito')}
            <Select items={scopes} value={query.scope} label={tr('Ambito')} onChange={s => request({...query, scope: s as Scope})}/>
          </label>
          <label>{tr('Servizio')}
            <Select items={[['', tr('Tutti i servizi')], ...choices.map(p => [p, serviceName(p)] as [string, string])]}
              disabled={!choices.length} value={provider} label={tr('Servizio')} onChange={filter}/>
          </label>
          <Button onClick={reload} disabled={loading}><RefreshCw size={17} aria-hidden="true"/>{tr('Aggiorna')}</Button>
        </div>
      </header>
      <div role="status" className="act-status">
        {loading ? tr('Caricamento…') : data && <>
          <span data-activity="range">{range(data)}</span>
          <span data-activity="cost">{tr('Costo API')} · {tr('Non disponibile')}</span>
          {data.partial && <span data-activity="partial">
            <CircleAlert size={16} aria-hidden="true"/>
            <span>
              {tr('Riepilogo parziale. Alcune richieste potrebbero mancare o essere raggruppate.')}
              {data.scope !== 'chat' && ' ' + tr('Nei confronti ciechi, i conteggi restano nascosti finché non riveli i modelli in Arena.')}
            </span>
          </span>}
        </>}
      </div>
      {!loading && !data && <div role="alert" className="callout">
        {tr('Riepilogo API non disponibile. Riprova.')}
        <Button onClick={reload}>{tr('Riprova')}</Button>
      </div>}
      {data && (rows.length
        ? <Overview totals={provider ? sum(rows) : data.totals}/>
        : <div className="act-empty" data-activity="empty">
          <p>{data.partial ? tr('Nessuna richiesta API visibile per questa selezione.')
            : tr('Nessuna richiesta API registrata per questa selezione.')}</p>
          {provider && <Button onClick={() => filter('')}>{tr('Tutti i servizi')}</Button>}
        </div>)}
    </div>
    {rows.length > 0 && <Models rows={rows} key={provider}/>}
  </section>
}

export default function Activity() {
  const s = useStateData()
  return <Dashboard key={s.project} project={s.project} name={getProject(s).name}/>
}
