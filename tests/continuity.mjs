// Pure offline checks. No shell, storage, network, GPU, UI, IPC or model.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {
  createContinuity, generationExit, homeOf, mediaCard, modelChoice, planCard, recoverMedia, recoverPlan,
} from '../src/continuity/session.ts'

const project='p1'
const note={id:'n',rev:3,archived:0,excluded:0,content:'PRIVATE BODY',title:'PRIVATE TITLE'}
const template={project,id:'t',rev:5,name:'Checklist',data:{system:'PRIVATE SYSTEM'}}
const plan=()=>({
  project,goal:'Plan the demo.',steps:[{agent:'A02',task:'Find gaps.',model:'PRIVATE MODEL'}],
  saveNote:true,note:'n',ticket:'PRIVATE TICKET',consent:true,digest:'PRIVATE DIGEST',preview:{note},
})
const card=()=>planCard(plan(),note,'original signature',true,template)
const studio={view:'studio',target:'generate-video'}
const automation={view:'automations'}
const hub={view:'hub'}, downloads={view:'downloads'}, packages={view:'components',target:'ffmpeg'}
const catalog={version:'0.50.0',recipes:[
  {recipe:'sd15.1',revision:'img1',fps:0},
  {recipe:'wan21.1',revision:'video1',fps:16},
]}
const forms=()=>['A greenhouse','A paper boat'].map((prompt,i)=>({
  prompt,negative:'glare',width:512,height:320,frames:i?17:1,steps:20,cfg:6,seed:'123',
  metadata:'PRIVATE METADATA',result:'PRIVATE RESULT',ticket:'PRIVATE TICKET',consent:true,
}))

test('a project plan keeps editable fields, template revision and a note reference only',()=>{
  const input=plan()
  const draft=planCard(input,note,'baseline',true,template)
  input.steps[0].task='changed after leaving'
  assert.doesNotMatch(JSON.stringify(draft),/PRIVATE|ticket|consent|saveNote|digest|preview/)
  assert.deepEqual(draft.note,{id:'n',rev:3})
  const restored=recoverPlan(draft,project,[note])
  assert.deepEqual(restored.plan,{
    project,goal:'Plan the demo.',steps:[{agent:'A02',task:'Find gaps.'}],saveNote:false,note:'n',
  })
  assert.equal(restored.missingNote,false)
  assert.equal(restored.custom,true)
  assert.equal(restored.baseline,'baseline')
  assert.deepEqual(restored.stamp,{project,id:'t',rev:5,name:'Checklist'})
  restored.plan.steps[0].task='after'
  assert.equal(draft.steps[0].task,'Find gaps.')
  assert.equal(recoverPlan(draft,'other',[note]),undefined)
})

test('new, unavailable, archived or excluded notes require a fresh selection or explicit omission',()=>{
  for (const notes of [[],[{...note,id:'other'}],[{...note,rev:4}],[{...note,archived:1}],[{...note,excluded:1}]]) {
    const restored=recoverPlan(card(),project,notes)
    assert.equal(restored.plan.note,null)
    assert.equal(restored.missingNote,true)
    const again=planCard(restored.plan,undefined,'base',true,restored.stamp,restored.missingNote)
    assert.equal(recoverPlan(again,project,[note]).missingNote,true)
  }
  const empty=planCard({...plan(),note:null},undefined,'',false)
  assert.equal(recoverPlan(empty,project,[note]).missingNote,false)
})

test('hub to downloads to routine offers a draft only to the exact return page, once',()=>{
  const session=createContinuity()
  const original=card()
  const unbind=session.bind({page:automation,project,kind:'routine',capture:()=>original})
  assert.equal(session.visit(project,automation,packages),'normal')
  assert.equal(session.visit(project,automation,hub),'park')
  unbind()
  assert.equal(session.current(),original)
  assert.equal(session.visit(project,hub,downloads),'normal')
  assert.equal(session.visit(project,downloads,hub),'normal')
  assert.equal(session.visit(project,hub,{view:'automations',target:'note:n:3'}),'discard')
  assert.equal(session.current(),original)
  const back=homeOf(original)
  assert.deepEqual(back,{view:'automations'})
  assert.equal(session.offered(back,project),undefined)
  assert.equal(session.visit(project,hub,back),'normal')
  assert.equal(session.offered({...back},project),undefined)
  assert.equal(session.offered(back,'other'),undefined)
  assert.equal(session.offered(back,project),original)
  session.bind({page:back,project,kind:'routine',capture:()=>original})
  assert.equal(session.offered(back,project),undefined)
  assert.equal(session.current(),undefined)
})

