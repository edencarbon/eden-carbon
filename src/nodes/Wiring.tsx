import { useState } from 'react'
import { ArrowRight, CircleDot, Plus, Unplug } from 'lucide-react'
import type { Edge } from '@xyflow/react'
import { tr } from '../i18n'
import { Button, Dialog, Select } from '../ui'
import { accepts, inputs, insertOnWire, kinds, names, outputs, wire } from '../workflow'
import type { Block, Graph } from '../workflow'

type Focus = (id: string) => void
type Props = {
  graph: Graph
  selected?: Block
  focus: Focus
  connect: (c: Edge) => void
  replace: (next: Graph, selectId: string) => void
  disconnect: (id: string) => void
  close: () => void
}
export function inspectorText(n: Block) {
  const ports = Array.from(new Set([...inputs(n.data.kind), outputs(n.data.kind)].filter(Boolean)))
  const examples: Record<string, string> = {
    text: 'Testo · collega Richiesta ad Agente. Una risorsa Modello non è testo.',
    model: 'Modello · collega Modello ad Agente o Diretta. Una richiesta non è un modello.',
    memory: 'Memoria · collega Memoria ad Agente o Diretta. Non puoi collegarla a Destinazione.',
    tool: 'Strumento · collega Strumento ad Agente. La generazione diretta non accetta strumenti.',
  }
  return ports.map((port) => tr(examples[port])).join('\n\n')
}

export function Inspector({
  graph,
  selected,
  focus,
  wiring,
}: {
  graph: Graph
  selected: Block
  focus: Focus
  wiring: () => void
}) {
  const incoming = inputs(selected.data.kind),
    out = outputs(selected.data.kind)
  const outgoing = graph.edges.filter((e) => e.source === selected.id)
  function row(label: string, port: string, id?: string) {
    const n = graph.nodes.find((n) => n.id === id)
    return (
      <Button
        key={label + port + id}
        className="nodesConnection plain"
        onClick={() => (n ? focus(n.id) : wiring())}
      >
        <span>{tr(label, { port: tr(names[port]) })}</span>
        {n ? (
          <b>
            {n.id} · {tr(kinds[n.data.kind][0])}
          </b>
        ) : (
          <b>
            <Plus size={14} />
            {tr('Collega')}
          </b>
        )}
      </Button>
    )
  }
  return (
    <details className="nodesInspector" key={selected.id}>
      <summary>{tr('Ingressi e uscite')}</summary>
      {incoming.map((port) =>
        row(
          'Ingresso {port}',
          port,
          graph.edges.find((e) => e.target === selected.id && e.targetHandle === port)?.source,
        ),
      )}
      {out &&
        (outgoing.length
          ? outgoing.map((e) => row('Uscita {port}', out, e.target))
          : row('Uscita {port}', out))}
    </details>
  )
}

export default function Wiring({ graph, selected, focus, connect, replace, disconnect, close }: Props) {
  const [from, choose] = useState(selected && outputs(selected.data.kind) ? selected.id : '')
  const source = graph.nodes.find((n) => n.id === from)
  const targets = source
    ? graph.nodes
        .map((n) => wire(source.id, n.id, outputs(source.data.kind)))
        .filter((c) => accepts(graph, c))
    : []
  function insert(e: Edge, kind: 'check' | 'approve') {
    const next = insertOnWire(graph, e.id, kind)
    replace(next, next.nodes[next.nodes.length - 1].id)
  }
  return (
    <Dialog wide title={tr('Nodi e collegamenti')} onClose={close}>
      <div className="nodesFiles">
        <div className="nodesFileList">
          {graph.nodes.map((n) => (
            <Button key={n.id} className="listrow" onClick={() => focus(n.id)}>
              <CircleDot size={15} />
              <span>
                {n.id} · {tr(kinds[n.data.kind][0])} · {tr(n.data.value)}
              </span>
              <ArrowRight size={14} />
            </Button>
          ))}
        </div>
        <label>
          {tr('Collega uscita')}
          <Select
            label={tr('Uscita')}
            items={[
              ['', tr('Scegli origine')],
              ...graph.nodes
                .filter((n) => outputs(n.data.kind))
                .map((n) => [n.id, n.id + ' · ' + tr(kinds[n.data.kind][0])] as [string, string]),
            ]}
            value={from}
            onChange={choose}
          />
        </label>
        {source && (
          <section>
            <b>{tr('Destinazioni compatibili')}</b>
            <div className="actions wrap">
              {targets.map((c) => (
                <Button
                  key={c.id}
                  onClick={() => {
                    connect(c)
                    choose('')
                  }}
                >
                  {tr('Collega a {id}', { id: c.target })} · {tr(names[c.targetHandle!])}
                </Button>
              ))}
            </div>
            {!targets.length && (
              <small>{tr('Nessuna porta compatibile libera. Aggiungi un nodo o scollega un cavo.')}</small>
            )}
          </section>
        )}
        <section>
          {graph.edges.map((e) => {
            const from = graph.nodes.find((n) => n.id === e.source)
            const add = e.targetHandle === 'text' && from?.data.kind !== 'input'
            return (
              <div key={e.id} className="nodesCable">
                <div className="inline spread">
                  <Button className="plain" onClick={() => focus(e.target)}>
                    {e.source} <ArrowRight size={15} /> {e.target} · {tr(names[e.targetHandle!])}
                  </Button>
                  <Button onClick={() => disconnect(e.id)}>
                    <Unplug size={15} />
                    {tr('Scollega')}
                  </Button>
                </div>
                {add && (
                  <details>
                    <summary>{tr('Inserisci sul cavo')}</summary>
                    <div className="actions wrap">
                      {(['check', 'approve'] as const).map((kind) => (
                        <Button key={kind} onClick={() => insert(e, kind)}>
                          <Plus size={15} />
                          {tr(kinds[kind][0])}
                        </Button>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            )
          })}
        </section>
      </div>
    </Dialog>
  )
}
