import { strict as assert } from 'node:assert'
import { controls, defaults, memory, statusOf } from '../src/managed/logic.ts'
import { basaltState, ggufState, homeStart, noGguf } from '../src/managed/engineSwitch.ts'
import { residents } from '../src/model-memory/logic.ts'
import { acceptChoice, confirmedFields, observeChatService, pendingSwitch } from '../src/model-memory/chatSession.ts'

const model = { id: 'a', name: 'Example A', bytes: 10e9 }
const example = { installed: true, ready: false, state: 'idle', parallel: 2, context: 16384, reasoning: 'medium',
  choices: [model], selected: 'a', freeMiB: 14100, requiredMiB: 14000, reserveMiB: 1024 }
const s = { managedInstalled: true, paused: false, stopped: false, profile: { offline: true } }
const idle = statusOf(example)
const options = defaults(idle)
assert.deepEqual(options, { id: 'a', context: 16384, parallel: 2, reasoning: 'medium' })
assert.equal(controls(s, idle, options).start, true)
assert.deepEqual(memory(idle, options), { requiredMiB: 14000, reserveMiB: 1024, changed: false, low: false, hostLow: false })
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
assert.deepEqual(defaults(both,other.id),{id:'b',context:8192,parallel:1,reasoning:'none'},
  'A new file must not inherit parallel slots or context from another model')
{
  const previous = {...example, autoStart:true}
  const attempted = statusOf({...previous, choices:[model,other], selected:other.id,
    autoStartDifferent:true, state:'error',context:8192,parallel:1,reasoning:'none'})
  assert.deepEqual(defaults(attempted), {id:'b',context:8192,parallel:1,reasoning:'none'})
  assert.equal(attempted.autoStartDifferent,true)
  assert.equal(statusOf({...previous,autoStartDifferent:'true'}).autoStartDifferent,false)
  assert.equal(statusOf({...example,autoStartDifferent:true}).autoStartDifferent,false)
  const vanished = statusOf({...previous, selected:other.id, state:'error'})
  assert.equal(defaults(vanished).id,'')
  assert.equal(homeStart(s, {status:vanished}), false)
  assert.equal(controls(s,vanished,defaults(vanished)).start,false)
}
assert.equal(memory(both, { ...options, id: 'b' }).requiredMiB, 18000)
assert.equal(memory(both, { ...options, id: 'b' }).low, true)
assert.equal(memory(both, { ...options, id: 'unknown' }).requiredMiB, undefined)
assert.equal(defaults({ ...both, selected: undefined }).id, '')
for (const context of [8192, 16384, 32768, 65536, 100000])
  for (const parallel of [1, 64]) assert.ok(controls(s, idle, { ...options, context, parallel }).start)
for (const edits of [{ id: 'z' }, { parallel: 0 }, { parallel: 65 }, { parallel: 1.5 },
  { context: 2048 }, { context: 100001 }, { reasoning: 'automatic' }])
  assert.equal(controls(s, idle, { ...options, ...edits }).start, false)

