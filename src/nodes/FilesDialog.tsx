import { useRef, useState } from 'react'
import { ArrowRight, Copy, FileJson, History, Import, Upload } from 'lucide-react'
import { api, date, exportText, fail, kilo, listObjects, notify, refresh, useStateData } from '../client'
import { tr } from '../i18n'
import type { ObjectRow } from '../types'
import { Button, Dialog, Select } from '../ui'
import { flowChanges, portableGraph, readGraph, serialize, templates } from '../workflow'
import type { Graph, Preview } from '../workflow'

type Version = { rev: number; modified: number; data: unknown }
type Props = {
  graph: Graph
  id?: string
  name: string
  rename: (value: string) => void
  start: (i: number, item?: ObjectRow<Graph>, imported?: Graph) => Promise<void>
  save: (force?: boolean) => Promise<void>
  restore: (g: Graph) => void
  close: () => void
}
const limit = 500_000
function Comparison({
  before,
  version,
  restore,
}: {
  before: Graph
  version: Version
  restore: (g: Graph) => void
}) {
  let after: Graph
  try {
    after = readGraph(version.data)
  } catch {
    return <p className="callout">{tr('Formato o dimensioni del flusso non validi')}</p>
  }
  const diff = flowChanges(before, after)
  const rows = (
    [
      ['Nodi aggiunti', diff.added],
      ['Nodi rimossi', diff.removed],
      ['Nodi modificati', diff.changed],
    ] as const
  ).filter(([, ids]) => ids.length > 0)
  const changed = !!(rows.length || diff.addedEdges || diff.removedEdges || diff.context)
  return (
    <div className="nodesDiff">
      <b>
        v{version.rev} · {date(version.modified)}
      </b>
      {rows.map(([key, ids]) => (
        <p key={key}>
          {tr(key)} · {ids.join(', ')}
        </p>
      ))}
      {(diff.addedEdges > 0 || diff.removedEdges > 0) && (
        <p>
          {tr('Collegamenti')} · +{diff.addedEdges} / −{diff.removedEdges}
        </p>
      )}
      {diff.context && (
        <p>
          {tr('Contesto')} · {kilo(before.context)} → {kilo(after.context)}
        </p>
      )}
      {changed ? (
        <>
          <small>
            {tr('Il ripristino crea una nuova versione del flusso. Il nome attuale resta invariato.')}
          </small>
          <Button onClick={() => restore(after)}>{tr('Ripristina questa versione')}</Button>
        </>
      ) : (
        <small>{tr('Il contenuto coincide con la versione attuale.')}</small>
      )}
    </div>
  )
}

