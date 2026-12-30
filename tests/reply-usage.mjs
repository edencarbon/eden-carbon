import assert from 'node:assert/strict'
import {test} from 'node:test'
import {basaltUsage} from '../src/chat-layout/replyUsage.ts'

const reply={managed:true,external:true,cloud:false,backend:'Basalt',prompt:2345,output:512,
  cachedPrompt:1234,reasoning:75}

test('Basalt reports reused input separately from the reasoning subset of output',()=>{
  assert.deepEqual(basaltUsage(reply),{cached:1234,reasoning:75})
  assert.deepEqual(basaltUsage({...reply,cachedPrompt:0,reasoning:0}),{cached:0,reasoning:0})
  assert.deepEqual(basaltUsage({...reply,cachedPrompt:2345,reasoning:512}),{cached:2345,reasoning:512})
})

test('An absent or invalid count never becomes a zero or a percentage',()=>{
  for(const n of [undefined,null,-1,1.25,NaN,Infinity,'18',true,1e16]){
    assert.deepEqual(basaltUsage({...reply,cachedPrompt:n}),{cached:undefined,reasoning:75})
    assert.deepEqual(basaltUsage({...reply,reasoning:n}),{cached:1234,reasoning:undefined})
    assert.equal(basaltUsage({...reply,prompt:n,output:n}),undefined)
  }
  assert.equal(basaltUsage({...reply,cachedPrompt:2346,reasoning:513}),undefined)
  assert.equal(basaltUsage({...reply,prompt:0,cachedPrompt:0,reasoning:null}),undefined)
  assert.equal(basaltUsage({...reply,prompt:10_000_001,output:10_000_001}),undefined)
})

test('Use the confirmed reply alone, never an old session, another backend or a partial estimate',()=>{
  for(const patch of [{managed:false},{managed:undefined},{external:false},{cloud:true},{backend:'Other'},
    {partialUsage:true},{estimated:true},{cachedPrompt:null,reasoning:null}])
    assert.equal(basaltUsage({...reply,...patch}),undefined)
})
