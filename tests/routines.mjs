// node --experimental-strip-types tests/routines.mjs
// Pure editor and review fixtures. No IPC, database, model, clock or user files.
import assert from 'node:assert/strict'
import {currentStamp, kind, onlyPlan, payload, readPlan, saveIssue, sensitive, signature, titleIssue} from '../src/routines/saved.ts'
import {authorized, draftIssue, lengthFor, targets} from '../src/routines/handoff.ts'
import {confirmedExit, deferRoutineExit, exitRoutine, watchRoutineExit} from '../src/routines/leave.ts'
import {proposal} from '../src/routines/planner/logic.ts'
import {adopted, candidate, conflict, identified} from '../src/routines/planner/selection.ts'
import {initialNote} from '../src/routines/plan.ts'
import {
  agents, availableNotes, binding, bytes, canStart, clean, completed, consistent,
  issue, move, reuse, running, template, templates,
} from '../src/routines/plan.ts'

const key = k=>k
const source = {id:'note',title:'Fixture',rev:9,archived:0,excluded:0}
const s = {
  project:'p',stopped:false,paused:false,profile:{locale:'en'},
  settings:{model:'m1',budget:8000,limit:384,context:4096,temperature:0.5},
  models:[{id:'m1',name:'Local 1'},{id:'m2',name:'Local 2'}],
  objects:[
    {kind:'agent',id:'custom',name:'Ricerca',rev:1,data:{model:'m2'}},
    {kind:'agent',id:'inherit',name:'Other',rev:1,data:{model:''}},
    {kind:'preset',id:'wrong',name:'Not an agent',rev:1,data:{model:'m1'}},
  ],
  notes:[source,{...source,id:'old',archived:1},{...source,id:'private',excluded:1}],
}
const steps = [{agent:'A02',task:'Analyze'},{agent:'custom',task:'Check'}]
const input = {project:'p',goal:'Summarize',note:source.id,steps,saveNote:false}
const preview = {
  project:'p',ticket:'test-ticket',digest:'test-digest',expiresIn:300,priority:5,
  goal:input.goal,saveNote:false,budget:s.settings.budget,
  note:{...source,text:'Fixture input'},
  steps:steps.map((row,i)=>({...row,name:'Example',model:'m'+(i+1),modelName:'Local '+(i+1),
    context:4096,limit:384,system:'Fixture instructions'}))
}
const review = {input,preview,expires:10000,revision:binding(s,input)}
assert.equal(issue(s,input),'')
assert.deepEqual(availableNotes(s),[source])
assert.equal(agents(s,k=>'translated '+k).find(a=>a.id==='custom').name,'Ricerca')
assert.equal(agents(s,k=>'translated '+k).find(a=>a.id==='A02').name,'translated Ricerca')
assert.equal(agents(s,key).find(a=>a.id==='inherit').modelId,'m1')
assert.equal(agents(s,key).find(a=>a.id==='custom').modelId,'m2')
assert.ok(!agents(s,key).some(a=>a.id==='wrong'))

for (let index=0; index<templates.length; index++) {
  const built = template(index,key)
  assert.ok(built.length>=1 && built.length<=8)
  const before = built[0].task
  built[0].task = 'changed'
  assert.equal(template(index,key)[0].task,before)
  assert.ok(built.every(row=>agents(s,key).some(a=>a.id===row.agent)))
}
assert.deepEqual(move(steps,0,1),[steps[1],steps[0]])
assert.deepEqual(move(steps,1,0),[steps[1],steps[0]])
assert.equal(move(steps,0,-1),steps)
assert.equal(move(steps,1,2),steps)
assert.equal(steps[0].agent,'A02')