export default function FilesDialog({ id, graph, name, rename, start, save, restore, close }: Props) {
  const s = useStateData(),
    saved = listObjects<Graph>(s, 'flow')
  const projects = s.projects.filter((p) => p.archived === 0)
  const [draftName, setDraftName] = useState(name)
  const [copyProject, destination] = useState(''),
    [copyName, label] = useState('')
  const [history, versions] = useState<Version[]>(),
    [selected, select] = useState<number>()
  const [jsonText, paste] = useState(''),
    [preview, display] = useState<{ graph: Graph; result: Preview }>()
  const input = useRef<HTMLInputElement>(null),
    fileRequest = useRef(0)
  const [error, warn] = useState('')
  function updateJson(value: string) {
    fileRequest.current++
    paste(value)
    display(undefined)
    warn('')
  }
  async function openFile(file: File) {
    updateJson('')
    if (file.size > limit) throw Error('Formato o dimensioni del flusso non validi')
    const ticket = ++fileRequest.current
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    if (fileRequest.current === ticket) updateJson(raw)
  }
  async function validate() {
    const token = ++fileRequest.current
    display(undefined)
    warn('')
    try {
      if (new TextEncoder().encode(jsonText).length > limit)
        throw Error('Formato o dimensioni del flusso non validi')
      const data = readGraph(JSON.parse(jsonText))
      const result = await api<Preview>('flow.validate', { project: s.project, graph: data })
      if (token === fileRequest.current) display({ graph: data, result })
    } catch (e) {
      if (token === fileRequest.current)
        warn(e instanceof SyntaxError ? 'JSON non valido' : e instanceof Error ? e.message : String(e))
    }
  }
  async function copy() {
    if (!copyName.trim() || !projects.some((p) => p.id === copyProject)) return
    await api('object.save', {
      kind: 'flow',
      project: copyProject,
      name: copyName.trim(),
      data: portableGraph(graph),
    })
    notify('Copia salvata nel progetto scelto')
    destination('')
    label('')
    await refresh().catch(fail)
  }
  async function showHistory() {
    if (!id) return
    await save()
    const rows = await api<Version[]>('versions', { project: s.project, id })
    versions(rows)
    select(rows[0]?.rev)
  }
  const version = history?.find((v) => v.rev === selected)
  return (
    <Dialog
      wide
      title={tr('I miei flussi')}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>{tr('Chiudi')}</Button>
          <Button
            primary
            disabled={!draftName.trim()}
            onClick={async () => {
              await save(true)
              close()
            }}
          >
            {tr('Salva')}
          </Button>
        </>
      }
    >
      <div className="nodesFiles">
        <label>
          {tr('Nome del flusso')}
          <input
            data-focus
            value={draftName}
            onChange={(e) => {
              setDraftName(e.target.value)
              if (e.target.value.trim()) rename(e.target.value)
            }}
            maxLength={100}
          />
        </label>
        <section>
          <h3>{tr('Nuovo flusso')}</h3>
          <div className="nodesTemplates">
            {templates.map((t, i) => (
              <Button key={t} onClick={() => start(i)}>
                {tr(t)}
              </Button>
            ))}
          </div>
        </section>
        {!!saved.length && (
          <section>
            <h3>{tr('Progetto attivo')}</h3>
            <div className="nodesFileList">
              {saved.map((x) => (
                <Button
                  className="listrow"
                  key={x.id}
                  aria-current={x.id === id ? 'page' : undefined}
                  onClick={() => start(-1, x)}
                >
                  <span>{x.name}</span>
                  <small>v{x.rev}</small>
                </Button>
              ))}
            </div>
          </section>
        )}
        <details>
          <summary>
            <Copy size={17} />
            {tr('Copia in un progetto')}
          </summary>
          <div className="list">
            <small>
              {tr(
                'La copia contiene solo il diagramma e usa il modello del progetto di destinazione. Fonti e autorizzazioni restano qui.',
              )}
            </small>
            <label>
              {tr('Progetto di destinazione')}
              <Select
                label={tr('Progetto di destinazione')}
                value={copyProject}
                items={[
                  ['', tr('Scegli un progetto')],
                  ...projects.map(
                    (p) =>
                      [p.id, p.name + ' · ' + (s.spaces.find((s) => s.id === p.space)?.name || '')] as [
                        string,
                        string,
                      ],
                  ),
                ]}
                onChange={destination}
              />
            </label>
            <label>
              {tr('Nome della copia')}
              <input value={copyName} maxLength={100} onChange={(e) => label(e.target.value)} />
            </label>
            <Button disabled={!copyName.trim() || !copyProject} onClick={copy}>
              <Copy size={16} />
              {tr('Salva una copia')}
            </Button>
          </div>
        </details>
        {id && (
          <details
            onToggle={(e) => {
              if (e.currentTarget.open)
                void showHistory().catch((e) => warn(e instanceof Error ? e.message : String(e)))
            }}
          >
            <summary>
              <History size={17} />
              {tr('Versioni')}
            </summary>
            <div className="list">
              {!history?.length ? (
                <small>{tr(history ? 'Nessuna versione precedente' : 'Apertura…')}</small>
              ) : (
                <>
                  <Select
                    label={tr('Versioni')}
                    value={String(selected)}
                    items={history.map((v) => [String(v.rev), 'v' + v.rev + ' · ' + date(v.modified)])}
                    onChange={(id) => select(Number(id))}
                  />
                  {version && <Comparison before={graph} version={version} restore={restore} />}
                </>
              )}
            </div>
          </details>
        )}
        <details>
          <summary>
            <FileJson size={17} />
            {tr('Importa o esporta JSON')}
          </summary>
          <div className="list">
            <input
              ref={input}
              hidden
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void openFile(file).catch(() => warn('Formato o dimensioni del flusso non validi'))
              }}
            />
            <div className="actions wrap">
              <Button onClick={() => input.current?.click()}>
                <Import size={16} />
                {tr('Scegli file JSON')}
              </Button>
              <Button onClick={() => exportText(JSON.stringify(serialize(graph), null, 2), 'json')}>
                <Upload size={16} />
                {tr('Esporta')}
              </Button>
            </div>
            <textarea
              aria-label={tr('Incolla un flusso…')}
              rows={4}
              value={jsonText}
              onChange={(e) => updateJson(e.target.value)}
              placeholder={tr('Incolla un flusso…')}
              maxLength={limit}
            />
            <Button disabled={!jsonText.trim()} onClick={validate}>
              {tr('Verifica e importa')}
            </Button>
            {preview && (
              <div className="nodesDiff">
                <b>
                  {tr('Anteprima')} · {preview.graph.nodes.length} {tr('nodi')} ·{' '}
                  {kilo(preview.graph.context)}
                </b>
                <p>{preview.result.steps.map((v) => tr(v)).join(' → ')}</p>
                {preview.result.blockers.map((v) => (
                  <p key={v}>{tr(v)}</p>
                ))}
                <small>
                  {tr(
                    'L’importazione crea una bozza separata. Non avvia il modello né concede autorizzazioni.',
                  )}
                </small>
                <Button primary onClick={() => start(-1, undefined, preview.graph)}>
                  {tr('Apri come bozza')}
                  <ArrowRight size={16} />
                </Button>
              </div>
            )}
          </div>
        </details>
        {error && (
          <p className="callout" role="alert">
            {tr(error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
