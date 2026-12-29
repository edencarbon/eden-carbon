import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {startupReading, elapsedLabel} from '../src/managed/startup.ts'

const now=12345678
const model={phase:'model',elapsedMs:65001,done:19500000000,total:59000000000}
const sample={at:now,managedStartup:model}
const waiting={status:{state:'starting',ready:false}}
const launch={status:{state:'idle',ready:false},action:'start',startAfter:now-1}

test('Basalt shows the current phase during a manual start and after navigation',()=>{
  assert.deepEqual(startupReading(sample,launch,now),model)
  assert.deepEqual(startupReading(sample,waiting,now),model)
  for(const phase of ['runtime','loading','connecting']){
    const reading={...sample,managedStartup:{...model,phase}}
    assert.deepEqual(startupReading(reading,waiting,now),{phase,elapsedMs:model.elapsedMs})
  }
})

test('A previous attempt, an expired sample or an unavailable reading never supplies progress',()=>{
  for(const reading of [undefined,{}, {at:now},{at:now,managedStartup:null},
    {...sample,at:now-4000},{...sample,at:now+1},{...sample,at:0}]){
    assert.equal(startupReading(reading,waiting,now),undefined)
  }
  for(const owner of [launch,{...waiting,startAfter:launch.startAfter}]){
    for(const at of [now-2,now-1])assert.equal(startupReading({...sample,at},owner,now),undefined)
  }
  assert.equal(startupReading(sample,{...launch,startAfter:undefined},now),undefined)
})

test('Stop, stale status and completed operations hide even a fresh sample',()=>{
  for(const owner of [{},{...waiting,stale:true},{...waiting,action:'stop'},
    {...waiting,action:'attach'},{...waiting,status:{state:'starting',ready:true}},
    ...['idle','absent','error','stopping','ready'].map(state=>({status:{state,ready:false}}))]){
    assert.equal(startupReading(sample,owner,now),undefined)
  }
})

test('Only valid measured byte counters can become a determinate bar',()=>{
  for(const invalid of [{phase:'other'},{phase:'toString'},{elapsedMs:-1},{elapsedMs:Infinity},
    {done:undefined},{total:undefined},{done:NaN},{total:0},{total:0.1},{done:-1},{done:model.total+1},
    {total:Number.MAX_SAFE_INTEGER+1},{done:'500'}]){
    assert.equal(startupReading({...sample,managedStartup:{...model,...invalid}},waiting,now),undefined)
  }
  for(const done of [0,model.total]){
    const valid={...model,done,elapsedMs:0}
    assert.deepEqual(startupReading({...sample,managedStartup:valid},waiting,now),valid)
  }
})

test('Elapsed time is based on whole measured seconds',()=>{
  assert.deepEqual([0,999,1000,59999,65001,3600000,3663999].map(elapsedLabel),
    ['0:00','0:00','0:01','0:59','1:05','1:00:00','1:01:03'])
})
