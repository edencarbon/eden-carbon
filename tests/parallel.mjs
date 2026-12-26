import assert from 'node:assert/strict'
import {candidate, accepts, updated, report} from '../src/parallel/model.ts'
const scope={project:'p',chat:'c'}
const state={ready:true,model:'fixture',context:32768,parallel:6,reasoning:'high',budget:24000,active:null,history:[]}
const form={goal:'Compare two examples',agents:Array.from({length:6},(_,n)=>({role:'Role '+n,context:'Notes '+n})),limit:'512',budget:'10000',concurrency:'6'}
const config=candidate(scope,form,state)
assert.ok(config)
assert.equal(config.concurrency,6)
assert.equal(candidate(scope,form,{...state,ready:false}),undefined)
assert.equal(candidate(scope,form,{...state,active:'another'}),undefined)
for(const patch of [{goal:' '},{goal:'😀'.repeat(1001)},{agents:[]},{concurrency:'1e2'},{concurrency:'7'},{limit:'4097'},{budget:'25000'},{budget:'1200'}]){
  assert.equal(candidate(scope,{...form,...patch},state),undefined)
}
assert.equal(candidate(scope,updated(form,4,{role:'',context:''}),state),undefined)
assert.equal(updated(form,4).concurrency,'5')
assert.equal(updated(form,4).agents[4].role,'Role 5')
const plan={...config,model:state.model,context:state.context,parallel:6,reasoning:state.reasoning,
  agents:config.agents.map((a,i)=>({...a,prompt:'Request '+i,reserved:620})),reserved:3720}
const grant={ticket:'single-use',expiresIn:120,plan}
assert.equal(accepts(grant,config,state),true)
for(const patch of [{goal:'changed'},{project:'other'},{reasoning:'none'},{reserved:0},{model:'other'},{concurrency:1},{agents:plan.agents.slice(1)}]){
  assert.equal(accepts({...grant,plan:{...plan,...patch}},config,state),false)
}
const text=report({goal:form.goal,model:'fixture',plan,results:form.agents.map(a=>({text:'Result '+a.role}))})
assert.ok(text.includes('Result Role 5'))
assert.ok(!text.includes('Request 5')&&!text.includes('Notes 5'))
console.log('Parallel team review, role limits, concurrency and result-only export passed')
