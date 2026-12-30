import type { Node, Edge, Connection } from '@xyflow/react'
import {
  MessageSquare,
  Layers3,
  Folder,
  Search,
  Activity,
  ShieldCheck,
  FileText,
  Eye,
  ArrowRight,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
export const templates = [
  'Ricerca con fonti',
  'Revisione codice',
  'Test visivo',
  'Generazione diretta',
  'Tela vuota',
  'Tutor con appunti',
]
export type Kind = 'input' | 'model' | 'memory' | 'tool' | 'agent' | 'check' | 'approve' | 'dest' | 'direct'
export type Block = Node<{ kind: Kind; value: string; model?: string }, 'carbon'>
export type Graph = { schemaVersion: 1; nodes: Block[]; edges: Edge[]; context: number }
export type Preview = {
  order: string[]
  steps: string[]
  blockers: string[]
  destination: string
  approval: boolean
  sourceBytes?: number
  sample?: { ok: boolean; message?: string }
}
export const kinds: Record<Kind, [string, LucideIcon, string, string[]]> = {
  input: ['Richiesta', MessageSquare, 'Input', ['Messaggio', 'Da nota']],
  model: ['Modello', Layers3, 'llama.cpp', ['Dal progetto']],
  memory: ['Memoria', Folder, 'Lettura', ['Note selezionate', 'Solo sessione']],
  tool: [
    'Strumento',
    Search,
    'Su richiesta',
    ['Cerca nelle note', 'Leggi diff', 'Leggi riferimenti', 'OmniParser'],
  ],
  agent: [
    'Agente',
    Activity,
    'Locale',
    ['Ricerca', 'Codice', 'Visione', 'Verifica', 'Coordinatore', 'Tutor'],
  ],
  check: [
    'Verifica',
    ShieldCheck,
    'Regola',
    ['Controlla fonti', 'Testo non vuoto', 'Controlla campi', 'JSON valido'],
  ],
  dest: ['Destinazione', FileText, 'Anteprima', ['Report Markdown', 'Bozza Markdown', 'Risposta chat']],
  approve: ['Approvazione', Eye, 'Pausa', ['Revisione umana']],
  direct: ['Diretta', ArrowRight, 'Generazione', ['Modello del progetto']],
}
export const names: Record<string, string> = {
  model: 'modello',
  text: 'testo',
  tool: 'strumento',
  memory: 'memoria',
}
export const outputs = (k: Kind) => (k === 'dest' ? '' : ['model', 'memory', 'tool'].includes(k) ? k : 'text')
export const inputs = (k: Kind) =>
  k === 'agent'
    ? ['text', 'model', 'memory', 'tool']
    : k === 'direct'
      ? ['text', 'model', 'memory']
      : ['check', 'approve', 'dest'].includes(k)
        ? ['text']
        : []
export const block = (id: string, k: Kind, x: number, y: number, v?: string): Block => ({
  id,
  type: 'carbon',
  position: { x, y },
  data: { kind: k, value: v || kinds[k][3][0] },
})
export const wire = (source: string, target: string, port: string): Edge => ({
  id: source + '-' + port + '-' + target,
  type: 'wire',
  source,
  target,
  sourceHandle: port,
  targetHandle: port,
})
export function template(i: number, context: number): Graph {
  const code = i === 1,
    visual = i === 2
  const order: Kind[] = ['input', 'model', 'memory', 'tool', 'agent', 'check', 'approve', 'dest']
  const values = [
    code ? 'Da nota' : 'Messaggio',
    'Dal progetto',
    visual ? 'Solo sessione' : 'Note selezionate',
    visual ? 'OmniParser' : code ? 'Leggi diff' : 'Cerca nelle note',
    visual ? 'Visione' : code ? 'Codice' : i === 5 ? 'Tutor' : 'Ricerca',
    visual ? 'Controlla campi' : code ? 'Testo non vuoto' : 'Controlla fonti',
    'Revisione umana',
    code ? 'Risposta chat' : 'Report Markdown',
  ]
  const pos = [
    [0, 0],
    [0, 179],
    [0, 358],
    [0, 537],
    [344, 162],
    [681, 39],
    [681, 282],
    [681, 531],
  ]
  const nodes =
    i === 4
      ? []
      : i === 3
        ? [
            block('01', 'input', 0, 200),
            block('02', 'direct', 344, 200),
            block('03', 'dest', 681, 200, 'Risposta chat'),
          ]
        : order.map((k, j) => block('0' + (j + 1), k, ...(pos[j] as [number, number]), values[j]))
  const edges =
    i === 4
      ? []
      : i === 3
        ? [wire('01', '02', 'text'), wire('02', '03', 'text')]
        : nodes.slice(0, 7).map((n, j) => wire(n.id, j < 4 ? '05' : nodes[j + 1].id, outputs(n.data.kind)))
  return { schemaVersion: 1, nodes, edges, context }
}
export function accepts(g: Graph, c: Connection | Edge) {
  const from = g.nodes.find((n) => n.id === c.source),
    to = g.nodes.find((n) => n.id === c.target)
  if (
    !from ||
    !to ||
    !c.targetHandle ||
    from === to ||
    c.sourceHandle !== c.targetHandle ||
    outputs(from.data.kind) !== c.targetHandle ||
    !inputs(to.data.kind).includes(c.targetHandle) ||
    g.edges.some((e) => e.target === c.target && e.targetHandle === c.targetHandle)
  )
    return false
  const seen = new Set([c.target])
  for (const id of seen) for (const e of g.edges) if (e.source === id) seen.add(e.target)
  return !seen.has(c.source)
}
export function serialize(g: Graph): Graph {
  return {
    schemaVersion: 1,
    context: g.context,
    nodes: g.nodes.map(({ id, data, position }) => ({ id, type: 'carbon', position, data })),
    edges: g.edges.map((e) => wire(e.source, e.target, e.targetHandle!)),
  }
}
export function readGraph(input: unknown): Graph {
  const g = input as Graph
  if (
    !g ||
    g.schemaVersion !== 1 ||
    !Number.isInteger(g.context) ||
    g.context < 512 ||
    g.context > 2_147_483_647 ||
    !Array.isArray(g.nodes) ||
    !Array.isArray(g.edges) ||
    g.nodes.length > 128 ||
    g.edges.length > 256
  )
    throw Error('Formato o dimensioni del flusso non validi')
  const ids = new Set<string>()
  const nodes = g.nodes.map((n) => {
    const id = n?.id,
      { x, y } = n?.position || {},
      { kind, value, model } = n?.data || {}
    if (
      typeof id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,60}$/.test(id) ||
      ![x, y].every((c) => Number.isFinite(c) && Math.abs(c) < 100000) ||
      typeof kind !== 'string' ||
      !Object.hasOwn(kinds, kind) ||
      !kinds[kind][3].includes(value) ||
      (model !== undefined &&
        !(kind === 'model' && typeof model === 'string' && (model === '' || /^[a-f0-9]{64}$/.test(model))))
    )
      throw Error('Verifica tipo, posizione e configurazione del nodo')
    if (ids.has(id)) throw Error('Nodo duplicato')
    ids.add(id)
    return { ...block(id, kind, x, y, value), data: { kind, value, model } }
  })
  // Reconstruct from allowed fields. React Flow callbacks, DOM attributes and
  // embedded state in an untrusted JSON document must never reach the canvas.
  const edges: Edge[] = []
  const graph: Graph = { schemaVersion: 1, context: g.context, nodes, edges }
  const keys = new Set<string>()
  for (const e of g.edges) {
    if (!e || !accepts(graph, e)) throw Error('Porte incompatibili, già occupate o ciclo')
    const safe = wire(e.source, e.target, e.targetHandle!)
    if (keys.has(safe.id)) throw Error('Cavo non valido')
    keys.add(safe.id)
    edges.push(safe)
  }
  return graph
}

