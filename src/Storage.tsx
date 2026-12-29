import { labeledModels } from './model-library/labels'
import { useEffect, useRef, useState } from 'react'
import {
  Archive,
  ArrowRight,
  Box,
  CheckCheck,
  Copy,
  Database,
  Download,
  FileText,
  FolderOpen,
  HardDrive,
  History,
  Layers,
  MemoryStick,
  Package,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { api, change, go, date, formatBytes, notify, open, useStateData } from './client'
import { Button, Dialog, PageHead } from './ui'
import { tr, regional } from './i18n'
import { ModelCopies, useFolders } from './modelcopies'
import './storage.css'

type Pack = { id: string; name: string; file: string; bytes: number; uses: string[] }
type Model = {
  id: string
  name: string
  projects: number
  refs: number
  jobs: number
  loaded: boolean
  bytes: number
}
type Meter = { groups: Record<string, number>; total: number; files: number; skipped: number }
type Usage = { at: number; free?: number; capacity?: number; meter: Meter; models: Model[]; packages: Pack[] }
type Duplicates = {
  groups: { id: string; count: number; size: number; extra: number; projects: number }[]
  limited: boolean
  skipped: number
  extra: number
}
type Preview = { files: Pack[]; ticket: string; bytes: number }
const groups = [
  ['models', 'Modelli', Box],
  ['runtimes', 'Componenti installati', Layers],
  ['packages', 'Cache di installazione', Package],
  ['library', 'Biblioteca e allegati', FileText],
  ['partial', 'Download parziali', Download],
  ['output', 'Lavori e report', Archive],
  ['copies', 'Copie ripristinate', Copy],
  ['other', 'Database e altri dati', Database],
] as const
const fmt = (n: number) => n.toLocaleString(regional())
function PackageInfo({ item }: { item: Pack }) {
  return (
    <>
      <span>
        <strong>{item.name}</strong>
        <small>{item.uses.join(' · ') || item.file}</small>
      </span>
      <b>{formatBytes(item.bytes, 2)}</b>
    </>
  )
}
function StorageLinks({ locked }: { locked: boolean }) {
  return (
    <nav className="storage-links" aria-label={tr('Gestisci spazio')}>
      <Button className="plain" disabled={locked} aria-haspopup="dialog" onClick={() => open('modelMemory')}>
        <MemoryStick size={18} aria-hidden />
        <span>
          <strong>{tr('Libera memoria')}</strong>
          <small>{tr('Chiudi un modello per liberare RAM o VRAM. I file restano sul disco.')}</small>
        </span>
        <ArrowRight size={16} aria-hidden />
      </Button>
      <Button className="plain" onClick={() => go('downloads', 'history')}>
        <History size={18} aria-hidden />
        <span>
          <strong>{tr('Cronologia download')}</strong>
          <small>{tr('Rimuovere le voci dalla cronologia lascia i file sul PC.')}</small>
        </span>
        <ArrowRight size={16} aria-hidden />
      </Button>
      <Button className="plain" onClick={() => go('hub', 'installed')}>
        <Box size={18} aria-hidden />
        <span>
          <strong>{tr('Modelli sul disco')}</strong>
          <small>{tr('In Model Hub scegli quali file eliminare per recuperare spazio.')}</small>
        </span>
        <ArrowRight size={16} aria-hidden />
      </Button>
    </nav>
  )
}
function Summary({ info, locked }: { info: Usage; locked: boolean }) {
  const { meter, capacity, free } = info
  const used =
    capacity != null && free != null && capacity > 0 ? Math.max(0, 100 - (free * 100) / capacity) : undefined
  return (
    <section className="storage-summary panel">
      <div className="storage-overview">
        <div className="storage-space">
          <div className="inline spread wrap">
            <h2>{tr('Disco locale')}</h2>
            <small>{tr('Ultimo controllo')} · {date(info.at)}</small>
          </div>
          <div className="storage-top">
            <div>
              <small>{tr('Spazio libero sul disco')}</small>
              <strong>{formatBytes(free, 2)}</strong>
              <small>{tr('Capacità')} · {formatBytes(capacity)}</small>
            </div>
            <div>
              <small>{tr('Dati nella posizione iniziale')}</small>
              <strong>{formatBytes(meter.total, 2)}</strong>
              <small>{tr('{n} file misurati', { n: fmt(meter.files) })}</small>
            </div>
          </div>
          {used != null && (
            <div className="drive-meter">
              <small>{tr('Disco utilizzato')}</small>
              <progress value={used} max={100} aria-label={tr('Disco utilizzato')} />
              <small>{tr('{n}% occupato', { n: fmt(Math.round(used)) })}</small>
            </div>
          )}
          <small>
            {tr('Dimensioni dei file in questo profilo. Esclusi gli archivi esterni, le cartelle personali e WSL.')}
            {' '}{tr('Le copie nella seconda cartella non sono incluse nel totale.')}
          </small>
          {meter.skipped > 0 && <small>{tr('Elementi ignorati')} · {fmt(meter.skipped)}</small>}
        </div>
        <StorageLinks locked={locked} />
      </div>
      <details className="storage-details">
        <summary>{tr('Spazio per categoria nel profilo')}</summary>
        <div className="storage-breakdown">
          {groups.map(([id, label, Icon]) => (
            <div key={id} className="storage-kv">
              <Icon size={17} aria-hidden />
              <span>{tr(label)}</span>
              <b>{formatBytes(meter.groups[id], 2)}</b>
              <div className="usage-stripe" aria-hidden>
                <i style={{ width: (meter.total ? (meter.groups[id] * 100) / meter.total : 0) + '%' }} />
              </div>
            </div>
          ))}
        </div>
      </details>
    </section>
  )
}
export default function Storage() {
  const s = useStateData()
  return <StorageView key={s.profile.id+':'+s.project} />
}
function StorageView() {
  const [info, set] = useState<Usage>(),
    [busy, lock] = useState(''),
    [error, issue] = useState('')
  const [dupes, show] = useState<Duplicates>(),
    [selected, pick] = useState<string[]>([]),
    [review, preview] = useState<Preview>()
  const folders = useFolders(!!busy || !!review)
  const locked = !!busy || folders.reserved
  const record = folders.screen.status?.record
  const location = record ? record.id + ':' + record.state : 'original'
  const measured = useRef('')
  async function reload() {
    const result = await api<Usage>('storage.scan')
    set(result)
    pick([])
    show(undefined)
  }
  async function run(key: string, f: () => Promise<void>) {
    lock(key)
    issue('')
    try {
      await f()
    } catch (e) {
      issue(tr(e instanceof Error ? e.message : String(e)))
    } finally {
      lock('')
    }
  }
  // The native storage lane is exclusive. Wait for a running copy on re-entry.
  useEffect(() => {
    if (!locked && measured.current !== location) {
      measured.current = location
      void run('scan', reload)
    }
  }, [locked, location])
  const refreshStorage = () => run('scan', async () => {
    const current = await folders.session.reload()
    if (current && !current.running) await reload()
  })
  const candidates = info?.packages || []
  const bytes = candidates.filter((v) => selected.includes(v.id)).reduce((n, v) => n + v.bytes, 0)
  const verify = () =>
    run('verify', async () => preview(await api<Preview>('storage.preview', { ids: selected })))
  const remove = async () => {
    if (!review) return
    const result = await change<{ bytes: number }>('storage.clean', { ticket: review.ticket, consent: true })
    preview(undefined)
    notify(tr('{size} rimossi dalla cache', { size: formatBytes(result.bytes, 2) }))
    await run('scan', reload)
  }
  return (
    <>
      <PageHead title={tr('Archiviazione')}>
        <Button disabled={locked} onClick={refreshStorage}>
          <RefreshCw size={17} />
          {tr('Aggiorna')}
        </Button>
        <Button disabled={!!folders.screen.status?.running || folders.screen.working==='confirm'} onClick={() => go('backup')}>
          <HardDrive size={17} />
          {tr('Backup')}
        </Button>
      </PageHead>
      {error && (
        <div role="alert" className="callout">
          {error}
        </div>
      )}
      {busy === 'scan' && !info && <p role="status">{tr('Caricamento…')}</p>}
      <div className="storage-view">
        {info && <Summary info={info} locked={locked} />}
        <div className="storage-grid">
          <div className="storage-stack">
            <ModelCopies {...folders} />
            {info && <section className="panel column storage-models">
              <div className="inline spread wrap">
                <h2>{tr('Modelli GGUF registrati · {n}', { n: fmt(info.models.length) })}</h2>
                <Button className="plain small" onClick={() => api('open.folder', { area: 'models' })}>
                  <FolderOpen size={16} />
                  {tr('Apri cartella originale')}
                </Button>
              </div>
              {!info.models.length ? (
                <small>{tr('Qui compaiono solo i GGUF registrati. Per gli altri formati apri Model Hub.')}</small>
              ) : (
                <ul className="storage-model-list" aria-label={tr('Modelli GGUF')} tabIndex={0}>
                  {labeledModels(info.models).map((m) => (
                    <li className="storage-item" key={m.id}>
                      <Box size={18} aria-hidden />
                      <span>
                        <strong><bdi>{m.name}</bdi></strong>
                        <small className="storage-model-meta">
                          <span>{tr('Progetti')} · {fmt(m.projects)}</span>
                          <span>{tr('Riferimenti')} · {fmt(m.refs)}</span>
                          <span>{tr('Lavori attivi')} · {fmt(m.jobs)}</span>
                          {m.loaded && <span>{tr('In memoria all’ultimo controllo')}</span>}
                          {folders.active.has(m.id) && <span>{tr('Seconda cartella')}</span>}
                        </small>
                      </span>
                      <b>{formatBytes(m.bytes)}</b>
                    </li>
                  ))}
                </ul>
              )}
            </section>}
          </div>
          {info && <div className="storage-stack">
            <section className="storage-cache panel column">
              <div className="inline spread wrap">
                <h2>{tr('Cache di installazione')}</h2>
                <Button className="plain small" onClick={() => go('components')}>
                  {tr('Componenti')} <ArrowRight size={16} aria-hidden />
                </Button>
              </div>
              <small>
                {tr(
                  'Rimuovi solo gli installer selezionati. I componenti attivi restano installati. Per ripararli potrebbe servire un nuovo download.',
                )}
              </small>
              {candidates.length ? (
                <>
                  <div className="inline spread wrap">
                    <Button
                      disabled={locked}
                      className="plain small"
                      onClick={() =>
                        pick(selected.length === candidates.length ? [] : candidates.map((i) => i.id))
                      }
                    >
                      <CheckCheck size={17} />
                      {tr(selected.length === candidates.length ? 'Deseleziona tutto' : 'Seleziona tutto')}
                    </Button>
                    <small role="status">{tr('Pacchetti selezionati · {n}', { n: fmt(selected.length) })} · <b>{formatBytes(bytes, 2)}</b></small>
                  </div>
                  <div className="storage-choices">
                    {candidates.map((item) => (
                      <label className="storage-item" key={item.id} title={item.file}>
                        <input
                          type="checkbox"
                          disabled={locked}
                          checked={selected.includes(item.id)}
                          onChange={(e) =>
                            pick(
                              e.target.checked
                                ? [...selected, item.id]
                                : selected.filter((id) => id !== item.id),
                            )
                          }
                        />
                        <PackageInfo item={item} />
                      </label>
                    ))}
                  </div>
                  <Button primary disabled={!bytes || locked} onClick={verify}>
                    <ShieldCheck size={18} />
                    {tr('Verifica e mostra anteprima')}
                  </Button>
                </>
              ) : (
                <div className="storage-ready">
                  <ShieldCheck size={20} />
                  {tr('Nessun pacchetto da rimuovere')}
                </div>
              )}
              {busy === 'verify' && (
                <Button onClick={() => api('component.stop')}>{tr('Interrompi verifica')}</Button>
              )}
            </section>
            <section className="storage-duplicates panel column">
              <h2>{tr('Allegati duplicati')}</h2>
              <small>
                {tr(
                  'Confronta le impronte SHA-256 delle copie locali. I file e i collegamenti nei progetti restano invariati.',
                )}
              </small>
              <Button
                disabled={locked}
                onClick={() =>
                  run('duplicates', async () => show(await api<Duplicates>('storage.duplicates')))
                }
              >
                <Copy size={17} />
                {tr('Controlla duplicati')}
              </Button>
              {dupes && (
                <div className="column" role="status">
                  {dupes.groups.length ? (
                    <>
                      <strong>
                        {tr('Dati ripetuti')} · {formatBytes(dupes.extra, 2)}
                      </strong>
                      <div className="storage-choices">
                        {dupes.groups.map((g) => (
                          <div className="storage-item" key={g.id}>
                            <Copy size={16} />
                            <span>
                              <strong>
                                {fmt(g.count)} × {formatBytes(g.size, 2)}
                              </strong>
                              <small>
                                {tr('Progetti')} · {g.projects}　SHA-256 · {g.id.slice(0, 10)}…
                              </small>
                            </span>
                            <b>{formatBytes(g.extra)}</b>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <span>{tr('Nessun duplicato verificato')}</span>
                  )}
                  {!!dupes.skipped && (
                    <small>
                      {tr('Elementi ignorati')} · {fmt(dupes.skipped)}
                    </small>
                  )}
                  {dupes.limited && <small>{tr('Controllo parziale. Limite di lettura raggiunto.')}</small>}
                </div>
              )}
            </section>
          </div>}
        </div>
      </div>
      {review && (
        <Dialog
          title={tr('Rimuovere i pacchetti verificati?')}
          onClose={() => preview(undefined)}
          submit={remove}
          footer={
            <>
              <Button data-focus onClick={() => preview(undefined)}>
                {tr('Annulla')}
              </Button>
              <Button type="submit" primary>
                <Trash2 size={17} />
                {tr('Rimuovi')} · {formatBytes(review.bytes, 2)}
              </Button>
            </>
          }
        >
          <small>
            {tr(
              'Rimuovi solo gli installer selezionati. I componenti attivi restano installati. Per ripararli potrebbe servire un nuovo download.',
            )}
          </small>
          <div className="storage-choices">
            {review.files.map((item) => (
              <div key={item.id} className="storage-item" title={item.file}>
                <ShieldCheck size={18} />
                <PackageInfo item={item} />
              </div>
            ))}
          </div>
        </Dialog>
      )}
    </>
  )
}
