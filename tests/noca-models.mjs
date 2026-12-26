// Pure guards for the two optional NOCA reviews. No service access.
import test from 'node:test'
import assert from 'node:assert/strict'
import {basaltTarget,matchesBasalt,matchesOffer,nocaControls,validReport,validTicket} from '../src/noca-state.ts'

const clock=1744000000000
const grant={ticket:'b'.repeat(32),expires:clock+120000}
const manual={port:8081,planning:'fixture/plan:1',general:'fixture/vision:2'}
const target={port:8082,model:'fixture/shared:1'}
const bridge={...target,borrow:true,connected:true}
const linked={port:8090,planning:target.model,general:target.model}
const approve={...grant,...target,borrow:true}
const offer=route=>({...grant,...route,requests:3,maxTokens:route.port===8090?576:136,timeoutSeconds:90})
const link={...linked,gateway:1,models:2,routes:3,agent:4,probe:5}
const live={phase:'open',models:true,routes:true,agent:false,probe:false}
const open={registered:true,owned:true,session:true,record:{...link,...manual},live}
const controls=(state,overrides={})=>{
  const {port,planning,general}={...manual,...overrides}
  return nocaControls(state,String(port),planning,general)
}

test('manual model checks require live routing and fresh names, independent of fixed sandbox check',()=>{
  const ready=controls(open)
  assert.ok(ready.canTestModels && !ready.canProbe)
  for(const field of ['registered','owned','session'])assert.equal(controls({...open,[field]:false}).canTestModels,false)
  for(const update of [{routes:false},{models:false,agent:true,probe:true},{phase:'stopping'},{phase:'idle'},{phase:'lost'}]){
    assert.equal(controls({...open,live:{...live,...update}}).canTestModels,false)
  }
  for(const edited of [{port:8090},{port:8890},{planning:'changed'},{general:'changed'}]){
    assert.equal(controls(open,edited).canTestModels,false)
  }
  assert.equal(controls({...open,record:link},linked).canTestModels,false)
})

test('temporary router uses 8090 only in a live, verified managed session',()=>{
  const state={...open,record:link,live:{...live,basalt:bridge}}
  const c=controls(state)
  assert.deepEqual(c.params,linked)
  assert.ok(c.managed && c.linked && c.canTestModels && !c.canApply && !c.canCheckNames && !c.canProbe)
  assert.ok(controls({...state,live:{...state.live,agent:true}}).canProbe)
  for(const replacement of [{connected:false},{model:'other'},{borrow:1},{port:8090},{port:8080}]){
    const stale=controls({...state,live:{...state.live,basalt:{...bridge,...replacement}}})
    assert.ok(stale.managed && stale.needsStop && !stale.canApply && !stale.canTestModels)
  }
  for(const edit of [{port:8081},{planning:'other'},{general:'other'}]){
    const stale=controls({...state,record:{...link,...edit}})
    assert.ok(stale.needsStop && !stale.canTestModels)
  }
  assert.equal(controls({...state,live:{...state.live,models:false}}).canTestModels,false)
})

test('a passive Windows snapshot must include a usable model identifier and process port',()=>{
  const status={...target,installed:true,ready:true,state:'ready'}
  assert.deepEqual(basaltTarget(status),target)
  for(const edit of [{installed:false},{ready:false},{state:'starting'},{port:8080},{port:1},
    {port:8090},{port:65536},{port:8082.5},{model:undefined},{model:'..'},{model:'a b'},{model:'x'.repeat(161)}]){
    assert.equal(basaltTarget({...status,...edit}),undefined)
  }
  assert.equal(basaltTarget(),undefined)
  assert.equal(matchesBasalt(approve,undefined,clock),false)
  for(const borrow of [true,false])assert.ok(matchesBasalt({...approve,borrow},target,clock))
  for(const edit of [{model:'another'},{port:8083},{borrow:'true'},{unexpected:true}]){
    assert.equal(matchesBasalt({...approve,...edit},target,clock),false)
  }
})

test('both previews require a fresh single-use ticket with bounded lifetime',()=>{
  assert.equal(validTicket(grant.ticket),true)
  for(const ticket of ['',null,[],grant.ticket.toUpperCase(),grant.ticket.slice(1),grant.ticket+'\n','z'.repeat(32)]){
    assert.equal(validTicket(ticket),false)
    assert.equal(matchesBasalt({...approve,ticket},target,clock),false)
    assert.equal(matchesOffer({...offer(manual),ticket},manual,clock),false)
  }
  for(const expires of [null,NaN,Infinity,clock-1,clock,clock+1.5,clock+120001]){
    assert.equal(matchesBasalt({...approve,expires},target,clock),false)
    assert.equal(matchesOffer({...offer(manual),expires},manual,clock),false)
  }
  assert.ok(matchesBasalt(approve,target,grant.expires-1))
  assert.ok(matchesOffer(offer(manual),manual,grant.expires-1))
})

test('review compares the exact destination, roles and all three output limits',()=>{
  assert.ok(matchesOffer(offer(manual),manual,clock))
  assert.ok(matchesOffer(offer(linked),linked,clock,bridge))
  assert.equal(matchesOffer({...offer(linked),maxTokens:136},linked,clock,bridge),false)
  assert.equal(matchesOffer({...offer(manual),maxTokens:576},manual,clock),false)
  assert.equal(matchesOffer({...offer(linked),maxTokens:577},linked,clock,bridge),false)
  assert.equal(matchesOffer(offer(linked),linked,clock),false)
  assert.equal(matchesOffer(offer(manual),manual,clock,bridge),false)
  for(const override of [{model:'other'},{connected:false},{port:8090},{borrow:null}]){
    assert.equal(matchesOffer(offer(linked),linked,clock,{...bridge,...override}),false)
  }
  for(const edit of [{planning:'alternate'},{general:'alternate'},{port:8082},{requests:2},
    {maxTokens:137},{timeoutSeconds:91},{content:'unexpected'}]){
    assert.equal(matchesOffer({...offer(manual),...edit},manual,clock),false)
  }
})

test('report status and stop position agree with the native result sequence',()=>{
  const result=(status,planningTool,generalTool='skipped',generalVision='skipped')=>
    ({status,planningTool,generalTool,generalVision})
  for(const value of [
    result('complete','pass','pass','pass'),result('partial','rejected','pass','mismatch'),
    result('partial','pass','invalid'),result('failed','unavailable'),result('failed','invalid'),
    result('failed','mismatch','rejected','rejected'),result('cancelled','pass','cancelled'),
    result('timeout','pass','pass','timeout'),
  ])assert.ok(validReport(value))
  for(const value of [null,[],{},result('failed','skipped'),result('failed','unknown'),
    result('complete','pass','pass','mismatch'),result('failed','pass','pass','pass'),
    result('partial','pass','skipped','pass'),result('cancelled','cancelled','pass'),
    result('timeout','unavailable','timeout'),result('failed','rejected'),
    {...result('complete','pass','pass','pass'),content:'unexpected'},
  ])assert.equal(validReport(value),false)
})
