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
const listeners = new Set()
function subscribe(callback) {
  const update=()=>callback()
  listeners.add(update)
  return ()=>listeners.delete(update)
}
const changed=()=>listeners.forEach(callback=>callback())
export const route = { get: () => page, subscribe, set: value => { page = value; changed() } }
export const snapshot = { get: current, subscribe }
export const stopping = { get: () => 0, subscribe }
export const dismiss = () => { dismissals++ }
export const notify = message => assert.fail(message)

async function loadHandoff() {
  const entry = new URL('../src/launch/open.ts', import.meta.url)
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL === entry.href) {
        if (specifier === '../client') return { url: import.meta.url, shortCircuit: true }
        if (['./intent','../agents-guide/routing','./coordination','../continuity/session'].includes(specifier))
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

test('coordinated drafts are retired permanently on route or session loss, including A → B → A',async t=>{
  const {openPlan,coordinatedPlan,openCoordinatedTeam,teamGoal}=await loadHandoff()
  const old=Object.getOwnPropertyDescriptor(globalThis,'window')
  Object.defineProperty(globalThis,'window',{configurable:true,value:{scrollTo(){}}})
  t.after(()=>{if(old)Object.defineProperty(globalThis,'window',old);else delete globalThis.window})
  const base={project:'p',chat:'c',managedInstalled:true,profile:{id:'local'},
    projects:[{id:'p',archived:0}],chats:[{id:'c'}],settings:{model:'example'},
    connection:{id:'one',engine:'Basalt',model:'Local',active:true,managed:true,cloud:false,pending:false}}
  state=base
  route.set({view:'agents'})
  assert.equal(openCoordinatedTeam(base,'Example team'),true)
  assert.equal(teamGoal(base),'Example team')
  assert.equal(JSON.stringify(page).includes('Example team'),false)
  assert.equal(listeners.size,3)
  state={...base,connection:{...base.connection,id:'other'}}
  changed()
  state=base
  changed()
  assert.equal(teamGoal(base),'')
  assert.equal(listeners.size,0)
  route.set({view:'chat'})
  const steps=[{agent:'A01',task:'Outline'}]
  assert.equal(openPlan(base,'Example plan',steps),true)
  const target=page
  steps[0].task='No'
  assert.equal(coordinatedPlan(base).steps[0].task,'Outline')
  assert.equal(coordinatedPlan(base).goal,'Example plan')
  assert.equal(listeners.size,3)
  route.set({view:'home'})
  assert.equal(listeners.size,0)
  route.set(target)
  assert.equal(coordinatedPlan(base),undefined)

  const {openCoordinatedMedia,initialText}=await loadHandoff()
  for (const kind of ['image','video']){
    route.set({view:'home'})
    assert.equal(openCoordinatedMedia(base,kind,'💡'.repeat(701)),false)
    assert.equal(openCoordinatedMedia(base,kind,'Brief for a poster'),true)
    assert.deepEqual(page,{view:'studio',target:'generate-'+kind})
    assert.equal(initialText(page,'p'),'Brief for a poster')
    assert.equal(initialText(page,'p'),'Brief for a poster')
    assert.equal(initialText(page,'other'),'')
    assert.equal(initialText({...page},'p'),'')
    state={...base,chat:'other',chats:[{id:'other'}]}
    changed()
    state=base
    changed()
    assert.equal(initialText(page,'p'),'')
    assert.equal(listeners.size,0)
  }
})
