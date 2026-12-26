// Pure offline fixtures. No UI, external service, inference, filesystem or IPC.
import test from 'node:test'
import assert from 'node:assert/strict'
import {acceptsExtension,createOffers,eligible,insertField,textFields} from '../src/actionbridge/logic.ts'
import {serializeFields} from '../src/mcp/payload.ts'
import {actionTargets,authorized,draftIssue,lengthFor,targets} from '../src/routines/handoff.ts'
import {proposal} from '../src/routines/planner/logic.ts'
import {agentResult,currentResult,inspect,sameResult,stepResult} from '../src/toolbridge/source.ts'

const project = 'a'.repeat(32)
const state = {project,paused:false,stopped:false,profile:{offline:false}}
const local = {...state,profile:{offline:true}}
const text = 'Review the first line.\nLeave <b>tags</b> as text.'
const job = {id:'agent-task',kind:'agent',status:'done',modified:3,
  spec:{prompt:'Private prompt',refs:['hidden reference']},result:{text}}
const server = {id:'mock',active:true,url:'https://example.invalid/inbox'}
const schema = {type:'object',properties:{message:{type:'string'},count:{type:'integer'},ok:{type:'boolean'}}}
const tool = {name:'fixture',allowed:true,destructive:false,mirrors:[],inputSchema:schema}
const offer = tab=>({tab,project,text})
const page = target=>({view:'extensions',target})

test('normal and older team jobs expose only the final matching text',()=>{
  const ready = agentResult(project,job,text)
  assert.deepEqual(ready,{kind:'agent',project,id:job.id,revision:job.modified,text})
  const team = agentResult(project,{...job,parent:'team'},text)
  assert.ok(currentResult({...state,jobs:[job]},ready))
  assert.ok(currentResult({...state,jobs:[]},team))
  assert.ok(!currentResult({...state,jobs:[]},ready))
  assert.ok(!currentResult({...state,jobs:[job]},team))
  assert.ok(!currentResult({...state,jobs:[{...job,status:'cancelled'}]},ready))
  assert.ok(!currentResult({...state,jobs:[{...job,result:{text:'revised'}}]},ready))
  for(const unsafe of [
    {kind:'flow'}, {kind:'routine'}, {kind:'chat'}, {status:'running'}, {status:'paused'},
    {status:'approval'}, {status:'cancelled'}, {status:'error'}, {status:'interrupted'},
    {spec:{connection:'external'}}, {result:{text,error:'failure'}}, {result:{}}, {id:''}
  ]) assert.equal(agentResult(project,{...job,...unsafe},text),null)
  assert.equal(agentResult(project,job,text.slice(0,8)),null)
  assert.equal(agentResult('',job,text),null)
  assert.equal(sameResult(ready,agentResult(project,{...job,modified:4},text)),false)
  assert.equal(inspect({...ready,text:'x'.repeat(160000)+'\u202e'}).issue,'sensitive')
  assert.ok(inspect({...ready,text:'x'.repeat(160000)}).parts.length>1)
})

test('a completed step can be selected independently of a later failed step',()=>{
  const done = {job:'step-one',status:'done',text,error:'',agent:'A02',task:'Review'}
  const run = {id:'run',project,steps:[done,{...done,job:'step-two',status:'error'}],status:'error'}
  const first = stepResult(run,0)
  assert.deepEqual(first,{kind:'step',project,id:done.job,revision:'run/0',text})
  const recent = {...job,kind:'routine',id:done.job,parent:run.id}
  assert.ok(currentResult({...state,jobs:[recent]},first))
  assert.ok(currentResult({...state,jobs:[]},first))
  assert.ok(!currentResult({...state,jobs:[{...recent,parent:'another'}]},first))
  assert.ok(!currentResult({...state,stopped:true,jobs:[recent]},first))
  assert.equal(stepResult(run,1),null)
  assert.equal(stepResult(run,-1),null)
  assert.equal(stepResult({...run,steps:[{...done,text:''}]},0),null)
  assert.equal(stepResult({...run,steps:[{...done,job:null}]},0),null)
  assert.equal(stepResult({...run,steps:[{...done,status:'running'}]},0),null)
  assert.equal(sameResult(first,stepResult({...run,id:'other'},0)),false)
  const request = proposal(project,'Plan a demo.','en')
  assert.equal(stepResult({...request,id:'suggestion',noteId:null,steps:[{...done,...request.steps[0]}]},0),null)
})

test('only explicit destinations gain this capability and each requires confirmation',()=>{
  assert.deepEqual(targets(),['chat','image','video'])
  assert.deepEqual(targets([...actionTargets,'plugins','unknown']),['skills','plugins','mcp'])
  for(const tab of actionTargets) {
    const limit = tab==='mcp'?32768:65536
    const exact = 'é'.repeat(limit/2)
    assert.deepEqual(lengthFor(tab,exact),{count:limit,max:limit,unit:'B'})
    assert.equal(draftIssue(tab,exact),'')
    for(const bad of [exact+'a','\n','bad\u202e','api_key = synthetic-secret-123']) assert.ok(draftIssue(tab,bad))
    assert.ok(!authorized(project,project,text,tab,actionTargets,false,false))
    assert.ok(!authorized(project,project,text,tab,targets(),true,true))
    assert.ok(authorized(project,project,text,tab,actionTargets,true,true))
    assert.equal(eligible(local,project,tab),tab!=='mcp')
  }
})

