// UI input and receipt boundaries. No browser, native process, model or IPC.
import test from 'node:test'
import assert from 'node:assert/strict'
import {byteLength,matchesAnswer,matchesPlan,validGoal} from '../src/noca/plan.ts'
import {basaltStep,setupOwner} from '../src/noca/setupSteps.ts'

test('a NOCA draft only follows review and managed Basalt model routes within its owner',()=>{
  const owner={profile:{id:'local'},project:'p',chat:'c'}
  for(const delta of [{profile:{id:'other'}},{project:'q'},{chat:'d'},{portable:true},{personalProfile:true},{restored:true}]){
    assert.notEqual(setupOwner(owner),setupOwner({...owner,...delta}))
  }
  const setup={view:'components',target:'basalt'},review={view:'components',target:'review:basalt'}
  const panel={view:'connections',target:'managed'},search={view:'hub',target:'Basalt'},library={view:'hub',target:'installed'}
  const id='b'.repeat(64),selected={view:'connections',target:'managed:'+id},found={view:'hub',target:'installed:'+id}
  const file={id,done:50,size:50,state:'done',meta:{id,bytes:50,origin:'hf',container:'Basalt',file:'one.basalt',external:true}}
  for(const from of [setup,review]){
    assert.equal(basaltStep(from,review,[]),true)
    assert.equal(basaltStep(from,panel,[]),true)
    for(const to of [search,library,selected,{view:'components',target:'review:torch-cpu'}])
      assert.equal(basaltStep(from,to,[file]),false)
  }
  for(const to of [library,search])assert.equal(basaltStep(panel,to,[]),true)
  for(const from of [panel,selected]){
    assert.equal(basaltStep(from,{view:'noca'},[]),true)
    // Checking a managed runtime after a failed launch must preserve the
    // pending plan. Another installation, ZIP or manual server must not.
    assert.equal(basaltStep(from,setup,[]),true)
    for(const target of ['basalt-zip','review:basalt','strata',undefined])
      assert.equal(basaltStep(from,{view:'components',target},[]),false)
    for(const target of ['screens','screens:1','plan'])
      assert.equal(basaltStep(from,{view:'noca',target},[]),false)
  }
  for(const target of ['Basalt','managed:bad','api',undefined])
    assert.equal(basaltStep({view:'connections',target},setup,[]),false)
  for(const from of [setup,review,library,{view:'connections',target:'Basalt'}])
    assert.equal(basaltStep(from,{view:'noca'},[file]),false)
  for(const to of [{view:'hub'},{view:'hub',target:'Strata'},{view:'downloads'},{view:'connections',target:'api'},found])
    assert.equal(basaltStep(panel,to,[file]),false)
  for(const from of [search,library,found]){
    assert.equal(basaltStep(from,selected,[file]),true)
    assert.equal(basaltStep(from,found,[file]),true)
    for(const files of [[],[{...file,done:49}],[{...file,state:'removed'}],
      [{...file,meta:{...file.meta,container:'Strata',file:'one.strata'}}]]){
      assert.equal(basaltStep(from,selected,files),false)
      assert.equal(basaltStep(from,found,files),false)
    }
    for(const target of ['Basalt','api','managed','managed:bad','managed:'+'a'.repeat(64)])
      assert.equal(basaltStep(from,{view:'connections',target},[file]),false)
  }
})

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