test('model selection never falls back to disconnecting an API after a stale import',()=>{
  const selected=card()
  for (const page of [hub,downloads]) {
    const resolve=(state,now,active)=>modelChoice(project,page,selected,state,now,active,'gguf')
    assert.deepEqual(resolve(project,page,selected),{project,id:'gguf',scope:'routine'})
    assert.equal(resolve('other',page,selected),undefined)
    assert.equal(resolve(project,{...page},selected),undefined)
    assert.equal(resolve(project,page,undefined),undefined)
    assert.equal(resolve(project,page,card()),undefined)
  }
  assert.deepEqual(modelChoice(project,hub,undefined,project,hub,undefined,'gguf'),{project,id:'gguf',default:true})
  const video=mediaCard(project,catalog,1,forms(),'8188')
  assert.equal(modelChoice(project,downloads,video,project,downloads,video,'gguf'),undefined)
})

test('media preserves both drafts by recipe ID, without carrying permissions or old results',()=>{
  const values=forms()
  const draft=mediaCard(project,catalog,1,values,'8999')
  values[1].prompt='different'
  assert.doesNotMatch(JSON.stringify(draft),/PRIVATE|result|ticket|consent/)
  assert.deepEqual(homeOf(draft),studio)
  const flipped={...catalog,recipes:[...catalog.recipes].reverse()}
  const next=recoverMedia(draft,project,flipped)
  assert.equal(next.selected,0)
  assert.equal(next.port,'8999')
  assert.deepEqual(next.forms[0],{prompt:'A paper boat',negative:'glare',width:512,height:320,frames:17,steps:20,cfg:6,seed:'123'})
  assert.equal(next.forms[1].prompt,'A greenhouse')
  assert.equal(recoverMedia(draft,'other',catalog),undefined)
  assert.equal(recoverMedia(draft,project,{...catalog,version:'other'}),undefined)
  assert.equal(recoverMedia(draft,project,{...catalog,recipes:[{...catalog.recipes[1],revision:'video2'}]}),undefined)
  assert.equal(recoverMedia(card(),project,catalog),undefined)
})

test('media setup supports Components and Downloads in either order, never silently switches editors',()=>{
  for (const index of [0,1]) {
    const session=createContinuity()
    const source={view:'studio',target:index?'generate-video':'generate-image'}
    const saved=mediaCard(project,catalog,index,forms(),'8188')
    session.bind({page:source,project,kind:saved.kind,capture:()=>saved})
    assert.equal(session.visit(project,source,index?downloads:packages),'park')
    assert.equal(session.visit(project,index?downloads:packages,index?packages:downloads),'normal')
    const last=index?packages:downloads
    assert.equal(session.visit(project,last,{view:'studio',target:'images'}),'discard')
    assert.equal(session.visit(project,last,{view:'studio',target:index?'generate-image':'generate-video'}),'discard')
    assert.equal(session.current(),saved)
    const back=homeOf(saved)
    assert.deepEqual(back,source)
    assert.equal(session.visit(project,last,back),'normal')
    assert.equal(session.offered(back,project),saved)
    session.bind({page:back,project,kind:saved.kind,capture:()=>saved})
    assert.equal(session.current(),undefined)
  }
})

test('a stale route, busy source or previous project cannot reserve the next trip',()=>{
  const session=createContinuity()
  session.bind({page:automation,project,kind:'routine',capture:()=>null})
  assert.equal(session.visit(project,automation,hub),'busy')
  assert.equal(session.current(),undefined)
  session.bind({page:automation,project,kind:'routine',capture:card})
  assert.equal(session.visit(project,{...automation},hub),'normal')
  assert.equal(session.visit('other',automation,hub),'normal')
  assert.equal(session.current(),undefined)
  assert.equal(session.visit(project,automation,hub),'park')
  session.visit('other',hub,downloads)
  assert.equal(session.current(),undefined)
  assert.equal(session.offered(automation,project),undefined)
})

