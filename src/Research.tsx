import { useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  BookMarked,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  CalendarDays,
  Check,
  Clipboard,
  Copy,
  FileSearch,
  Globe2,
  GraduationCap,
  LoaderCircle,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react'
import { getProject, go, route, notify, useStateData } from './client'
import { languages, language, localTitle, regional, tr } from './i18n'
import { Button, Help, PageHead, Select } from './ui'
import {
  author,
  allEntries,
  bibliography,
  keyOf,
  labels,
  localFilter,
  names,
  type Provider,
  type Citation,
  type Report,
} from './research/sources'
import { Confirmation, Review } from './research/Dialogs'
import { useSearch } from './research/useSearch'
import DeepRead from './deepread'
import './research.css'

const help =
  'Digita solo termini pubblici. Verifica gli indirizzi in anteprima e conferma ogni ricerca. Puoi unire i risultati di più ricerche in una nota. Consulta le fonti integrali per verificare gli estratti.'
const wikiInfo = 'Estratti degli articoli nell’edizione scelta. La data indica l’ultima modifica.'
const crossInfo =
  'Titoli, autori, riviste e DOI delle pubblicazioni. Gli articoli completi possono richiedere un abbonamento.'
const sources: Provider[] = ['wikipedia', 'crossref']
const dateTime = (n: number) => new Date(n).toLocaleString(regional(), { dateStyle: 'medium', timeStyle: 'short' })
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    notify('Copiato')
  } catch {
    notify('Appunti non accessibili. Seleziona il testo e copialo manualmente.', true)
  }
}

