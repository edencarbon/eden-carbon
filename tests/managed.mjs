import { strict as assert } from 'node:assert'
import { controls, defaults, memory, statusOf } from '../src/managed/logic.ts'

const model = { id: 'a', name: 'Example A', bytes: 10e9 }
const example = { installed: true, ready: false, state: 'idle', parallel: 2, context: 16384, reasoning: 'medium',
  choices: [model], selected: 'a', freeMiB: 14100, requiredMiB: 14000, reserveMiB: 1024 }
const s = { managedInstalled: true, paused: false, stopped: false, profile: { offline: true } }
const idle = statusOf(example)
const options = defaults(idle)
assert.deepEqual(options, { id: 'a', context: 16384, parallel: 2, reasoning: 'medium' })
assert.equal(controls(s, idle, options).start, true)
assert.deepEqual(memory(idle, options), { requiredMiB: 14000, reserveMiB: 1024, changed: false, low: false })
assert.equal(memory({ ...idle, freeMiB: 13999 }, options).low, true)
assert.equal(memory({ ...idle, freeMiB: 0 }, options).low, true)
for (const edits of [{ parallel: 5 }, { context: 100000 }, { reasoning: 'none' }]) {
  const hint = memory({ ...idle, freeMiB: 0 }, { ...options, ...edits })
  assert.equal(hint.changed, true)
  assert.equal(hint.low, false)
  assert.equal(hint.requiredMiB, 14000)
}
for (const raw of [null, {}, { ...example, installed: false }, { ...example, state: 'absent' },
  { ...example, state: 'invalid' }, { ...example, ready: 'true' }]) assert.equal(statusOf(raw), undefined)
for (const row of [{ choices: [] }, { selected: 'unknown' }, { choices: [model, model] },
  { choices: [{ ...model, id: 'abc\n' }] }, { choices: [{ ...model, bytes: 0 }] }]) {
  const bad = statusOf({ ...example, ...row })
  assert.equal(controls(s, bad, defaults(bad)).start, false)
}
const other = { id: 'b', name: 'Example B', bytes: 12e9, requiredMiB: 18000, reserveMiB: 1536 }
const both = statusOf({ ...example, choices: [model, other] })
assert.equal(memory(both, { ...options, id: 'b' }).requiredMiB, 18000)
assert.equal(memory(both, { ...options, id: 'b' }).low, true)
assert.equal(memory(both, { ...options, id: 'unknown' }).requiredMiB, undefined)
assert.equal(defaults({ ...both, selected: undefined }).id, '')
for (const context of [8192, 16384, 32768, 65536, 100000])
  for (const parallel of [1, 64]) assert.ok(controls(s, idle, { ...options, context, parallel }).start)
for (const edits of [{ id: 'z' }, { parallel: 0 }, { parallel: 65 }, { parallel: 1.5 },
  { context: 2048 }, { context: 100001 }, { reasoning: 'automatic' }])
  assert.equal(controls(s, idle, { ...options, ...edits }).start, false)

const ready = { ...idle, state: 'ready', ready: true, attached: false, freeMiB: 1024 }
assert.equal(controls(s, ready, options).attach, true)
assert.equal(memory(ready, options).low, false)
const manual = { id: 'manual', engine: 'Basalt', active: true, cloud: false }
for (const blocked of [
  { managedInstalled: false }, { paused: true }, { stopped: true }, { connection: manual },
  { connection: { ...manual, pending: true, active: false } }, { connection: { ...manual, cloud: true } },
]) {
  const now = { ...s, ...blocked }
  assert.equal(controls(now, idle, options).start, false)
  assert.equal(controls(now, ready, options).attach, false)
  assert.equal(controls(now, ready, options).attached, false)
}
const attached = { ...ready, attached: true }
assert.equal(controls(s, attached, options).mismatch, true)
assert.equal(controls({ ...s, connection: manual }, attached, options).other, true)
assert.equal(controls({ ...s, connection: { ...manual, managed: true } }, attached, options).attached, true)
assert.equal(controls({ ...s, stopped: true }, ready, options).stop, true)
assert.equal(controls(s, { ...idle, state: 'starting' }, options).stop, true)
console.log('PASS managed model boundaries, distinct services, native VRAM estimate and stop availability')
