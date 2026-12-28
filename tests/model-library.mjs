// Isolated state only. No disk discovery, network, bridge, engine or GPU.
import { strict as assert } from 'node:assert'
import { checkedInventory, currentInventory, engineChoices, fileIssue, hasOmniReceipt, installingRuntime, library,
  managedTarget, matchesModel, omniRuntimeState, visionRepairs } from '../src/model-library/logic.ts'
import { labeledModels, modelNames } from '../src/model-library/labels.ts'
import {
  audioParent, audioParts, componentFile, componentGroup, inspectAudio, partialSpeech, remainingAudio, removedComponents,
} from '../src/model-library/component-files.ts'
import { voiceAssets } from '../src/setup/voice-kit.ts'
import { filterDownloads } from '../src/DownloadsHistory.ts'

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
const reviewed = '1cd86afb9a95c410a6038ab3b40d8b578c892266'
for (const [t,bytes] of [[qwen,2_497_281_664],[projector,836_180_256]]) {
  t.done = t.size = bytes
  Object.assign(t.meta,{bytes,license:'apache-2.0',revision:reviewed})
}
const omni = transfer('cd605c0633d50be46dba060a763840a065b00bcf9d7ab47e8753e91428109357',
  'ONNX', 'icon_detect/model.onnx', {repo: 'hjc4869/OmniParser-v2.0-ONNX'})
