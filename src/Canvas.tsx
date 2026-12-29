import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  Check,
  ChevronDown,
  Download,
  FileText,
  Folder,
  FolderPlus,
  History,
  Import,
  Link2,
  Notebook,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  Redo2,
  Save,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react'
import type { Connection } from '@xyflow/react'
import {
  api,
  change,
  confirmAction,
  date,
  exportText,
  fail,
  getProject,
  go,
  listObjects,
  modal,
  notify,
  refresh,
  useStateData,
} from './client'
import { localTitle, tr } from './i18n'
import { Button, Dialog, Select } from './ui'
import {
  boardMarkdown,
  fromFile,
  freeSlot,
  lineSides,
  limits,
  makeCard,
  notePath,
  readBoard,
  type Board,
  type Card,
  type Line,
} from './canvasData'
import { CanvasSession, blankPage, type SavedPage } from './canvasSession'
import { CanvasSurface, fit, kinds, type Viewer } from './CanvasSurface'
import { Inspector } from './CanvasInspector'
import type { ObjectRow } from './types'

type Revision = { rev: number; modified: number; data: Board }
type Panel = 'notes' | 'export' | 'versions' | ''
type Selection = { id: string; kind: 'card' | 'line' }
const pending = new Map<string, CanvasSession>()
function newName(items: ObjectRow<Board>[]) {
  const taken = new Set(items.map((i) => i.name))
  let i = 1
  while (taken.has('Canvas ' + i)) i++
  return 'Canvas ' + i
}
function startSession(project: string, items: ObjectRow<Board>[]) {
  const opening = pending.get(project)
  if (opening) return opening
  const blank = blankPage(newName(items))
  const session = new CanvasSession(blank, async (page) => {
    const written = await api<{ id: string; rev: number }>('object.save', { ...page, kind: 'canvas', project })
    void refresh().catch(fail)
    return written
  })
  if (items.length)
    try {
      session.open(items[0])
    } catch (e) {
      fail(e)
    }
  return session
}
function templateBoard(): Board {
  const left = makeCard('text', 0, 0),
    right = makeCard('text', 410, 0),
    bottom = makeCard('text', 410, 278)
  if (left.type === 'text') left.text = tr('Obiettivo')
  if (right.type === 'text') right.text = tr('Prossime azioni')
  if (bottom.type === 'text') bottom.text = tr('Risultato')
  const link = (fromNode: string, toNode: string, fromSide: Line['fromSide'], toSide: Line['toSide']): Line => ({
    id: crypto.randomUUID(),
    fromNode,
    toNode,
    fromSide,
    toSide,
  })
  return {
    nodes: [left, right, bottom],
    edges: [link(left.id, right.id, 'right', 'left'), link(right.id, bottom.id, 'bottom', 'top')],
  }
}

