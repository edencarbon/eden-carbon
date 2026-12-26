import { Plus, Scan } from 'lucide-react'
import { tr } from '../i18n'
import { Button } from '../ui'
import { inputs, kinds } from '../workflow'
import type { Graph, Kind } from '../workflow'

type Hint = { id?: string; add?: Kind; message: string }
// This is an editing aid after a failed server check, never an alternative
// validator. The execution decision remains in flows.rs.
export function problems(graph: Graph): Hint[] {
  const hints: Hint[] = []
  const nodes = (kind: Kind) => graph.nodes.filter((n) => n.data.kind === kind)
  const add = (kind: Kind) => hints.push({ add: kind, message: kinds[kind][0] })
  if (graph.nodes.length === 0) {
    add('input')
    add('direct')
    add('dest')
    return hints
  }
  for (const n of graph.nodes) {
    const kind = n.data.kind
    const has = (port: string) => graph.edges.some((e) => e.target === n.id && e.targetHandle === port)
    const issue = (message: string) => hints.push({ id: n.id, message })
    if (kind !== 'dest' && !graph.edges.some((e) => e.source === n.id))
      issue('Collega il nodo a una destinazione compatibile.')
    if (inputs(kind).includes('text') && !has('text')) issue('Collega l’ingresso testo')
    if (kind === 'agent' && !has('model')) issue('Collega un modello all’agente')
    if (kind === 'agent' && ['Visione', 'Coordinatore'].includes(n.data.value))
      issue('Questo ruolo è disponibile solo in simulazione. Scegli un agente testuale.')
    if (n.data.value === 'OmniParser')
      issue('Strumento non disponibile per l’esecuzione locale. Scegli un’operazione testuale.')
    if (
      ['check', 'approve', 'dest'].includes(kind) &&
      graph.edges.some(
        (e) => e.target === n.id && graph.nodes.find((item) => item.id === e.source)?.data.kind === 'input',
      )
    )
      issue('Verifica e uscita devono seguire la generazione')
  }
  for (const kind of ['input', 'dest'] as const) {
    const group = nodes(kind)
    if (!group.length) add(kind)
    for (const n of group.slice(1))
      hints.push({ id: n.id, message: 'Il flusso richiede una sola richiesta e una destinazione' })
  }
  for (const kind of ['check', 'approve'] as const)
    for (const n of nodes(kind).slice(1))
      hints.push({
        id: n.id,
        message:
          kind === 'check'
            ? 'Mantieni una sola verifica per eseguire il flusso.'
            : 'Mantieni una sola approvazione per eseguire il flusso.',
      })
  const compute = [...nodes('direct'), ...nodes('agent')]
  if (!compute.length) add('direct')
  for (const n of compute.slice(1))
    hints.push({ id: n.id, message: 'Il percorso di testo richiede una generazione o un agente' })
  if (nodes('agent').length && !nodes('model').length) add('model')
  if (
    graph.nodes.some((n) => n.data.value === 'Controlla fonti' || n.data.value === 'Da nota') &&
    !nodes('tool').length &&
    !nodes('memory').some((n) => n.data.value === 'Note selezionate')
  ) {
    const memory = nodes('memory')[0]
    if (!memory) add('memory')
    else
      hints.push({ id: memory.id, message: 'Per usare le note, collega Memoria e scegli Note selezionate.' })
  }
  return hints
}

export default function Problems({
  items,
  add,
  focus,
}: {
  items: Hint[]
  add: (k: Kind) => void
  focus: (id: string) => void
}) {
  if (!items.length) return null
  return (
    <details className="nodesInspector nodesProblems">
      <summary>
        {tr('Correzioni suggerite')} · {items.length}
      </summary>
      <div className="list">
        {items.map((item, i) => (
          <Button
            key={i}
            className="listrow"
            onClick={() => (item.id ? focus(item.id) : item.add && add(item.add))}
          >
            {item.id ? (
              <>
                <Scan size={16} />{' '}
                <span>
                  {item.id} · {tr(item.message)}
                </span>
              </>
            ) : (
              <>
                <Plus size={16} />
                {tr(item.message)}
              </>
            )}
          </Button>
        ))}
      </div>
    </details>
  )
}