assert.equal(bytes('è🪐'),6)
assert.equal(issue(s,{...input,goal:'è'.repeat(4000)}),'')
assert.ok(issue(s,{...input,goal:'è'.repeat(4001)}))
assert.equal(issue(s,{...input,steps:[{agent:'A01',task:'🪐'.repeat(1000)}]}),'')
assert.ok(issue(s,{...input,steps:[{agent:'A01',task:'🪐'.repeat(1001)}]}))
assert.equal(issue(s,{...input,steps:Array(8).fill(steps[0])}),'')
for (const patch of [
  {project:'other'},{goal:' \n '},{note:'old'},{note:'private'},{note:'not-here'},
  {steps:[]},{steps:Array(9).fill(steps[0])},
  {steps:[{agent:'wrong',task:'Review'}]},{steps:[{agent:'A06',task:' \t '}]},
]) assert.ok(issue(s,{...input,...patch}))
for (const patch of [{paused:true},{stopped:true},{models:[]},{models:[s.models[0]]}]) {
  assert.ok(issue({...s,...patch},input))
}

assert.deepEqual(clean({...input,ticket:'old',result:'never forward',goal:'  Summarize \r\n',
  steps:[{...steps[0],job:'old',text:'saved',task:' Analyze '},steps[1]]}),input)
assert.ok(consistent(input,preview,s))
assert.ok(consistent({...input,note:null,saveNote:true},{...preview,note:null,saveNote:true},s))
assert.equal(canStart(review,s,9999),true)
assert.equal(canStart(review,s,10000),false)
assert.equal(canStart(review,s,10001),false)
for (const patch of [
  {ticket:''},{digest:''},{expiresIn:0},{expiresIn:301},{priority:1},
  {goal:'changed'},{note:null},{note:{...source,rev:8}},{saveNote:true},{project:'other'},
  {budget:0},{budget:9000},{steps:[]},{steps:[...preview.steps].reverse()},
  {steps:[{...preview.steps[0],task:'Changed'},preview.steps[1]]},
  {steps:[{...preview.steps[0],model:'m2'},preview.steps[1]]},
  {steps:[{...preview.steps[0],context:0},preview.steps[1]]},
  {steps:[{...preview.steps[0],limit:0},preview.steps[1]]},
]) assert.equal(canStart({...review,preview:{...preview,...patch}},s,1),false)

for (const patch of [
  {paused:true},{stopped:true},{project:'other'},{profile:{locale:'it'}},
  {settings:{...s.settings,temperature:0}},{notes:[{...source,rev:10}]},
  {notes:[{...source,archived:1}]},{notes:[{...source,excluded:1}]},
  {objects:[{...s.objects[0],rev:2}]},{objects:[]},{models:[]},
]) assert.equal(canStart(review,{...s,...patch},5),false)

const record = {
  ...input,saveNote:true,note:source,noteId:'last-output',status:'running',ticket:'expired',id:'old',
  steps:[{...steps[0],job:'j1',status:'done',text:'first'},{...steps[1],job:'j2',status:'running',text:'partial'}],
}
assert.deepEqual(reuse(record),{...input,note:null,saveNote:false})
assert.equal(completed(record),1)
assert.ok(running(record))
assert.ok(running({...record,status:'queued'}))
for (const status of ['done','cancelled','error','interrupted']) assert.ok(!running({...record,status}))
assert.equal(completed({...record,steps:[{status:'error'},{status:'skipped'}]}),0)
// A template can be saved before choosing a GGUF. Its exact stored shape
// excludes attached data, grants, tickets and every result field.
const customId = 'c'.repeat(32)
const stamp = {project:'p',id:'a'.repeat(32),rev:7,name:'Fixture'}
const project = {...s,models:[],objects:[...s.objects,
  {...s.objects[0],id:customId},{...stamp,kind,data:{}}]}
