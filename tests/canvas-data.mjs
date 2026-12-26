import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  readBoard,
  notePath,
  innerCards,
  moveCards,
  freeSlot,
  lineSides,
  makeCard,
  fromFile,
  boardMarkdown,
  limits,
} from '../src/canvasData.ts'

const raw = {
  nodes: [
    {
      type: 'group',
      id: 'g',
      x: -100,
      y: -100,
      width: 680,
      height: 400,
      label: 'È un gruppo',
      background: 'media/abc.png',
      backgroundStyle: 'ratio',
    },
    {
      type: 'text',
      id: 'a',
      x: 0,
      y: 0,
      width: 200,
      height: 150,
      text: '## Unità\n\n[[Titolo]]',
      color: '#f59d80',
    },
    {
      type: 'file',
      id: 'b',
      x: 300,
      y: 0,
      width: 200,
      height: 150,
      file: 'Note/Lezione.md',
      subpath: '#Uno',
    },
    {
      type: 'link',
      id: 'c',
      x: 600,
      y: 200,
      width: 190,
      height: 120,
      url: 'https://example.invalid/path',
      color: '5',
    },
  ],
  edges: [
    {
      id: 'one',
      fromNode: 'a',
      toNode: 'c',
      fromSide: 'bottom',
      toSide: 'left',
      fromEnd: 'none',
      toEnd: 'arrow',
      color: '2',
      label: 'Esempio',
    },
  ],
}
test('Preserve JSON Canvas nodes, stacking, links and optional fields', () => {
  const board = fromFile('Unità.CANVAS', '\uFEFF' + JSON.stringify(raw))
  assert.deepEqual(JSON.parse(JSON.stringify(board)), raw)
  assert.match(boardMarkdown('Prova', board, {}), /## Unità/)
  assert.equal(fromFile('Unità.md', '\uFEFF# Prova').nodes[0].text, '# Prova')
  assert.equal(notePath({ id: '55', kind: 'note', title: '../bad' }), 'Memoria/55.md')
})
test('Groups include only fully contained cards, without applying a translation twice', () => {
  const board = readBoard(raw)
  assert.deepEqual(
    innerCards(board, board.nodes[0]).map((n) => n.id),
    ['a', 'b'],
  )
  const next = moveCards(
    board,
    new Map([
      ['g', { x: -85, y: -55 }],
      ['b', { x: 315, y: 45 }],
    ]),
  )
  assert.deepEqual(
    next.nodes.map((n) => [n.x, n.y]),
    [
      [-85, -55],
      [15, 45],
      [315, 45],
      [600, 200],
    ],
  )
  assert.equal(board.nodes[0].x, -100)
})
test('Invalid geometry, oversized text and dangling or ambiguous IDs fail closed', () => {
  for (const bad of [
    {},
    { nodes: [raw.nodes[0], raw.nodes[0]] },
    { nodes: [{ ...raw.nodes[0], id: '__proto__' }] },
    { nodes: [{ ...raw.nodes[1], width: -1 }] },
    { nodes: [{ ...raw.nodes[1], height: Infinity }] },
    { nodes: [{ ...raw.nodes[1], color: 'url(data:)' }] },
    { nodes: [{ ...raw.nodes[2], subpath: 'abc' }] },
    { nodes: [], edges: raw.edges },
    { nodes: [{ ...raw.nodes[1], text: 'x'.repeat(limits.text + 1) }] },
  ]) {
    assert.throws(() => readBoard(bad))
  }
  const board = readBoard({ nodes: [{ ...raw.nodes[2], run: 'abc', html: '<script />' }] })
  assert.equal(board.nodes[0].run, undefined)
  assert.equal(board.nodes[0].html, undefined)
  assert.throws(() => fromFile('test.canvas', 'not JSON'))
  assert.throws(() => fromFile('test.exe', '{}'))
})

test('new cards clear neighbouring cards and lines use facing edges', () => {
  const anchor = makeCard('text', 0, 0),
    right = makeCard('text', 390, 10)
  const next = freeSlot(makeCard('text', 0, 0), { nodes: [anchor, right], edges: [] }, anchor)
  assert.ok(next.y > anchor.height)
  assert.deepEqual(lineSides(next, anchor), ['top', 'bottom'])
  const group = freeSlot(makeCard('group', 0, 0), { nodes: [anchor, right], edges: [] }, anchor)
  assert.deepEqual(innerCards({ nodes: [anchor, right], edges: [] }, group), [anchor])
})
