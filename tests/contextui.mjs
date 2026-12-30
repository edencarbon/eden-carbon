// Synthetic snapshots and message excerpts only. No UI, IPC or inference.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {draftArgs,identity,marker,matches,position,validOriginal,validSummary} from '../src/chatcontext/logic.ts'
import {authorized} from '../src/routines/handoff.ts'

const project='p1', chat='c1', locale='it', profile={id:'local',locale}
const m={project,chat,through:'r209',used:3072,capacity:4096,estimated:false,revoked:false,revision:0}
const response={id:m.through,role:'assistant',status:'done',meta:{}}
const s={project,chat,profile,contextSummary:m,connection:{active:false},
  usage:1,settings:{context:8192},messages:[response]}
const state=patch=>({...s,contextSummary:{...m,...patch}})
const anchor={...m,locale,profileId:profile.id}
const digest='f0'.repeat(32)
const source={...anchor,digest,consent:true}
const first={id:'u1',role:'user',text:'🌳'.repeat(480),created:1,truncated:true}
const last={id:m.through,role:'assistant',text:'<b>Text</b> [link](file:///invalid)',created:209,truncated:false}
const summary={...m,items:[first,last],draft:'The reviewed excerpt',digest}

test('show only a local marker at or above three quarters of its own context',()=>{
  assert.equal(marker(s),m)
  assert.ok(marker(state({used:4096,estimated:true})))
  assert.ok(marker(state({capacity:513,used:385})))
  for(const capacity of [100_001,1_048_576,2_147_483_647])
    assert.ok(marker(state({capacity,used:Math.ceil(capacity*0.75)})))
  for(const patch of [
    {used:3071},{used:4097},{used:3072.5},{used:NaN},{used:-1},{used:384,capacity:511},
    {capacity:513,used:384},{capacity:2_147_483_648,used:2_147_483_648},{project:'other'},{chat:'other'},
    {through:''},{revision:-1},{revision:1.5},{revoked:null},{estimated:1}
  ])assert.equal(marker(state(patch)),undefined)
  for(const next of [null,{...s,contextSummary:null},{...s,contextSummary:undefined},
    {...s,connection:{active:true}},{...s,project:'other'},{...s,chat:'other'}])
    assert.equal(marker(next),undefined)
})

test('old responses and drafts cannot survive source, locale, consent or chat changes',()=>{
  assert.deepEqual(position(source),{project,chat,through:m.through,revision:0})
  assert.equal(matches({...s,messages:[{id:'older'},response],usage:999999},anchor),true)
  const key=identity(m,profile)
  for(const next of [state({through:'r210'}),state({used:3100}),state({capacity:4000}),
    state({estimated:true}),state({revoked:true,revision:1}),state({revoked:false,revision:2}),
    {...s,profile:{...profile,locale:'en'}},{...s,profile:{...profile,id:'other'}},
    {...s,contextSummary:null},{...s,connection:{active:true}},
    {...s,project:'p2'},{...s,chat:'c2'}]){
    assert.equal(matches(next,anchor),false)
    if(marker(next))assert.notEqual(identity(next.contextSummary,next.profile),key)
    assert.equal(draftArgs(next,source,'test'),undefined)
  }
  const disabled={...m,revoked:true,revision:1}
  assert.equal(marker(state(disabled)).revoked,true)
  assert.equal(draftArgs(state(disabled),{...source,...disabled},'x'),undefined)
})

test('a late marker is hidden once the visible head changes, streams or comes from an API',()=>{
  assert.equal(marker({...s,messages:[]}),undefined)
  for(const patch of [{id:'r210'},{role:'user'},{status:'streaming'},{status:'error'},
    {meta:{cloud:true}},{meta:{external:true}}]){
    const changed={...s,messages:[{...response,...patch}]}
    assert.equal(marker(changed),undefined)
    assert.equal(matches(changed,anchor),false)
    assert.equal(draftArgs(changed,source,'test'),undefined)
  }
})