test('cancelling a discard keeps the draft, explicit discard and page close release it',()=>{
  const session=createContinuity()
  const original=card()
  const changes=[]
  const stop=session.subscribe(()=>changes.push(session.current()?.kind))
  session.bind({page:automation,project,kind:'routine',capture:()=>original})
  session.visit(project,automation,hub)
  assert.equal(session.visit(project,hub,{view:'home'}),'discard')
  assert.equal(session.current(),original)
  assert.equal(session.discard(card()),false)
  assert.equal(session.discard(original),true)
  assert.equal(session.current(),undefined)
  session.bind({page:automation,project,kind:'routine',capture:card})
  session.visit(project,automation,hub)
  session.clear()
  stop()
  assert.equal(session.current(),undefined)
  assert.deepEqual(changes,['routine',undefined,'routine',undefined])
})

test('switching Studio editors protects changed fields in both formats, even after a trip to setup',()=>{
  const initial=forms().map((entry,i)=>({...entry,prompt:'',negative:'',seed:String(500+i)}))
  const values=initial.map(entry=>({...entry}))
  const reason=()=>generationExit({},initial,values,'8188')
  assert.equal(reason(),undefined)
  for (const draft of values) {
    for (const [field,value] of Object.entries({prompt:'From Chat',negative:'fog',seed:'42',width:320,
      height:512,frames:33,steps:30,cfg:5})) {
      const previous=draft[field]
      draft[field]=value
      assert.equal(reason(),'draft',field)
      draft[field]=previous
      assert.equal(reason(),undefined,field)
    }
  }
  assert.equal(generationExit({},initial,values,'8192'),'draft')
  values[0].seed='77'
  const saved=mediaCard(project,catalog,1,values,'8188',initial)
  const restored=recoverMedia(saved,project,{...catalog,recipes:[...catalog.recipes].reverse()})
  assert.deepEqual(restored.seeds,['501','500'])
  assert.equal(restored.forms[1].seed,'77')
  const baseline=restored.forms.map((entry,i)=>({...entry,seed:restored.seeds[i]}))
  assert.equal(generationExit({},baseline,restored.forms,restored.port),'draft')
  assert.doesNotMatch(JSON.stringify(saved),/PRIVATE|ticket|consent/)
})

test('warnings follow the live generation session only on a manual tab click',()=>{
  const session=createContinuity()
  const initial=forms()
  const values=forms()
  const active={}
  const studioExit=()=>generationExit(active,initial,values,'8188')
  const saved=mediaCard(project,catalog,1,values,'8188',initial)
  const stop=session.bind({page:studio,project,kind:'video',capture:()=>saved,studioExit})
  const reason=()=>session.beforeStudioTab(project,studio)
  assert.equal(reason(),undefined)
  active.job={method:'inspect'}
  assert.equal(reason(),'inspect')
  active.job={method:'run'}
  assert.equal(reason(),'run')
  active.result={result:'result'}
  delete active.job
  assert.equal(reason(),'preview')
  active.job={method:'save'}
  assert.equal(reason(),'save')
  assert.equal(session.beforeStudioTab('other',studio),undefined)
  assert.equal(session.beforeStudioTab(project,{...studio}),undefined)
  // Preview handoffs go directly to their editor without another confirmation.
  assert.equal(session.visit(project,studio,{view:'studio',target:'media'}),'normal')
  stop()
  assert.equal(reason(),undefined)
  delete active.job
  delete active.result
  values[0].prompt='Changed'
  session.bind({page:studio,project,kind:'video',capture:()=>saved,studioExit})
  assert.equal(reason(),'draft')
  assert.equal(session.visit(project,studio,packages),'park')
  assert.equal(reason(),undefined)
  assert.equal(session.current(),saved)
})
