import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Eye,
  FileText,
  FolderLock,
  Play,
  ScrollText,
  ShieldCheck,
} from 'lucide-react'
import { api, formatBytes, go, kilo, useStateData } from '../client'
import { regional, tr } from '../i18n'
import type { Ref } from '../types'
import { Button, Dialog, Row } from '../ui'
import { kinds, names, serialize } from '../workflow'
import type { Graph, Preview } from '../workflow'
import { RunSummary, useRunReview } from './RunReview'

type Source = Ref & { rev?: number }
type Props = {
  graph: Graph
  preview: Preview
  mode: 'run' | 'simulate'
  name: string
  prepare: () => void
  close: () => void
  focus: (id: string) => void
}

const bytes = (text: string) => new TextEncoder().encode(text).length
const count = (n: number) => n.toLocaleString(regional())
function Trial({ graph, preview }: { graph: Graph; preview: Preview }) {
  const s = useStateData()
  const check = graph.nodes.find((n) => n.data.kind === 'check')
  const [sample, write] = useState(''),
    [source, attach] = useState(false),
    [result, setResult] = useState<Preview['sample']>()
  const request = useRef(0)
  function reset() {
    request.current++
    setResult(undefined)
  }
  async function test() {
    const token = ++request.current
    const response = await api<Preview>('flow.validate', {
      project: s.project,
      graph: serialize(graph),
      sample,
      sampleSource: source,
    })
    if (token === request.current) setResult(response.sample)
  }
  if (preview.blockers.length) return null
  return (
    <details className="nodesTrial">
      <summary>
        <ClipboardCheck size={17} />
        {tr('Prova la regola su un esempio')}
      </summary>
      <div className="list">
        <small>
          {tr('Questo test usa solo il testo qui sotto. Non apre le note e non avvia il modello.')}
        </small>
        <label>
          {tr(check?.data.value || 'Testo non vuoto')}
          <textarea
            rows={3}
            maxLength={32000}
            value={sample}
            placeholder={tr('Incolla un esempio di risposta…')}
            onChange={(e) => {
              reset()
              write(e.currentTarget.value)
            }}
          />
        </label>
        {check?.data.value === 'Controlla fonti' && (
          <label className="check">
            <input
              type="checkbox"
              checked={source}
              onChange={(e) => {
                reset()
                attach(e.currentTarget.checked)
              }}
            />
            {tr('Aggiungi una fonte di prova')}
          </label>
        )}
        <div className="actions wrap">
          <Button onClick={test}>{tr('Prova la regola')}</Button>
          <span role="status">
            {result
              ? result.ok
                ? tr('Esempio valido')
                : tr(result.message || 'Verifica non riuscita')
              : null}
          </span>
        </div>
      </div>
    </details>
  )
}

