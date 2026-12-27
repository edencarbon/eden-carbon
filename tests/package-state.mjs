// Synthetic metadata only, no network, application, database or real files.
import assert from 'node:assert/strict'
import test from 'node:test'
import {packageProblem,packageState} from '../src/package-state.ts'

const pin=(code,n,bytes)=>({code,id:String(n).repeat(64),bytes,component:'package'})
const runtime=pin('whisper',1,20),weight=pin('whisper-tiny',2,80),memory=pin('recall-e5',3,90)
const items=[runtime,weight,memory]
const groups={whisper:['whisper','whisper-tiny'],'recall-e5':['recall-e5']}
const receipt=meta=>({meta,id:meta.id,state:'done',done:meta.bytes,size:meta.bytes,updated:5,historyEntry:null})
const transfers=items.map(receipt)
const missing={[weight.id]:{kind:'missing',updated:5}}
const status=(packageIssues,rows=transfers,group='whisper')=>
  packageState({items,groups,packageIssues},group,rows)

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
