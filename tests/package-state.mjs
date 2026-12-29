// Synthetic metadata only, no network, application, database or real files.
import assert from 'node:assert/strict'
import test from 'node:test'
import {cudaAvailability,packageProblem,packageState} from '../src/package-state.ts'
import {invalid,localPackageChecks,planSetup} from '../src/setup/plan.ts'
import {componentMatcher,dependencyMatch,setupAliases} from '../src/setup/find.ts'
import {memoryAccess,memoryRoute,offerMemory,takeMemory} from '../src/recall/access.ts'
import './setup-coordinator.mjs'
import './voice-kit.mjs'
import './package-check.mjs'
import './vision-setup.mjs'

const pin=(code,n,bytes)=>({code,id:String(n).repeat(64),bytes,component:'package',origin:'vendor',
  name:code,file:code+'.zip',repo:'fixture',revision:'v1',license:'test',
  source:'https://example.invalid/'+code,url:'https://example.invalid'})
const runtime=pin('whisper',1,20),weight=pin('whisper-tiny',2,80),memory=pin('recall-e5',3,90)
const items=[runtime,weight,memory]
const groups={whisper:['whisper','whisper-tiny'],'recall-e5':['recall-e5']}
const receipt=meta=>({meta,id:meta.id,state:'done',done:meta.bytes,size:meta.bytes,updated:5,historyEntry:null})
const transfers=items.map(receipt)
const missing={[weight.id]:{kind:'missing',updated:5}}
const status=(packageIssues,rows=transfers,group='whisper')=>
  packageState({items,groups,packageIssues},group,rows)

test('Windows requirements, voice, GPU variants and nested dependencies are searchable',()=>{
  for(const [section,terms] of Object.entries({
    windows:['VCRuntime','WebView2','Visual c++','vc redist','OCR','VC++','SAPI','TTS'],
    comfy:['intel xpu','ROCm','7-zip','Portable ComfyUI'],
    cuda:['13.5 cuda','NVIDIA llama.cpp'],whisper:['Voice','Voce','whisper tiny'],
    vision:['OmniVision','OmniParser','ONNX Runtime','HUD'],
    noca:['virtual desktop','desktop virtuali','OpenShell','WSL2'],
  }))for(const query of terms)assert.ok(componentMatcher(query)(setupAliases[section]),query)
  assert.ok(componentMatcher('memoire du projet')('Mémoire du projet'))
  assert.ok(dependencyMatch({items,groups},'whisper',componentMatcher('whisper-tiny')))
  assert.equal(dependencyMatch({items,groups},'recall-e5',componentMatcher('whisper-tiny')),false)
})

test('the E5 shortcut opens only the selected chat and never crosses projects, profiles or services',()=>{
  const s={profile:{id:'local'},project:'p',chat:'c',chats:[{id:'c',refs:[]}],settings:{model:'m'},notes:[{}]}
  assert.equal(memoryAccess({...s,notes:[{excluded:1},{archived:1}]}),'library')
  assert.equal(memoryAccess({...s,connection:{active:true,cloud:true}}),'connections')
  assert.equal(memoryAccess({...s,connection:{active:true,managed:true}}),'recall')
  assert.equal(memoryAccess({...s,chats:[{id:'c',refs:[{type:'provider',id:'old'}]}]}),'chat')
  const page={view:'chat',target:memoryRoute}
  for(const patch of [{profile:{id:'other'}},{project:'other'},{chat:'d'},{paused:true},{stopped:true},
    {settings:{model:'other'}},{connection:{id:'new',active:true}},{notes:[]}]){
    offerMemory(page,s)
    assert.equal(takeMemory(page,{...s,...patch}),false)
    assert.equal(takeMemory(page,s),false)
  }
  offerMemory(page,s)
  assert.equal(takeMemory({...page},s),false)
  assert.equal(takeMemory(page,s),true)
  assert.equal(takeMemory(page,s),false)
})

test('clearing history keeps physical packages and only missing destinations need repair',()=>{
  assert.equal(status().complete,true)
  const group=status(missing)
  assert.equal(group.complete,false)
  assert.equal(group.retry,true)
  assert.equal(group.blocked,false)
  assert.equal(group.done,20)
  assert.equal(group.size-group.done,weight.bytes)
  assert.deepEqual(group.missing,[weight])
  assert.equal(status(missing,transfers,'recall-e5').complete,true)
  assert.equal(status({[memory.id]:{kind:'missing',updated:5}},transfers,'recall-e5').done,0)
  assert.deepEqual(transfers,items.map(receipt))
})

test('inaccessible files and conflicting receipts must not authorize overwrites',()=>{
  const group=status({[weight.id]:{kind:'blocked',updated:5}})
  assert.equal(group.blocked,true)
  assert.equal(group.complete,false)
  assert.equal(group.retry,false)
  for(const change of [{meta:{...weight,component:undefined}},{meta:runtime},{size:81},{done:79}]){
    assert.equal(status({},[receipt(runtime),{...receipt(weight),...change}]).blocked,true)
  }
  assert.equal(status({},[], 'unknown'),undefined)
  assert.equal(packageState({items:[runtime],groups},'whisper',transfers),undefined)
})

