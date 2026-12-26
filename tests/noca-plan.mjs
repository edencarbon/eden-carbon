// UI input and receipt boundaries. No browser, native process, model or IPC.
import test from 'node:test'
import assert from 'node:assert/strict'
import {byteLength,matchesAnswer,matchesPlan,validGoal} from '../src/noca/plan.ts'

const clock=1744000000000
const link={connected:true,port:8082,model:'fixture/only:1',borrow:true}
const goal='Verifica la leggibilità.',locale='it'
const offer={goal,locale,instructions:'Scrivi un piano.',alias:'noca/planning',model:link.model,
  port:link.port,borrow:link.borrow,maxTokens:768,timeoutSeconds:30,ticket:'c'.repeat(32),expires:clock+120000}
const answer={text:'1. Verifica il contrasto.',alias:'noca/planning',model:link.model,
  port:link.port,elapsedMs:101,truncated:false}

test('planning accepts a bounded text goal without hidden direction changes or common credential forms',()=>{
  assert.equal(byteLength('à'),2)
  assert.ok(validGoal(goal))
  assert.ok(validGoal('🙂'.repeat(256)))
  for(const bad of ['',null,false,'  ',' a','x ','è'.repeat(513),'x\u202e','x\u0000y','x\ud800','a\rb',
    'password: fixture','Bearer synthetic','https://fixture:synthetic@example.invalid']){
    assert.equal(validGoal(bad),false)
  }
})

test('the planning ticket binds language, goal and the managed Windows endpoint',()=>{
  assert.ok(matchesPlan(offer,link,goal,locale,clock))
  for(const lang of ['en','it','fr','de','es']){
    assert.ok(matchesPlan({...offer,locale:lang},link,goal,lang,clock))
  }
  for(const edit of [{instructions:''},{alias:'noca/general'},{model:'another'},{goal:'other'},
    {locale:'fr'},{port:8090},{borrow:false},{expires:clock},{expires:clock+120001},{maxTokens:576},
    {maxTokens:769},{timeoutSeconds:31},{ticket:'bad'},{extra:true},{tools:[]}]){
    assert.equal(matchesPlan({...offer,...edit},link,goal,locale,clock),false)
  }
  for(const edit of [{connected:false},{port:8080},{model:'other'},{borrow:false}]){
    assert.equal(matchesPlan(offer,{...link,...edit},goal,locale,clock),false)
  }
})

test('completed and partial answers are distinguished without allowing tool calls or hidden reasoning',()=>{
  assert.ok(matchesAnswer(answer,offer))
  assert.ok(matchesAnswer({...answer,truncated:true},offer))
  for(const edit of [{text:''},{text:'<think>internal</think>'},{text:'<tool_call>'},{text:'x'.repeat(6145)},
    {text:[{type:'image_url'}]},{text:'password=synthetic'},{truncated:null},{truncated:0},
    {port:8090},{alias:'noca/general'},{model:'other'},{elapsedMs:-1},{elapsedMs:30001},
    {tool_calls:[]},{reasoning:'hidden'}]){
    assert.equal(matchesAnswer({...answer,...edit},offer),false)
  }
})