function RoutePreview({ graph, preview, focus }: Pick<Props, 'graph' | 'preview' | 'focus'>) {
  const [active, setActive] = useState(0)
  const { models } = useStateData()
  const step = graph.nodes.find((n) => n.id === preview.order[active])
  if (!step) return null
  const [title, Icon] = kinds[step.data.kind]
  const edges = graph.edges.filter((e) => e.target === step.id || e.source === step.id)
  const descriptions: Record<typeof step.data.kind, string> = {
    input: 'L’utente inserisce la richiesta quando prepara l’avvio.',
    model: 'Il modello locale riceverà solo le informazioni autorizzate.',
    memory:
      step.data.value === 'Solo sessione'
        ? 'La memoria non apre note.'
        : 'Il flusso può leggere soltanto le fonti scelte per questo avvio.',
    tool:
      step.data.value === 'OmniParser'
        ? 'Solo simulazione · componente assente'
        : 'Il flusso può leggere soltanto le fonti scelte per questo avvio.',
    agent: 'Il modello locale usa il ruolo selezionato per generare una risposta.',
    direct: 'La richiesta passa direttamente al modello locale.',
    check: 'La verifica controlla la risposta prima dell’anteprima.',
    approve: 'L’utente può approvare o rifiutare l’anteprima.',
    dest: 'Il risultato resta nei lavori. Solo la tua approvazione crea la nota o la chat.',
  }
  return (
    <div className="nodesRoute">
      <div className="inline spread">
        <b>{tr('Passaggio {current} di {total}', { current: active + 1, total: preview.order.length })}</b>
        <div className="actions">
          <Button
            className="icon"
            label={tr('Passaggio precedente')}
            disabled={!active}
            onClick={() => setActive(active - 1)}
          >
            <ChevronLeft size={17} />
          </Button>
          <Button
            className="icon"
            label={tr('Passaggio successivo')}
            disabled={active + 1 >= preview.order.length}
            onClick={() => setActive(active + 1)}
          >
            <ChevronRight size={17} />
          </Button>
        </div>
      </div>
      <nav aria-label={tr('Ordine di esecuzione')}>
        {preview.order.map((id, i) => (
          <Button
            key={id}
            aria-pressed={i === active}
            primary={i === active}
            title={tr(preview.steps[i])}
            onClick={() => setActive(i)}
          >
            {id}
          </Button>
        ))}
      </nav>
      <div role="status" aria-live="polite">
        <div className="inline">
          <Icon size={18} />
          <b>
            {tr(title)} ·{' '}
            {step.data.model
              ? models.find((m) => m.id === step.data.model)?.name || tr('Modello non installato')
              : tr(step.data.value)}
          </b>
        </div>
        <p>{tr(descriptions[step.data.kind])}</p>
        <div className="nodesPorts">
          {edges.map((e) => (
            <span key={e.id}>
              {e.source} <ArrowRight size={13} /> {e.target} · {tr(names[e.sourceHandle!])}
            </span>
          ))}
        </div>
      </div>
      <Button className="plain" onClick={() => focus(step.id)}>
        <Eye size={16} />
        {tr('Mostra nodo')}
      </Button>
    </div>
  )
}