const setupInput=rows=>({
  s:{profile:{id:'local'},project:'p',chat:'c',transfers:rows},
  inv:{items,groups,stage:'',installed:{}},diskFree:1e9,
})

test('the inventory and the setup plan reject the same ambiguous or mismatched receipts',()=>{
  const file=receipt(weight)
  const variants=[
    [file,{...file}],
    [{...file,state:'paused',done:file.size+1}],
    [{...file,state:'error',done:-1}],
    [{...file,updated:NaN}],
    [{...file,state:'unexpected'}],
  ]
  for(const field of ['code','revision','file','repo','source','license','url','bytes']){
    const meta={...weight,[field]:field==='bytes'?weight.bytes+1:'different'}
    for(const state of ['done','paused'])variants.push([{...file,state,meta}])
  }
  for(const rows of variants){
    const input=setupInput([receipt(runtime),...rows])
    const group=status({},input.s.transfers)
    assert.equal(group.blocked,true)
    assert.equal(group.complete,false)
    assert.equal(group.done,runtime.bytes)
    assert.throws(()=>planSetup('whisper',input),{message:invalid})
    assert.deepEqual(localPackageChecks(input.s,input.inv),[])
  }
})

test('zero bytes remaining still requires a check or resume after an interruption',()=>{
  for(const state of ['paused','error']){
    const input=setupInput([receipt(runtime),{...receipt(weight),state}])
    const group=status({},input.s.transfers)
    const plan=planSetup('whisper',input)
    assert.equal(group.size-group.done,0)
    assert.equal(group.complete,false)
    assert.equal(group.blocked,false)
    assert.deepEqual(group.missing,[weight])
    assert.equal(plan.bytes,0)
    assert.equal(plan.online,true)
    assert.equal(plan.files[1].ready,false)
    assert.deepEqual(localPackageChecks(input.s,input.inv).map(item=>item.pin),[weight])
  }
})

test('an old poll cannot mask a new transfer, its partial or a subsequent completion',()=>{
  for(const state of ['running','queued','checking','paused','error','cancelled','removed']){
    const group=status(missing,[receipt(runtime),{...receipt(weight),state,done:12}])
    assert.equal(group.retry,false)
    assert.equal(group.running,['running','queued','checking'].includes(state))
    assert.equal(group.done,['cancelled','removed'].includes(state)?20:32)
    assert.equal(group.complete,false)
  }
  const fresh=status(missing,[receipt(runtime),{...receipt(weight),updated:6}])
  assert.equal(fresh.complete,true)
  assert.equal(fresh.done,100)
  assert.equal(fresh.retry,false)
})

test('NOCA configuration waits for exactly the declared environment packages',()=>{
  const items=['ubuntu','noca','cosign'].map((name,i)=>pin(name,i+1,19))
  const inventory={items,groups:{noca:items.map(x=>x.code)}}
  const rows=items.map(receipt)
  assert.equal(packageState(inventory,'noca',rows).complete,true)
  for(const item of items){
    const packageIssues={[item.id]:{kind:'missing',updated:5}}
    const group=packageState({...inventory,packageIssues},'noca',rows)
    assert.equal(group.complete,false)
    assert.deepEqual(group.missing,[item])
  }
})

test('CUDA checks distinguish valid archives, stale file checks and different receipts',()=>{
  const archive={component:'cuda',id:'a'.repeat(64),bytes:250}
  const row=receipt(archive)
  const issues={[archive.id]:{kind:'missing',updated:row.updated}}
  assert.equal(packageProblem(archive,row,{}),undefined)
  assert.equal(packageProblem(archive,row,issues),'missing')
  assert.equal(packageProblem(archive,{...row,updated:row.updated+1},issues),undefined)
  assert.equal(packageProblem(archive,{...row,state:'queued'},issues),undefined)
  assert.equal(packageProblem(archive,{...row,meta:{...archive,component:'package'}}),'blocked')
  assert.equal(packageProblem(archive,{...row,meta:null}),'blocked')
})

test('a CUDA folder, a video card name or a Vulkan result cannot certify a working CUDA device',()=>{
  const cuda={id:'CUDA0',kind:'CUDA',name:'Synthetic NVIDIA'}
  const probe={cuda:true,items:[cuda],issues:[]}
  assert.equal(cudaAvailability(false,probe).state,'absent')
  assert.equal(cudaAvailability(true).state,'untested')
  assert.equal(cudaAvailability(true,{...probe,cuda:false}).state,'untested')
  for(const item of [{...cuda,id:'CPU',kind:'CPU'},{...cuda,kind:'Vulkan'},{...cuda,id:'Vulkan0'}]){
    assert.equal(cudaAvailability(true,{...probe,items:[item]}).state,'unavailable')
  }
  const issue='CUDA · verifica integrità, requisiti e driver in Componenti'
  assert.deepEqual(cudaAvailability(true,{...probe,issues:[issue]}),{state:'unavailable',issue})
  const result=cudaAvailability(true,{...probe,issues:['Vulkan · driver']})
  assert.equal(result.state,'ready')
  assert.deepEqual(result.devices,[cuda])
})
