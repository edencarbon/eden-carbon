// Isolated state only. No disk discovery, network, bridge, engine or GPU.
import { strict as assert } from 'node:assert'
import { engineChoices, hasOmniReceipt, library, managedTarget, matchesModel, omniRuntimeState } from '../src/model-library/logic.ts'
import { labeledModels, modelNames } from '../src/model-library/labels.ts'

// Equal display names must remain distinguishable after filtering and when
// two hashes share the first eight characters. Keep originals untouched.
{
  const left = Object.freeze({id:'cafe0000'+'1'.repeat(56), name:'Case A', bytes:42})
  const right = Object.freeze({id:'cafe0000'+'2'.repeat(56), name:'case  Ａ', bytes:42})
  const other = Object.freeze({id:'e'.repeat(64), name:'Only one', bytes:42})
  const models = Object.freeze([left,other,right])
  const rows = library({models,transfers:[],catalog:[]})
  const names = modelNames([...models].reverse())
  assert.deepEqual(rows.map(row=>row.name),['#cafe00001111 · Case A','Only one','#cafe00002222 · case  Ａ'])
  assert.deepEqual(rows.map(row=>row.name),models.map(m=>names.get(m.id)))
  assert.equal(rows[0].model,left)
  assert.deepEqual(rows.filter(row=>matchesModel(row,'#cafe00002222')).map(row=>row.id),[right.id])
  assert.deepEqual(rows.filter(row=>matchesModel(row,'case A')).map(row=>row.id),[left.id,right.id])
  assert.deepEqual(labeledModels(models).map(row=>row.name),rows.map(row=>row.name))
  assert.equal(labeledModels(models)[1],other)
  assert.equal(modelNames([left,other]).get(left.id),'Case A')
  assert.equal(left.name,'Case A')
  const last = {...left,id:left.id.slice(0,63)+'3'}
  assert.notEqual(modelNames([left,last]).get(left.id),modelNames([left,last]).get(last.id))
}

const transfer = (id, format, file, extra = {}) => ({
  id, size: 4000, done: 4000, updated: 20, state: 'done', historyEntry: null,
  meta: {id, format, container: format, bytes: 4000, name: file, file, external: true,
    origin: 'hf', repo: 'example/model', revision: '2'.repeat(40), ...extra},
})
const text = {id: '1'.repeat(64), name: 'Local chat', architecture: 'sample', bytes: 4000}
const gguf = transfer(text.id, 'GGUF', 'local-file.gguf', {external: false})
const basalt = transfer('2'.repeat(64), 'Basalt', 'folder/Muse-Glimmer-1.5-30B-Uncensored-gptq-NVFP4.basalt')
const strata = transfer('3'.repeat(64), 'Strata', 'weights.STRATA')
const orphan = transfer('4'.repeat(64), 'GGUF', 'missing.gguf', {external: false})
const partial = {...transfer('5'.repeat(64), 'Basalt', 'partial.basalt'), state: 'paused', done: 4}
const runtime = transfer('6'.repeat(64), 'Basalt', 'runtime.zip', {component: 'package', origin: 'vendor', code: 'basalt'})
const aux = transfer('7'.repeat(64), 'GGUF', 'mmproj-test.gguf')
const state = {models: [text], transfers: [gguf, basalt, strata, orphan, partial, runtime, aux], catalog: [gguf.meta]}
const items = library(state)
assert.deepEqual(items.map(i => [i.id, i.kind]), [
  [text.id, 'chat'], [basalt.id, 'engine'], [strata.id, 'engine'], [orphan.id, 'recover'], [aux.id, 'file'],
])
assert.ok(matchesModel(items[1], 'muse glimmer nvfp4'))
assert.ok(matchesModel(items[1], 'GLIMMER 1.5 Basalt GPTQ'))
assert.ok(matchesModel(items[0], 'local-file gguf'))
assert.ok(!matchesModel(items[0], 'basalt'))
assert.ok(!items[3].model && !items[4].model)
assert.ok(!library({...state, transfers: [{...gguf, state: 'removed'}]})[0].transfer)
assert.deepEqual(library({models: [], transfers: [], catalog: [gguf.meta]}), [])
assert.deepEqual(library({...state, transfers: [{...basalt, state: 'removed'}, {...strata, done: 0}]}).map(i => i.id), [text.id])

const managed = {choices: [{id: basalt.id, name: 'Glimmer', bytes: 4000}]}
assert.deepEqual(engineChoices(state.transfers, managed).map(e => [e.engine, e.managed]),
  [['Basalt', true], ['Strata', false]])
assert.equal(engineChoices(state.transfers, {choices: [{id: basalt.id, bytes: 4001}]})[0].managed, false)
assert.equal(managedTarget('managed:' + basalt.id), basalt.id)
for (const target of ['managed', 'managed:../../x', 'managed:' + 'a'.repeat(65), 'installed:' + basalt.id, 'managed:Glimmer']) {
  assert.equal(managedTarget(target), undefined)
}

const stale = {recoverable: [{id: partial.id, updated: 19}], missing: [text.id]}
assert.equal(library(state, stale).length, items.length)
assert.equal(library(state, stale)[0].missing, true)
const later = {...text, id: 'b'.repeat(64), name: 'Installed after the move'}
const moved = library({...state, models: [text, later]}, {
  missing: [text.id, later.id, basalt.id], missingSecondary: [text.id], recoverable: [],
})
assert.deepEqual(moved.filter(i => i.missingSecondary).map(i => i.id), [text.id])
assert.deepEqual(moved.filter(i => i.missing && !i.missingSecondary).map(i => i.id), [later.id, basalt.id])
assert.ok(!library(state, {missing: [], missingSecondary: [text.id], recoverable: []})[0].missingSecondary)
const restore = {missing: [basalt.id, strata.id, text.id, aux.id], recoverable: [],
  restorePackages: [basalt, strata, gguf, aux].map(t => ({id: t.id, updated: t.updated}))}