export default function Canvas() {
  const { project } = useStateData()
  return <Editor key={project} project={project} />
}
function Editor({ project }: { project: string }) {
  const s = useStateData(),
    items = listObjects<Board>(s, 'canvas'),
    input = useRef<HTMLInputElement>(null)
  const [book] = useState(() => startSession(project, items))
  const state = useSyncExternalStore(book.subscribe, book.get),
    { data: board, name, id, rev, saving, dirty, error } = state
  const [instance, init] = useState<Viewer>(),
    [selected, selection] = useState<Selection>(),
    [panel, setPanel] = useState<Panel>('')
  const [history, versions] = useState<Revision[]>([])
  const [collapsed, collapse] = useState(false)
  const notes = useMemo(() => new Map(s.notes.map((n) => [notePath(n), n])), [s.notes])
  const entries = useMemo(
    () =>
      board.nodes.map((card, order) => ({
        card,
        order,
        note: card.type === 'file' ? notes.get(card.file) : undefined,
      })),
    [board.nodes, notes],
  )
  const entry = selected?.kind === 'card' ? entries.find((x) => x.card.id === selected.id) : undefined
  const line = selected?.kind === 'line' ? board.edges.find((l) => l.id === selected.id) : undefined
  const names = Object.fromEntries(entries.map((e) => [e.card.id, e.note?.title || tr(kinds[e.card.type])]))
  const count = board.nodes.length
  const showInspector = count > 0 && !collapsed
  const projectName = localTitle(getProject(s).name)
  const full = count >= limits.cards
  const close = () => setPanel('')
  const edit = (data: Board, key?: string) => book.edit({ data }, key)
  const fitAll = () =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        void instance?.fitView(fit)
      }),
    )
  useEffect(() => {
    if (!dirty || saving || error) return
    const t = setTimeout(() => {
      void book.save().catch(() => {})
    }, 700)
    return () => clearTimeout(t)
  }, [book, dirty, saving, error, board, name])
  useEffect(() => {
    const flush = () => {
      if (!book.get().dirty) return
      pending.set(project, book)
      void book
        .save()
        .then(() => {
          if (pending.get(project) === book && !book.get().dirty) pending.delete(project)
        })
        .catch(fail)
    }
    const blur = () => {
      if (!book.get().error) flush()
    }
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('blur', blur)
      flush()
    }
  }, [project, book])
  useEffect(() => {
    const stage = document.querySelector('.cv-surface')
    if (!stage || !instance) return
    let t = 0
    const resize = new ResizeObserver(() => {
      clearTimeout(t)
      t = window.setTimeout(() => instance.fitView(fit), 80)
    })
    resize.observe(stage)
    return () => {
      clearTimeout(t)
      resize.disconnect()
    }
  }, [instance])
  function select(key: string, kind: 'card' | 'line') {
    selection(key ? { id: key, kind } : undefined)
  }
  function focus(key: string, kind: 'card' | 'line') {
    select(key, kind)
    if (key && kind === 'card') void instance?.fitView({ nodes: [{ id: key }], maxZoom: 1.15, padding: '10%' })
  }
  function changeBoard(next: SavedPage, imported = false) {
    book.open(next, imported)
    collapse(false)
    selection(undefined)
    close()
    fitAll()
  }
  async function switchBoard(key: string) {
    await book.save()
    if (!key) return changeBoard(blankPage(newName(listObjects<Board>(s, 'canvas'))))
    const row = await api<ObjectRow<Board>>('object.read', { id: key, project })
    if (row.kind !== 'canvas') throw Error('File Canvas non valido o troppo grande.')
    changeBoard(row)
  }
  async function importPage(file: File) {
    if (file.size > limits.bytes) throw Error('File Canvas non valido o troppo grande.')
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    const data = fromFile(file.name, raw)
    await book.save()
    const label =
      Array.from(file.name.replace(/\.[^.]+$/, ''))
        .slice(0, 49)
        .join('') || newName(items)
    changeBoard({ ...blankPage(label), data }, true)
    await book.save()
  }
  async function showVersions() {
    await book.save()
    const rows = await api<Revision[]>('versions', { id: book.get().id, project })
    versions(rows)
    setPanel('versions')
  }
  function removeBoard() {
    const current = items.find((v) => v.id !== id)
    confirmAction(
      tr('Eliminare il Canvas?'),
      tr('La mappa e le sue versioni verranno eliminate. Le note originali resteranno nella Biblioteca.'),
      tr('Elimina'),
      async () => {
        await book.save()
        const doc = book.get()
        await change('object.delete', { project, id: doc.id, kind: 'canvas', rev: doc.rev })
        changeBoard(current || blankPage('Canvas 1'))
      },
    )
  }
  function insert(card: Card, atEnd = true) {
    if (full) return
    const other = book.get().data
    const nodes = card.type === 'group' ? [card, ...other.nodes] : [...other.nodes, card]
    edit({ ...other, nodes })
    collapse(false)
    select(card.id, 'card')
    close()
    if (atEnd) fitAll()
    if (card.type !== 'file')
      requestAnimationFrame(() =>
        document.querySelector<HTMLTextAreaElement>('.cv-editor')?.focus(),
      )
  }
  function add(type: Parameters<typeof makeCard>[0]) {
    const anchor = entry?.card || board.nodes.filter((c) => c.type !== 'group').at(-1)
    insert(freeSlot(makeCard(type, 0, 0), board, anchor))
  }
  function duplicate() {
    if (entry) {
      const copy = { ...entry.card, id: crypto.randomUUID() }
      insert(copy.type === 'group' ? { ...copy, x: copy.x + copy.width + 60 } : freeSlot(copy, board, entry.card))
    }
  }
  function remove() {
    if (entry) {
      const key = entry.card.id
      edit({
        nodes: board.nodes.filter((n) => n.id !== key),
        edges: board.edges.filter((l) => l.fromNode !== key && l.toNode !== key),
      })
    } else if (line) edit({ ...board, edges: board.edges.filter((l) => l.id !== line.id) })
    selection(undefined)
  }
  function connect(c: Connection) {
    if (c.source === c.target || board.edges.length >= limits.edges) return
    const fromSide = (c.sourceHandle || 'right') as Line['fromSide'],
      toSide = (c.targetHandle || 'left') as Line['toSide']
    const existing = board.edges.find(
      (l) =>
        l.fromNode === c.source &&
        l.toNode === c.target &&
        (l.fromSide || 'right') === fromSide &&
        (l.toSide || 'left') === toSide,
    )
    if (existing) return select(existing.id, 'line')
    const edge: Line = { id: crypto.randomUUID(), fromNode: c.source, toNode: c.target, fromSide, toSide }
    edit({ ...board, edges: [...board.edges, edge] })
    select(edge.id, 'line')
  }
  async function save() {
    if (!dirty && !id) book.edit({ name })
    await book.save()
    notify('Salvato')
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (panel || modal.get().length) return
      const k = e.key.toLowerCase(),
        writing = (e.target as HTMLElement)?.closest('textarea,input,select,[contenteditable=true]')
      if (e.ctrlKey && k === 's') {
        e.preventDefault()
        void save().catch(fail)
        return
      }
      if (writing) return
      if (e.ctrlKey && (k === 'z' || k === 'y')) {
        e.preventDefault()
        book.history(e.shiftKey || k === 'y')
      }
      if (k === 'delete' && selected) {
        e.preventDefault()
        remove()
      }
      if (k === 'escape') selection(undefined)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <div className="cv">
      <input
        hidden
        ref={input}
        type="file"
        accept=".canvas,.json,.md,.markdown,.txt"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void importPage(file).catch(fail)
        }}
      />
      <div className="pagehead cv-header">
        <div className="cv-document">
          <div className="cv-choose" title={tr('Canvas del progetto')}>
            <h1>Canvas</h1>
            <ChevronDown size={16} aria-hidden />
            <Select
              label={tr('Canvas del progetto')}
              value={id}
              disabled={saving}
              onChange={switchBoard}
              items={[
                ...(!id
                  ? [['', tr('Nuovo Canvas')] as [string, string]]
                  : !items.some((i) => i.id === id)
                    ? [[id, name] as [string, string]]
                    : []),
                ...items.map((v) => [v.id, v.name] as [string, string]),
              ]}
            />
          </div>
          <label className="cv-name-field" title={tr('Nome del Canvas')}>
            <Pencil size={14} aria-hidden />
            <input
              className="cv-name"
              aria-label={tr('Nome del Canvas')}
              value={name}
              onChange={(e) => book.edit({ name: e.target.value }, 'name')}
              maxLength={96}
            />
          </label>
        </div>
        <div className="actions">
          <Button onClick={() => switchBoard('')} disabled={saving}>
            <Plus size={16} aria-hidden />
            {tr('Nuovo Canvas')}
          </Button>
          <Button onClick={() => input.current?.click()}>
            <Import size={16} aria-hidden />
            {tr('Importa')}
          </Button>
          <Button onClick={() => setPanel('export')} disabled={!count}>
            <Download size={16} aria-hidden />
            {tr('Esporta')}
          </Button>
          <Button className="cv-save" primary={dirty} onClick={save} disabled={saving || (!!id && !dirty)}>
            {!dirty && id ? <Check size={16} aria-hidden /> : <Save size={16} aria-hidden />}
            {tr(!dirty && id ? 'Salvato' : 'Salva')}
          </Button>
          <div className="inline cv-header-end">
            <Button className="icon" label={tr('Versioni')} onClick={showVersions} disabled={!rev || saving}>
              <History />
            </Button>
            <Button className="icon" label={tr('Elimina Canvas')} onClick={removeBoard} disabled={!id || saving}>
              <Trash2 />
            </Button>
          </div>
        </div>
      </div>
      {error && (
        <div className="callout inline wrap" role="alert">
          <span className="grow">{tr(error)}</span>
          <Button
            disabled={saving}
            onClick={async () => {
              book.fork(newName(items))
              await book.save()
            }}
          >
            {tr('Salva una copia')}
          </Button>
        </div>
      )}
      <div className="cv-workspace" data-inspector={showInspector}>
        <section className="cv-workbench">
          <div className="cv-palette" role="group" aria-label={tr('Strumenti del Canvas')}>
            <Button disabled={full} onClick={() => add('text')}>
              <Type size={18} />
              {tr('Testo')}
            </Button>
            <Button disabled={full} onClick={() => setPanel('notes')}>
              <Notebook size={18} />
              {tr('Nota')}
            </Button>
            <Button disabled={full} onClick={() => add('group')}>
              <FolderPlus size={18} />
              {tr('Gruppo')}
            </Button>
            <Button disabled={full} onClick={() => add('link')}>
              <Link2 size={18} />
              URL
            </Button>
            <div className="inline">
              <Button
                className="icon"
                label={tr('Annulla modifica')}
                disabled={!state.back}
                onClick={() => book.history()}
              >
                <Undo2 />
              </Button>
              <Button
                className="icon"
                label={tr('Ripeti modifica')}
                disabled={!state.forward}
                onClick={() => book.history(true)}
              >
                <Redo2 />
              </Button>
              {count > 0 && (
                <Button
                  className="cv-panel-toggle small"
                  aria-expanded={showInspector}
                  aria-controls={showInspector ? 'cv-inspector' : undefined}
                  title={tr(showInspector ? 'Nascondi pannello del Canvas' : 'Mostra pannello del Canvas')}
                  onClick={() => collapse(!collapsed)}
                >
                  {showInspector ? <PanelRightClose size={16} aria-hidden /> : <PanelRightOpen size={16} aria-hidden />}
                  {tr(entry || line ? 'Proprietà' : 'Indice')}
                </Button>
              )}
            </div>
          </div>
          <CanvasSurface
            entries={entries}
            board={board}
            selected={selected}
            instance={instance}
            init={init}
            select={select}
            edit={edit}
            connect={connect}
            add={() => add('text')}
            template={() => {
              const page = templateBoard()
              edit(page)
              collapse(false)
              select(page.nodes[0].id, 'card')
              fitAll()
            }}
          />
          <div className="cv-board-status">
            <span className="cv-project" title={projectName}>
              <Folder size={14} aria-hidden /><span>{projectName}</span>
              {rev > 0 && <span>v{rev}</span>}
            </span>
            {count > 0 && <span>
              {tr('Schede')} {count} · {tr('Collegamenti')} {board.edges.length}
            </span>}
            <span aria-live="polite">
              {tr(
                error
                  ? 'Modifiche non salvate'
                  : saving
                    ? 'Salvataggio in corso'
                    : dirty
                      ? 'Modifiche non salvate'
                      : 'Salvataggio automatico',
              )}
            </span>
          </div>
        </section>
        {showInspector && <Inspector
          entry={entry}
          entries={entries}
          board={board}
          line={line}
          cardEdit={(node, key) =>
            edit({ ...board, nodes: board.nodes.map((c) => (c.id === node.id ? node : c)) }, key)
          }
          lineEdit={(edge, key) =>
            edit({ ...board, edges: board.edges.map((l) => (l.id === edge.id ? edge : l)) }, key)
          }
          linkTo={(target) => {
            const dest = board.nodes.find((n) => n.id === target)
            if (entry && dest) {
              const [sourceHandle, targetHandle] = lineSides(entry.card, dest)
              connect({ source: entry.card.id, target, sourceHandle, targetHandle })
            }
          }}
          duplicate={duplicate}
          remove={remove}
          pick={focus}
        />}
      </div>
      {panel === 'notes' && (
        <Dialog title={tr('Note del progetto')} onClose={close}>
          <p className="muted">
            {tr('Ogni Canvas appartiene al progetto aperto. Le note originali restano nella Biblioteca.')}
          </p>
          <div className="list">
            {s.notes
              .filter((n) => !n.archived)
              .map((note) => (
                <Button className="listrow" key={note.id} onClick={() => add(note)}>
                  <FileText size={17} />
                  {note.title}
                </Button>
              ))}
          </div>
          <Button onClick={() => go('library', 'new')}>
            <Plus size={17} />
            {tr('Nuova nota')}
          </Button>
        </Dialog>
      )}
      {panel === 'export' && (
        <Dialog title={tr('Esporta Canvas')} onClose={close}>
          <p className="muted">
            {tr(
              'I file contengono il testo delle schede e i riferimenti alle note. Gli allegati restano nel progetto.',
            )}
          </p>
          <Button onClick={() => exportText(JSON.stringify(readBoard(board), null, 2), 'canvas')}>
            <Download size={18} />
            JSON Canvas (.canvas)
          </Button>
          <Button onClick={() => exportText(boardMarkdown(name, readBoard(board), names), 'md')}>
            <FileText size={18} />
            Markdown (.md)
          </Button>
        </Dialog>
      )}
      {panel === 'versions' && (
        <Dialog title={tr('Versioni')} onClose={close}>
          <p>{tr('Ripristinare una versione crea una nuova revisione della mappa.')}</p>
          {!history.length && <p className="muted">{tr('Nessuna versione precedente')}</p>}
          <div className="list">
            {history.map((v) => (
              <Button
                className="listrow"
                key={v.rev}
                onClick={async () => {
                  edit(readBoard(v.data))
                  selection(undefined)
                  close()
                  fitAll()
                  await book.save()
                }}
              >
                <History size={17} />v{v.rev} · {date(v.modified)} · {tr('Schede')} {v.data.nodes?.length || 0}
              </Button>
            ))}
          </div>
        </Dialog>
      )}
    </div>
  )
}