function QueryBar({ project }: { project: string }) {
  const s = useStateData()
  const blocked = s.profile.offline || s.paused || s.stopped
  const { work, preview, report, error, plan, start, cancel } = useSearch(project, blocked)
  const [query, terms] = useState('')
  const [providers, choose] = useState<Provider[]>(['wikipedia'])
  const [locale, setLocale] = useState<string>(language)
  const [limit, amount] = useState(5)
  const [from, minYear] = useState('')
  const [to, maxYear] = useState('')
  const [list, collect] = useState<Citation[]>([])
  const [review, showReview] = useState(false)
  const [last, savedId] = useState('')
  const note = s.notes.find((n) => n.id === last)
  const papers = providers.includes('crossref')
  const running = work === 'running' || work === 'stopping'
  function toggleProvider(p: Provider) {
    if (!providers.includes(p)) choose([...providers, p])
    else if (providers.length > 1) choose(providers.filter((n) => n !== p))
  }
  function toggle(entry: Citation) {
    const id = keyOf(entry)
    collect((rows) => (rows.some((x) => keyOf(x) === id) ? rows.filter((x) => keyOf(x) !== id) : [...rows, entry]))
  }
  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!work && !blocked && query.trim())
      void plan({
        query,
        providers,
        language: locale,
        limit,
        from: papers && from ? Number(from) : null,
        to: papers && to ? Number(to) : null,
      })
  }
  const queryInput = useRef<HTMLInputElement>(null)
  const deep = route.use().target === 'deep' && !work && !preview && !review
  const title = deep ? 'Ricerca approfondita' : 'Ricerca web'
  function prepare(value: string, code: string) {
    if (blocked || work || preview || review) return
    terms(value)
    setLocale(code)
    go('research')
    requestAnimationFrame(() => queryInput.current?.focus())
  }
  const projectName = localTitle(getProject(s).name)
  return (
    <div className="rs-view" data-testid="research">
      <PageHead title={tr(title)}>
        <Help topic={tr(title)} text={tr(deep ? 'Confronta fonti e note del progetto e scrivi un report con riferimenti.' : help)} />
        <Button className="small" disabled={!!work || !!preview || review}
          onClick={() => go('research', deep ? undefined : 'deep')}>
          <BookMarked size={18}/>{tr(deep ? 'Ricerca web' : 'Ricerca approfondita')}
        </Button>
        <Button className="small" onClick={() => go('search')}>
          <FileSearch size={18} />
          {tr('Cerca nel progetto')}
        </Button>
      </PageHead>
      <DeepRead project={project} projectName={projectName} open={deep}
        disabled={blocked || !!work || !!preview || review}
        basket={list} copy={copy} prepare={prepare}/>
      {!deep && <>
      {blocked && (
        <div className="rs-alert" role="status">
          <ShieldCheck size={18} />
          <span>{tr('Ricerca disattivata in modalità locale, in pausa o dopo lo stop.')}</span>
          {s.profile.offline && (
            <Button className="small" onClick={() => go('settings')}>
              {tr('Impostazioni')}
            </Button>
          )}
        </div>
      )}
      <form className="panel rs-input" onSubmit={submit}>
        <div className="rs-query-row">
          <div className="rs-search">
            <Search size={21} />
            <input
              ref={queryInput}
              aria-label={tr('Termini di ricerca pubblici')}
              value={query}
              onChange={(e) => terms(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              required
              type="text"
              minLength={2}
              maxLength={180}
              disabled={!!work}
              placeholder={tr('Cerca un argomento o una pubblicazione…')}
            />
            {query && !work && (
              <Button className="icon plain" label={tr('Cancella termini')} onClick={() => terms('')}>
                <X size={17} />
              </Button>
            )}
          </div>
          {running ? (
            <Button primary disabled={work === 'stopping'} onClick={cancel}>
              <Square size={16} />
              {tr('Annulla ricerca')}
            </Button>
          ) : (
            <Button primary type="submit" disabled={blocked || !!work || query.trim().length < 2}>
              <Globe2 size={19} />
              {tr('Anteprima invio')}
              <ArrowRight size={17} />
            </Button>
          )}
        </div>
        <div className="rs-fields">
          <div className="rs-selector" role="group" aria-label={tr('Servizi di ricerca')}>
            {sources.map((p) => {
              const active = providers.includes(p)
              const Icon = p === 'wikipedia' ? BookOpen : GraduationCap
              return (
                <Button
                  key={p}
                  disabled={!!work}
                  aria-pressed={active}
                  onClick={() => toggleProvider(p)}
                  hint={tr(p === 'wikipedia' ? wikiInfo : crossInfo)}
                >
                  {active ? <Check size={17} /> : <Icon size={17} />}
                  {names[p]}
                </Button>
              )
            })}
          </div>
          {providers.includes('wikipedia') && (
            <label>
              {tr('Lingua Wikipedia')}
              <Select
                label={tr('Lingua Wikipedia')}
                disabled={!!work}
                items={languages.map(([k, name]) => [k, name])}
                value={locale}
                onChange={setLocale}
              />
            </label>
          )}
          <label>
            {tr('Voci per servizio')}
            <Select
              label={tr('Voci per servizio')}
              disabled={!!work}
              value={String(limit)}
              items={['5', '10', '25', '60']}
              onChange={(n) => amount(Number(n))}
            />
          </label>
          {papers && (
            <div className="rs-years">
              <label>
                {tr('Dal')}
                <input
                  type="number"
                  disabled={!!work}
                  min={1000}
                  max={Number(to) || 9999}
                  value={from}
                  placeholder="—"
                  onChange={(e) => minYear(e.target.value)}
                />
              </label>
              <label>
                {tr('Al')}
                <input
                  type="number"
                  disabled={!!work}
                  min={Number(from) || 1000}
                  max={9999}
                  value={to}
                  placeholder="—"
                  onChange={(e) => maxYear(e.target.value)}
                />
              </label>
            </div>
          )}
        </div>
        <div className="rs-hint">
          <ShieldCheck size={17} />
          <small>
            {tr('Servizi pubblici senza chiave. Controlla i termini prima di inviarli.')}
            {papers ? ' ' + tr('Il filtro per anno si applica a Crossref.') : ''}
          </small>
        </div>
      </form>
      {error && (
        <div role="alert" className="rs-alert">
          {tr(error)}
        </div>
      )}
      <div className="rs-work">
        <div className="rs-results">
          {running ? (
            <div className="rs-loading panel" role="status">
              <LoaderCircle className="spin" />
              <strong>{tr('Ricerca in corso…')}</strong>
              <small>{providers.map((p) => names[p]).join(' · ')}</small>
            </div>
          ) : report ? (
            <Results report={report} selected={list} toggle={toggle} />
          ) : (
            <div className="rs-overview panel">
              <h2>{tr('Scegli una o entrambe le fonti')}</h2>
              <div>
                <BookOpen />
                <div>
                  <strong>Wikipedia</strong>
                  <p>{tr(wikiInfo)}</p>
                </div>
              </div>
              <div>
                <GraduationCap />
                <div>
                  <strong>Crossref</strong>
                  <p>{tr(crossInfo)}</p>
                </div>
              </div>
            </div>
          )}
        </div>
        <aside className="panel rs-basket">
          <header>
            <h2>{tr('Fonti raccolte')}</h2>
            <strong>{list.length}</strong>
          </header>
          <small>
            {tr('Progetto')} · {projectName}
          </small>
          {list.length ? (
            <ol>
              {list.map((row, i) => (
                <li key={keyOf(row)}>
                  <span>{i + 1}</span>
                  <div>
                    <strong dir="auto">{row.title}</strong>
                    <small>{names[row.provider]}</small>
                  </div>
                  <Button
                    className="icon plain"
                    label={tr('Rimuovi fonte') + ' ' + (i + 1)}
                    onClick={() => toggle(row)}
                  >
                    <X size={17} />
                  </Button>
                </li>
              ))}
            </ol>
          ) : (
            <p>{tr('Aggiungi i risultati da citare e controlla la nota prima di salvarla.')}</p>
          )}
          <div className="rs-actions">
            <Button
              className="small"
              primary={!!list.length}
              onClick={() => showReview(true)}
              disabled={!list.length}
            >
              <BookMarked size={18} />
              {tr('Rivedi nota')}
            </Button>
            <Button
              className="icon"
              label={tr('Copia riferimenti')}
              disabled={!list.length}
              onClick={() => copy(bibliography(list, tr))}
            >
              <Clipboard size={18} />
            </Button>
          </div>
          {!!list.length && <Button className="small" disabled={!!work} onClick={() => go('research','deep')}>
            <BookMarked size={17}/>{tr('Ricerca approfondita')}
          </Button>}
          {!!list.length && <small>{tr('Salva la raccolta prima di lasciare questa pagina.')}</small>}
          {note && (
            <Button className="plain small" onClick={() => go('library', last)}>
              <BookOpen size={16} />
              {tr('Apri nota salvata')}
              <ArrowRight size={15} />
            </Button>
          )}
        </aside>
      </div>
      </>}
      {preview && <Confirmation preview={preview} accept={() => void start()} close={() => void cancel()} />}
      {review && (
        <Review
          project={project}
          projectName={projectName}
          sources={list}
          close={() => showReview(false)}
          saved={(n) => {
            savedId(n.id)
            showReview(false)
          }}
        />
      )}
    </div>
  )
}

function Results({
  report,
  selected,
  toggle,
}: {
  report: Report
  selected: Citation[]
  toggle: (s: Citation) => void
}) {
  const [q, filter] = useState('')
  const [provider, choose] = useState<'all' | Provider>('all')
  const [sort, order] = useState<'rank' | 'newest'>('rank')
  const rows = useMemo(() => allEntries(report), [report])
  const results = useMemo(() => localFilter(rows, q, provider, sort), [rows, q, provider, sort])
  const marks = new Set(selected.map(keyOf))
  return (
    <section className="rs-output" data-testid="research-results">
      <div className="rs-output-head">
        <h2 dir="auto">{report.request.query}</h2>
        <span>
          {tr('Risultati')} · {results.length} / {rows.length}
        </span>
      </div>
      <div className="rs-batches">
        {report.providers.map((b) => (
          <div key={b.provider} data-provider={b.provider} className={b.issue ? 'rs-failed' : ''}>
            <strong>
              {names[b.provider]} · {b.results.length}
            </strong>
            <small>{dateTime(b.at)}</small>
            {b.issue && (
              <p role="alert">
                {tr(b.issue)}{' '}
                {b.retryAfter && b.retryAfter > 1 ? tr('Attendi almeno {n} secondi.', { n: b.retryAfter }) : ''}
              </p>
            )}
            {!b.issue && !!b.discarded && (
              <small>{tr('Duplicati o voci non valide · {n}', { n: b.discarded })}</small>
            )}
          </div>
        ))}
      </div>
      {!!rows.length && (
        <div className="rs-filters">
          <div className="rs-search">
            <SlidersHorizontal size={17} />
            <input
              aria-label={tr('Filtra i risultati sul PC')}
              value={q}
              placeholder={tr('Filtra i risultati sul PC')}
              onChange={(e) => filter(e.target.value)}
            />
          </div>
          {report.providers.length > 1 && (
            <Select
              label={tr('Filtra per servizio')}
              items={[
                ['all', tr('Tutti i servizi')],
                ['wikipedia', 'Wikipedia'],
                ['crossref', 'Crossref'],
              ]}
              value={provider}
              onChange={(v) => choose(v as Provider | 'all')}
            />
          )}
          <Select
            label={tr('Ordina i risultati')}
            items={[
              ['rank', tr('Ordine del servizio')],
              ['newest', tr('Più recenti')],
            ]}
            value={sort}
            onChange={(v) => order(v as 'rank' | 'newest')}
          />
        </div>
      )}
      {!results.length && !report.providers.every((b) => b.issue) && (
        <p className="rs-alert">{tr('Nessuna fonte trovata. Modifica i termini o i filtri.')}</p>
      )}
      {results.map((s) => {
        const picked = marks.has(keyOf(s))
        const Icon = picked ? BookmarkCheck : Bookmark
        const wiki = s.provider === 'wikipedia'
        return (
          <article className="rs-result" key={keyOf(s)} data-marked={picked}>
            <header>
              <div>
                <small>
                  {names[s.provider]} · {tr(labels[s.provider])}
                </small>
                <h3 dir="auto">{s.title}</h3>
              </div>
              <Button
                className="small"
                aria-pressed={picked}
                label={tr(picked ? 'Rimuovi fonte' : 'Aggiungi fonte')}
                onClick={() => toggle(s)}
              >
                <Icon size={17} />
                {tr(picked ? 'Aggiunta' : 'Aggiungi')}
              </Button>
            </header>
            <div className="rs-meta">
              <span>{author(s, tr) || tr('Autore non indicato')}</span>
              {s.venue && <span>{s.venue}</span>}
              <span>
                <CalendarDays size={15} />
                {s.published
                  ? (wiki ? tr('Ultima modifica') : tr('Pubblicazione')) + ' · ' + s.published
                  : tr('Data non indicata')}
              </span>
            </div>
            {s.excerpt && <p dir="auto">{s.excerpt}</p>}
            <footer>
              <span dir="ltr">{s.url}</span>
              <Button className="icon plain" label={tr('Copia URL della fonte')} onClick={() => copy(s.url)}>
                <Copy size={16} />
              </Button>
            </footer>
          </article>
        )
      })}
      {!!rows.length && (
        <small>
          {tr('Riferimenti raccolti da risultati di ricerca. I testi integrali non sono stati consultati.')}
        </small>
      )}
    </section>
  )
}

export default function Research() {
  const { project } = useStateData()
  return <QueryBar key={project} project={project} />
}
