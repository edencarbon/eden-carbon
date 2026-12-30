// Run from the repository with node --experimental-strip-types tests/nodes-data.mjs
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import {
  accepts,
  block,
  flowChanges,
  insertOnWire,
  kinds,
  names,
  nextNode,
  portableGraph,
  readGraph,
  serialize,
  template,
  templates,
  wire,
} from '../src/workflow.ts'

const canonical = (v) => JSON.parse(JSON.stringify(v))
for (let i = 0; i < templates.length; i++) {
  const graph = template(i, 8192)
  assert.deepEqual(canonical(readGraph(canonical(graph))), graph)
  assert.deepEqual(canonical(serialize(readGraph(canonical(graph)))), graph)
}
const g = template(0, 4096)
assert.equal(accepts(g, wire('02', '05', 'text')), false)
assert.equal(accepts(g, wire('02', '05', 'model')), false)
assert.equal(accepts(g, wire('05', '05', 'text')), false)
const cycle = { ...g, edges: g.edges.filter((e) => e.source !== '01') }
assert.equal(accepts(cycle, wire('07', '05', 'text')), false)
assert.equal(accepts(cycle, wire('01', '05', 'text')), true)
const clean = template(3, 4096)
for (const context of [100_001, 1_048_576, 2_147_483_647]) {
  assert.equal(readGraph({ ...canonical(clean), context }).context, context)
}
for (const corrupt of [
  (x) => x.nodes.push(x.nodes[1]),
  (x) => (x.nodes[0].data.kind = 'constructor'),
  (x) => (x.nodes[1].position.x = Infinity),
  (x) => (x.nodes[0].data.value = 'Message'),
  (x) => (x.nodes[1].data.model = 'a'.repeat(64)),
  (x) => (x.nodes[1].id = 'a b'),
  (x) => x.nodes.push(null),
  (x) => x.edges.push(x.edges[0]),
  (x) => (x.edges[0].target = 'not-a-node'),
  (x) => (x.edges[1].sourceHandle = 'memory'),
  (x) => (x.edges[1].target = '02'),
  (x) => x.edges.push(null),
  (x) => (x.context = 2_147_483_648),
  (x) => (x.schemaVersion = 2),
]) {
  const next = canonical(clean)
  corrupt(next)
  assert.throws(() => readGraph(next))
}
const polluted = canonical(clean)
polluted.nodes[1].domAttributes = { title: 'unknown attribute' }
polluted.nodes[1].data.token = 'ignored'
polluted.refs = [{ name: 'not exported' }]
polluted.edges[0].innerHTML = 'secret'
polluted.approved = true
assert.deepEqual(canonical(readGraph(polluted)), clean)
const programmed = canonical(g)
programmed.nodes[1].data.model = 'a'.repeat(64)
const copy = portableGraph(programmed)
assert.equal(copy.nodes[1].data.model, undefined)
assert.equal(programmed.nodes[1].data.model, 'a'.repeat(64))
assert.ok(!JSON.stringify(copy).includes('a'.repeat(64)))
assert.deepEqual(flowChanges(g, programmed).changed, ['02'])
const inserted = insertOnWire(clean, clean.edges[1].id, 'check')
assert.equal(inserted.nodes.length, 4)
assert.equal(inserted.edges.length, 3)
assert.equal(inserted.nodes[3].data.value, 'Testo non vuoto')
assert.deepEqual(canonical(readGraph(inserted)), inserted)
assert.equal(flowChanges(clean, inserted).addedEdges, 2)
assert.equal(flowChanges(clean, inserted).removedEdges, 1)
assert.throws(() => insertOnWire(clean, clean.edges[0].id, 'approve'))
assert.throws(() => insertOnWire(g, g.edges[1].id, 'check'))
const crowded = template(4, 4096)
const height = (k) => (k === 'agent' ? 268 : k === 'direct' ? 185 : 121)
while (crowded.nodes.length < 128) {
  const kind = ['agent', 'direct', 'check'][crowded.nodes.length % 3]
  const node = nextNode(crowded, kind)
  for (const old of crowded.nodes) {
    assert.notEqual(old.id, node.id)
    const { x, y } = node.position
    assert.ok(
      Math.abs(old.position.x - x) >= 218 ||
        old.position.y >= y + height(kind) ||
        y >= old.position.y + height(old.data.kind),
    )
  }
  crowded.nodes.push(node)
}
assert.throws(() => nextNode(crowded, 'input'))
assert.deepEqual(block('01', 'input', 1, 2).data, { kind: 'input', value: 'Messaggio' })
const dir = fileURLToPath(new URL('../src/locales/', import.meta.url))
const entries = new Set()
for (const file of readdirSync(dir).filter((s) => s.endsWith('.txt'))) {
  for (const row of readFileSync(join(dir, file), 'utf8').split(/\r?\n/)) {
    if (!row.trim() || row.startsWith('//')) continue
    const values = row.split('|'),
      key = values[0]
    assert.equal(values.length, 5, key)
    assert.ok(
      values.every((x) => x.trim()),
      key,
    )
    assert.ok(!entries.has(key), 'Duplicate translation: ' + key)
    entries.add(key)
    if (file === 'nodes.txt')
      for (const v of values)
        assert.deepEqual((v.match(/\{\w+\}/g) || []).sort(), (key.match(/\{\w+\}/g) || []).sort(), key)
  }
}
{
  const expected = [
    ...templates,
    ...Object.values(names),
    ...Object.values(kinds).flatMap(([title, , hint, choices]) => [title, hint, ...choices]),
  ]
  for (const key of expected)
    if (!['llama.cpp', 'OmniParser'].includes(key)) assert.ok(entries.has(key), 'Missing translation: ' + key)
}
console.log(
  'Flow contracts, round-trips, schema rejects, clones, wire insertions, 128 collision-free nodes and translations passed',
)