const templatePlan = {
  ...input,goal:'   ',saveNote:true,ticket:'old',digest:'discard',session:'old',consent:true,
  steps:[{agent:customId,task:'  Inspect  ',job:'j1',text:'do not copy',system:'hidden',key:'old'}]
}
const stored = {schema:1,goal:'',steps:[{agent:customId,task:'Inspect'}]}
assert.deepEqual(onlyPlan(templatePlan),stored)
assert.equal(signature(templatePlan),signature({...templatePlan,saveNote:false,note:null}))
assert.equal(saveIssue(project,templatePlan),'')
assert.deepEqual(payload(project,templatePlan,'  Fixture  '),{
  project:'p',kind:'routineTemplate',name:'Fixture',data:stored,
})
assert.deepEqual(payload(project,templatePlan,'New title',stamp),{
  project:'p',kind,name:'New title',data:stored,id:stamp.id,rev:7,
})
assert.equal(titleIssue('é'.repeat(100)),'')
for (const name of ['', ' \t ', 'First\nSecond', 'è'.repeat(101)]) {
  assert.ok(titleIssue(name))
  assert.throws(()=>payload(project,templatePlan,name))
}
for (const patch of [
  {project:'other'}, {steps:[]}, {steps:Array(9).fill({agent:'A01',task:'Ok'})},
  {steps:[{agent:'A01',task:' '}]},{steps:[{agent:'A01',task:'x'.repeat(4001)}]},
  {goal:'x'.repeat(8001)}, {goal:'password = placeholder'},
  {steps:[{agent:'A01',task:'Authorization: hidden'}]},
]) assert.throws(()=>payload(project,{...templatePlan,...patch},'Fixture'))
assert.ok(currentStamp(project,stamp))
for (const patch of [{id:'b'.repeat(32)},{project:'other'},{rev:6}]) {
  assert.equal(currentStamp(project,{...stamp,...patch}),false)
  assert.throws(()=>payload(project,templatePlan,'Fixture',{...stamp,...patch}))
}
const row = {...stamp,kind,data:stored}
const opened = readPlan(project,stamp,row)
assert.deepEqual(opened,{project:'p',goal:'',steps:stored.steps,saveNote:false,note:null})
assert.notEqual(opened.steps[0],stored.steps[0])
const noAgent = {...project,objects:project.objects.filter(o=>o.id!==customId)}
assert.equal(readPlan(noAgent,stamp,row).steps[0].agent,customId)
assert.ok(saveIssue(noAgent,opened))
assert.throws(()=>payload(noAgent,opened,'Test',stamp))
assert.equal(saveIssue(noAgent,{...opened,steps:[{agent:'A01',task:'Inspect'}]}),'')
for (const patch of [
  {kind:'agent'},{id:'other'},{rev:8},{project:'other'},
  {data:{...stored,schema:2}},{data:{...stored,note:'x'}},
  {data:{...stored,saveNote:true}},{data:{...stored,ticket:'replay'}},
  {data:{...stored,steps:[{...stored.steps[0],session:'hidden'}]}},
  {data:{...stored,steps:[{agent:'not-a-role',task:'x'}]}},
  {data:{...stored,steps:[{agent:'A02',task:''}]}},
]) assert.throws(()=>readPlan(project,stamp,{...row,...patch}))

// Use conspicuously synthetic input. No external files or actual keys.
assert.equal(sensitive('Plain text\nSecond line.\tOK'),false)
for (const bad of [
  'api_key = x','{"access_token":"sample"}','Bearer '+'x'.repeat(20),
  'https://test:example@invalid.test','-----BEGIN PRIVATE KEY-----',
  'github_pat_'+'x'.repeat(25),'hf_'+'a'.repeat(32),'sk-'+'z'.repeat(40),
  'prefix\u202eexample','test\u0000suffix'
]) {
  assert.equal(sensitive(bad),true)
  assert.ok(draftIssue('chat',bad))
  assert.ok(titleIssue(bad))
}
assert.deepEqual(targets(),['chat','image','video'])
assert.deepEqual(targets(['note','image','chat','image','unsupported']),['note','image','chat'])
assert.deepEqual(lengthFor('video','🪐'),{count:1,max:700,unit:''})
assert.equal(lengthFor('chat','🪐').count,2)
assert.equal(lengthFor('automations',' è ').count,2)
assert.equal(lengthFor('note',' è ').count,4)
for (const [to,text] of [['image','🪐'.repeat(700)],['video','a'.repeat(700)],
    ['automations','é'.repeat(4000)],['chat','x'.repeat(20_000)]]) {
  assert.equal(draftIssue(to,text),'')
  assert.ok(draftIssue(to,text+'!'))
}
assert.ok(draftIssue('image','  '))
assert.ok(authorized('p','p','reviewed','chat',targets(),true,true))
assert.ok(!authorized('p','p','reviewed','chat',targets(),true,false))
assert.ok(!authorized('p','other','reviewed','chat',targets(),false,false))
assert.ok(!authorized('p','p','reviewed','note',targets(),false,false))
assert.ok(!authorized('p','p','reviewed','image',[],false,false))

