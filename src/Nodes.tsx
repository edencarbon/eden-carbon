import { labeledModels } from './model-library/labels'
import { FlowResults } from './toolbridge'
import { FileOutput } from 'lucide-react'
import { tr, language } from './i18n'

import { memo, useEffect, useMemo, useRef, useState, createContext, useContext } from 'react'
import { ReactFlow, Position, Handle, Background, MiniMap, BaseEdge, getBezierPath } from '@xyflow/react'
import type { NodeProps, EdgeProps, Edge, ReactFlowInstance, Connection } from '@xyflow/react'
import {
  Check,
  Play,
  Plus,
  Square,
  Undo2,
  Redo2,
  Scan,
  Save,
  Copy,
  FolderOpen,
  List,
  Map,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  Grid2x2,
  Menu,
  PanelRight,
  ChevronDown,
  Search,
  X,
  FolderClock,
  ClipboardCheck,
  Route,
  Star,
} from 'lucide-react'
import { Button, Row, Select } from './ui'
import {
  useStateData,
  go,
  api,
  change,
  open,
  listObjects,
  notify,
  fail,
  kilo,
  route,
  modal,
  refresh,
} from './client'
import Problems, { problems } from './nodes/Problems'
import FilesDialog from './nodes/FilesDialog'
import RunDialog from './nodes/RunDialog'
import Wiring, { inspectorText, Inspector } from './nodes/Wiring'
import {
  accepts,
  inputs,
  kinds,
  names,
  nextNode,
  outputs,
  readGraph,
  serialize,
  template,
  templates,
  wire,
} from './workflow'
import type { Block, Kind, Graph, Preview } from './workflow'
import '@xyflow/react/dist/style.css'
import './nodes.css'

// The locale belongs to presentation only. Wire types, flow names and data.value are persisted verbatim.
const Info = createContext({
  context: 4096,
  selected: '',
  locale: language(),
  displayModel: (_id?: string): string => '',
})
const valueText = (data: Block['data']) =>
  kinds[data.kind][3].includes(data.value) ? tr(data.value) : data.value
function issueText(value: string) {
  const key = value.match(/^(.+?) · ([a-zA-Z0-9_-]+(?: → [a-zA-Z0-9_-]+)?)$/)
  if (!key) return tr(value)
  const occupied = key[1].match(/^Ingresso (text|tool|model|memory) già occupato$/)
  const message = occupied ? tr('Ingresso {port} già occupato', { port: tr(names[occupied[1]]) }) : tr(key[1])
  return message + ' · ' + key[2]
}
const Card = memo(function Card({ id, data }: NodeProps<Block>) {
  const [title, Icon, hint] = kinds[data.kind],
    { selected, context, displayModel } = useContext(Info)
  const modelName = displayModel(data.model)
  const input = inputs(data.kind),
    out = outputs(data.kind),
    agent = data.kind === 'agent',
    model = data.kind === 'model'
  return (
    <div className={'block ' + (selected === id ? 'active ' : '') + (agent ? 'agent' : '')}>
      <header>
        <Icon size={20} />
        <b>{tr(title)}</b>
        <small title={id}>{id}</small>
      </header>
      {input.map((port, i) => (
        <div className="pin" key={port} style={{ top: 69 + i * 41 }}>
          <Handle
            position={Position.Left}
            type="target"
            id={port}
            title={tr('Ingresso {port}', { port: tr(names[port]) })}
            className={port === 'text' ? 'solid' : 'resource'}
          />
          {(agent || (data.kind === 'direct' && i > 0)) && <span>{tr(names[port])}</span>}
        </div>
      ))}
      {!!out && (
        <div className="pin out" style={{ top: agent ? 160 : 69 }}>
          {agent && <span>{tr('risposta')}</span>}
          <Handle
            type="source"
            position={Position.Right}
            id={out}
            title={tr('Uscita {port}', { port: tr(names[out]) })}
            className={out === 'text' ? 'solid' : 'resource'}
          />
        </div>
      )}
      {agent ? (
        <strong>{valueText(data)}</strong>
      ) : (
        <>
          <div className="blockText" title={model ? modelName : valueText(data)}>
            {model ? modelName : valueText(data)}
          </div>
          {data.kind !== 'direct' && <small>{model ? hint + ' · ' + kilo(context) : tr(hint)}</small>}
        </>
      )}
    </div>
  )
})
function Wire(props: EdgeProps) {
  const { id, selected, sourceX: x, sourceY: y, targetX: u, targetY: v, sourceHandleId } = props
  const resource = sourceHandleId !== 'text',
    mid = (y + v) / 2 + 18,
    dx = 32
  const path =
    x - u > 180 && v - y > 170
      ? `M ${x} ${y} C ${x + dx * 1.35} ${y} ${x + dx * 1.35} ${mid} ${x - 10} ${mid} H ${u + 10} Q ${u - dx} ${mid} ${u - dx} ${mid + 36} V ${v - 23} Q ${u - dx} ${v} ${u} ${v}`
      : getBezierPath(props)[0]
  return (
    <BaseEdge
      id={id}
      path={path}
      style={{
        stroke: selected ? 'var(--emphasis)' : resource ? 'var(--dim)' : 'var(--silver)',
        strokeWidth: selected ? 4 : 2,
        strokeDasharray: resource ? '6 5' : undefined,
      }}
    />
  )
}
const nodeTypes = { carbon: Card },
  edgeTypes = { wire: Wire }
