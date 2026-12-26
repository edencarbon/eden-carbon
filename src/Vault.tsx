import { useEffect, useState } from 'react'
import {
  ArrowRight,
  Check,
  Download,
  FileText,
  FolderOpen,
  FolderPlus,
  Info,
  LoaderCircle,
  RotateCcw,
} from 'lucide-react'
import { Button, Dialog, Row } from './ui'
import { tr, localTitle } from './i18n'
import { api, change, fail, formatBytes, getProject, go, notify, refresh, useStateData } from './client'
import './vault.css'
interface Report {
  name: string
  notes: number
  canvases: number
  attachments: number
  skipped: number
  bytes: number
  files: number
  renamed: number
  unresolved: number
  renames: { path: string; title: string }[]
  ignored: { path: string; reason: string }[]
}
interface Preview extends Report {
  ticket: string
}
interface Output {
  folder: string
  renamed: number
  unresolved: number
  notes: number
  canvases: number
  attachments: number
}
const reasons: Record<string, string> = {
  config: 'Configurazione o codice',
  link: 'Percorso speciale',
  invalid: 'Contenuto non valido',
  format: 'Tipo non supportato',
  limit: 'Oltre i limiti',
  read: 'File inaccessibile',
}
function Summary({ data: r }: { data: Report }) {
  return (
    <section className="vault-summary">
      <div>
        {[
          [tr('Note'), r.notes],
          ['Canvas', r.canvases],
          [tr('Allegati'), r.attachments],
          [tr('Esclusi'), r.skipped],
        ].map(([label, n]) => (
          <div key={label}>
            <small>{label}</small>
            <strong>{n}</strong>
          </div>
        ))}
      </div>
      <div className="rows">
        <Row label={tr('Dimensione')}>{formatBytes(r.bytes)}</Row>
        <Row label={tr('Collegamenti da controllare')}>{r.unresolved}</Row>
      </div>
      {r.renamed > 0 && (
        <details>
          <summary>
            {tr('Nomi adattati')} · {r.renamed}
          </summary>
          <div>
            {r.renames.slice(0, 200).map(({ path, title }, i) => (
              <Row key={i} label={path}>
                {title}
              </Row>
            ))}
          </div>
        </details>
      )}
      {r.skipped > 0 && (
        <details>
          <summary>
            {tr('Elementi esclusi')} · {r.skipped}
          </summary>
          <div>
            {r.ignored.slice(0, 200).map(({ path, reason }, i) => (
              <Row key={i} label={path}>
                {tr(reasons[reason] || 'Tipo non supportato')}
              </Row>
            ))}
          </div>
        </details>
      )}
      {(r.skipped > 200 || r.renamed > 200) && <small>{tr('Sono mostrate le prime 200 voci per elenco.')}</small>}
    </section>
  )
}
function usable(value: unknown): value is Report {
  if (!value || typeof value !== 'object') return false
  const report = value as Report
  return (
    typeof report.name === 'string' &&
    Array.isArray(report.renames) &&
    Array.isArray(report.ignored) &&
    report.renames.every((v) => v && typeof v.path === 'string' && typeof v.title === 'string') &&
    report.ignored.every((v) => v && typeof v.path === 'string' && typeof v.reason === 'string') &&
    ['notes', 'canvases', 'attachments', 'skipped', 'bytes', 'files', 'renamed', 'unresolved'].every((k) =>
      Number.isSafeInteger(report[k as keyof Report]),
    )
  )
}
export default function Vault({ onClose }: { onClose: () => void }) {
  const s = useStateData(),
    [before] = useState(s.project)
  const [preview, setPreview] = useState<Preview>(),
    [report, setReport] = useState<Report>(),
    [created, setCreated] = useState(''),
    [name, title] = useState('')
  const [phase, setPhase] = useState<'choose' | 'preview' | 'result' | 'export' | 'saved' | 'undo'>('choose')
  const [progress, setProgress] = useState(''),
    [error, issue] = useState(''),
    [output, setOutput] = useState<Output>()
  useEffect(() => {
    let current = true
    void api('vault.report', { project: before })
      .then((v) => {
        if (current && usable(v)) setReport((prev) => prev || v)
      })
      .catch(fail)
    return () => {
      current = false
    }
  }, [before])
  const run = async (hint: string, fn: () => Promise<void>) => {
    if (progress) return
    issue('')
    setProgress(hint)
    try {
      await fn()
    } catch (err) {
      issue(err instanceof Error ? err.message : String(err))
    } finally {
      setProgress('')
    }
  }
  const done = () => {
    if (progress) return
    if (preview) void api('vault.cancel').catch(fail)
    onClose()
  }
  function browse() {
    return run('Controllo dei file', async () => {
      const r = await api<Preview | null>('vault.preview')
      if (!r) return
      setPreview(r)
      title(r.name)
      setPhase('preview')
    })
  }
  function copy() {
    return run('Creazione della copia', async () => {
      if (!preview) return
      const receipt = await api<{ project: string; report: Report }>('vault.copy', {
        project: before,
        ticket: preview.ticket,
        consent: true,
        name: name.trim(),
      })
      setCreated(receipt.project)
      setReport(receipt.report)
      setPreview(undefined)
      setPhase('result')
      await refresh()
    })
  }
  function undo() {
    return run('Annullamento della copia', async () => {
      if (!created || created !== s.project) return
      await change('project.trash', { project: created, confirmed: true })
      if (s.projects.some((item) => item.id === before && !item.archived))
        await change('project.select', { project: before })
      notify('Copia spostata nel cestino')
      onClose()
    })
  }
  function save() {
    return run('Esportazione in corso', async () => {
      const v = await api<Output | null>('vault.export', { consent: true })
      if (v) {
        setOutput(v)
        setPhase('saved')
      }
    })
  }
  const reset = () => {
    if (preview) void api('vault.cancel').catch(fail)
    setPreview(undefined)
    issue('')
    setPhase('choose')
  }
  const label = {
    choose: 'Scambio cartelle',
    preview: 'Anteprima della copia',
    result: 'Resoconto importazione',
    export: 'Esporta cartella',
    saved: 'Cartella esportata',
    undo: 'Annullare l’importazione?',
  }[phase]
  return (
    <Dialog
      wide
      title={tr(label)}
      onClose={done}
      footer={
        <>
          {!!progress ? (
            <>
              <span className="inline" role="status">
                <LoaderCircle className="spin" size={17} />
                {tr(progress)}
              </span>
              {phase !== 'undo' && <Button onClick={() => api('vault.cancel')}>{tr('Interrompi')}</Button>}
            </>
          ) : (
            <>
              {phase === 'choose' && <Button onClick={done}>{tr('Chiudi')}</Button>}
              {phase === 'preview' && (
                <>
                  <Button onClick={reset}>{tr('Indietro')}</Button>
                  <Button primary onClick={copy} disabled={!name.trim() || !preview?.files}>
                    <FolderPlus size={18} />
                    {tr('Crea copia')}
                  </Button>
                </>
              )}
              {phase === 'result' && (
                <>
                  {created && created === s.project && (
                    <Button onClick={() => setPhase('undo')}>
                      <RotateCcw size={17} />
                      {tr('Annulla importazione')}
                    </Button>
                  )}
                  <Button primary onClick={done}>
                    {tr('Apri Biblioteca')}
                    <ArrowRight size={17} />
                  </Button>
                </>
              )}
              {phase === 'undo' && (
                <>
                  <Button onClick={() => setPhase('result')}>{tr('Indietro')}</Button>
                  <Button primary onClick={undo}>
                    {tr('Sposta nel cestino')}
                  </Button>
                </>
              )}
              {phase === 'export' && (
                <>
                  <Button onClick={reset}>{tr('Indietro')}</Button>
                  <Button primary onClick={save}>
                    <FolderOpen size={18} />
                    {tr('Scegli destinazione')}
                  </Button>
                </>
              )}
              {phase === 'saved' && (
                <Button primary onClick={done}>
                  {tr('Fine')}
                </Button>
              )}
            </>
          )}
        </>
      }
    >
      <div className="vault-pane">
        {phase === 'choose' && (
          <>
            <p className="muted">
              {tr(
                'Importa una cartella Markdown o un vault Obsidian in un progetto separato. La cartella originale resta invariata.',
              )}
            </p>
            <div className="vault-actions">
              <Button onClick={browse} disabled={!!progress}>
                <FolderOpen />
                <strong>{tr('Importa cartella')}</strong>
                <span>{tr('Controlla nomi, allegati e file esclusi prima di copiare.')}</span>
              </Button>
              <Button onClick={() => setPhase('export')} disabled={!!progress}>
                <Download />
                <strong>{tr('Esporta cartella')}</strong>
                <span>{tr('Salva le note attive, gli allegati e i Canvas del progetto.')}</span>
              </Button>
            </div>
            {!!report && (
              <Button className="plain" disabled={!!progress} onClick={() => setPhase('result')}>
                <FileText size={17} />
                {tr('Resoconto importazione')}
              </Button>
            )}
            <details>
              <summary>{tr('Formati e limiti')}</summary>
              <p>
                {tr(
                  'Markdown, JSON Canvas, TXT, CSV, PDF, PNG, GIF, JPEG e WebP. Fino a 3.000 file compatibili e 64 MB per cartella. I file nascosti, i collegamenti di sistema e i plugin vengono esclusi.',
                )}
              </p>
            </details>
          </>
        )}
        {phase === 'preview' && preview && (
          <>
            <label>
              {tr('Nome del nuovo progetto')}
              <input maxLength={76} value={name} onChange={(e) => title(e.target.value)} disabled={!!progress} />
            </label>
            <Summary data={preview} />
            <p className="muted">
              {tr('I nomi duplicati vengono distinti nella copia. I collegamenti ambigui restano da verificare.')}
            </p>
          </>
        )}
        {phase === 'result' && report && (
          <>
            <div className="inline">
              <Check />
              <h3>{report.name}</h3>
            </div>
            <Summary data={report} />
            {report.canvases > 0 && (
              <Button
                onClick={() => {
                  onClose()
                  go('canvas')
                }}
              >
                {tr('Apri Canvas')}
                <ArrowRight size={17} />
              </Button>
            )}
          </>
        )}
        {phase === 'undo' && (
          <p>{tr('La copia del progetto verrà spostata nel cestino. Potrai recuperarla da Spazi.')}</p>
        )}
        {phase === 'export' && (
          <>
            <h3>{localTitle(getProject(s).name)}</h3>
            <p>
              {tr(
                'Verrà creata una nuova cartella con le note attive in Markdown, i Canvas e tutti gli allegati del progetto. La copia è leggibile senza password.',
              )}
            </p>
            <div className="callout inline">
              <Info size={20} />
              {tr('Chat, versioni precedenti e impostazioni si salvano con Backup.')}
            </div>
          </>
        )}
        {phase === 'saved' && output && (
          <>
            <h3>{output.folder}</h3>
            <Row label={tr('Note')}>{output.notes}</Row>
            <Row label="Canvas">{output.canvases}</Row>
            <Row label={tr('Allegati')}>{output.attachments}</Row>
            <Row label={tr('Nomi adattati')}>{output.renamed}</Row>
            <Row label={tr('Collegamenti da controllare')}>{output.unresolved}</Row>
            {output.unresolved > 0 && <p className="callout">{tr('Controlla i riferimenti irrisolti nella copia Markdown.')}</p>}
          </>
        )}
        {error && (
          <div className="callout" role="alert">
            {tr(error)}
          </div>
        )}
      </div>
    </Dialog>
  )
}