// Simulate the host navigation guard with no real route or UI.
let entered = 0, pending
const detach = watchRoutineExit(next=>{pending=next; return true})
exitRoutine(()=>{entered++})
assert.equal(entered,0)
await confirmedExit(pending)
assert.equal(entered,1)
await confirmedExit(async()=>assert.equal(deferRoutineExit(()=>{}),false))
await assert.rejects(confirmedExit(async()=>{throw Error('fixture')}))
assert.equal(deferRoutineExit(()=>{}),true)
const detachNext = watchRoutineExit(()=>true)
detach()
assert.equal(deferRoutineExit(()=>{}),true)
detachNext()
assert.equal(deferRoutineExit(()=>{}),false)
// Library navigation selects an exact, eligible revision only.
assert.equal(initialNote(s,'note:note:9'),'note')
for (const target of [undefined, 'note:note', 'note:note:8', 'note:note:09', 'note:note:9:extra',
  'note:other:9','note:old:9','note:private:9']) assert.equal(initialNote(s,target),null)
assert.equal(initialNote({...s,notes:[]},'note:note:9'),null)

// A planner output is data. Inserting it requires an explicitly accepted,
// completed, matching suggestion and returns only a fresh local draft.
const owner = '2'.repeat(32)
const ask = clean(proposal(owner,'Review facts','en'))
assert.equal(ask.steps.length,1)
assert.equal(ask.steps[0].agent,'A01')
assert.equal(ask.note,null)
assert.equal(ask.saveNote,false)
const offered = [{agent:'A02',task:'Review facts.'}]
const ready = {...ask,id:'3'.repeat(32),status:'done',noteId:null,error:'',
  steps:[{...ask.steps[0],job:'4'.repeat(32),status:'done',error:'',text:JSON.stringify(offered)}]}
const request = {id:ready.id,goal:ask.goal,project:owner,edition:1}
const editor = {project:owner,goal:ask.goal,edition:1,blocked:false,request}
const plain = {project:owner,goal:ask.goal,note:null,saveNote:false,steps:offered}
assert.ok(identified(ready,owner,ready.id))
assert.deepEqual(candidate(ready,owner,ready.id),plain)
assert.deepEqual(adopted(editor,ready,ready.id,1,true),plain)
assert.throws(()=>adopted(editor,ready,ready.id,1,false))
assert.throws(()=>adopted(editor,ready,ready.id,2,true))
assert.throws(()=>adopted(editor,ready,'another-id',1,true))
assert.throws(()=>candidate(ready,'different-project',ready.id))
for (const patch of [
  {project:'other'},{goal:'Other goal'},{edition:2},{blocked:true},
  {request:{...request,goal:'Changed'}}, {request:{...request,project:'other'}},
]) {
  const changedEditor = {...editor,...patch}
  assert.ok(conflict(changedEditor,ready))
  assert.throws(()=>adopted(changedEditor,ready,ready.id,changedEditor.edition,true))
}
assert.deepEqual(adopted({...editor,goal:'',request:undefined},ready,ready.id,1,true),plain)
for (const patch of [
  {status:'running'},{status:'cancelled'},{error:'Failure'},{note:source},{noteId:'n'},{saveNote:true},
  {goal:''},{steps:[{...ready.steps[0],task:'Not a planner task'}]},
  {steps:[{...ready.steps[0],status:'error'}]},
  {steps:[{...ready.steps[0],text:'Malformed response'}]},
  {steps:[{...ready.steps[0],text:JSON.stringify([{...offered[0],saveNote:true}])}]},
]) assert.throws(()=>candidate({...ready,...patch},owner,ready.id))
console.log('Routine editor, templates, draft transfer and proposal review checks passed')