// Clone only the graph. Model overrides are local to the original project and
// sources, approvals, messages and run results never belong to a definition.
export function portableGraph(g: Graph): Graph {
  const data = serialize(g)
  return {
    ...data,
    nodes: data.nodes.map((n) => ({ ...n, data: { kind: n.data.kind, value: n.data.value } })),
  }
}

export function nextNode(g: Graph, kind: Kind, pos?: { x: number; y: number }, data?: Block['data']): Block {
  const ids = new Set(g.nodes.map((n) => n.id))
  if (ids.size >= 128) throw Error('Limite di 128 nodi')
  const id = Array.from({ length: 128 }, (_, i) => String(i + 1).padStart(2, '0')).find((id) => !ids.has(id))!
  const size = (k: Kind) => (k === 'agent' ? 268 : k === 'direct' ? 185 : 121)
  const vacant = (x: number, y: number) =>
    !g.nodes.some(
      (n) =>
        Math.abs(x - n.position.x) < 234 &&
        y < n.position.y + size(n.data.kind) + 16 &&
        n.position.y < y + size(kind) + 16,
    )
  const x0 = pos?.x ?? 0,
    y0 = pos?.y ?? 0
  // Search outward instead of laying new nodes in a single unbounded column.
  for (let ring = 0; ring <= 16; ring++) {
    for (let dx = ring; dx >= -ring; dx--)
      for (let dy = 0; dy <= ring * 2; dy++) {
        if (Math.max(Math.abs(dx), Math.ceil(dy / 2)) !== ring) continue
        const x = x0 + dx * 287,
          y = y0 + (dy % 2 ? -1 : 1) * Math.ceil(dy / 2) * 165
        if (Math.abs(x) >= 100000 || Math.abs(y) >= 100000 || !vacant(x, y)) continue
        const n = block(id, kind, x, y)
        if (data) n.data = { ...data }
        return n
      }
  }
  throw Error('Scegli una posizione libera sulla griglia')
}