type Instance = ReactFlowInstance<Block, Edge>
const fit = { padding: { x: '5.3%', top: 87, bottom: 95 }, maxZoom: 1.35 } as const
const help = () =>
  [
    tr(
      'Aggiungi un nodo con un clic o trascinalo sulla griglia. I punti pieni trasportano testo e i cerchi vuoti collegano risorse.',
    ),
    tr('Collega Modello a modello, mai a testo. Puoi usare Elenco e cavi anche da tastiera.'),
    tr(
      'Ctrl+Z annulla e Ctrl+Y ripete. La simulazione mostra il percorso. Avvia richiede conferma prima di usare il modello locale.',
    ),
  ].join(' ')
type Pending = 'run' | 'simulate' | 'files' | 'list' | 'results' | ''
const blankTemplate = templates.indexOf('Tela vuota')
export default function Nodes() {
  const s = useStateData()
  return <Editor key={s.project} />
}
function Editor() {
  const s = useStateData(),
    saved = listObjects<Graph>(s, 'flow'),
    r = route.use()
  const [{ initial, initialGraph, initialName, error }] = useState(() => {
    // An explicit new or missing document must never inherit the id of the
    // most recent flow. Its first edit would otherwise overwrite that flow.
    const initial = r.target ? saved.find((x) => x.id === r.target) : saved[0]
    const preset = r.target && !initial ? blankTemplate : 0
    try {
      return {
        initial,
        initialGraph: initial ? readGraph(initial.data) : template(preset, s.settings.context),
        initialName: initial?.name || templates[preset],
        error: r.target && r.target !== 'new' && !initial ? 'Flusso non trovato in questo progetto.' : '',
      }
    } catch {
      return {
        initial: undefined,
        initialGraph: template(0, s.settings.context),
        initialName: templates[0],
        error: 'Flusso non leggibile. È stato aperto un modello separato.',
      }
    }
  })
  const [defaultName, setDefaultName] = useState(!initial)
  const [g, G] = useState<Graph>(initialGraph),
    [name, N] = useState(initialName),
    [tab, T] = useState(templates.indexOf(name)),
    [sel, S] = useState('05'),
    [q, Q] = useState(''),
    [instance, I] = useState<Instance>(),
    [panel, P] = useState<Pending>(''),
    [validation, V] = useState<Preview>(),
    [status, B] = useState(error || 'Pronto per la verifica'),
    [map, M] = useState(false),
    [full, F] = useState(false),
    [side, L] = useState(''),
    [dirty, D] = useState(false)
  const undo = useRef<Graph[]>([]),
    redo = useRef<Graph[]>([]),
    doc = useRef<{ id?: string; rev?: number }>({ id: initial?.id, rev: initial?.rev }),
    saving = useRef(Promise.resolve()),
    last = useRef(''),
    current = useRef({ name, g })
  current.current = { name, g }
  const selected = g.nodes.find((n) => n.id === sel) || g.nodes[0],
    modelId =
      (selected?.data.kind === 'model'
        ? selected.data.model
        : g.nodes.find((n) => n.data.kind === 'model')?.data.model) || s.settings.model,
    model = s.models.find((m) => m.id === modelId),
    ports = g.edges.filter((e) => e.source === selected?.id || e.target === selected?.id)
  const displayModel = (id?: string) =>
    s.models.find((m) => m.id === (id || s.settings.model))?.name ||
    tr(id ? 'Modello non installato' : 'Scegli modello')
  const request = useRef(0)
  const [issueId, setIssue] = useState('')
  const [hints, setHints] = useState<ReturnType<typeof problems>>([])
  const [category, setCategory] = useState('')
  const [pinned, pin] = useState<Kind[]>([])
  const groups: Record<Kind, string> = {
    input: 'Ingressi e risorse',
    model: 'Ingressi e risorse',
    memory: 'Ingressi e risorse',
    tool: 'Ingressi e risorse',
    agent: 'Generazione',
    direct: 'Generazione',
    check: 'Controlli e uscite',
    approve: 'Controlli e uscite',
    dest: 'Controlli e uscite',
  }
  const visible = (Object.keys(kinds) as Kind[]).filter(
    (k) =>
      (!category || (category === 'Preferiti' ? pinned.includes(k) : groups[k] === category)) &&
      [kinds[k][0], ...kinds[k][3]].some((t) =>
        [tr(t), t].some((label) => label.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase())),
      ),
  )
  function focus(id: string) {
    const n = g.nodes.find((n) => n.id === id)
    if (!n) return
    S(id)
    P('')
    void instance?.fitView({ nodes: [n], maxZoom: 1.15, padding: '15%' })
    if (innerWidth <= 1120 || full) L('rightOpen')
  }
  function refit() {
    requestAnimationFrame(() => instance?.fitView(fit))
  }
  useEffect(() => {
    if (!instance) return
    let timer = 0
    const root = document.querySelector('.flowstage')
    const ro = new ResizeObserver(() => {
      clearTimeout(timer)
      timer = window.setTimeout(() => instance.fitView(fit), 80)
    })
    if (root) ro.observe(root)
    return () => {
      ro.disconnect()
      clearTimeout(timer)
    }
  }, [instance])
  const currentKey = () => JSON.stringify([current.current.name.trim(), serialize(current.current.g)])
  function save(force = false) {
    const data = serialize(current.current.g),
      name = current.current.name.trim()
    const key = JSON.stringify([name, data]),
      target = doc.current
    if (!name) return Promise.reject(Error(tr('Nome del flusso mancante')))
    if (!force && last.current === key)
      return saving.current.then(() => {
        if (doc.current === target && last.current === key && currentKey() === key) D(false)
      })
    last.current = key
    const task = saving.current
      .catch(() => {})
      .then(async () => {
        const out = await api<{ id: string; rev: number }>('object.save', {
          project: s.project,
          kind: 'flow',
          name,
          data,
          ...target,
        })
        Object.assign(target, out)
        if (
          doc.current === target &&
          last.current === key &&
          currentKey() === key
        )
          D(false)
        await refresh().catch(fail)
      })
    saving.current = task
    void task.catch((e) => {
      if (doc.current === target && last.current === key) last.current = ''
      fail(e)
    })
    return task
  }
  useEffect(() => {
    if (!dirty || !name.trim()) return
    const id = window.setTimeout(() => {
      save().catch(() => {})
    }, 700)
    return () => clearTimeout(id)
  }, [dirty, g, name])
  const commitOnExit = useRef(() => {})
  commitOnExit.current = () => {
    if (dirty) save().catch(() => {})
  }
  useEffect(() => () => commitOnExit.current(), [])
  function record() {
    undo.current = [...undo.current.slice(-63), serialize(g)]
    redo.current = []
  }
  function edit(next: Graph, history = true) {
    if (history) record()
    request.current++
    setIssue('')
    setHints([])
    G(next)
    D(true)
    V(undefined)
    B('Da verificare')
  }
  function rewind(forward = false) {
    const from = forward ? redo : undo,
      to = forward ? undo : redo,
      prev = from.current.pop()
    if (prev) {
      to.current.push(serialize(g))
      edit(prev, false)
      refit()
    }
  }
  async function start(i: number, item?: typeof initial, imported?: Graph) {
    const before = doc.current
    if (dirty) {
      const source = route.get()
      const expected = currentKey()
      await save()
      if (before !== doc.current || route.get() !== source) return
      // The canvas and name field remain editable during an asynchronous
      // save. Keep edits made in that interval instead of replacing them.
      if (currentKey() !== expected) {
        notify('Il flusso è cambiato durante il salvataggio. Riprova ad aprire il nuovo flusso.', true)
        return
      }
    }
    // Re-opening the active flow while autosave was pending must use the latest
    // revision, not the snapshot held by the button that started this request.
    if (before !== doc.current) return
    if (item?.id && item.id === before.id)
      item = {
        ...item,
        name: current.current.name,
        data: serialize(current.current.g),
        rev: before.rev ?? item.rev,
      }
    const graph = imported || (item ? readGraph(item.data) : template(i, s.settings.context))
    request.current++
    setIssue('')
    setHints([])
    doc.current = { id: item?.id, rev: item?.rev }
    last.current = ''
    undo.current = []
    redo.current = []
    setDefaultName(!item)
    L('')
    Q('')
    setCategory('')
    G(graph)
    T(i)
    S(i === 1 ? '02' : i === 2 ? '04' : i === 3 ? '02' : '05')
    N(item?.name || (imported ? 'Flusso importato' : templates[i]))
    B('Pronto per la verifica')
    V(undefined)
    P('')
    D(!!imported)
    refit()
  }
  // Ctrl+K can request another flow while this editor is already mounted.
  // Consume each navigation once, including repeated "new" commands, and
  // use the same save barrier as the template and file pickers.
  const previousPage = useRef(r)
  useEffect(() => {
    if (previousPage.current === r) return
    previousPage.current = r
    if (r.view !== 'nodes' || !r.target) return
    if (r.target === 'new') {
      void start(blankTemplate).catch(fail)
      return
    }
    const item = saved.find((x) => x.id === r.target)
    if (item) void start(-1, item).catch(fail)
    else notify('Flusso non trovato in questo progetto.', true)
  }, [r])
  function remove(ids: string[], edges: string[] = []) {
    edit({
      ...g,
      nodes: g.nodes.filter((n) => !ids.includes(n.id)),
      edges: g.edges.filter(
        (e) => !ids.includes(e.source) && !ids.includes(e.target) && !edges.includes(e.id),
      ),
    })
  }
  function add(k: Kind, pos?: { x: number; y: number }, data?: Block['data']) {
    try {
      const n = nextNode(g, k, pos, data)
      edit({ ...g, nodes: [...g.nodes, n] })
      S(n.id)
      if (!pos) refit()
    } catch (e) {
      fail(e)
    }
  }
  function configure(data: Partial<Block['data']>) {
    edit({
      ...g,
      nodes: g.nodes.map((n) => (n.id === selected.id ? { ...n, data: { ...n.data, ...data } } : n)),
    })
  }
  function connect(c: Connection | Edge) {
    if (!accepts(g, c)) {
      notify('Porte incompatibili, già occupate o ciclo', true)
      return
    }
    edit({ ...g, edges: [...g.edges, wire(c.source, c.target, c.targetHandle!)] })
  }
  async function verify(mode: Pending = '') {
    const token = ++request.current
    try {
      const result = await api<Preview>('flow.validate', { project: s.project, graph: serialize(g) })
      if (request.current !== token) return
      V(result)
      B(result.blockers[0] || 'Collegamenti validi')
      setHints(result.blockers.length ? problems(g) : [])
      const unsupported =
        g.nodes.find((n) => ['OmniParser', 'Visione', 'Coordinatore'].includes(n.data.value)) ||
        g.nodes.filter((n) => n.data.kind === 'check')[1] ||
        g.nodes.filter((n) => n.data.kind === 'approve')[1] ||
        g.nodes.find((n) => n.data.value === 'Controlla fonti' || n.data.value === 'Da nota')
      setIssue(result.blockers.length ? unsupported?.id || '' : '')
      if (mode) P(mode)
      else notify(result.blockers[0] || 'Collegamenti validi', !!result.blockers.length)
    } catch (e) {
      if (request.current !== token) return
      const issue = e instanceof Error ? e.message : String(e)
      setHints(problems(g))
      const matched = g.nodes.find((n) => issue.endsWith(' · ' + n.id) || issue.endsWith(' → ' + n.id))
      const duplicate =
        g.nodes.filter((n) => n.data.kind === 'input')[1] ||
        g.nodes.filter((n) => n.data.kind === 'dest')[1] ||
        g.nodes.filter((n) => n.data.kind === 'agent' || n.data.kind === 'direct')[1]
      setIssue(matched?.id || duplicate?.id || '')
      B(issue)
      V(undefined)
      fail(issueText(issue))
    }
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || modal.get().length || panel ||
          document.querySelector('dialog[open]') || /INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement)?.tagName))
        return
      if (e.ctrlKey && ['z', 'y', 's'].includes(e.key.toLowerCase())) {
        e.preventDefault()
        if (e.key.toLowerCase() === 's') void save(true).catch(fail)
        else rewind(e.key.toLowerCase() === 'y' || e.shiftKey)
      }
      if (e.key === 'Delete') {
        const ids = g.nodes.filter((n) => n.selected).map((n) => n.id),
          edges = g.edges.filter((e) => e.selected).map((e) => e.id)
        if (ids.length || edges.length) remove(ids, edges)
      }
      if (e.key === 'Escape') {
        if (side) L('')
        else F(false)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const chosen = selected?.data.kind
  const locale = language()
  const labelledNodes = useMemo(
    () =>
      g.nodes.map((n) => ({
        ...n,
        ariaLabel: n.id + ' · ' + tr(kinds[n.data.kind][0]) + ' · ' + valueText(n.data),
      })),
    [g.nodes, locale],
  )
  const labelledEdges = useMemo(
    () =>
      g.edges.map((e) => ({
        ...e,
        ariaLabel: e.source + ' → ' + e.target + ' · ' + tr(names[e.sourceHandle!]),
      })),
    [g.edges, locale],
  )
  const undoLabel = language() === 'it' ? tr('Annulla') : tr('Annulla modifica')
  const titleText = defaultName ? tr(name) : name
  const toggle = (which: string) => L(side === which ? '' : which)
  return (
    <div className={'studioNodes ' + (full ? 'fullscreen ' : '') + side}>
      <header className="nodebar">
        <h1 className="nodebar-title">{tr('Studio nodi')}</h1>
        <div className="templateTabs">
          {templates.slice(0, 3).map((t, i) => (
            <Button key={t} primary={i === tab} onClick={() => start(i)}>
              {tr(t)}
            </Button>
          ))}
        </div>
        <div className="actions">
          <Button label={undoLabel} disabled={!undo.current.length} onClick={() => rewind()}>
            <Undo2 size={17} />
            <span>{undoLabel}</span>
          </Button>
          <Button label={tr('Ripeti')} disabled={!redo.current.length} onClick={() => rewind(true)}>
            <Redo2 size={17} />
          </Button>
          <Button label={tr('Verifica')} onClick={() => verify()}>
            <ClipboardCheck size={17} />
            <span className="nodeActionLabel">{tr('Verifica')}</span>
          </Button>
          <Button primary label={tr('Simula flusso')} onClick={() => verify('simulate')}>
            <Route size={16} />
            <span className="nodeActionLabel">{tr('Simula flusso')}</span>
          </Button>
        </div>

      </header>
      <div className="nodegrid">
        <aside className="nodeLib">
          <div className="inline spread">
            <h2>{tr('Libreria')}</h2>
            <div className="inline">
              <Button className="icon" label={tr('I miei flussi')} onClick={() => P('files')}>
                <FolderOpen />
              </Button>
              <Button className="icon nodesDismiss" label={tr('Chiudi')} onClick={() => L('')}>
                <X />
              </Button>
            </div>
          </div>
          <div className="searchbox">
            <Search size={18} />
            <input
              aria-label={tr('Aggiungi un nodo')}
              placeholder={tr('Aggiungi un nodo')}
              value={q}
              onChange={(e) => Q(e.target.value)}
            />
            {q && (
              <Button className="icon" label={tr('Pulisci ricerca')} onClick={() => Q('')}>
                <X size={17} />
              </Button>
            )}
          </div>
          <Select
            label={tr('Categoria')}
            value={category}
            onChange={setCategory}
            items={['', 'Preferiti', ...new Set(Object.values(groups))].map((k) => [
              k,
              tr(k || 'Tutti i nodi'),
            ])}
          />
          <div className="list">
            {!visible.length && (
              <small>
                {tr(
                  category === 'Preferiti'
                    ? 'Usa la stella per tenere un nodo a portata di mano durante la sessione.'
                    : 'Nessun nodo trovato',
                )}
              </small>
            )}
            {visible.map((k) => {
              const [title, Icon] = kinds[k]
              return (
                <div className="nodeChoice" key={k}>
                  <Button
                    className="listrow"
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('application/eden-node', k)}
                    onClick={() => {
                      add(k)
                      L('')
                    }}
                  >
                    <Icon size={20} />
                    {tr(title)}
                    <Plus size={14} />
                  </Button>
                  <Button
                    className="icon nodePin"
                    aria-pressed={pinned.includes(k)}
                    label={tr('Preferiti della sessione · {name}', { name: tr(title) })}
                    onClick={() => pin(pinned.includes(k) ? pinned.filter((n) => n !== k) : [...pinned, k])}
                  >
                    <Star size={14} fill={pinned.includes(k) ? 'currentColor' : 'none'} />
                  </Button>
                </div>
              )
            })}
          </div>
          <div className="column push legend">
            <b>{tr('Collegamenti')}</b>
            <span>● {tr('Dati e risposte')}</span>
            <span>○ {tr('Risorse')}</span>
          </div>
          <Button onClick={() => open('help', { title: tr('Studio nodi'), text: help() })}>
            ? {tr('Come si usa')}
          </Button>
        </aside>
        <section
          className="flowstage"
          onKeyDownCapture={(e) => {
            if (
              (e.target as HTMLElement).closest('.react-flow__node.selected') &&
              e.key.startsWith('Arrow')
            ) {
              if (!e.repeat) record()
              D(true)
            }
          }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('application/eden-node')) e.preventDefault()
          }}
          onDrop={(e) => {
            e.preventDefault()
            const k = e.dataTransfer.getData('application/eden-node') as Kind
            if (instance && Object.hasOwn(kinds, k))
              add(k, instance.screenToFlowPosition({ x: e.clientX, y: e.clientY }))
          }}
        >
          <div className="flowtitle">
            <Button className="icon toggler" label={tr('Libreria nodi')} onClick={() => toggle('leftOpen')}>
              <Menu />
            </Button>
            <Button className="plain" onClick={() => P('files')}>
              <h1 title={titleText}>{titleText || tr('Nuovo flusso')}</h1>
              <ChevronDown size={18} />
            </Button>
            <span>
              {g.nodes.length} {tr(g.nodes.length === 1 ? 'nodo' : 'nodi')} / {g.edges.length}{' '}
              {tr(g.edges.length === 1 ? 'collegamento' : 'collegamenti')}
            </span>
            <Button className="icon toggler" label={tr('Proprietà')} onClick={() => toggle('rightOpen')}>
              <PanelRight />
            </Button>
          </div>
          <Info.Provider
            value={{ context: g.context, locale: language(), selected: selected?.id || '', displayModel }}
          >
            <ReactFlow<Block, Edge>
              aria-label={tr('Studio nodi')}
              ariaLabelConfig={{
                'node.a11yDescription.default': tr(
                  'Invio seleziona il nodo, le frecce lo spostano, Canc lo elimina ed Esc lo deseleziona.',
                ),
                'node.a11yDescription.ariaLiveMessage': ({ x, y }) =>
                  tr('Posizione del nodo X {x}, Y {y}', { x, y }),
                'edge.a11yDescription.default': tr(
                  'Invio seleziona il cavo, Canc lo scollega ed Esc lo deseleziona.',
                ),
                'minimap.ariaLabel': tr('Minimappa'),
                'handle.ariaLabel': tr('Porta'),
              }}
              nodes={labelledNodes}
              edges={labelledEdges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              fitView
              fitViewOptions={fit}
              minZoom={0.12}
              maxZoom={2.5}
              onInit={I}
              deleteKeyCode={null}
              onNodesChange={(changes) => {
                const active = changes.getByType('select').find((c) => c.selected)
                if (active) S(active.id)
                G((old) => ({ ...old, nodes: changes.applyTo(old.nodes) }))
              }}
              nodeExtent={[
                [-99999, -99999],
                [99999, 99999],
              ]}
              onEdgesChange={(changes) => G((old) => ({ ...old, edges: changes.applyTo(old.edges) }))}
              onNodeClick={(_, n) => {
                S(n.id)
                if (innerWidth <= 1120 || full) L('rightOpen')
              }}
              onNodeDragStart={(_, n) => {
                S(n.id)
                record()
              }}
              onNodeDragStop={() => D(true)}
              onPaneClick={() => L('')}
              onConnect={connect}
              isValidConnection={(c) => accepts(g, c)}
              onEdgeDoubleClick={(_, e) => remove([], [e.id])}
              proOptions={{ hideAttribution: true }}
            >
              <Background color="var(--mapgrid)" gap={23} size={1} />
              {map && (
                <MiniMap
                  pannable
                  zoomable
                  nodeColor="var(--edge-strong)"
                  maskColor="var(--overlay)"
                  style={{ background: 'var(--soft)' }}
                />
              )}
            </ReactFlow>
          </Info.Provider>
          {!g.nodes.length && (
            <div className="nodes-starter">
              <div>
                <p>{tr('Collega una richiesta al modello e scegli dove leggere la risposta.')}</p>
                <div className="actions wrap">
                  <Button primary onClick={() => add('input')}>
                    <Plus size={16} aria-hidden />{tr('Aggiungi richiesta')}
                  </Button>
                  <Button onClick={() => start(templates.indexOf('Generazione diretta'))}>
                    {tr('Apri esempio collegato')}
                  </Button>
                </div>
              </div>
            </div>
          )}
          <div className="flowtools">
            {[
              [ZoomIn, 'Ingrandisci', () => instance?.zoomIn()],
              [ZoomOut, 'Riduci', () => instance?.zoomOut()],
              [Scan, 'Adatta', refit],
              [
                Grid2x2,
                'Allinea',
                () =>
                  edit({
                    ...g,
                    nodes: g.nodes.map((n) => ({
                      ...n,
                      position: {
                        x: Math.round(n.position.x / 23) * 23,
                        y: Math.round(n.position.y / 23) * 23,
                      },
                    })),
                  }),
              ],
              [Map, 'Minimappa', () => M(!map)],
              [List, 'Elenco e cavi', () => P('list')],
              [
                full ? Minimize2 : Maximize2,
                'Schermo intero',
                () => {
                  F(!full)
                  L('')
                },
              ],
            ].map(([Icon, title, fn]: any) => (
              <Button
                key={title}
                className="icon"
                label={tr(title)}
                aria-pressed={title === 'Schermo intero' ? full : title === 'Minimappa' ? map : undefined}
                onClick={fn}
              >
                <Icon />
              </Button>
            ))}
          </div>
        </section>
        <aside className="nodeProps">
          <div className="inline spread">
            <h2>{tr('Proprietà')}</h2>
            <div className="inline">
              <Button
                className="question"
                label={tr('Guida ai collegamenti')}
                onClick={() =>
                  open('help', {
                    title: tr('Collegamenti'),
                    text: selected ? inspectorText(selected) : help(),
                  })
                }
              >
                ?
              </Button>
              <Button className="icon nodesDismiss" label={tr('Chiudi')} onClick={() => L('')}>
                <X />
              </Button>
            </div>
          </div>
          <Problems items={hints} add={add} focus={focus} />
          {selected ? (
            <>
              <div className="list">
                <span className="muted">
                  {tr(kinds[chosen][0])} / {selected.id}
                </span>
                <h2>{chosen === 'model' ? displayModel(selected.data.model) : valueText(selected.data)}</h2>
              </div>
              <div className="list choices">
                <b>{tr('Configurazione')}</b>
                {chosen === 'model' ? (
                  <>
                    <Select
                      label={tr('Modello del nodo')}
                      value={selected.data.model || ''}
                      items={[
                        ['', tr('Dal progetto')],
                        ...(selected.data.model && !model
                          ? [[selected.data.model, tr('Modello non installato')] as [string, string]]
                          : []),
                        ...labeledModels(s.models).map((m) => [m.id, m.name] as [string, string]),
                      ]}
                      onChange={(model) => configure({ model })}
                    />
                    <Button onClick={() => go('hub')}>Model Hub</Button>
                  </>
                ) : (
                  kinds[chosen][3].map((v) => (
                    <Button
                      key={v}
                      primary={selected.data.value === v}
                      onClick={() => configure({ value: v })}
                    >
                      {selected.data.value === v && <Check size={15} />}
                      {tr(v)}
                    </Button>
                  ))
                )}
                {chosen === 'tool' && selected.data.value === 'OmniParser' && (
                  <small>{tr('In Studio nodi OmniParser è disponibile solo in simulazione.')}</small>
                )}
                {chosen === 'agent' && ['Visione', 'Coordinatore'].includes(selected.data.value) && (
                  <small>{tr('Questo ruolo è disponibile solo in simulazione. Scegli un agente testuale.')}</small>
                )}
              </div>
              <div className="list">
                <span>{tr('Contesto del modello')}</span>
                <div className="actions stretch">
                  {Array.from(new Set([4096, 8192, 16384, 32768, g.context]))
                    .sort((x, y) => x - y)
                    .map((v) => (
                      <Button
                        key={v}
                        disabled={!!model && v > model.context}
                        primary={g.context === v}
                        onClick={() => edit({ ...g, context: v })}
                      >
                        {kilo(v)}
                      </Button>
                    ))}
                </div>
              </div>
              <Inspector graph={g} selected={selected} focus={focus} wiring={() => P('list')} />
              <div className="rows">
                <Row label={tr('Connessioni dirette')} onClick={() => P('list')}>
                  {ports.length}
                </Row>
                <Row label={tr('Ambiente')}>{tr('Progettazione')}</Row>
              </div>
              <div className="actions push">
                <Button label={tr('Duplica nodo')} onClick={() => add(chosen, undefined, selected.data)}>
                  <Copy size={18} />
                </Button>
                <Button className="grow" onClick={() => remove([selected.id])}>
                  {tr('Rimuovi nodo')}
                </Button>
              </div>
            </>
          ) : (
            <p className="muted">
              {tr('Aggiungi una richiesta dalla libreria oppure apri un flusso esistente.')}
            </p>
          )}
        </aside>
      </div>
      <footer className="flowfoot">
        <Button className="plain" label={tr('Flussi')} onClick={() => P('files')}>
          <FolderOpen size={18} />
          <span>{tr('Flussi')}</span>
        </Button>
        <Button
          className="plain"
          label={dirty || !doc.current.id ? tr('Salva') : tr('Salvato')}
          disabled={!name.trim()}
          onClick={() => save(true)}
        >
          <Save size={17} />
          <span>{dirty || !doc.current.id ? tr('Salva') : tr('Salvato')}</span>
        </Button>
        <span className="grow" role="status" title={issueText(status)}>
          {issueId ? (
            <Button className="plain nodesIssue" onClick={() => focus(issueId)}>
              {issueText(status)}
              <Scan size={16} />
            </Button>
          ) : (
            issueText(status)
          )}
        </span>
        <Button
          className="icon"
          label={tr('Arresta tutto')}
          onClick={() => change('global', { action: 'stop' })}
        >
          <Square />
        </Button>
        <Button className="icon" label={tr('Risultati dei flussi')}
          hint={dirty ? tr('Salva le modifiche al flusso per aprire i risultati.') : undefined}
          disabled={dirty || s.paused || s.stopped} onClick={() => P('results')}>
          <FileOutput size={17} />
        </Button>
        <Button label={tr('Lavori')} onClick={() => go('agents', 'jobs')}>
          <FolderClock size={17} />
          <span>{tr('Lavori')}</span>
        </Button>
        <Button label={tr('Avvia')} disabled={s.stopped} onClick={() => verify('run')}>
          <Play size={16} />
          <span>{tr('Avvia')}</span>
        </Button>
      </footer>
      {panel === 'results' && <FlowResults project={s.project} close={() => P('')} />}
      {panel === 'files' && (
        <FilesDialog
          graph={g}
          id={doc.current.id}
          name={titleText}
          rename={(value) => {
            setDefaultName(false)
            N(value)
            D(true)
          }}
          start={start}
          save={save}
          restore={(graph) => {
            edit(graph)
            P('')
            S(graph.nodes[0]?.id || '')
            refit()
          }}
          close={() => P('')}
        />
      )}
      {panel === 'list' && (
        <Wiring
          graph={g}
          selected={selected}
          focus={focus}
          connect={connect}
          replace={(graph, id) => {
            edit(graph)
            S(id)
            P('')
            refit()
          }}
          disconnect={(id) => remove([], [id])}
          close={() => P('')}
        />
      )}
      {(panel === 'run' || panel === 'simulate') && validation && (
        <RunDialog
          key={panel}
          mode={panel}
          graph={g}
          preview={validation}
          name={name}
          prepare={() => P('run')}
          focus={focus}
          close={() => P('')}
        />
      )}
    </div>
  )
}