const offers = report => library(state, report).filter(i => i.canRestorePackage).map(i => i.id)
assert.deepEqual(offers(restore), [basalt.id, strata.id])
assert.deepEqual(offers({...restore, missing: []}), [])
assert.deepEqual(offers({...restore, unchecked: [strata.id]}), [basalt.id])
assert.deepEqual(offers({...restore, restorePackages: [{id: basalt.id, updated: 19}]}), [])
assert.deepEqual(offers({...restore, restorePackages: undefined}), [])
const inventory = {recoverable: [{id: partial.id, updated: 20}], missing: []}
const candidate = library(state, inventory).find(i => i.id === partial.id)
assert.ok(candidate.recoverable && !candidate.model)
assert.equal(candidate.kind, 'recover')
assert.ok(!library({...state, transfers: [{...partial, state: 'cancelled'}]}, inventory).some(i => i.id === partial.id))
const cancelled = {...partial, state: 'cancelled', done: 0}
const afterCancel = {...state, transfers: [cancelled]}
const verifiedFinal = {recoverable: [{id: partial.id, updated: 20, published: true}], missing: []}
assert.equal(library(afterCancel).length, 1)
assert.equal(library(afterCancel, inventory).length, 1)
assert.equal(library(afterCancel, verifiedFinal).at(-1).kind, 'recover')
assert.equal(library({...state, transfers: [{...cancelled, updated: 21}]}, verifiedFinal).length, 1)
assert.equal(library({...state, transfers: [{...cancelled, done: 4}]}, verifiedFinal).length, 1)
assert.equal(library({...state, transfers: [{...cancelled, state: 'removed'}]}, verifiedFinal).length, 1)

const repo = 'Qwen/Qwen3-VL-4B-Instruct-GGUF'
const qwen = transfer('66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a',
  'GGUF', 'Qwen3VL-4B-Instruct-Q4_K_M.gguf', {repo, external: false})
const projector = transfer('256f3a43bd4205ffef48d6b92715e1e70b5b0e9aef06522584967513a9985331',
  'GGUF', 'mmproj-Qwen3VL-4B-Instruct-F16.gguf', {repo})
const omni = transfer('cd605c0633d50be46dba060a763840a065b00bcf9d7ab47e8753e91428109357',
  'ONNX', 'icon_detect/model.onnx', {repo: 'hjc4869/OmniParser-v2.0-ONNX'})
const vision = {models: [{...text, id: qwen.id}], catalog: [], transfers: [qwen, projector, omni]}
assert.equal(hasOmniReceipt(omni),true)
for(const row of [projector,{...omni,state:'removed'},{...omni,done:1},{...omni,meta:{...omni.meta,blocked:'blocked'}},
  ...Object.entries({file:'fixture.onnx',origin:'vendor',container:'GGUF',repo:'another/repo'}).map(([field,value])=>
    ({...omni,meta:{...omni.meta,[field]:value}}))]){
  assert.equal(hasOmniReceipt(row),false)
}
assert.equal(omniRuntimeState({installed:{python:{version:'3.13'}}}),'missing')
assert.equal(omniRuntimeState({installed:{omnivision:{version:'2'}}}),'installed')
assert.equal(omniRuntimeState({installed:{omnivision:{hash:'a'.repeat(64)}}}),'installed')
for(const value of [undefined,{},null,{installed:null},{installed:[]},{installed:{omnivision:null}},
  {installed:{omnivision:{}}},{installed:{omnivision:{hash:'bad'}}}]){
  assert.equal(omniRuntimeState(value),'unknown')
}
assert.deepEqual(library(vision).map(i => i.kind), ['chat', 'general', 'hud'])
assert.equal(library(vision)[0].vision, true)
assert.equal(library(vision, {missing: [projector.id], recoverable: []})[0].vision, false)
assert.equal(library(vision, {unchecked: [projector.id], missing: [], recoverable: []})[0].vision, false)
assert.equal(library({...vision, transfers: [qwen, {...projector, meta: {...projector.meta, revision: '3'.repeat(40)}}]})[0].vision, false)
assert.equal(library({...vision, transfers: [qwen, {...omni, meta: {...omni.meta, repo: 'fixture/other'}}]})[1].kind, 'file')
const voice = transfer('8'.repeat(64), 'GGML', 'tiny.bin',
  {external: false, component: 'package', origin: 'vendor', code: 'whisper-tiny'})
const memory = transfer('9'.repeat(64), 'GGUF', 'embedding.gguf',
  {external: false, component: 'package', origin: 'vendor', code: 'recall-e5'})
const studio = transfer('a'.repeat(64), 'Safetensors', 'sd.safetensors', {weightkit: true})
const resources = {models: [], transfers: [voice, memory, studio, runtime], catalog: []}
const checked = library(resources, {missing: [voice.id, memory.id], unchecked: [studio.id], recoverable: []})
assert.deepEqual(checked.map(i => [i.kind, i.missing, i.unchecked]), [
  ['voice', true, false], ['memory', true, false], ['studio', false, true],
])
assert.ok(checked.every(i => !i.recoverable && !i.model))
assert.deepEqual(engineChoices(resources.transfers), [])
console.log('PASS profile model discovery, history independence, engine choices, recovery and vision, voice, memory and Studio roles')