export default function RunDialog({ graph, preview, mode, name, prepare, close, focus }: Props) {
  const s = useStateData(),
    real = mode === 'run'
  const [prompt, write] = useState(''),
    [refs, pick] = useState<Source[]>([])
  const [measurement, setMeasurement] = useState<{ selection: Source[]; size?: number; error?: string }>()
  const config = (kind: string) => graph.nodes.find((n) => n.data.kind === kind)?.data
  const sourceOptions = useMemo<Source[]>(
    () => [
      ...s.notes
        .filter((n) => !n.archived && !n.excluded)
        .map((n) => ({ id: n.id, name: n.title, rev: n.rev, type: 'note' as const })),
      ...s.assets
        .filter((a) => a.kind === 'text')
        .map((a) => ({ id: a.id, name: a.name, type: 'file' as const })),
    ],
    [s.notes, s.assets],
  )
  const modelId = config('model')?.model || s.settings.model
  const model = s.models.find((m) => m.id === modelId)
  const memory = config('memory')?.value,
    tool = config('tool')?.value,
    rule = config('check')?.value
  const canRead = memory === 'Note selezionate' || !!tool
  const requiredNote =
    rule === 'Controlla fonti' ||
    tool === 'Cerca nelle note' ||
    (config('input')?.value === 'Da nota' && tool !== 'Leggi diff')
  const stale = refs.some(
    (r) =>
      !sourceOptions.some((o) => o.id === r.id && o.type === r.type && o.name === r.name && o.rev === r.rev),
  )
  useEffect(() => {
    if (!refs.length || !real) return
    let current = true
    api<Preview>('flow.validate', { project: s.project, graph: serialize(graph), measure: refs }).then(
      (result) => {
        if (current) setMeasurement({ selection: refs, size: result.sourceBytes })
      },
      (e) => {
        if (current) setMeasurement({ selection: refs, error: e instanceof Error ? e.message : String(e) })
      },
    )
    return () => {
      current = false
    }
  }, [s.project, graph, refs, real])
  const size = refs.length ? (measurement?.selection === refs ? measurement.size : undefined) : 0
  const error = refs.length && measurement?.selection === refs ? measurement.error : ''
  const { limit, budget, temperature, backend, instructions } = s.settings
  // Same pre-load guard as runtime.rs. It estimates required free RAM before
  // loading, not peak memory or VRAM, and does not assume a resident model.
  const ram = model ? model.bytes + graph.context * 32768 + 384 * 1024 * 1024 : undefined
  const promptBytes = bytes(prompt.trim())
  const payload =
    promptBytes +
    bytes(instructions || '') +
    (size || 0) +
    refs.reduce((sum, r) => sum + bytes(r.name) + 48, 0)
  const low = 64 + Math.ceil(payload / 5),
    high = 160 + Math.ceil(payload / 2)
  const constraints = [
    ...preview.blockers,
    !name.trim()
      ? 'Nome del flusso mancante'
      : bytes(name.trim()) > 140
        ? 'Nome del flusso troppo lungo'
        : '',
    s.stopped ? 'Arresto globale attivo' : '',
    real && s.paused ? 'Riprendi la coda prima di iniziare' : '',
    real && !s.projects.some(p=>p.id===s.project && !p.archived) ? 'Progetto non disponibile' : '',
    model && graph.context > model.context
      ? tr('Riduci il contesto fino a {max}.', { max: kilo(model.context) })
      : '',
    limit + 128 > graph.context ? 'La risposta deve lasciare spazio alle istruzioni e al messaggio' : '',
    limit >= budget ? 'Budget insufficiente. Aumenta il budget o riduci la risposta massima' : '',
    real && !prompt.trim() ? 'Inserisci una richiesta' : '',
    real && promptBytes > 128000 ? 'Richiesta troppo grande' : '',
    real && requiredNote && !refs.some((r) => r.type === 'note') ? 'Scegli almeno una nota come fonte' : '',
    real && tool === 'Leggi diff' && !refs.length && !prompt.includes('@@')
      ? 'Allega una diff oppure incollala nel testo'
      : '',
    real && tool === 'Leggi riferimenti' && !refs.length ? 'Seleziona almeno un riferimento' : '',
    stale ? 'Le fonti sono cambiate. Prepara un nuovo avvio' : error || '',
  ].filter(Boolean)
  const ready = !!model && !constraints.length && size !== undefined && real
  const review = useRunReview(s,ready ? {
    project: s.project,
    graph: serialize(graph),
    prompt,
    name,
    refs,
    review: { model: modelId, limit, budget, temperature, backend, context: graph.context, instructions },
  } : undefined)
  function leave() {
    review.reset()
    close()
  }
  if (real && review.card) return (
    <Dialog
      key="review"
      wide
      title={tr('Rivedi avvio')}
      onClose={leave}
      submit={review.confirm}
      footer={<>
        <Button onClick={()=>review.reset()}><ChevronLeft size={16}/>{tr('Indietro')}</Button>
        <Button primary type="submit" data-flow-confirm="">
          <Play size={16}/>{tr('Conferma e avvia')}
        </Button>
      </>}
    >
      <RunSummary card={review.card}/>
    </Dialog>
  )
  return (
    <Dialog
      key="edit"
      wide
      title={tr(real ? 'Avvia in locale' : 'Simulazione del flusso')}
      onClose={real?leave:close}
      footer={
        <>
          <Button onClick={real?leave:close}>{tr('Chiudi')}</Button>
          {real ? (
            model ? (
              <Button primary data-flow-prepare="" disabled={!ready || review.pending} onClick={review.prepare}>
                <ClipboardCheck size={16} />
                {tr('Rivedi avvio')}
              </Button>
            ) : (
              <Button primary onClick={() => go('hub')}>
                {tr('Scegli modello')}
              </Button>
            )
          ) : (
            <Button disabled={!!preview.blockers.length || s.stopped} onClick={prepare}>
              {tr('Prepara avvio')}
              <ArrowRight size={16} />
            </Button>
          )}
        </>
      }
    >
      <div className="nodesRun">
        {real && review.error && <p className="callout" role="alert">{tr(review.error)}</p>}
        <div className="nodesNotice">
          {real ? <FolderLock size={19} /> : <Eye size={19} />}
          <p>
            {tr(
              real
                ? 'Leggi solo i riferimenti selezionati. Il risultato resta in anteprima fino alla tua approvazione.'
                : 'Percorso teorico. Nessuna generazione, connessione o scrittura di risultati.',
            )}
          </p>
        </div>
        <div className="nodesReview">
          <section>
            {real ? (
              <>
                <label>
                  {tr('Richiesta')}
                  <textarea
                    data-focus
                    required
                    rows={4}
                    maxLength={128000}
                    value={prompt}
                    onChange={(e) => write(e.target.value)}
                    placeholder={tr('Indica il risultato desiderato…')}
                  />
                </label>
                {canRead ? (
                  <div className="list">
                    <div className="inline spread">
                      <h3>{tr('Fonti autorizzate')}</h3>
                      <span>{refs.length} / 12</span>
                    </div>
                    {!!sourceOptions.length && (
                      <div className="nodesSourceList">
                        {sourceOptions.map((r) => {
                          const checked = refs.some((x) => x.type === r.type && x.id === r.id)
                          return (
                            <label key={r.type + r.id} className="check">
                              <input
                                aria-label={r.name}
                                type="checkbox"
                                disabled={!checked && refs.length >= 12}
                                checked={checked}
                                onChange={(e) =>
                                  pick(
                                    e.currentTarget.checked
                                      ? [...refs, r]
                                      : refs.filter((x) => x.type !== r.type || x.id !== r.id),
                                  )
                                }
                              />
                              {r.type === 'note' ? <ScrollText size={16} /> : <FileText size={16} />}
                              <span>{r.name}</span>
                            </label>
                          )
                        })}
                      </div>
                    )}
                    {(!sourceOptions.length ||
                      (requiredNote && !sourceOptions.some((o) => o.type === 'note'))) && (
                      <Button onClick={() => go('library')}>{tr('Crea una nota')}</Button>
                    )}
                    {!!refs.length && (
                      <Button className="plain" onClick={() => pick([])}>
                        {tr('Rimuovi selezione')}
                      </Button>
                    )}
                    {requiredNote && (
                      <small>
                        {tr(
                          'Il controllo delle fonti verifica la disponibilità dei riferimenti selezionati. Valuta il contenuto prima di approvarlo.',
                        )}
                      </small>
                    )}
                  </div>
                ) : (
                  <small>{tr('Questo percorso non usa fonti del progetto.')}</small>
                )}
                <details>
                  <summary>{tr('Ordine di esecuzione')}</summary>
                  <ol>
                    {preview.steps.map((v, i) => (
                      <li key={preview.order[i]}>{tr(v)}</li>
                    ))}
                  </ol>
                </details>
              </>
            ) : (
              <>
                <RoutePreview graph={graph} preview={preview} focus={focus} />
                <Trial graph={graph} preview={preview} />
              </>
            )}
          </section>
          <section>
            <h3 className="inline">
              <ShieldCheck size={18} />
              {tr('Solo locale')}
            </h3>
            <div className="rows">
              <Row label={tr('Modello')}>{model?.name || tr('Da scegliere')}</Row>
              <Row label={tr('Pesi su disco')}>{formatBytes(model?.bytes)}</Row>
              <Row label={tr('RAM prima del caricamento')}>{formatBytes(ram)}</Row>
              <Row label={tr('Contesto / risposta')}>
                {kilo(graph.context)} / {count(limit)}
              </Row>
              <Row label={tr('Budget di token')}>{count(budget)}</Row>
              {real && (
                <Row label={tr('Token in ingresso stimati')}>
                  {size === undefined ? '…' : count(low) + '–' + count(high)}
                </Row>
              )}
              {tool && <Row label={tr('Strumento')}>{tr(tool)}</Row>}
              {rule && <Row label={tr('Regola')}>{tr(rule)}</Row>}
              <Row label={tr('Destinazione')}>{tr(preview.destination)}</Row>
            </div>
            <small>
              {tr(
                'La RAM è una stima per il primo caricamento. Il consumo effettivo varia in base al modello.',
              )}
            </small>
            {real && (
              <small>
                {tr('La stima dei token dipende dal testo. Il modello verifica il conteggio effettivo.')}
              </small>
            )}
            {real &&
              size !== undefined &&
              prompt.trim() &&
              high + limit > Math.min(graph.context - 8, budget) && (
                <p className="callout">
                  {tr(
                    'La richiesta potrebbe superare il contesto o il budget. Riduci il testo o gli allegati.',
                  )}
                </p>
              )}
            <div className="list" aria-live="polite">
              {constraints.map((v) => (
                <p key={v} className="callout">
                  {tr(v)}
                </p>
              ))}
              {ready && (
                <span className="inline">
                  <CheckCircle2 size={16} />
                  {tr(review.pending?'Preparazione del riepilogo…':'Pronto per la revisione')}
                </span>
              )}
            </div>
          </section>
        </div>
      </div>
    </Dialog>
  )
}
