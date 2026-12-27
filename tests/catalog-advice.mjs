// Pure decision tests with synthetic metadata. No app, IPC, storage or network.
import assert from 'node:assert/strict'
import test from 'node:test'
import {candidate,catalogTransfer,hostEstimate,samePackage} from '../src/catalog-advice.ts'

const model={
  id:'a'.repeat(64),repo:'example/model',revision:'b'.repeat(40),
  file:'one.Q4_K_M.gguf',container:'GGUF',quant:'Q4_K_M',bytes:400,external:false,
}
const weight={...model,file:'model.strata',container:'Strata',external:true}
const system={available:701,commitAvailable:701,memoryReserve4k:300,gpu:{total:99999,used:1}}

test('suggest a native file before a projector, split package or external Q4, but preserve explicit choice',()=>{
  const aux={...model,file:'mmproj.gguf',external:true}
  const split={...aux,file:'part-00001-of-00002.gguf'}
  const other={...model,file:'one.Q5_K_M.gguf',quant:'Q5_K_M'}
  const blocked={...model,blocked:'blocked'}
  const mixed=[weight,aux,split,other,model]
  assert.equal(candidate(mixed,''),model)
  assert.equal(candidate([weight,blocked,aux,other],''),other)
  assert.equal(candidate([weight,blocked],''),weight)
  assert.equal(candidate([weight,blocked],blocked.file),blocked)
  assert.equal(candidate(mixed,aux.file),aux)
  assert.equal(candidate(mixed,weight.file),weight)
  assert.equal(candidate([],model.file),undefined)
})

test('only cleared failures without a partial return to the download review',()=>{
  for(const file of [model,weight]){
    const failed={id:file.id,state:'error',meta:file,done:0,historyEntry:null}
    assert.equal(catalogTransfer(file,[failed]),undefined)
    for(const state of ['removed','cancelled']){
      assert.equal(catalogTransfer(file,[{...failed,state,historyEntry:3}]),undefined)
    }
    for(const edits of [{done:1},{historyEntry:4},{historyEntry:undefined},
      ...['checking','queued','running','paused','done'].map(state=>({state}))]){
      const keep={...failed,...edits}
      assert.equal(catalogTransfer(file,[{...keep,id:'other'},keep]),keep)
    }
  }
})

test('the 4K overhead comes from the native host, with strictly positive headroom on both counters',()=>{
  assert.deepEqual(hostEstimate(model,system),{required:700,state:'possible'})
  assert.deepEqual(hostEstimate(model,{...system,gpu:undefined}),{required:700,state:'possible'})
  assert.equal(hostEstimate(model,{...system,available:700}).state,'ram')
  assert.equal(hostEstimate(model,{...system,commitAvailable:700}).state,'commit')
  assert.equal(hostEstimate(model,{...system,memoryReserve4k:301}).state,'ram')
  assert.equal(hostEstimate(model,{...system,commitAvailable:0}).state,'commit')
  assert.equal(hostEstimate(model,{...system,available:0,commitAvailable:null}).state,'ram')
})

test('unknown memory never becomes a positive signal, even with ample free VRAM',()=>{
  assert.deepEqual(hostEstimate(model),{state:'unknown'})
  assert.equal(hostEstimate(model,{...system,commitAvailable:null}).state,'unknown')
  assert.equal(hostEstimate(model,{...system,available:NaN}).state,'unknown')
  for(const memoryReserve4k of [undefined,0,-1,Infinity,Number.MAX_SAFE_INTEGER]){
    assert.deepEqual(hostEstimate(model,{...system,memoryReserve4k}),{state:'unknown'})
  }
  assert.equal(hostEstimate({...model,container:undefined},system).state,'possible')
  for(const file of [weight,{...weight,container:'Basalt'},{...model,external:true},{...model,blocked:'blocked'},
    {...model,component:'cuda'},{...model,weightkit:true},{...model,file:'not-a-model.onnx'}]){
    assert.equal(hostEstimate(file,system),undefined)
  }
})

test('package actions stay tied to the exact completed revision and file, even if a digest repeats',()=>{
  const transfer={id:weight.id,state:'done',meta:weight}
  assert.equal(samePackage(weight,transfer),true)
  assert.equal(samePackage(weight,{...transfer,state:'paused'}),false)
  for(const edit of [{repo:'mirror/model'},{revision:'c'.repeat(40)},{file:'another.strata'},{container:'Basalt'},
    {id:'f'.repeat(64)},{component:'package'},{bytes:123},{external:false},{weightkit:true}]){
    assert.equal(samePackage(weight,{...transfer,meta:{...weight,...edit}}),false)
  }
  assert.equal(samePackage({...weight,blocked:'blocked'},transfer),false)
  assert.equal(samePackage(model,transfer),false)
})
