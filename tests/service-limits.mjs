// Synthetic snapshots only. No UI, storage access, IPC or model involved.
import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {
  changedTarget, chatSettings, contextChoice, matchesPreview, optionsFor,
  presetData, reasoningChoices, responseMaximum, serviceMaximum, settingsTarget, targetReady,
} from '../src/serviceLimits.ts'

const settings = Object.freeze({model:'gguf-a', backend:'CPU', task:'Chat', context:4096, limit:512,
  budget:80000, preset:'Bilanciato', mode:'Diretta', temperature:0.55, instructions:''})
const project = Object.freeze({profile:{id:'profile'}, project:'project', chat:'chat', settings})
const managed = Object.freeze({id:'link', engine:'Basalt', model:'remote', port:8000, active:true,
  pending:false, managed:true, residentContext:32768, requestLimits:{context:16384,limit:4096}})
const chat = Object.freeze({...project, connection:managed})
const link = changes => ({...chat, connection:{...managed,...changes}})

test('only an explicit managed chat edit can change the thinking effort', () => {
  for (const [hybrid, allowed] of [[false,['none','medium','high']],[true,['none','high','max']]]) {
    const state=link({hybrid,reasoning:'high'}), target=settingsTarget(state)
    assert.deepEqual(reasoningChoices(state.connection),allowed)
    assert.equal('reasoning' in optionsFor(state,{task:'Studio'},target),false)
    for (const reasoning of allowed) {
      const request=optionsFor(state,{limit:864},target,reasoning)
      assert.equal(request.connection,managed.id)
      assert.equal(request.reasoning,reasoning)
      assert.equal(request.value.limit,864)
      assert.equal('reasoning' in request.value,false)
      assert.equal(request.value.budget,settings.budget)
    }
    for(const level of [hybrid?'medium':'max','off',null,2,'HIGH']){
      assert.throws(()=>optionsFor(state,{},target,level),{message:changedTarget})
    }
    assert.throws(()=>optionsFor(state,{},settingsTarget(state,true),'high'),{message:changedTarget})
    assert.throws(()=>optionsFor(state,{reasoning:'high'},target),{message:changedTarget})
    assert.equal('reasoning' in presetData(state,target,{reasoning:'high'},true),false)
    assert.equal(matchesPreview(state,link({hybrid,reasoning:'high'})),true)
    assert.equal(matchesPreview(state,link({hybrid,reasoning:'none'})),false)
    assert.equal(targetReady(link({hybrid:!hybrid,reasoning:'high'}),target),false)
  }
})

test('GGUF, manual services, cloud and unavailable connections cannot set thinking effort',()=>{
  const states=[project,chat,...[{cloud:true},{managed:false},{engine:'Strata'},{id:''},
    {active:false},{pending:true},{reasoning:'unsupported'},{hybrid:true,reasoning:'medium'}]
    .map(change=>link({reasoning:'high',...change}))]
  for(const s of states){
    assert.deepEqual(reasoningChoices(s.connection),[])
    assert.throws(()=>optionsFor(s,{},settingsTarget(s),'none'),{message:changedTarget})
  }
})

test('local options and automation keep the original protocol and project limits', () => {
  assert.equal(chatSettings(project),settings)
  assert.deepEqual(optionsFor(project,{context:2048}), {value:{...settings,context:2048}})
  assert.deepEqual(optionsFor(chat,{task:'Studio'},settingsTarget(chat,true)),{value:{...settings,task:'Studio'}})
  const checked = link({active:false})
  assert.equal(chatSettings(checked),settings)
  assert.deepEqual(optionsFor(checked,{limit:333}),{value:{...settings,limit:333}})
  assert.equal(chatSettings({...chat, connection:undefined}),settings)
})

test('Basalt inherits bounded limits until its own first change', () => {
  for (const requestLimits of [null,undefined]) {
    const state = {...link({requestLimits, residentContext:8192}),settings:{...settings,context:65536,limit:16384}}
    assert.deepEqual(chatSettings(state),{...settings,context:8192,limit:8064})
    assert.equal(state.settings.context,65536)
    assert.equal(state.settings.limit,16384)
  }
  assert.equal(responseMaximum(512),384)
  for(const size of [131072,262144,524288,1048576]){
    const state=link({residentContext:size,requestLimits:{context:size,limit:4096}})
    assert.equal(serviceMaximum(state.connection),size)
    assert.equal(chatSettings(state).context,size)
    assert.equal(optionsFor(state,{context:size}).value.context,size)
    assert.throws(()=>optionsFor(state,{context:size+1}),/Contesto superiore/)
  }
  assert.equal(responseMaximum(100000),16384)
})