test('reading an offer does not insert it, and only its original page can take it once',()=>{
  const queue = createOffers()
  const ref = page('plugins')
  assert.equal(queue.give(ref,state,project,'skills',text,true),false)
  assert.equal(queue.give(ref,state,project,'plugins',text,false),false)
  assert.equal(queue.give(ref,state,project,'plugins','password=synthetic-fixture-123',true),false)
  assert.equal(queue.give(ref,state,project,'plugins',text,true),true)
  assert.equal(queue.give(ref,state,project,'plugins','replace',true),false)
  assert.deepEqual(ref,page('plugins'))
  const saved = queue.read(ref,state)
  assert.deepEqual(saved,offer('plugins'))
  assert.ok(Object.isFrozen(saved))
  assert.equal(queue.read(ref,state),saved)
  assert.equal(queue.read({...ref},state),null)
  assert.equal(queue.read(ref,{...state,project:'other'}),null)
  assert.equal(queue.take(ref,state,{...saved}),false)
  assert.equal(queue.take(ref,state,saved),true)
  assert.equal(queue.take(ref,state,saved),false)
  assert.equal(queue.read(ref,state),null)
  const next = page('skills')
  assert.ok(queue.give(next,local,project,'skills',text,true))
  queue.discard(next)
  assert.equal(queue.read(next,local),null)
})

test('stale project, offline MCP, pause or emergency stop invalidate insertion',()=>{
  for(const revoked of [null,local,{...state,paused:true},{...state,stopped:true},{...state,project:'other'}]) {
    const queue = createOffers(), ref = page('mcp')
    assert.ok(!queue.give(ref,revoked,project,'mcp',text,true))
    assert.ok(queue.give(ref,state,project,'mcp',text,true))
    const saved = queue.read(ref,state)
    assert.equal(queue.take(ref,revoked,saved),false)
    assert.equal(queue.take(ref,state,saved),false)
  }
})

test('only an enabled matching extension can accept text into an empty input',()=>{
  const plugin = {id:'row',rev:2,enabled:true,manifest:{kind:'plugin',permissions:['text.transform'],operation:'checklist'}}
  const skill = {...plugin,manifest:{kind:'skill',permissions:['chat.draft']}}
  for(const [row,tab] of [[plugin,'plugins'],[skill,'skills']]) {
    const target = offer(tab)
    assert.ok(acceptsExtension(row,target,''))
    assert.ok(!acceptsExtension(row,target,'existing input'))
    assert.ok(!acceptsExtension(row,target,' '))
    assert.ok(!acceptsExtension({...row,enabled:false},target,''))
    assert.ok(!acceptsExtension({...row,rev:0},target,''))
    assert.ok(!acceptsExtension({...row,manifest:{...row.manifest,permissions:[]}},target,''))
    for(const other of actionTargets.filter(t=>t!==tab)) assert.ok(!acceptsExtension(row,offer(other),''))
  }
  assert.ok(!acceptsExtension({...plugin,manifest:{...plugin.manifest,operation:'run'}},offer('plugins'),''))
})

test('MCP insertion rejects ineligible tools, indirect schemas and protected fields',()=>{
  const withFields = (properties,extra={})=>({...tool,inputSchema:{type:'object',properties,...extra}})
  const string = {type:'string'}
  const rejected = [
    {...tool,allowed:false}, {...tool,destructive:true}, {...tool,destructive:undefined},
    {...tool,mirrors:['Header']}, {...tool,mirrors:undefined},
    withFields({message:{...string,enum:['x']}}), withFields({message:{...string,format:'password'}}),
    withFields({message:{type:['string','null']}}), withFields({message:string,metadata:{type:'object'}}),
    withFields({message:string},{oneOf:[]}), withFields({message:{...string,$ref:'something'}}),
    withFields({password:string,api_key:string,constructor:string,command:string}),
    withFields(Object.fromEntries(Array.from({length:17},(_,i)=>['item'+i,string])))
  ]
  for(const bad of rejected) {
    assert.deepEqual(textFields(server,bad),[])
    assert.ok(insertField(server,bad,{},'message',text).error)
  }
  assert.deepEqual(textFields({...server,active:false},tool),[])
  assert.deepEqual(textFields(server,tool),['message'])
})

test('the chosen field receives literal multiline data without changing typed parameters',()=>{
  const other = Object.freeze({count:'4',ok:'false'})
  const literal = '{"tool":"other","arguments":{"count":42}}\n'+text
  const {next} = insertField(server,tool,other,'message',literal)
  assert.deepEqual(next,{...other,message:literal})
  assert.deepEqual(other,{count:'4',ok:'false'})
  assert.deepEqual(JSON.parse(serializeFields(schema,next)),{message:literal,count:4,ok:false})
  assert.ok(insertField(server,tool,next,'message','replacement').error)
  assert.ok(insertField(server,tool,{},'count',text).error)
  assert.ok(insertField(server,tool,{count:'invalid'},'message',text).error)
  assert.ok(insertField(server,tool,{},'message','\u202e').error)
  const short = {...tool,inputSchema:{type:'object',properties:{message:{type:'string',minLength:2,maxLength:2}}}}
  assert.ok(insertField(server,short,{},'message','x').error)
  assert.ok(insertField(server,short,{},'message','🌑a').next)
  assert.ok(insertField(server,short,{},'message','abc').error)
})

test('the complete UTF-8 request size includes punctuation, other fields and escapes',()=>{
  const bytes = s=>new TextEncoder().encode(s).length
  const other = {count:'42'}
  const fixed = bytes(serializeFields(schema,{...other,message:'x'}))-1
  const exact = 'x'.repeat(32768-fixed)
  assert.ok(insertField(server,tool,other,'message',exact).next)
  assert.ok(insertField(server,tool,other,'message',exact+'x').error)
  assert.ok(insertField(server,tool,{},'message','"'.repeat(17000)).error)
})