{
  // The backend owns both estimates. The file size is not a GPU requirement.
  const hybrid = { id: 'c'.repeat(64), name: 'Synthetic MXFP4', bytes: 59e9, hybrid: true,
    requiredMiB: 24576, reserveMiB: 4096, hostRequiredMiB: 39936, spec: 4, contextLimit: 1048576, parallelLimit: 1,
    modelContext: 1048576, contextMiB: [23858, 23922, 24050, 24306, 24576, 24818, 25842, 27890, 31986] }
  const raw = { ...example, choices: [model, hybrid], freeMiB: 24576, hostFreeMiB: 39936, spec: 16 }
  const status = statusOf(raw)
  const selected = defaults(status, hybrid.id)
  assert.deepEqual(selected, { id: hybrid.id, context: 100000, parallel: 1, reasoning: 'high' })
  assert.deepEqual(defaults(status), options)
  assert.equal(defaults(status, 'missing').id, '')
  assert.deepEqual(memory(status, selected), {
    requiredMiB: 24576, reserveMiB: 4096, changed: false, low: false, hostLow: false,
  })
  for (const reasoning of ['none', 'high']) {
    const choice = { ...selected, reasoning }
    assert.equal(controls(s, status, choice).start, true)
    assert.equal(memory(status, choice).changed, false)
    assert.equal(controls({ ...s, paused: true }, status, choice).start, false)
    const saved = statusOf({ ...raw, ...choice, selected: hybrid.id, spec: 4 })
    assert.deepEqual(defaults(saved), choice)
    assert.equal(homeStart(s, {status:saved}), true)
    assert.deepEqual(defaults(saved, model.id), { id: model.id, context: 8192, parallel: 1, reasoning: 'none' })
  }
  for (const [i,context] of [8192,16384,32768,65536,100000,131072,262144,524288,1048576].entries()) {
    const next = { ...selected, context }
    assert.equal(controls(s, status, next).start, true)
    assert.equal(memory(status, next).requiredMiB, hybrid.contextMiB[i])
    assert.equal(memory(status, next).changed, false)
    const saved = statusOf({ ...raw, selected: hybrid.id, context, reasoning: 'none' })
    assert.equal(defaults(saved).context, context, 'Remember an explicitly chosen Nano window')
  }
  for (const edit of [{ context: 16385 }, {context: 1048577}, { parallel: 2 }, { reasoning: 'medium' }])
    assert.equal(controls(s, status, { ...selected, ...edit }).start, false)
  const scarce = statusOf({ ...raw, freeMiB: 24575, hostFreeMiB: 39935 })
  assert.equal(memory(scarce, selected).hostLow, true)
  assert.equal(memory(scarce, selected).low, true)
  assert.equal(memory(scarce, options).hostLow, false)
  assert.equal(controls(s, scarce, selected).start, true, 'Only the native launch check has fresh readings')
  assert.equal(memory({ ...scarce, state: 'ready', ready: true }, selected).hostLow, false)
  assert.equal(memory(statusOf({ ...raw, hostFreeMiB: null }), selected).hostLow, false)
  for (const edit of [{ hybrid: 'yes' }, { spec: 16 }, { parallelLimit: 2 }, { contextLimit: 16384 },
    { hostRequiredMiB: 0 }, { requiredMiB: undefined }, { reserveMiB: 1e6 }, { contextMiB: undefined },
    {contextMiB:hybrid.contextMiB.slice(0,5)}, {contextMiB:[...hybrid.contextMiB].reverse()},
    {contextMiB:[24576]}, {modelContext: 8192}]) {
    const malformed = statusOf({ ...raw, choices: [model, { ...hybrid, ...edit }] })
    assert.equal(controls(s, malformed, selected).start, false)
    assert.equal(controls(s, malformed, options).start, true)
  }
  const last = {id:hybrid.id, context:32768, parallel:1, reasoning:'none'}
  const recall = (plan) => defaults(statusOf({...raw, choices:[model,{...hybrid, last:plan}]}), hybrid.id)
  assert.deepEqual(recall(last),last)
  for(const stale of [{...last,id:model.id},{...last,parallel:2},{...last,context:12345},{...last,reasoning:'medium'}])
    assert.deepEqual(recall(stale),selected)
  const running=statusOf({...raw,choices:[{...hybrid,last}],selected:hybrid.id,context:65536,ready:true,state:'ready'})
  assert.equal(defaults(running).context,65536)
  const regular = { ...model, name: 'Mistral-5-Nano-MXFP4', bytes: 59e9 }
  assert.deepEqual(defaults(statusOf({ ...example, choices: [regular] })), options)
}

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
{
  assert.equal(homeStart(s, {status: idle}), true)
  assert.equal(homeStart(s, {status: ready}), false)
  assert.equal(homeStart(s, {status: idle, stale: true}), false)
  assert.equal(homeStart({...s, connection: manual}, {status: idle}), false)
  assert.equal(homeStart(s, {status: {...both, selected: undefined}}), false)
  const at = 100000
  const models = [{id:'7'.repeat(64), name:'Resident GGUF'}, {id:'8'.repeat(64), name:'Selected GGUF'}]
  const engine = {model:models[0].id, generation:'a'.repeat(32), backend:'CPU'}
  const empty = {at, engine:null}
  const sample = {at, engine}
  const active = residents({models}, engine)
  for (const reading of [undefined, {at}, sample, {...empty, at:at-4000}, {...empty, at:at+1}])
    assert.equal(noGguf(reading, at), false)
  assert.equal(noGguf(empty, at+3999), true)
  assert.equal(ggufState(empty, [], false, at).kind, 'clear')
  assert.equal(ggufState(empty, [], true, at).kind, 'wait')
  assert.equal(ggufState(sample, active, true, at).kind, 'wait')
  assert.equal(ggufState(sample, active, false, at+4000).kind, 'check')
  assert.equal(ggufState(sample, [], false, at).kind, 'check', 'Ignore a retired generation')
  for (const change of [{generation:'b'.repeat(32)}, {model:models[1].id}])
    assert.equal(ggufState(sample, residents({models}, {...engine, ...change}), false, at).kind, 'check')
  for (const change of [{generation:undefined}, {model:''}, {backend:'unknown'}]) {
    const invalid = {...engine, ...change}
    assert.equal(ggufState({at, engine:invalid}, residents({models}, invalid), false, at).kind, 'check')
  }
  for (const backend of ['CPU','CUDA0','Vulkan1']) {
    const cpuOrGpu = {...engine,backend}
    const row = ggufState({at,engine:cpuOrGpu}, residents({models}, cpuOrGpu), false, at)
    assert.equal(row.kind, 'release')
    assert.equal(row.model.name, models[0].name)
    assert.equal(row.model.backend, backend)
  }
  const live = {id:'e'.repeat(64),generation:'1'.repeat(32)}
  const status = {...ready, live, model:'Resident Basalt'}
  const owned = residents({models}, null, status)
  const managedLink = {...manual,managed:true}
  for (const connection of [undefined, manual, managedLink]) {
    const resident = basaltState({...s, connection, managedBusy:true}, {status}, owned)
    assert.equal(resident.kind, 'release')
    assert.equal(resident.model.id, live.id)
  }
  assert.equal(basaltState(s, {status:idle}).kind, 'clear')
  assert.equal(basaltState({...s,connection:manual}, {}).kind, 'clear')
  assert.equal(basaltState({...s,connection:managedLink}, {status:idle}).kind, 'check')
  assert.equal(basaltState({...s,managedBusy:true}, {status:idle}).kind, 'check')
  assert.equal(basaltState(s, {status:ready}).kind, 'check')
  assert.equal(basaltState(s, {status}).kind, 'check', 'A retired Basalt row cannot authorize a load')
  assert.equal(basaltState(s, {status,stale:true}, owned).kind, 'check')
  for (const state of ['starting','stopping'])
    assert.equal(basaltState(s, {status:{...idle,state}}).kind, 'wait')
  for (const update of [{reading:true}, {action:'start'}, {action:'stop'}])
    assert.equal(basaltState(s, {status,...update}, owned).kind, 'wait')
}
// A remembered transition is local to this profile and project. A model name,
// a repeated refresh or a late decision from another service is not consent.
const original = {profile:{id:'main'}, project:'a', chat:'first', projects:[{id:'a'},{id:'b'}], settings:{model:'gguf'}}
const alternate = {...original, project:'b', chat:'second'}
const manager = {...manual, id:'first', managed:true, model:'Sample'}
function update(state) {
  observeChatService(state)
  return pendingSwitch(state)
}
assert.equal(update(original),undefined)
assert.equal(update({...original,connection:manager}),undefined)
const decision = update(original)
assert.equal(decision.managed,true)
assert.equal(update(alternate),undefined)
assert.equal(update({...alternate,connection:manual}),undefined)
const elsewhere = update(alternate)
assert.equal(elsewhere.managed,false)
assert.equal(update(original),decision)
acceptChoice(original,elsewhere,'gguf')
acceptChoice(original,decision,'other-gguf')
assert.equal(update(original),decision)
assert.equal(update({...original,connection:manager}),undefined)
const replacement = update(original)
assert.notEqual(replacement,decision)
acceptChoice(original,decision,'gguf')
assert.equal(update(original),replacement)
acceptChoice(original,replacement,'gguf')
assert.equal(update(original),undefined)
assert.equal(update(alternate),elsewhere)
assert.equal(update({...alternate,personalProfile:true}),undefined)
assert.equal(update({...alternate,personalProfile:true,connection:manager}),undefined)
assert.equal(update({...alternate,profile:{id:'other'},personalProfile:true}),undefined)
assert.equal(update({...original,connection:manager}),undefined)
assert.equal(update({...original,restored:true}),undefined)
console.log('PASS managed model boundaries, scoped chat decisions, distinct services, native VRAM estimate and stop availability')