test('service values override a smaller GGUF window and stay scoped to the connection', () => {
  for(const s of [chat, link({managed:false,engine:'Manual',residentContext:null}),
    link({managed:false,cloud:true,engine:'Cloud',residentContext:null,port:0})]) {
    const config={...settings,context:16384,limit:4096}
    assert.deepEqual(chatSettings(s),config)
    assert.deepEqual(optionsFor(s,{task:'Studio'}),{connection:managed.id,value:{...config,task:'Studio'}})
    const maximum=s.connection.managed?32768:2147483647
    assert.equal(serviceMaximum(s.connection),maximum)
    assert.deepEqual(optionsFor(s,{context:maximum}),{connection:managed.id,value:{...config,context:maximum}})
    assert.deepEqual(chatSettings({...s,connection:undefined}),settings)
  }
  const unselected={...chat,settings:{...settings,model:''}}
  assert.equal(optionsFor(unselected,{model:'gguf-b',preset:'P'}).value.model,'')
})

test('only the context menu offers a matching reduction before submitting', () => {
  const smaller=contextChoice(chat,2048)
  assert.deepEqual(smaller,{context:2048,limit:1920})
  assert.deepEqual(optionsFor(chat,smaller),{connection:managed.id,value:{...settings,...smaller}})
  assert.deepEqual(contextChoice(chat,8192),{context:8192})
  assert.deepEqual(contextChoice(chat,2048,true),{context:2048})
  assert.deepEqual(contextChoice(project,2048),{context:2048})
  for(const patch of [{context:2048},{context:511},{limit:0},{limit:16385},{context:8123.5}])
    assert.throws(()=>optionsFor(chat,patch))
  assert.throws(()=>optionsFor(chat,{preset:'Large',context:65536}),/Contesto superiore alla finestra/)
})

test('applying and saving a service preset cannot switch or pin the underlying GGUF', () => {
  const target=settingsTarget(chat)
  const pinned=Object.freeze({model:'gguf-b',backend:'CUDA0',preset:'P',context:8192,limit:256,temperature:0.2})
  const update=optionsFor(chat,pinned,target)
  assert.deepEqual(update,{connection:'link',value:{...settings,preset:'P',context:8192,limit:256,temperature:0.2}})
  const saved=presetData(chat,target,{preset:'Copy'})
  assert.equal(saved.limit,4096)
  assert.equal(saved.context,16384)
  assert.ok(!Object.hasOwn(saved,'model')&&!Object.hasOwn(saved,'backend'))
  assert.deepEqual(presetData(chat,target,pinned,true),{preset:'P',context:8192,limit:256,temperature:0.2})
  const local=settingsTarget(project)
  assert.deepEqual(presetData(project,local,pinned,true),pinned)
  assert.deepEqual(presetData(project,local,{preset:'Unlinked'},true),{preset:'Unlinked'})
  assert.equal(presetData(project,local,{preset:'Local'}).model,settings.model)
  assert.equal(optionsFor(project,pinned).value.model,'gguf-b')
})

test('stale dialogs and pending connections cannot update settings or save a preset', () => {
  const initial=settingsTarget(chat)
  for(const changed of [
    project,{...chat,profile:{id:'other'}},{...chat,project:'other'},{...chat,chat:'other'},
    {...chat,personalProfile:true},{...chat,restored:true},{...chat,settings:{...settings,model:'other'}},
    link({id:'other'}),link({model:'other'}),link({port:8111}),link({active:false}),
    link({residentContext:8192}),link({pending:true}),
  ]) {
    assert.equal(targetReady(changed,initial),false)
    assert.throws(()=>optionsFor(changed,{limit:20},initial),{message:changedTarget})
    assert.throws(()=>presetData(changed,initial,{preset:'unsafe'}),{message:changedTarget})
    assert.equal(matchesPreview(chat,changed),false)
  }
  const pending=link({pending:true})
  assert.equal(chatSettings(pending),settings)
  assert.throws(()=>optionsFor(pending,{limit:40}),{message:changedTarget})
  assert.throws(()=>optionsFor(chat,{limit:40},settingsTarget(project)),{message:changedTarget})
})

test('a consent preview is valid only for the same effective limits and destination', () => {
  assert.equal(matchesPreview(chat,link({requestLimits:{context:16384,limit:4096}})),true)
  assert.equal(matchesPreview(chat,link({requestLimits:{context:8192,limit:4096}})),false)
  assert.equal(matchesPreview(chat,link({requestLimits:{context:16384,limit:4000}})),false)
  assert.equal(matchesPreview(chat,{...chat,settings:{...settings,context:8192,limit:1024}}),true)
  assert.equal(matchesPreview(chat,link({requestLimits:null})),false)
  assert.equal(matchesPreview(chat,{...chat,settings:{...settings,temperature:0.6}}),false)
})
