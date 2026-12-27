import assert from 'node:assert/strict'
import {
  agentPage, initialEngine, localModel, managedSession, offerBasalt, parallelDestination, resultId,
} from '../src/agents-guide/routing.ts'
import { candidate } from '../src/parallel/model.ts'

const project={project:'p',chat:'c'}
const localModelA={id:'a',name:'A'}
const localModelB={id:'b',name:'B'}
const offline={models:[localModelA,localModelB],settings:{model:'b'}}
const link={active:true,managed:true,cloud:false,pending:false,model:'Studio',engine:'Basalt'}
const managed={...offline,managedInstalled:true,connection:link}

assert.equal(localModel(offline),localModelB)
assert.equal(localModel(offline,'a'),localModelA)
assert.equal(localModel(offline,'removed'),undefined,'a missing pin must not silently use the project model')
assert.equal(initialEngine(offline,'',0),'gguf')
assert.equal(managedSession(managed),link)
assert.equal(initialEngine(managed,'',0),'basalt')
assert.equal(initialEngine(managed,'a',0),'gguf')
assert.equal(initialEngine(managed,'removed',0),'gguf')
assert.equal(initialEngine(managed,'',1),'gguf')
assert.equal(managedSession({...managed,managedInstalled:false}),undefined)
const awaiting={...managed,connection:null,models:[]}
assert.equal(offerBasalt(awaiting),true)
assert.equal(offerBasalt({...awaiting,managedInstalled:false}),false)
assert.equal(offerBasalt({...awaiting,connection:link}),false)
assert.equal(offerBasalt({...awaiting,models:[localModelA]}),false)
assert.equal(offerBasalt(awaiting,'removed'),false,'a saved GGUF pin cannot use Basalt')
assert.equal(offerBasalt(awaiting,'',1),false,'attachments require GGUF')
assert.equal(offerBasalt(awaiting,'',0,true),false,'a sequential team requires GGUF')
for(const patch of [{managed:false},{active:false},{pending:true},{cloud:true},{model:''}]){
  const unavailable={...managed,connection:{...link,...patch}}
  assert.equal(managedSession(unavailable),undefined)
  assert.equal(initialEngine(unavailable,'',0),'gguf')
}

const id='a'.repeat(32)
const target=parallelDestination(project,id)
assert.equal(resultId(project,target),id)
assert.equal(resultId({...project,project:'p2'},target),undefined)
assert.equal(resultId({...project,chat:'c2'},target),undefined)
for(const bad of ['parallel','parallel:p:c:','parallel:p:c:../name',target+'f','jobs',undefined]){
  assert.equal(resultId(project,bad),undefined)
}
assert.equal(agentPage(target,true),'Squadra parallela')
assert.equal(agentPage(target,false),'Profili')
assert.equal(agentPage('parallel',true),'Squadra parallela')
assert.equal(agentPage('team'),'Squadra')
assert.equal(agentPage('live'),'Live View')
assert.equal(agentPage('jobs'),'Lavori')
assert.equal(agentPage(id),'Lavori')
assert.equal(agentPage(),'Profili')

const state={ready:true,model:'Studio',active:null,budget:4096,parallel:8}
const task={goal:'Summarise the notes',agents:[{role:'Writer',context:'Write three sentences'}],
  concurrency:'1',limit:'512',budget:'4096'}
assert.equal(candidate(project,task,state)?.agents.length,1)
assert.equal(candidate(project,{...task,concurrency:'2'},state),undefined)
assert.equal(candidate(project,task,{...state,active:id}),undefined)
assert.equal(candidate(project,{...task,goal:'😀'.repeat(1001)},state),undefined)
console.log('PASS agent model choice, single-role limits and project-scoped result navigation')
