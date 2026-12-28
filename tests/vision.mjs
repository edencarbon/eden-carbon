// Pure contract checks. No browser, camera, media, native IPC, models or sockets.
import { strict as assert } from 'node:assert'
import { inventory, promptIssue, readAnalysis, validSession } from '../src/desktop/vision/logic.ts'

const qwen = { id: 'qwen', edge: 1200, pixels: 768000, ready: true }
const omni = { id: 'omni', edge: 1600, pixels: 1600000, ready: true }
const available = inventory({ engines: [omni, qwen] })
assert.deepEqual(available, [qwen, { ...omni, edge: 1440, pixels: 1440000 }])
assert.equal(inventory({ engines: [qwen] })[1].ready, false)
assert.equal(inventory({ engines: [qwen, qwen] })[0].ready, false)
for (const bad of [{ ready: 'true' }, { edge: 1 }, { pixels: 0 }, { edge: 3.5 }, { pixels: Infinity }])
  assert.equal(inventory({ engines: [{ ...qwen, ...bad }] })[0].ready, false)
assert.throws(() => inventory({ available: true }))
assert.ok(promptIssue('a'.repeat(2001)))
assert.equal(promptIssue('🟢'.repeat(500)), '')
assert.ok(promptIssue('🟢'.repeat(501)))
assert.ok(promptIssue('abc\u202e'))
assert.ok(promptIssue('a\ud800b'))
assert.ok(validSession('1fe0'.repeat(8)))
for (const bad of [null, '', 'Z'.repeat(32), 'a'.repeat(33), 321]) assert.ok(!validSession(bad))

const review = {
  source: 'file', project: 'p', chat: 'c', engine: 'omni', width: 90, height: 45,
  language: 'en', prompt: '', sha256: 'a'.repeat(64),
}
const item = { label: 'Indicator', x: 70, y: 29, width: 20, height: 16, confidence: 0 }
const reply = { engine: 'omni', sha256: review.sha256, text: '', items: [item], elapsed: 0 }
assert.deepEqual(readAnalysis(reply, review), { text: '', items: [item], elapsed: 0 })
assert.deepEqual(readAnalysis({ ...reply, items: [] }, review).items, [])
const offer = { draftToken: 'd'.repeat(32), draftText: 'Menu' }
const proposal = readAnalysis({ ...reply, ...offer }, review).draft
assert.equal(proposal.text, 'Menu')
assert.equal(proposal.token, offer.draftToken)
assert.ok(proposal.until > Date.now() && proposal.until <= Date.now() + 120000)
for (const bad of [
  { draftToken: undefined }, { draftToken: 'not-an-id' }, {draftText: 0}, {draftText: ''},
  { draftText: '\u202e' }, {draftText: '👍'.repeat(4001)}, { items: [] },
]) assert.throws(() => readAnalysis({ ...reply, ...offer, ...bad }, review))
for (const bad of [
  { x: -0.5 }, { y: Infinity }, { x: 71 }, { height: 17 }, { width: 0 }, { height: -1 },
  { confidence: 1.01 }, { confidence: NaN }, { label: '\u202e' }, { label: '' },
]) assert.throws(() => readAnalysis({ ...reply, items: [{ ...item, ...bad }] }, review))
for (const bad of [
  { sha256: 'b'.repeat(64) }, { engine: 'qwen' }, { text: 'a'.repeat(32001) }, { elapsed: -1 },
  { items: Array(257).fill(item) }, { items: [null] }, { items: {} },
]) assert.throws(() => readAnalysis({ ...reply, ...bad }, review))
const model = { ...review, engine: 'qwen' }
assert.throws(() => readAnalysis({ ...reply, engine: 'qwen', items: [] }, model))
const answer = { engine: 'qwen', text: '<img src=bogus>', sha256: model.sha256 }
assert.equal(readAnalysis(answer, model).text, answer.text)
console.log('PASS local vision metadata, bounded input, image and model binding, read-only regions')
