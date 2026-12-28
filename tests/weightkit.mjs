// In-memory UI plans only. No IPC, browser, network or file transfer.
import assert from 'node:assert/strict'
import test from 'node:test'
import {approvalKey,checkResult,compatible,missingActions,review,rowsFor} from '../src/studio/weightkit/plan.ts'

function fixture(video=true) {
  const folders = video ? ['diffusion_models','text_encoders','vae'] : ['checkpoints']
  const files = folders.map((folder,i) => ({
    folder,name:'test-'+i+'.safetensors',sha256:String(i+1).repeat(64),bytes:100+i,
  }))
  const repo = video ? 'Comfy-Org/Wan-2.1' : 'Comfy-Org/stable-diffusion-1.5'
  const revision = 'a'.repeat(40)
  const recipe = {recipe:video ? 'wan21.1' : 'sd15.1',files,repository:repo,revision,
    license:video ? 'Apache-2.0' : 'CreativeML Open RAIL-M'}
  const url = 'https://huggingface.co/'+repo
  const source = {
    repo,revision,recipe:recipe.recipe,page:url+'/tree/'+revision,
    license:video ? 'https://www.apache.org/licenses/LICENSE-2.0'
      : 'https://huggingface.co/spaces/CompVis/stable-diffusion-license',
    files:files.map(w => {
      const file = video ? 'split_files/'+w.folder+'/'+w.name : w.name
      return {id:w.sha256,file,bytes:w.bytes,page:url+'/blob/'+revision+'/'+file}
    }),
  }
  const transfers = files.map(w => ({
    id:w.sha256,size:w.bytes,done:w.bytes,updated:1,state:'done',
    meta:{id:w.sha256,bytes:w.bytes,external:true,container:'Safetensors'},
  }))
  return {source,recipe,transfers,ids:files.map(w => w.sha256)}
}

test('only both pinned Comfy-Org shapes with exact file bytes and paths are displayed', () => {
  for (const video of [true,false]) {
    const {source,recipe} = fixture(video)
    assert.ok(compatible(recipe,source))
    assert.equal(compatible({...recipe,repository:'other/model'},source),false)
    assert.equal(compatible({...recipe,revision:'b'.repeat(40)},source),false)
    assert.equal(compatible({...recipe,license:'Other'},source),false)
    for (const change of [
      x => {x.repo = 'other/model'}, x => {x.license = 'https://example.invalid'},
      x => {x.revision = 'main'}, x => {x.page += '?redirect'},
      x => {x.files[0].file = '../wrong'}, x => {x.files[0].bytes++},
      x => {x.files[0].id = 'b'.repeat(64)}, x => {x.files[0].page = 'file:///path'},
      x => {x.files.pop()},
    ]) {
      const changed = structuredClone(source)
      change(changed)
      assert.equal(compatible(recipe,changed),false)
    }
  }
})

test('queue excludes active jobs and completed copies', () => {
  const {recipe,transfers} = fixture()
  assert.ok(rowsFor(recipe,[],'queue').every(r => r.selectable))
  for (const state of ['running','queued','checking','done','unknown']) {
    const jobs = transfers.map(t => ({...t,state}))
    assert.ok(rowsFor(recipe,jobs,'queue').every(r => !r.selectable))
  }
  for (const state of ['paused','error','cancelled','removed']) {
    const jobs = transfers.map(t => ({...t,state}))
    assert.ok(rowsFor(recipe,jobs,'queue').every(r => r.selectable))
  }
})

test('copy is limited to complete managed safetensors entries with the exact byte count', () => {
  const {recipe,transfers} = fixture()
  assert.ok(rowsFor(recipe,transfers,'copy').every(r => r.selectable))
  const first = transfers[0]
  for (const bad of [
    {...first,done:first.done-1},
    {...first,meta:{...first.meta,id:'a'.repeat(64)}},
    {...first,meta:{...first.meta,bytes:first.size-1}},
  ]) assert.equal(rowsFor(recipe,[bad],'copy')[0].selectable,false)
  assert.equal(rowsFor(recipe,[first,first],'copy')[0].selectable,false)
  transfers[0].state='running'
  transfers[1].meta.external=false
  transfers[2].size++
  assert.ok(rowsFor(recipe,transfers,'copy').every(r => !r.selectable))
})

test('consent binds the action, selection, total and revision and expires on a transfer change', () => {
  const {recipe,source,transfers,ids} = fixture()
  const all = rowsFor(recipe,[],'queue')
  const plan = review(source,'queue',all,[ids[2],ids[0]])
  assert.deepEqual(plan.files,[ids[0],ids[2]])
  assert.equal(plan.bytes,202)
  assert.ok(plan.key)
  assert.notEqual(plan.key,review(source,'copy',rowsFor(recipe,transfers,'copy'),plan.files).key)
  assert.notEqual(plan.key,review(source,'queue',all,ids).key)
  assert.notEqual(plan.key,review({...source,revision:'b'.repeat(40)},'queue',all,plan.files).key)
  const changed = rowsFor(recipe,[transfers[0]],'queue')
  assert.equal(review(source,'queue',changed,plan.files).key,'')
  for (const invalid of [[],[ids[0],ids[0]],['unknown'],[ids[0],'unknown']])
    assert.equal(review(source,'queue',all,invalid).key,'')
})

