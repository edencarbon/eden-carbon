// node --experimental-strip-types tests/delegation.mjs
// Pure data tests. A completed fixture represents a native job already read
// from this team. No model or IPC is started by this file.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { blocked, canShare, enabled, newPlan, newStep, outline, ready, removable, toggle, validBudget, maxTeamBudget } from '../src/delegation/plan.ts'

assert.equal(newPlan(key => key).teamBudget, undefined)
const metered = newPlan(key => key, 700)
metered.goal = 'Budgeted team'
assert.equal(metered.teamBudget, 700)
assert(enabled(metered))
assert(validBudget(1))
assert(validBudget(maxTeamBudget))
assert(!validBudget(699, 700))
assert(validBudget(700, 700))
for (const teamBudget of [0, -1, 1.5, '20', null, NaN, Infinity, maxTeamBudget + 1]) {
  assert(!enabled({ ...metered, teamBudget }))
}
const draft = newPlan(key => key)
const [lead, writer, reviewer] = draft.steps
assert.equal(enabled(draft), false)
draft.goal = 'Make a shopping list'
assert.equal(enabled(draft), true)
assert.equal(enabled({ ...draft, steps: [] }), false)
assert.equal(enabled({ ...draft, steps: [{ ...lead, task: '   ' }] }), false)
assert.deepEqual(JSON.parse(JSON.stringify(draft)), draft)
for (const step of draft.steps) {
  assert.match(step.id, /^[a-f0-9]{32}$/)
  assert(!('shared' in step || 'consent' in step || 'job' in step))
}
assert.equal(new Set(draft.steps.map(step => step.id)).size, 3)
assert.deepEqual(outline(draft.steps).map(x => x.depth), [0, 1, 1])
assert.deepEqual(blocked(draft.steps, lead.id, 'parent'), new Set([lead.id, writer.id, reviewer.id]))
assert.deepEqual(blocked(draft.steps, lead.id, 'needs'), new Set([lead.id]))
assert.deepEqual(blocked(draft.steps, writer.id, 'needs'), new Set([lead.id, writer.id, reviewer.id]))
assert.deepEqual(blocked(draft.steps, reviewer.id, 'needs'), new Set([lead.id, reviewer.id]))
assert.equal(removable(draft.steps, lead), false)
assert.equal(removable(draft.steps, writer), false)
const extra = newStep(reviewer.id, 'A06', 'Report')
assert.equal(removable([...draft.steps, extra], extra), true)
assert.equal(blocked([...draft.steps, extra], reviewer.id, 'parent').has(extra.id), true)
assert.equal(blocked([...draft.steps, extra], reviewer.id, 'needs').has(extra.id), false)

const jobs = new Map()
assert(ready(writer, jobs))
assert(!ready(reviewer, jobs))
assert(!ready(lead, jobs))
for (const status of ['draft', 'queued', 'running', 'paused', 'cancelled', 'error', 'interrupted']) {
  const partial = { id: 'one', status, result: { text: 'partial' } }
  jobs.set(writer.id, partial)
  assert(!canShare(partial))
  assert(!ready(reviewer, jobs))
  assert(!ready(writer, jobs))
}
const done = { id: 'one', status: 'done', result: { text: 'Text to review' } }
assert(!canShare(undefined))
assert(!canShare({ ...done, result: { text: '  ' } }))
assert(canShare(done))
jobs.set(writer.id, done)
assert(ready(reviewer, jobs))
assert(!ready(lead, jobs))
jobs.set(reviewer.id, { ...done, id: 'two' })
assert(ready(lead, jobs))
const none = []
const some = toggle(none, 'two')
assert.deepEqual(none, [])
assert.deepEqual(some, ['two'])
assert.deepEqual(toggle(some, 'two'), [])
assert.deepEqual(toggle(some, 'one'), ['two', 'one'])
assert.deepEqual(some, ['two'])

// Deep assignment trees and a corrupt source must terminate iteratively.
const chain = [newStep()]
while (chain.length < 512) {
  const before = chain.at(-1).id
  chain.push({ ...newStep(before), needs: [before] })
}
assert.equal(outline(chain).at(-1).depth, 511)
assert.equal(blocked(chain, chain[0].id, 'needs').size, 512)
chain[0].needs = [chain.at(-1).id]
assert.equal(blocked(chain, chain[0].id, 'needs').size, 512)
chain[0].parent = chain.at(-1).id
assert.deepEqual(outline(chain), [])

// Look up every literal team UI string, including the editable template.
const dir = new URL('../src/locales/', import.meta.url)
const keys = new Set()
for (const file of readdirSync(dir).filter(name => name.endsWith('.txt'))) {
  for (const row of readFileSync(new URL(file, dir), 'utf8').split(/\r?\n/)) {
    if (!row.trim() || row.startsWith('//')) continue
    const [key, ...translations] = row.split('|')
    assert(!keys.has(key), 'duplicate ' + key)
    keys.add(key)
    if (file !== 'delegation.txt' && file !== 'team-budget.txt') continue
    assert.equal(translations.length, 4)
    const fields = s => (s.match(/\{\w+\}/g) || []).sort()
    for (const text of translations) {
      assert(text.trim(), key)
      assert.deepEqual(fields(text), fields(key))
    }
  }
}
for (const name of ['plan.ts', 'TeamBoard.tsx', 'Assignment.tsx', 'TeamBudget.tsx']) {
  const source = readFileSync(new URL('../src/delegation/' + name, import.meta.url), 'utf8')
  for (const [, key] of source.matchAll(/\btr\('([^']+)'/g)) assert(keys.has(key), 'missing ' + key)
}
console.log('Team hierarchy, prerequisites, sharing choices and locale keys passed')
