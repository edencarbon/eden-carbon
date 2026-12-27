// Offline. Exercise the real Home handoff without importing the Tauri client.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { destinationText, suggested } from '../src/launch/intent.ts'
import { agentPage, initialEngine, resultId } from '../src/agents-guide/routing.ts'
import { candidate, roleGroup } from '../src/parallel/model.ts'

// Only these in-memory operations are available to the route module.
let state, page, dismissals = 0
export const current = () => state
export const route = { get: () => page, set: value => { page = value } }
export const dismiss = () => { dismissals++ }
export const notify = message => assert.fail(message)

async function loadHandoff() {
  const entry = new URL('../src/launch/open.ts', import.meta.url)
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL === entry.href) {
        if (specifier === '../client') return { url: import.meta.url, shortCircuit: true }
        if (specifier === './intent' || specifier === '../agents-guide/routing')
          return next(specifier + '.ts', context)
        assert.fail('Unexpected Home handoff dependency ' + specifier)
      }
      return next(specifier, context)
    },
  })
  try { return await import(entry.href) }
  finally { hooks.deregister() }
}

test('Home passes a text goal only to its own Basalt team or a chosen sequential plan', async t => {
  const { openTeam, teamGoal, openDraft, initialText } = await loadHandoff()
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { scrollTo() {} } })
  t.after(() => {
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow)
    else delete globalThis.window
  })
  const connection = { id: 'one', engine: 'Basalt', model: 'Local', active: true, managed: true,
    cloud: false, pending: false }
  const home = { project: 'p', chat: 'c', managedInstalled: true, connection,
    models: [], settings: { model: '' }, paused: false, stopped: false }
  const text = '/automatizza\n  Rivedi il piano 🌱\nSegnala i costi.'
  const goal = destinationText(suggested(text), text)
  assert.equal(goal, '  Rivedi il piano 🌱\nSegnala i costi.')
  assert.equal(initialEngine(home, '', 0), 'basalt')

  const changed = [
    { project: 'other' }, { chat: 'other' }, { managedInstalled: false }, { connection: null },
    ...[{ id: 'new' }, { active: false }, { managed: false }, { pending: true }, { cloud: true }]
      .map(patch => ({ connection: { ...connection, ...patch } })),
  ]
  for (const patch of [...changed, { paused: true }, { stopped: true }]) {
    const before = page = { view: 'home' }
    state = { ...home, ...patch }
    openTeam(home, goal)
    assert.equal(page, before, 'stale or blocked Home must not navigate')
  }
  state = home
  page = { view: 'chat' }
  openTeam(home, goal)
  assert.equal(dismissals, 0)

  page = { view: 'home' }
  openTeam(home, goal)
  assert.deepEqual(page, { view: 'agents', target: 'parallel' })
  assert.equal(agentPage(page.target, state.managedInstalled), 'Squadra parallela')
  assert.equal(resultId(state, page.target), undefined)
  assert.equal(teamGoal(state), goal)
  assert.equal(initialText(page, state.project), '')
  for (const patch of changed) assert.equal(teamGoal({ ...home, ...patch }), '')
  page = { ...page }
  assert.equal(teamGoal(state), '', 'a later visit to the same tab cannot recover the draft')

  // The Home guard and the role editor must agree on UTF-8 bytes.
  const limit = '🌱'.repeat(1000)
  page = { view: 'home' }
  openTeam(home, limit)
  const roles = Array.from({ length: 6 }, (_, index) => ({ role: 'Role ' + index, context: '' }))
  const form = { goal: teamGoal(home), agents: roleGroup(roles, 'plan'),
    concurrency: '2', budget: '4096', limit: '512' }
  const engine = { ready: true, model: connection.model, budget: 4096, parallel: 2 }
  const scope = { project: home.project, chat: home.chat }
  assert.equal(candidate(scope, form, engine)?.goal, limit)
  const extended = limit + '!'
  assert.equal(candidate(scope, { ...form, goal: extended }, engine), undefined)
  page = { view: 'home' }
  openTeam(home, extended)
  assert.deepEqual(page, { view: 'home' })
  assert.equal(dismissals, 2)
  openDraft('automations', home.project, extended)
  assert.deepEqual(page, { view: 'automations' })
  assert.equal(initialText(page, home.project), extended)
  assert.equal(teamGoal(home), '')
  assert.equal(dismissals, 3)
})
