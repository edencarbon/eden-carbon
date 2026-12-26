// JSON Canvas 1.0. Only data in this allowlist crosses the file boundary.
// File names, backgrounds and URLs are inert. No note text is read from disk here.
type Side = 'left' | 'right' | 'top' | 'bottom'
type End = 'arrow' | 'none'
export type Card = { id: string; x: number; y: number; width: number; height: number; color?: string } & (
  | { type: 'text'; text: string }
  | { type: 'group'; label?: string; background?: string; backgroundStyle?: 'cover' | 'ratio' | 'repeat' }
  | { type: 'file'; file: string; subpath?: string }
  | { type: 'link'; url: string }
)
export type Line = {
  id: string
  fromNode: string
  toNode: string
  fromSide?: Side
  toSide?: Side
  fromEnd?: End
  toEnd?: End
  color?: string
  label?: string
}
export type Board = { nodes: Card[]; edges: Line[] }
export type ProjectNote = { id: string; kind: string; title: string }
export const limits = {
  cards: 350,
  edges: 1400,
  bytes: 4_000_000,
  text: 500_000,
  side: 8000,
  position: 1_000_000,
}
const invalid = 'File Canvas non valido o troppo grande.'
function check(ok: unknown): asserts ok {
  if (!ok) throw Error(invalid)
}
function object(v: unknown) {
  check(v !== null && typeof v === 'object' && !Array.isArray(v))
  return v as Record<string, unknown>
}
function text(v: unknown, limit = 4096, required = false) {
  check(typeof v === 'string' && v.length <= limit && !v.includes('\0') && (!required || v.trim()))
  return v
}
function optional(v: unknown, max?: number) {
  return v === undefined ? undefined : text(v, max)
}
function list(v: unknown, max: number) {
  if (v === undefined) return []
  check(Array.isArray(v) && v.length <= max)
  return v
}
function id(v: unknown) {
  const key = text(v, 128, true)
  check(/^[A-Za-z0-9._:-]+$/.test(key) && !Object.hasOwn(Object.prototype, key) && key !== 'prototype')
  return key
}
function oneOf<T extends string>(v: unknown, options: T[]) {
  if (v === undefined) return undefined
  check(options.includes(v as T))
  return v as T
}
function color(v: unknown) {
  const c = optional(v, 7)
  check(c === undefined || /^(?:[1-6]|#[a-fA-F0-9]{6})$/.test(c))
  return c
}
function number(v: unknown, positive = false) {
  check(
    typeof v === 'number' &&
      Number.isSafeInteger(v) &&
      (positive ? v > 0 && v <= limits.side : Math.abs(v) <= limits.position),
  )
  return v
}
function card(v: unknown): Card {
  const a = object(v)
  const common = {
    id: id(a.id),
    x: number(a.x),
    y: number(a.y),
    width: number(a.width, true),
    height: number(a.height, true),
    color: color(a.color),
  }
  switch (a.type) {
    case 'text':
      return { ...common, type: a.type, text: text(a.text, limits.text) }
    case 'file': {
      const subpath = optional(a.subpath)
      check(!subpath || subpath.startsWith('#'))
      return { ...common, type: a.type, file: text(a.file, 4096, true), subpath }
    }
    case 'link':
      return { ...common, type: a.type, url: text(a.url, 8192, true) }
    case 'group':
      return {
        ...common,
        type: a.type,
        label: optional(a.label),
        background: optional(a.background),
        backgroundStyle: oneOf(a.backgroundStyle, ['cover', 'ratio', 'repeat']),
      }
    default:
      throw Error(invalid)
  }
}
function line(v: unknown): Line {
  const a = object(v)
  const side = (s: unknown) => oneOf<Side>(s, ['top', 'right', 'bottom', 'left'])
  const end = (s: unknown) => oneOf<End>(s, ['arrow', 'none'])
  return {
    id: id(a.id),
    fromNode: id(a.fromNode),
    toNode: id(a.toNode),
    fromSide: side(a.fromSide),
    toSide: side(a.toSide),
    fromEnd: end(a.fromEnd),
    toEnd: end(a.toEnd),
    color: color(a.color),
    label: optional(a.label),
  }
}
export function readBoard(v: unknown): Board {
  const data = object(v)
  check(data.nodes !== undefined || data.edges !== undefined)
  const nodes = list(data.nodes, limits.cards).map(card),
    edges = list(data.edges, limits.edges).map(line)
  const ids = new Set(nodes.map((n) => n.id))
  check(ids.size === nodes.length && new Set(edges.map((e) => e.id)).size === edges.length)
  check(edges.every((e) => ids.has(e.fromNode) && ids.has(e.toNode)))
  const board = { nodes, edges }
  check(new TextEncoder().encode(JSON.stringify(board)).length <= limits.bytes)
  return board
}
export function fromFile(filename: string, raw: string): Board {
  const input = raw.replace(/^\uFEFF/, '')
  if (/\.(md|markdown|txt)$/i.test(filename))
    return readBoard({ nodes: [{ ...makeCard('text', 0, 0), text: input, width: 380, height: 290 }] })
  check(/\.canvas$|\.json$/i.test(filename))
  let parsed: unknown
  try {
    parsed = JSON.parse(input)
  } catch {
    throw Error(invalid)
  }
  return readBoard(parsed)
}
export function notePath(note: ProjectNote) {
  const folder: Record<string, string> = {
    note: 'Memoria',
    report: 'Report',
    task: 'Lavori',
    source: 'Fonti',
  }
  return (folder[note.kind] || 'Memoria') + '/' + note.id + '.md'
}
export function makeCard(type: 'text' | 'group' | 'link' | ProjectNote, x: number, y: number): Card {
  const common = {
    id: crypto.randomUUID().replaceAll('-', ''),
    x: Math.round(x),
    y: Math.round(y),
    width: 268,
    height: 164,
  }
  if (typeof type === 'object') return { ...common, type: 'file', file: notePath(type) }
  if (type === 'group') return { ...common, type, label: '', width: 600, height: 298 }
  if (type === 'link') return { ...common, type, url: 'https://' }
  return { ...common, type, text: '' }
}
export function content(node: Card) {
  switch (node.type) {
    case 'text':
      return node.text
    case 'group':
      return node.label || ''
    case 'file':
      return node.file + (node.subpath || '')
    case 'link':
      return node.url
  }
}
export function innerCards(board: Board, group: Card) {
  return board.nodes.filter(
    (n) =>
      group.type === 'group' &&
      n.id !== group.id &&
      n.x >= group.x &&
      n.y >= group.y &&
      n.x + n.width <= group.x + group.width &&
      n.y + n.height <= group.y + group.height,
  )
}
// Moving a group carries only cards that started entirely inside it, exactly once.
export function moveCards(board: Board, moves: Map<string, { x: number; y: number }>) {
  const positions = new Map(moves)
  for (const n of board.nodes) {
    const pos = moves.get(n.id)
    if (!pos || n.type !== 'group') continue
    for (const item of innerCards(board, n))
      if (!positions.has(item.id)) {
        positions.set(item.id, { x: item.x + pos.x - n.x, y: item.y + pos.y - n.y })
      }
  }
  return {
    ...board,
    nodes: board.nodes.map((node) => {
      const p = positions.get(node.id)
      return p ? { ...node, x: Math.round(p.x), y: Math.round(p.y) } : node
    }),
  }
}
export function boardMarkdown(title: string, board: Board, names: Record<string, string>) {
  const numbers = new Map(board.nodes.map((n, i) => [n.id, i + 1]))
  const safe = (s: string) => s.replace(/[\n\r]+/g, ' ').replace(/[\\*_[\]<>#!`|]/g, '\\$&')
  const blocks = ['# ' + safe(title)]
  board.nodes.forEach((card, i) => {
    const value = content(card),
      display = names[card.id] || card.type
    const body = card.type === 'text' ? value : safe(value)
    blocks.push('## ' + (i + 1) + ' · ' + safe(display) + '\n\n' + body)
  })
  if (board.edges.length)
    blocks.push(
      '---\n\n' +
        board.edges
          .map(
            (e) =>
              '- ' +
              numbers.get(e.fromNode) +
              (e.fromEnd === 'arrow' ? ' ←' : ' ') +
              (e.toEnd === 'none' ? '— ' : '→ ') +
              numbers.get(e.toNode) +
              (e.label ? ' · ' + safe(e.label) : ''),
          )
          .join('\n'),
    )
  return blocks.join('\n\n') + '\n'
}

// Prefer a free slot beside the active card. The overlap check covers the
// whole rectangle, including a gutter for the handles and their labels.
export function freeSlot(card: Card, board: Board, anchor?: Card): Card {
  if (card.type === 'group' && anchor) {
    const x = anchor.x - 32,
      y = anchor.y - 62
    return {
      ...card,
      x,
      y,
      width: Math.min(limits.side, anchor.width + 64),
      height: Math.min(limits.side, anchor.height + 98),
    }
  }
  if (!anchor) return card
  const gap = 114
  const slots = [
    { x: anchor.x + anchor.width + gap, y: anchor.y },
    { x: anchor.x, y: anchor.y + anchor.height + gap },
    { x: anchor.x - card.width - gap, y: anchor.y },
    { x: anchor.x, y: anchor.y - card.height - gap },
  ]
  if (anchor.type === 'group') slots.unshift({ x: anchor.x + 32, y: anchor.y + 62 })
  const open = ({ x, y }: { x: number; y: number }) =>
    !board.nodes.some(
      (n) =>
        n.type !== 'group' &&
        x < n.x + n.width + 25 &&
        n.x < x + card.width + 25 &&
        y < n.y + n.height + 25 &&
        n.y < y + card.height + 25,
    )
  const position = slots.find(open) || { x: anchor.x, y: Math.max(...board.nodes.map((n) => n.y + n.height)) + gap }
  return { ...card, ...position }
}
export function lineSides(from: Card, to: Card): [Side, Side] {
  const x = to.x + to.width / 2 - from.x - from.width / 2,
    y = to.y + to.height / 2 - from.y - from.height / 2
  if (Math.abs(x) > Math.abs(y)) return x >= 0 ? ['right', 'left'] : ['left', 'right']
  return y >= 0 ? ['bottom', 'top'] : ['top', 'bottom']
}