export function insertOnWire(g: Graph, id: string, kind: 'check' | 'approve'): Graph {
  const edge = g.edges.find((e) => e.id === id)
  if (!edge || edge.sourceHandle !== 'text') throw Error('Scegli un collegamento di testo')
  const from = g.nodes.find((n) => n.id === edge.source),
    to = g.nodes.find((n) => n.id === edge.target)
  if (!from || !to || from.data.kind === 'input' || to.data.kind === 'agent' || to.data.kind === 'direct')
    throw Error('Verifica e uscita devono seguire la generazione')
  const mid = { x: (from.position.x + to.position.x) / 2, y: (from.position.y + to.position.y) / 2 }
  const n = nextNode(g, kind, mid)
  if (
    kind === 'check' &&
    !g.nodes.some(
      (n) => n.data.kind === 'tool' || (n.data.kind === 'memory' && n.data.value === 'Note selezionate'),
    )
  )
    n.data.value = 'Testo non vuoto'
  const next: Graph = { ...g, nodes: [...g.nodes, n], edges: g.edges.filter((e) => e.id !== edge.id) }
  for (const e of [wire(from.id, n.id, 'text'), wire(n.id, to.id, 'text')]) {
    if (!accepts(next, e)) throw Error('Porte incompatibili, già occupate o ciclo')
    next.edges.push(e)
  }
  return next
}

export function flowChanges(before: Graph, after: Graph) {
  const prior = new Map(before.nodes.map((n) => [n.id, n]))
  const ids = new Set(after.nodes.map((n) => n.id))
  const oldEdges = new Set(before.edges.map((e) => e.id))
  const newEdges = new Set(after.edges.map((e) => e.id))
  return {
    added: after.nodes.filter((n) => !prior.has(n.id)).map((n) => n.id),
    removed: before.nodes.filter((n) => !ids.has(n.id)).map((n) => n.id),
    changed: after.nodes
      .filter((n) => {
        const p = prior.get(n.id)
        return (
          p &&
          (p.data.kind !== n.data.kind ||
            p.data.value !== n.data.value ||
            p.data.model !== n.data.model ||
            p.position.x !== n.position.x ||
            p.position.y !== n.position.y)
        )
      })
      .map((n) => n.id),
    addedEdges: after.edges.filter((e) => !oldEdges.has(e.id)).length,
    removedEdges: before.edges.filter((e) => !newEdges.has(e.id)).length,
    context: before.context !== after.context,
  }
}
