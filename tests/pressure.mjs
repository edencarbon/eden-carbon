// Static samples only. No OS queries, model files, timers or browser.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {assess,binarySize,counter,freshFor,memoryArgs,samplePeriodMs} from '../src/pressure/logic.ts'

const GiB=1024**3, model='a'.repeat(64), context=4096, required=6*GiB, at=1735689600000
const selection=()=>({
  project:'p',profile:{id:'local'},messages:[{text:'fixture'}],settings:{model,context,instructions:'fixture'},
  models:[{id:model,name:'Local model',bytes:5*GiB,context:8192,source:'fixture'}],
})
const sample=(state='ok')=>({
  at,engine:null,total:32*GiB,available:12*GiB,commitAvailable:9*GiB,commitLimit:48*GiB,
  memoryCheck:{model,context,required,state},
})

test('only the System page can request a local GGUF assessment',()=>{
  const s=selection()
  assert.deepEqual(memoryArgs('system',s),{memoryModel:model,memoryBytes:5*GiB,memoryContext:context})
  for(const view of ['home','chat','nodes','hub','connections','studio'])
    assert.deepEqual(memoryArgs(view,s),{})
  assert.deepEqual(memoryArgs('system',null),{})
  for(const connection of [{active:true},{pending:true}]){
    const connected={...s,connection}
    assert.deepEqual(memoryArgs('system',connected),{})
    assert.equal(assess(connected,sample(),true).state,'service')
  }
  for(const patch of [{models:[]},{settings:{model:'none',context}}]){
    assert.deepEqual(memoryArgs('system',{...s,...patch}),{})
    assert.equal(assess({...s,...patch},sample(),true).state,'choose')
  }
  for(const size of [0,-1,Infinity,8.5,NaN,Number.MAX_SAFE_INTEGER+1]){
    const malformed=selection()
    malformed.models[0].bytes=size
    assert.deepEqual(memoryArgs('system',malformed),{})
  }
  for(const value of [0,8193,Infinity,NaN,1.5]){
    const beyond=selection()
    beyond.settings.context=value
    assert.deepEqual(memoryArgs('system',beyond),{})
    assert.equal(assess(beyond,sample(),true).state,'invalid')
  }
  const invalid=selection()
  invalid.settings.model=invalid.models[0].id='unregistered'
  assert.deepEqual(memoryArgs('system',invalid),{})
})

test('exhaustion remains distinct from missing and contradictory counters',()=>{
  assert.deepEqual(counter(0,GiB),{available:0,total:GiB})
  assert.deepEqual(counter(GiB,GiB),{available:GiB,total:GiB})
  for(const bad of [null,undefined,-1,NaN,Infinity,'10',1.25,2**54]){
    assert.equal(counter(bad,GiB),undefined)
    assert.equal(counter(0,bad),undefined)
  }
  assert.equal(counter(0,0),undefined)
  assert.equal(counter(GiB+1,GiB),undefined)
  assert.equal(binarySize(0,'en-GB'),'0 B')
  assert.equal(binarySize(GiB/2,'en-GB'),'512 MiB')
  assert.equal(binarySize(1.5*GiB,'it-IT'),'1,5 GiB')
  assert.equal(binarySize(1.5*GiB,'en-GB'),'1.5 GiB')
})

test('advice displays the host assessment without a second capacity model',()=>{
  const s=selection()
  for(const state of ['ok','ram','commit','both']){
    const row=sample(state)
    if(state==='ram'||state==='both')row.available=0
    if(state==='commit'||state==='both')row.commitAvailable=0
    assert.deepEqual(assess(s,row,true),{state,name:'Local model',context,required})
  }
  // The host may reserve memory beyond what the rounded figures suggest.
  assert.equal(assess(s,sample('ram'),true).state,'ram')
  for(const patch of [
    {commitLimit:null},{commitAvailable:null},{available:-1},{total:0},{memoryCheck:null},
    {memoryCheck:{...sample().memoryCheck,required:0}},
    {memoryCheck:{...sample().memoryCheck,required:Infinity}},
    {memoryCheck:{...sample().memoryCheck,state:'unknown'}},
  ])assert.deepEqual(assess(s,{...sample(),...patch},true),{state:'unavailable'})
})

test('do not reuse old assessments for a different context, model, or a resident instance',()=>{
  const s=selection()
  const row=sample('both')
  assert.deepEqual(assess(s,undefined,false),{state:'waiting'})
  assert.deepEqual(assess(s,{...row,memoryCheck:undefined},true),{state:'waiting'})
  for(const patch of [{model:'b'.repeat(64)},{context:8192}]){
    const stale={...row,memoryCheck:{...row.memoryCheck,...patch}}
    assert.deepEqual(assess(s,stale,true),{state:'waiting'})
  }
  assert.deepEqual(assess(s,{...row,engine:{model,context}},true),
    {state:'resident',name:'Local model',context})
  assert.equal(assess(s,{...row,engine:{model,context:2048}},true).state,'both')
  assert.equal(assess(s,{...row,engine:{model:'b'.repeat(64),context}},true).state,'both')
  assert.deepEqual(assess(s,row,false),{state:'stale'})
  assert.deepEqual(assess(s,{...row,engine:{model,context}},false),{state:'stale'})
  assert.equal(freshFor(at,at),2*samplePeriodMs)
  assert.equal(freshFor(at,at+samplePeriodMs),samplePeriodMs)
  assert.equal(freshFor(at,at+2*samplePeriodMs),0)
  assert.equal(freshFor(at,at+60_000),0)
  for(const bad of [0,null,undefined,NaN,at+1])assert.equal(freshFor(bad,at),0)
})