// A managed engine stopped before the app was closed. Never reconstruct
// its identity from a filename, a saved plan or another project's preference.
const prior = {ticket:'0'.repeat(32), model:'a'.repeat(64)}
const reopened = {...original, personalProfile:true, previousManaged:prior}
const persisted = update(reopened)
assert.equal(persisted.managed, true)
assert.equal(persisted.engine, 'Basalt')
assert.equal(persisted.ticket, prior.ticket)
assert.equal(persisted.model, prior.model)
assert.equal(update({...reopened, previousManaged:{...prior}}), persisted)
assert.deepEqual(confirmedFields(persisted, 'gguf'), {confirmedManagedTicket:prior.ticket, model:'gguf'})
assert.deepEqual(confirmedFields(undefined, 'gguf'), {})
assert.deepEqual(confirmedFields(elsewhere, 'gguf'), {})
// Changing the service invalidates a delayed permission even if the same
// managed file remains selected. Navigation and a stale choice consume nothing.
assert.equal(update({...reopened, connection:manager}), undefined)
const detached = update(reopened)
assert.notEqual(detached, persisted)
const replaced = {...reopened, previousManaged:{...prior, ticket:'f'.repeat(32)}}
const guard = update(replaced)
assert.notEqual(guard, detached)
acceptChoice(replaced, detached, 'gguf')
assert.equal(update(replaced), guard)
assert.equal(update({...alternate, personalProfile:true}), undefined)
assert.equal(update(replaced), guard)
assert.equal(update({...replaced, previousManaged:undefined}), undefined)
assert.equal(update(original), undefined)
assert.equal(update(reopened).ticket, prior.ticket)
assert.equal(update({...reopened, connection:manual, previousManaged:undefined}), undefined)
assert.equal(update(reopened).managed, true)
assert.equal(update({...original,restored:true}), undefined)
console.log('PASS profile-scoped return from Basalt, matching send tickets and fresh reconnection')
