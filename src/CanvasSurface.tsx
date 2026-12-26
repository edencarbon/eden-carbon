import { memo, useMemo, useRef } from 'react'
import { Background, ConnectionMode, Handle, MarkerType, Position, ReactFlow } from '@xyflow/react'
import type { Node, Edge, NodeProps, ReactFlowInstance, Connection } from '@xyflow/react'
import { FileText, FolderOpen, Link2, Type, Scan, ZoomIn, ZoomOut, LayoutTemplate, Plus } from 'lucide-react'
import { content, moveCards, type Card, type Line, type Board } from './canvasData'
import { tr } from './i18n'
import type { Note } from './types'
import { Button } from './ui'
import '@xyflow/react/dist/style.css'
import './canvas.css'

export type Entry = { card: Card; note?: Note; order: number }
type Sheet = Node<Entry, 'sheet'>
export type Viewer = ReactFlowInstance<Sheet, Edge>
export const kinds = { text: 'Testo', file: 'Nota', link: 'URL', group: 'Gruppo' }
export const icons = { text: Type, file: FileText, link: Link2, group: FolderOpen }
export const tones = ['#e26363', '#de9048', '#c7aa43', '#65b990', '#689fda', '#af82d2']
export function tone(color?: string) {
  return color?.startsWith('#') ? color : tones[Number(color) - 1]
}
export const fit = { padding: { x: '7%', top: 28, bottom: 56 }, maxZoom: 1.15, duration: 0 } as const
export const heading = ({ card, note }: Entry) =>
  note?.title || content(card).trim().split('\n')[0].replace(/^#* /, '').slice(0, 80) || tr(kinds[card.type])
const SheetView = memo(function SheetView({ data, selected }: NodeProps<Sheet>) {
  const { card, note, order } = data,
    kind = card.type,
    Icon = icons[kind],
    color = tone(card.color)
  const isGroup = kind === 'group'
  return (
    <article
      className={'cv-card cv-' + kind + (selected ? ' is-active' : '')}
      style={
        color
          ? {
              borderColor: color,
              background:
                'color-mix(in srgb, ' + color + ' 13%, ' + (isGroup ? 'transparent' : 'var(--panel)') + ')',
            }
          : undefined
      }
    >
      <div className="cv-card-inner">
        <header>
          <Icon size={17} />
          <span>{isGroup ? heading(data) : tr(kinds[kind])}</span>
          <small>{String(order + 1).padStart(2, '0')}</small>
        </header>
        {!isGroup && (
          <div className="cv-card-copy">
            {note ? (
              <>
                <strong>{note.title}</strong>
                <p>{note.excerpt}</p>
              </>
            ) : (
              content(card).slice(0, 3000) || <span className="muted">{tr('Scrivi nella scheda…')}</span>
            )}
          </div>
        )}
      </div>
      {[Position.Left, Position.Top, Position.Right, Position.Bottom].map((position) => (
        <Handle key={position} id={position} position={position} type="source" title={tr('Collega schede')} />
      ))}
    </article>
  )
})
const nodeTypes = { sheet: SheetView }
type Props = {
  entries: Entry[]
  board: Board
  selected?: { kind: 'card' | 'line'; id: string }
  instance?: Viewer
  init: (i: Viewer) => void
  select: (id: string, kind: 'card' | 'line') => void
  edit: (board: Board, key?: string) => void
  connect: (c: Connection) => void
  add: () => void
  template: () => void
}

function edge(line: Line, selected: boolean): Edge {
  const color = tone(line.color) || (selected ? 'var(--ink)' : 'var(--slate)')
  const arrow = { type: MarkerType.ArrowClosed, color, width: 17, height: 17 }
  return {
    id: line.id,
    source: line.fromNode,
    target: line.toNode,
    sourceHandle: line.fromSide || 'right',
    targetHandle: line.toSide || 'left',
    style: { stroke: color, strokeWidth: selected ? 3 : 1.75 },
    selected,
    markerStart: line.fromEnd === 'arrow' ? arrow : undefined,
    markerEnd: line.toEnd === 'none' ? undefined : arrow,
    label: line.label?.slice(0, 90),
    labelStyle: { fill: 'var(--ink)', fontSize: 14 },
    labelBgStyle: { fill: 'var(--panel)', stroke: 'var(--line)' },
    labelBgBorderRadius: 5,
    labelBgPadding: [8, 5],
    interactionWidth: 24,
  }
}

export function CanvasSurface({
  entries,
  board,
  selected,
  instance,
  init,
  select,
  edit,
  connect,
  add,
  template,
}: Props) {
  const drag = useRef<{ board: Board; key: string } | null>(null)
  const nodes = useMemo<Sheet[]>(
    () =>
      entries.map((entry, i) => {
        const card = entry.card
        return {
          id: card.id,
          data: entry,
          type: 'sheet',
          width: card.width,
          height: card.height,
          position: { x: card.x, y: card.y },
          selected: selected?.kind === 'card' && selected.id === card.id,
          ariaLabel: heading(entry),
          zIndex: i + 1,
        }
      }),
    [entries, selected],
  )
  const edges = useMemo(
    () => board.edges.map((line) => edge(line, selected?.kind === 'line' && selected.id === line.id)),
    [board.edges, selected],
  )
  return (
    <div className="cv-surface">
      <ReactFlow<Sheet, Edge>
        nodeTypes={nodeTypes}
        nodes={nodes}
        edges={edges}
        fitView
        fitViewOptions={fit}
        onInit={init}
        minZoom={0.04}
        maxZoom={3}
        deleteKeyCode={null}
        multiSelectionKeyCode={null}
        connectionMode={ConnectionMode.Loose}
        elevateNodesOnSelect={false}
        onNodeClick={(_, n) => select(n.id, 'card')}
        onEdgeClick={(_, e) => select(e.id, 'line')}
        onPaneClick={() => select('', 'card')}
        onNodeDragStart={(_, n) => {
          select(n.id, 'card')
          drag.current = { board, key: 'drag:' + crypto.randomUUID() }
        }}
        onNodeDragStop={() => {
          drag.current = null
        }}
        onNodesChange={(changes) => {
          const moves = new Map<string, { x: number; y: number }>()
          for (const change of changes.getByType('position'))
            if (change.position) moves.set(change.id, change.position)
          if (moves.size) edit(moveCards(drag.current?.board || board, moves), drag.current?.key)
        }}
        isValidConnection={(c) => c.source !== c.target}
        onConnect={connect}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={23} size={1.45} color="var(--mapgrid)" />
      </ReactFlow>
      {!entries.length && (
        <div className="cv-empty">
          <div className="cv-empty-symbol" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
          <h2>{tr('Il tuo spazio di idee')}</h2>
          <p>{tr('Disponi testi, note e gruppi. Trascina un punto da una scheda all’altra per collegarle.')}</p>
          <div className="inline wrap">
            <Button primary onClick={add}>
              <Plus size={18} />
              {tr('Prima scheda')}
            </Button>
            <Button onClick={template}>
              <LayoutTemplate size={18} />
              {tr('Mappa del progetto')}
            </Button>
          </div>
        </div>
      )}
      {!!entries.length && (
        <div className="cv-zoom">
          <Button className="icon" label={tr('Riduci Canvas')} onClick={() => instance?.zoomOut()}>
            <ZoomOut />
          </Button>
          <Button className="icon" label={tr('Adatta Canvas')} onClick={() => instance?.fitView(fit)}>
            <Scan />
          </Button>
          <Button className="icon" label={tr('Ingrandisci Canvas')} onClick={() => instance?.zoomIn()}>
            <ZoomIn />
          </Button>
        </div>
      )}
    </div>
  )
}
