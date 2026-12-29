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
import { getProject, go, open, route, notify, useStateData } from './client'
import { languages, language, localTitle, regional, spaceName, tr } from './i18n'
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
  const [last, setLast] = useState<{ id: string; selection: Citation[] }>()
  const note = last && s.notes.find((n) => n.id === last.id && !n.archived)
  const reviewed = !!note && last?.selection === list
  const hasBasket = !!list.length || !!note || !!report?.providers.some(batch=>batch.results.length)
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
  const basket = useRef<HTMLElement>(null)
  const deep = route.use().target === 'deep' && !work && !preview && !review
  const title = deep ? 'Ricerca approfondita' : 'Ricerca web'
  function prepare(value: string, code: string) {
    if (blocked || work || preview || review) return
    terms(value)
    setLocale(code)
    go('research')
    requestAnimationFrame(() => queryInput.current?.focus())
  }
  const activeProject = getProject(s)
  const space = s.spaces.find(row=>row.id === activeProject.space)
  const projectName = (space ? spaceName(space.name)+' / ' : '') + localTitle(activeProject.name)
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
          <ShieldCheck size={18} aria-hidden />
          <span>
            {tr('Ricerca disattivata.')}{' '}
            {s.profile.offline && tr('Per usare i servizi web, disattiva «Solo locale» nel profilo e salva.')}
            {s.profile.offline && (s.paused || s.stopped) && ' '}
            {s.stopped ? tr('Arresto globale attivo. Riattiva la coda per proseguire.')
              : s.paused && tr('La coda è in pausa. Riattivala per proseguire.')}
          </span>
          {s.profile.offline && (
            <Button className="small" onClick={() => open('profile')}>
              {tr('Apri profilo')}<ArrowRight size={15} aria-hidden/>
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
              {work==='planning' ? <LoaderCircle size={17} className="spin" aria-hidden/> : <Globe2 size={17} aria-hidden/>}
              {work==='planning' ? tr('Preparazione anteprima…') : tr('Anteprima invio')}
              {!work && <ArrowRight size={15} aria-hidden/>}
            </Button>
          )}
        </div>
        <div className="rs-fields">
          <div className="rs-services">
            <span>{tr('Scegli una o entrambe le fonti')}</span>
            <div className="rs-selector" role="group" aria-label={tr('Servizi di ricerca')}>
              {sources.map((p) => {
                const active = providers.includes(p)
                const Icon = p === 'wikipedia' ? BookOpen : GraduationCap
                return (
                  <Button
                    key={p}
                    disabled={!!work}
                    label={names[p]}
                    aria-pressed={active}
                    aria-disabled={(active && providers.length === 1) || undefined}
                    onClick={() => toggleProvider(p)}
                    hint={tr(p === 'wikipedia' ? wikiInfo : crossInfo)}
                  >
                    {active ? <Check size={16} aria-hidden /> : <Icon size={16} aria-hidden/>}
                    <span>{names[p]}<small>{tr(p === 'wikipedia' ? 'Estratti enciclopedici' : 'Pubblicazioni e DOI')}</small></span>
                  </Button>
                )
              })}
            </div>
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
            {tr('Non serve una chiave API. I servizi ricevono i termini solo dopo la tua conferma.')}
            {papers ? ' ' + tr('Il filtro per anno si applica a Crossref.') : ''}
          </small>
        </div>
      </form>
      {error && (
        <div role="alert" className="rs-alert">
          {tr(error)}
        </div>
      )}
      <div className="rs-work" data-basket={hasBasket}>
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
            <ol className="rs-overview" aria-label={tr('Dalla ricerca alla nota')}>
              <li><strong>{tr('Prepara la ricerca')}</strong><p>{tr('Scrivi solo termini pubblici. In anteprima vedrai gli indirizzi dei servizi.')}</p></li>
              <li><strong>{tr('Scegli le fonti')}</strong><p>{tr('Usa «Aggiungi» sui risultati da citare. Puoi unire più ricerche.')}</p></li>
              <li><strong>{tr('Salva nella biblioteca')}</strong><p>{tr('Con «Rivedi nota» puoi modificare titolo e riferimenti prima di salvare.')}</p></li>
            </ol>
          )}
        </div>
        {hasBasket && <aside ref={basket} tabIndex={-1} className="panel rs-basket" aria-label={tr('Fonti raccolte')}>
          <header aria-live="polite" aria-atomic="true">
            <h2>{tr('Fonti raccolte')}</h2>
            <strong>{list.length}</strong>
          </header>
          <small>
            {tr('Progetto')} · <bdi>{projectName}</bdi>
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
          {!!list.length && !reviewed && <small>{tr('Salva la raccolta prima di lasciare questa pagina.')}</small>}
          {reviewed && <small role="status" className="rs-saved"><Check size={16} aria-hidden/>{tr('Nota con fonti salvata')}</small>}
          {!!list.length && <div className="rs-actions">
            <Button
              className="small"
              primary={!reviewed}
              onClick={() => showReview(true)}
            >
              <BookMarked size={18} />
              {reviewed ? tr('Crea un’altra nota') : tr('Rivedi nota')}
            </Button>
            <Button
              className="small plain"
              onClick={() => copy(bibliography(list, tr))}
            >
              <Clipboard size={16} aria-hidden/>{tr('Copia riferimenti')}
            </Button>
          </div>}
          {note && (
            <Button className={reviewed ? 'small' : 'small plain'} primary={reviewed} onClick={() => go('library', note.id)}>
              <BookOpen size={16} />
              {reviewed ? tr('Apri nota salvata') : tr('Apri la nota precedente')}
              <ArrowRight size={15} />
            </Button>
          )}
        </aside>}
      </div>
      {!!list.length && report && !reviewed && <Button className="small rs-jump" onClick={() => {
        basket.current?.focus({ preventScroll: true })
        basket.current?.scrollIntoView({ block: 'start' })
      }}>
        <BookmarkCheck size={16} aria-hidden/>{tr('Vai alle fonti raccolte')} · {list.length}
      </Button>}
      </>}
      {preview && <Confirmation preview={preview} accept={() => void start()} close={() => void cancel()} />}
      {review && (
        <Review
          project={project}
          projectName={projectName}
          sources={list}
          close={() => showReview(false)}
          saved={(n) => {
            setLast({ id:n.id, selection:list })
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
  const filtered = !!q.trim() || provider!=='all'
  return (
    <section className="rs-output" data-testid="research-results">
      <div className="rs-output-head">
        <h2><bdi>{report.request.query}</bdi></h2>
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
          {filtered && <Button className="small plain" onClick={()=>{filter(''); choose('all')}}>
            <X size={15} aria-hidden/>{tr('Azzera filtri')}
          </Button>}
        </div>
      )}
      {!results.length && !report.providers.every((b) => b.issue) && (
        <p className="rs-alert" role="status">{filtered
          ? tr('Nessuna corrispondenza. Puoi azzerare i filtri senza ripetere la ricerca.')
          : tr('Nessuna fonte trovata. Modifica i termini o i filtri.')}</p>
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
                {tr(picked ? 'Rimuovi' : 'Aggiungi')}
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