test('one receipted local failure can preserve the previous completed context only',()=>{
  const tailJob='3'.repeat(32)
  const measured={...response,meta:{engine:'llama.cpp b13665'}}
  const question={id:'u210',role:'user',status:'done',meta:{refs:[]}}
  for(const status of ['error','cancelled','interrupted']){
    const failure={id:'r210',role:'assistant',status,meta:{reason:'Synthetic'}}
    const spec={message:failure.id,user:question.id,refs:[],settings:{model:'a'.repeat(64)}}
    const job={id:tailJob,kind:'chat',status,attempt:1,spec}
    const next={...state({tailJob}),messages:[measured,question,failure],jobs:[job]}
    const visible={...anchor,tailJob}
    const reviewed={...source,tailJob}
    assert.deepEqual(marker(next),next.contextSummary)
    assert.notEqual(identity(m,profile),identity(visible,profile))
    assert.equal(matches(next,anchor),false)
    assert.equal(matches(next,visible),true)
    assert.equal(validSummary(visible,summary),false)
    assert.equal(validSummary(visible,{...summary,tailJob}),true)
    assert.deepEqual(position(visible),{project,chat,through:m.through,revision:0,tailJob})
    assert.equal(draftArgs(next,source,'Edited'),undefined)
    assert.equal(draftArgs(s,reviewed,'Edited'),undefined)
    assert.deepEqual(draftArgs(next,reviewed,'Edited'),{
      project,chat,draft:'Edited',contextSource:{through:m.through,revision:0,tailJob,digest,consent:true}
    })
    for (const patch of [
      {jobs:[]}, {jobs:undefined}, {jobs:[job,job]},
      {jobs:[{...job,status:'running'}]}, {jobs:[{...job,attempt:2}]},
      {jobs:[{...job,kind:'agent'}]}, {jobs:[{...job,id:'b'.repeat(32)}]},
      {jobs:[{...job,spec:{...spec,connection:'api'}}]},
      {jobs:[{...job,spec:{...spec,user:'unrelated'}}]},
      {jobs:[{...job,spec:{...spec,message:'unrelated'}}]},
      {jobs:[{...job,spec:{...spec,settings:{model:'external'}}}]},
      {messages:[measured,failure]}, {messages:[measured,question,failure,question,failure]},
      {messages:[measured,question,{...failure,status:'streaming'}]},
      {messages:[measured,question,{...failure,meta:{external:true}}]},
      {messages:[measured,{...question,meta:{refs:[],cloud:true}},failure]},
      {messages:[{...measured,meta:{engine:'API'}},question,failure]},
      {messages:[{...measured,meta:{...measured.meta,external:false}},question,failure]},
      {contextSummary:m}, {contextSummary:{...m,tailJob:''}}, {connection:{active:true}},
    ]){
      const stale={...next,...patch}
      assert.equal(marker(stale),undefined)
      assert.equal(draftArgs(stale,reviewed,'Edited'),undefined)
    }
    const revoked={...next,contextSummary:{...m,tailJob,revoked:true,revision:1}}
    assert.equal(marker(revoked).revoked,true)
    assert.equal(draftArgs(revoked,reviewed,'Edited'),undefined)
  }
})

test('accept one to eight literal excerpts with the current answer at the end',()=>{
  const eight=[...Array.from({length:7},(_,i)=>({...first,id:'u'+i,created:i})),last]
  assert.ok(validSummary(anchor,summary))
  assert.ok(validSummary(anchor,{...summary,items:[last]}))
  assert.ok(validSummary(anchor,{...summary,items:eight}))
  for(const patch of [{items:[]},{items:null},{items:[last,first]},{items:[first,first,last]},
    {items:[{...first,id:'old'},...eight]}, {items:[{...last,role:'user'}]},
    {revision:1},{through:'r208'},{used:3073},{digest:'z'.repeat(64)},{digest:digest.slice(1)},
    {revoked:true},{draft:''},{draft:'x'.repeat(20001)}]){
    assert.equal(validSummary(anchor,{...summary,...patch}),false)
  }
  for(const patch of [{id:''},{role:'system'},{text:''},{text:'short'},{text:first.text+'a'},
    {created:Infinity},{created:-1},{truncated:null}]){
    assert.equal(validSummary(anchor,{...summary,items:[{...first,...patch},last]}),false)
  }
})

test('originals can refer to an older message outside the UI window, never a lookalike',()=>{
  assert.equal(s.messages.some(x=>x.id===first.id),false)
  const original={id:first.id,role:first.role,created:first.created,text:first.text+' end'}
  assert.equal(validOriginal(first,original),true)
  for(const patch of [{id:'u2'},{role:'assistant'},{created:2},{text:first.text},
    {text:'start '+first.text},{text:first.text+'a'.repeat(256001-480)}]){
    assert.equal(validOriginal(first,{...original,...patch}),false)
  }
  assert.ok(validOriginal(last,last))
  assert.equal(validOriginal(last,{...last,text:last.text+' '}),false)
})

test('a completed empty message remains an exact, retrievable source',()=>{
  const empty={...last,text:''}
  assert.equal(validSummary(anchor,{...summary,items:[first,empty]}),true)
  assert.equal(validOriginal(empty,empty),true)
  assert.equal(validOriginal(empty,{...empty,text:' '}),false)
})

test('review opens only an editable draft with the exact source binding',()=>{
  const edited='  Testo rivisto.\nSeconda riga.'
  for(const [text,checked] of [[edited,false],['secret=example',true],['a\u0000b',true]]) {
    assert.equal(authorized(project,project,text,'chat',['chat'],true,checked),false)
  }
  assert.equal(authorized(project,project,edited,'chat',['chat'],true,true),true)
  assert.equal(authorized(project,project,edited,'mcp',['chat'],true,true),false)
  assert.deepEqual(draftArgs(s,{...source,other:'ignored'},edited),{
    project,chat,draft:edited,contextSource:{through:m.through,revision:0,digest,consent:true}
  })
  assert.ok(draftArgs(s,source,'🌳'.repeat(10000)))
  for(const text of [undefined,'','   ','🌳'.repeat(10000)+'x'])
    assert.equal(draftArgs(s,source,text),undefined)
  for(const consent of [undefined,false,1,'true'])
    assert.equal(draftArgs(s,{...source,consent},edited),undefined)
  assert.equal(draftArgs(s,{...source,digest:digest.toUpperCase()},edited),undefined)
})