test('weight approval binds the project, privacy, selected transfer version and active queue', () => {
  const {recipe,source,transfers,ids} = fixture()
  const base = {project:'alpha',paused:false,stopped:false,profile:{offline:false},downloads:{active:[],waiting:[]}}
  const signature = (state,mode='copy',jobs=transfers) =>
    approvalKey(state,'alpha',mode,review(source,mode,rowsFor(recipe,jobs,mode),[ids[0]]))
  const valid = signature(base)
  assert.ok(valid)
  for (const patch of [
    {project:'beta'}, {paused:true}, {stopped:true},
    {downloads:{active:[ids[0]],waiting:[]}}, {downloads:{active:[],waiting:[ids[0]]}},
  ]) assert.equal(signature({...base,...patch}),'')
  const offline = {...base,profile:{offline:true}}
  assert.ok(signature(offline), 'offline copy remains possible after a fresh review')
  assert.notEqual(signature(offline),valid)
  assert.equal(signature(offline,'queue',[]),'')
  const waiting = {...transfers[0],state:'paused',done:0}
  const retry = signature(base,'queue',[waiting])
  assert.ok(retry)
  assert.notEqual(signature(base,'queue',[{...waiting,state:'error'}]),retry)
  assert.notEqual(signature(base,'queue',[{...waiting,updated:2}]),retry)
  transfers[1].updated++
  assert.equal(signature(base),valid,'another transfer does not invalidate this review')
  transfers[0].updated++
  assert.notEqual(signature(base),valid)
})

test('a folder report accounts for every selected digest exactly once', () => {
  const {recipe,ids} = fixture()
  const report = {present:[ids[0]],missing:[ids[1]],conflict:[ids[2]]}
  assert.ok(checkResult(report,recipe))
  assert.equal(checkResult({...report,present:[ids[1]]},recipe),false)
  assert.equal(checkResult({...report,missing:[]},recipe),false)
  assert.equal(checkResult({...report,conflict:null},recipe),false)
  assert.equal(checkResult({...report,missing:['unknown']},recipe),false)
})

test('a checked Wan folder with two present files offers only the cached third file for local copy', () => {
  const {recipe,source,transfers,ids} = fixture()
  const checked = {present:ids.slice(0,2),missing:[ids[2]],conflict:[]}
  const downloads = {active:[],waiting:[]}
  const cached = [transfers[2]]
  for (const mode of ['queue','copy']) {
    const actions = missingActions(rowsFor(recipe,cached,mode),checked,downloads)
    assert.deepEqual(actions,{copy:[ids[2]],queue:[],inspect:[]})
    const plan = review(source,'copy',rowsFor(recipe,cached,'copy'),actions.copy)
    assert.equal(plan.bytes,recipe.files[2].bytes)
    assert.ok(plan.key)
    assert.equal(review(source,'queue',rowsFor(recipe,cached,'queue'),actions.copy).key,'')
  }
})

test('missing files are split by action as transfers change and never include conflicts', () => {
  const {recipe,transfers,ids} = fixture()
  const checked = {present:[],missing:[ids[0],ids[2]],conflict:[ids[1]]}
  const downloads = {active:[],waiting:[]}
  const actions = (jobs,patch={}) => missingActions(rowsFor(recipe,jobs,'copy'),checked,{...downloads,...patch})
  const ready = [transfers[1],transfers[2]]
  assert.deepEqual(actions(ready),{copy:[ids[2]],queue:[ids[0]],inspect:[]})
  assert.deepEqual(actions(ready,{active:[ids[2]],waiting:[ids[0]]}),{copy:[],queue:[],inspect:[ids[0],ids[2]]})
  assert.deepEqual(actions([{...transfers[0],state:'running'},...ready]),{copy:[ids[2]],queue:[],inspect:[ids[0]]})
  assert.deepEqual(actions(transfers),{copy:[ids[0],ids[2]],queue:[],inspect:[]})
  assert.deepEqual(actions([transfers[2],transfers[2]]),{copy:[],queue:[ids[0]],inspect:[ids[2]]})
  assert.deepEqual(actions([{...transfers[2],done:1}]),{copy:[],queue:[ids[0]],inspect:[ids[2]]})
})

test('a checked single-file model can switch between cache and download without suggesting verified files', () => {
  const {recipe,transfers,ids} = fixture(false)
  const downloads = {active:[],waiting:[]}
  const checked = {present:[],missing:ids,conflict:[]}
  const queue = rowsFor(recipe,[],'copy')
  const copy = rowsFor(recipe,transfers,'queue')
  assert.deepEqual(missingActions(queue,checked,downloads),{copy:[],queue:ids,inspect:[]})
  assert.deepEqual(missingActions(copy,checked,downloads),{copy:ids,queue:[],inspect:[]})
  for (const rows of [queue,copy]) {
    const result = missingActions(rows,{present:ids,missing:[],conflict:[]},downloads)
    assert.deepEqual(result,{copy:[],queue:[],inspect:[]})
  }
})