const vision = {models: [{...text, id: qwen.id, bytes:qwen.size}], catalog: [], transfers: [qwen, projector, omni]}
assert.equal(hasOmniReceipt(omni),true)
for(const row of [projector,{...omni,state:'removed'},{...omni,done:1},{...omni,meta:{...omni.meta,blocked:'blocked'}},
  ...Object.entries({file:'fixture.onnx',origin:'vendor',container:'GGUF',repo:'another/repo'}).map(([field,value])=>
    ({...omni,meta:{...omni.meta,[field]:value}}))]){
  assert.equal(hasOmniReceipt(row),false)
}
assert.equal(omniRuntimeState({installed:{python:{version:'3.13'}}}),'missing')
assert.equal(omniRuntimeState({installed:{omnivision:{version:'2'}}}),'installed')
assert.equal(omniRuntimeState({installed:{omnivision:{hash:'a'.repeat(64)}}}),'installed')
for (const visionIssue of ['blocked','script','damaged']) {
  for (const installed of [{},{omnivision:{version:'2'}}]) {
    assert.equal(omniRuntimeState({installed,visionIssue}),'unknown')
  }
}
// A card mounted during setup gets one new read when the matching
// installation settles, even if the transfer list never changes again.
for (const [model, relevant] of [
  ['whisper-tiny',['whisper','whisper-engine','voice-kit']],
  ['whisper-turbo',['whisper','whisper-engine','voice-kit']],
  ['voice-kit',['voice-kit']],
  ['omnivision',['omnivision']],
]) {
  for (const code of ['whisper','whisper-engine','voice-kit','omnivision','basalt']) {
    const plan = {code,scope:{profile:'a'}}
    const active = relevant.includes(code)
    assert.equal(installingRuntime({plan},'b',model),false)
    for (const finished of ['failed','success']) {
      const observed = [{plan,work:{phase:'download'}},{plan,work:{phase:'verify'}},{plan,finished},undefined]
        .map(task => installingRuntime(task,'a',model))
      assert.deepEqual(observed,[active,active,false,false])
    }
  }
}
for(const value of [undefined,{},null,{installed:null},{installed:[]},{installed:{omnivision:null}},
  {installed:{omnivision:{}}},{installed:{omnivision:{hash:'bad'}}}]){
  assert.equal(omniRuntimeState(value),'unknown')
}
assert.deepEqual(library(vision).map(i => i.kind), ['chat', 'general', 'hud'])
assert.equal(library(vision)[0].vision, true)
assert.deepEqual(library(vision).slice(0,2).map(row=>row.qwenPair),['paired','paired'])
// A hidden interrupted transfer must not replace the registered chat row.
{
  const pending = {...qwen,meta:{...qwen.meta,blocked:''},state:'cancelled',done:0,historyEntry:null}
  const offer = {id:qwen.id,updated:pending.updated,registered:true}
  const entry = (base,inventory = {missing:[],recoverable:[offer]}) =>
    library({...vision,transfers:[base,projector,omni]},inventory)[0]
  for (const base of [pending,{...pending,state:'removed'},{...pending,state:'paused',done:qwen.size},
    {...pending,state:'error',done:123},{...pending,state:'done',done:qwen.size-1}]) {
    const row = entry(base)
    assert.equal(row.kind,'chat')
    assert.equal(row.model,vision.models[0])
    assert.equal(row.vision,false)
    assert.equal(row.qwenReceipt,base)
    assert.equal(row.recoverable,true)
    assert.equal(base.historyEntry,null)
  }
  for (const recoverable of [[],[{...offer,updated:offer.updated+1}],[{...offer,registered:false}],
    [{...offer,registered:undefined,published:true}]]) {
    const row = entry(pending,{missing:[],recoverable})
    assert.equal(row.kind,'chat')
    assert.equal(row.recoverable,false)
  }
  for (const rejected of [qwen,{...pending,done:1},{...pending,updated:0},
    {...pending,state:'removed',done:1},{...pending,state:'running'},
    ...[{file:'other.gguf'},{revision:'f'.repeat(40)},{blocked:'unsafe'},{weightkit:true},
      {license:'other'},{component:'package'},{ticket:'temporary'},{external:true}]
      .map(fields=>({...pending,meta:{...pending.meta,...fields}}))]) {
    assert.equal(entry(rejected).qwenReceipt,undefined)
    assert.equal(entry(rejected).kind,'chat')
  }
  assert.equal(entry(pending,{missing:[qwen.id],recoverable:[offer]}).recoverable,false)
  assert.equal(library({...vision,models:[],transfers:[pending]}, {missing:[],recoverable:[offer]}).length,0)
}
// An explicit local check describes one set of files. A cancelled GGUF
// removed later must not keep its recoverable count or block setup.
{
  const text = {...qwen,meta:{...qwen.meta,blocked:''},state:'cancelled',done:0}
  const removed = {...text,state:'removed'}
  const active = {...vision,transfers:[text,projector,omni]}
  const cleared = {...active,models:[],transfers:[removed,projector,omni]}
  const recovered = {id:qwen.id,updated:qwen.updated,registered:true}
  const findings = checkedInventory(active, {missing:[omni.id],recoverable:[recovered]})
  const changedHistory = {...active,transfers:active.transfers.map(t=>({...t, historyEntry:45}))}
  assert.deepEqual(currentInventory(changedHistory,findings).recoverable,[recovered])
  const report = currentInventory(cleared,findings)
  assert.deepEqual(report.recoverable,[])
  assert.deepEqual(report.missing,[omni.id])
  assert.equal(library(cleared,report)[0].qwenPair,'needsModel')
  assert.equal(library({...active,transfers:cleared.transfers})[0].qwenPair,'check')
  for (const stale of [{...removed,done:1},{...removed,state:'paused'},{...removed,updated:0},
    {...removed,meta:{...removed.meta,revision:'b'.repeat(40)}},{...removed,meta:{...removed.meta,blocked:'unsafe'}}]) {
    assert.equal(library({...cleared,transfers:[stale,projector]})[0].qwenPair,'check')
  }
  const before = checkedInventory(vision,{missing:[qwen.id],missingSecondary:[qwen.id],unchecked:[omni.id],
    recoverable:[],restoreVision:[{id:projector.id,kind:'qwen',updated:projector.updated}]})
  const after = currentInventory(cleared,before)
  assert.equal(fileIssue(before,qwen.id),'File non raggiungibile')
  assert.equal(fileIssue(before,omni.id),'File non controllato')
  assert.equal(fileIssue(after,qwen.id),'')
  assert.equal(fileIssue(undefined,qwen.id),'')
  const changedSource = {...vision,transfers:[qwen,projector,{...omni,meta:{...omni.meta,origin:'other'}}]}
  assert.equal(fileIssue(currentInventory(changedSource,before),omni.id),'')
  assert.equal(fileIssue(currentInventory(changedSource,before),qwen.id),'File non raggiungibile')
  assert.deepEqual(after.missing,[])
  assert.deepEqual(after.missingSecondary,[])
  assert.deepEqual(after.restoreVision,[])
  assert.deepEqual(after.unchecked,[omni.id])
  const newer = {...vision,transfers:[qwen,projector,{...omni,updated:omni.updated+1}]}
  assert.deepEqual(currentInventory(newer,before).unchecked,[])
  const reinstalled = {...vision,models:vision.models.map(m => ({...m,installed:123456}))}
  assert.equal(fileIssue(currentInventory(reinstalled,before),qwen.id),'')
  assert.equal(fileIssue(currentInventory(reinstalled,before),omni.id),'File non controllato')
}
{
  const removed = {...omni,state:'removed',done:0}
  const changed = {...vision,transfers:[qwen,projector,removed]}
  const clean = {missing:[], recoverable:[]}
  const previous = currentInventory(changed,checkedInventory(vision,clean))
  assert.deepEqual(visionRepairs(changed,previous).map(r=>r.id),[omni.id])
  // An inspected removal without a matching offer must not gain a shortcut.
  const reviewed = currentInventory(changed,checkedInventory(changed,clean))
  assert.deepEqual(visionRepairs(changed,reviewed),[])
  const offer = {id:omni.id,kind:'omni',file:omni.meta.file,repo:omni.meta.repo,revision:omni.meta.revision,
    license:omni.meta.license,bytes:omni.size,updated:omni.updated}
  assert.deepEqual(visionRepairs(changed,{...reviewed,restoreVision:[{...offer,updated:0}]}),[])
  assert.equal(visionRepairs(changed,{...reviewed,restoreVision:[offer]}).length,1)
}
// New setup is available only for the exact revision in Components. A pair
// already installed on an older matching revision can still enter review.
{
  const pair = (transfers, inventory) => library({...vision,transfers},inventory)[0].qwenPair
  const patch = (t,fields) => ({...t,meta:{...t.meta,...fields}})
  const older = t => patch(t,{revision:'b'.repeat(40)})
  assert.equal(pair([qwen]),'needsProjector')
  assert.equal(pair([older(qwen),older(projector)]),'paired')
  assert.equal(pair([older(qwen)]),'check')
  assert.equal(pair([qwen,older(projector)]),'check')
  assert.equal(pair([qwen,{...projector,state:'removed',done:0}]),'check')
  assert.equal(pair([qwen,projector,projector]),'check')
  assert.equal(pair([qwen,projector],{missing:[],unchecked:[qwen.id],recoverable:[]}),'check')
  assert.equal(pair([qwen],{missing:[qwen.id],recoverable:[]}),'check')
  assert.equal(pair([]),'check')
  for(const mismatch of [{origin:'vendor'},{license:'unknown'},{container:'text'},{file:'another.gguf'},
    {external:true},{repo:'example/other'},{ticket:'unreviewed'},{bytes:1},{weightkit:true},{blocked:'unsafe'}]){
    assert.equal(pair([patch(qwen,mismatch)]),'check')
  }
  const similar = library({models:[{...text,name:qwen.meta.file}],catalog:[qwen.meta],transfers:[gguf]})
  assert.equal(similar[0].qwenPair,undefined)
  const alone = library({models:[],catalog:[],transfers:[projector]})
  assert.equal(alone[0].qwenPair,'needsModel')
  assert.equal(library({...vision,models:[]}).find(row=>row.id===projector.id).qwenPair,'check')
}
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
{
  const kit = voiceAssets.map((code, index) => {
    const name = code === 'voice-kit' ? 'Whisper Turbo + Kokoro 82M' :
      code === 'whisper-turbo' ? 'Whisper Large v3 Turbo' : code
    const format = code === 'whisper-turbo' ? 'GGML' : code === 'voice-kit' ? 'ONNX' : 'BIN'
    return transfer((1000+index).toString(16).padStart(64,'0'), format, code + '.bin',
      {name,code,component:'package',origin:'vendor',external:false})
  })
  const all = [voice, ...kit, memory, runtime]
  const by = code => kit.find(t => t.meta.code === code)
  const kokoro = by('voice-kit'), turbo = by('whisper-turbo'), cli = by('whisper'), sara = by('kokoro-if-sara')
  const inventory = {items: kit.map(t => t.meta), stage:'', groups:{}, installed:{
    'voice-kit':{version:kokoro.meta.revision, hash:'d'.repeat(64)},
  }}
  const rows = library({models:[],catalog:[],transfers:all})
  const speakers = rows.find(row=>row.id === kokoro.id)
  assert.equal(speakers.name,'Kokoro 82M')
  assert.deepEqual(rows.map(row=>row.id),[voice.id,kokoro.id,turbo.id,memory.id])
  assert.equal(speakers.audio.length,8)
  assert.deepEqual(rows.filter(r=>matchesModel(r,'Whisper Turbo')).map(r=>r.id),[turbo.id])
  assert.deepEqual(rows.filter(r=>matchesModel(r,'Sara')).map(r=>r.id),[kokoro.id])
  assert.equal(matchesModel(speakers,'tts'),true)
  assert.equal(matchesModel(speakers,'STT'),false)
  assert.equal(audioParent(sara.id,rows),kokoro.id)
  assert.equal(audioParent(kokoro.id,rows),kokoro.id)
  assert.equal(remainingAudio(all, rows).length,0)
  assert.deepEqual(engineChoices(all),[])
  assert.equal(filterDownloads(all,'whisper','','').some(t=>t.id===kokoro.id),false)
  assert.deepEqual(filterDownloads(all,'whisper large','',''),[turbo])
  assert.deepEqual(filterDownloads(all,'kokoro 82m','',''),[kokoro])
  assert.equal(componentGroup('whisper-tiny',all),'whisper')
  assert.equal(componentGroup('whisper',[voice,cli]),'whisper')
  assert.equal(componentGroup('whisper',all),'whisper')
  assert.equal(componentGroup('whisper',[turbo,cli]),'voice-kit')
  for (const issue of ['missing','blocked']) {
    assert.equal(componentGroup('whisper-turbo',[turbo],issue),'whisper')
    assert.equal(componentGroup('whisper-tiny',all,issue),'whisper')
    assert.equal(componentGroup('voice-kit',all,issue),'voice-kit')
    const inv = {...inventory,whisperRepair:issue}
    for (const transfers of [[turbo],[turbo,cli]]) {
      assert.equal(inspectAudio(turbo,audioParts('whisper-turbo',transfers),inv),issue === 'missing' ? 'repair' : 'check')
    }
  }
  assert.equal(componentGroup('recall-e5',all),'recall-e5')
  assert.equal(componentGroup('python',all),undefined)
  for(const entry of kit) {
    assert.equal(componentFile(entry.meta),entry.meta.code)
    assert.equal(componentGroup(entry.meta.code, kit),'voice-kit')
  }
  for(const patch of [{code:'kokoro-unknown'}, {code:'python'}, {code:'espeak-ng'}, {code:'omnivision'},
    {code:'basalt'}, {code:'cuda'}, {external:true}, {origin:'hf'}, {component:'cuda'}, {weightkit:true},
    {ticket:'online'}, {blocked:'invalid'}, {id:'bogus'}]){
    assert.equal(componentFile({...kokoro.meta,...patch}),undefined)
  }
  const check = (files,inv=inventory) => inspectAudio(kokoro,files,inv)
  assert.equal(check(speakers.audio),'available')
  assert.equal(check(speakers.audio,{...inventory,installed:{}}),'setup')
  assert.equal(check(speakers.audio,{...inventory,installed:{'voice-kit':{hash:'bad'}}}),'check')
  assert.equal(check(speakers.audio,{...inventory,items:[...inventory.items,sara.meta]}),'check')
  assert.equal(check(speakers.audio,{...inventory,packageIssues:{[sara.id]:{kind:'missing',updated:sara.updated}}}),'partial')
  assert.equal(check(speakers.audio,{...inventory,packageIssues:{[sara.id]:{kind:'missing',updated:sara.updated-1}}}),'available')
  assert.equal(check(audioParts('voice-kit',all,{missing:[],unchecked:[sara.id]})),'check')
  assert.equal(check(audioParts('voice-kit',all,{missing:[sara.id]})),'partial')
  assert.equal(check(audioParts('voice-kit',all.filter(t=>t!==sara))),'partial')
  const lexicon=by('kokoro-lexicon'), french=by('kokoro-ff-siwis')
  const noFrench=all.filter(t=>t!==french)
  const one=all.filter(t=>!t.meta.code.startsWith('kokoro-')||t===sara||t===lexicon)
  assert.equal(partialSpeech(inventory,noFrench),true)
  assert.equal(partialSpeech(inventory,one),true)
  assert.equal(partialSpeech(inventory,all),false)
  assert.equal(partialSpeech(inventory,noFrench.filter(t=>t!==kokoro)),false)
  assert.equal(partialSpeech(inventory,[...noFrench,kokoro]),false)
  assert.equal(check(audioParts('voice-kit',one.filter(t=>t!==sara))),'repair')
  assert.equal(check(audioParts('voice-kit',noFrench.filter(t=>t!==lexicon))),'repair')
  assert.equal(check(audioParts('voice-kit',noFrench),{...inventory,installed:{}}),'setup')
  assert.equal(check(audioParts('voice-kit',noFrench),{...inventory,stage:'voice-kit'}),'check')
  assert.equal(check(audioParts('voice-kit',noFrench),{...inventory,items:inventory.items.filter(t=>t!==french.meta)}),'check')
  assert.equal(check(audioParts('voice-kit',noFrench),
    {...inventory,packageIssues:{[sara.id]:{kind:'blocked',updated:sara.updated}}}),'check')
  assert.equal(check(audioParts('voice-kit',noFrench.map(t=>t===sara?{...t,done:1}:t))),'check')
  assert.equal(check(audioParts('voice-kit',noFrench.map(t=>t===sara?{...t,meta:{...t.meta,blocked:'blocked'}}:t))),'check')
  assert.equal(check(audioParts('voice-kit',noFrench),
    {...inventory,packageIssues:{[french.id]:{kind:'blocked',updated:french.updated}}}),'check')
  assert.equal(check(audioParts('voice-kit',noFrench.map(t=>t===sara?{...t,meta:{...t.meta,revision:'old'}}:t))),'check')
  assert.equal(check(audioParts('voice-kit',noFrench),
    {...inventory,items:inventory.items.map(t=>t===french.meta?{...t,id:sara.id}:t)}),'check')
  assert.equal(check(audioParts('voice-kit',[...all,sara])),'check')
  assert.equal(inspectAudio(turbo,audioParts('whisper-turbo',[turbo,cli]),{...inventory,installed:{}}),'available')
  assert.equal(inspectAudio(turbo,audioParts('whisper-turbo',[turbo]),inventory),'repair')
  const removed = all.map(t=>t===kokoro||t===turbo?{...t,state:'removed',done:0}:t)
  const after = library({models:[],catalog:[],transfers:removed})
  assert.deepEqual(after.map(row=>row.id),[voice.id,memory.id])
  assert.equal(remainingAudio(removed, after).length,8)
  assert.deepEqual(removedComponents(removed),[{group:'voice-kit',name:'Kokoro 82M · Whisper Large v3 Turbo'}])
  assert.deepEqual(removedComponents([...removed,kokoro,turbo]),[])
  const gaps = library({models:[],catalog:[],transfers:all},{
    missing:[turbo.id,sara.id],unchecked:[kokoro.id],recoverable:[{id:sara.id,updated:sara.updated}],
    restorePackages:[{id:turbo.id,updated:turbo.updated}],
  })
  assert.equal(gaps.find(item=>item.id===turbo.id).missing,true)
  assert.equal(gaps.find(item=>item.id===kokoro.id).unchecked,true)
  assert.equal(gaps.some(item=>item.id===sara.id||item.recoverable||item.canRestorePackage),false)
}
console.log('PASS profile model discovery, history independence, engine choices, recovery and vision, voice, memory and Studio roles')
