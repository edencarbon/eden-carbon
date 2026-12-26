// Pure snapshot checks. The isolated UI case separately covers the live composer.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {recoverable,recoveryArgs,sameRecovery,referenceName} from '../src/chatrecovery/logic.ts'

function sample(status='error'){
  const refs=[{type:'note',id:'n',name:'Test note'},{type:'file',id:'f',name:'Report.md'}]
  const user={role:'user',status:'done',id:'u',text:'Question\nLine 2',meta:{refs}}
  const prior={role:'assistant',id:'earlier',status:'done',text:'Earlier answer',meta:{}}
  const answer={role:'assistant',id:'response',status,text:'Partial answer',meta:{}}
  return {project:'p',chat:'c',chats:[{id:'c',draft:'',refs:[]}],profile:{id:'local',offline:true},
    settings:{model:'local'},messages:[user,prior,answer],
    jobs:[{id:'j',kind:'chat',status,attempt:1,modified:123,spec:{user:user.id,message:answer.id,refs}}]}
}

test('recovery sends only the reviewed text to the guarded draft write',()=>{
  for(const status of ['error','cancelled','interrupted']){
    const s=sample(status)
    const source=recoverable(s)
    assert.equal(source.refs.length,2)
    assert.deepEqual(recoveryArgs(source),{project:'p',chat:'c',text:'Question\nLine 2',refs:[],
      expectedRecovery:{user:'u',message:'response',job:'j',consent:true}})
    assert.deepEqual(s,sample(status))
    assert.ok(sameRecovery(source,recoverable(structuredClone(s))))
  }
})

test('recovery needs an unambiguous local job and the last user in the visible history',()=>{
  for(const status of ['done','queued','streaming','paused','draft','running','approval'])
    assert.equal(recoverable(sample(status)),undefined)
  for(const change of [
    s=>{s.stopped=true},s=>{s.paused=true},s=>{s.connection={active:true}},s=>{s.connection={pending:true}},
    s=>{s.jobs=[]},s=>{s.jobs[0].kind='agent'},s=>{s.jobs[0].status='done'},
    s=>{s.jobs[0].spec.user='wrong'},s=>{s.jobs[0].spec.message='wrong'},
    s=>{s.jobs[0].spec.connection='api'},s=>{s.jobs[0].spec.connection=null},
    s=>{s.jobs[0].spec.consented=1},s=>{s.jobs[0].result={metrics:{external:true}}},
    s=>{s.messages.at(-1).meta.cloud=true},s=>{s.messages.at(-1).meta.external=true},
    s=>{s.messages.shift()},s=>{s.messages[1]={...s.messages[0],id:'another'}},
    s=>{s.messages[0].text='  '},s=>{s.messages[0].meta.refs[0].name=null},
    s=>{s.messages[0].meta.refs[0].type='unknown'},
  ]){
    const s=sample()
    change(s)
    assert.equal(recoverable(s),undefined)
  }
})

test('a stale draft, changed reference, job retry, provider or owner invalidates the review',()=>{
  const source=recoverable(sample())
  for(const change of [
    s=>{s.project='other'},s=>{s.chat='other'},s=>{s.profile.id='new'},s=>{s.profile.offline=false},
    s=>{s.connection={id:'api'}},s=>{s.settings.model='other'},s=>{s.chats[0].draft='new'},
    s=>{s.chats[0].refs=[{id:'n'}]},s=>{s.messages[0].text='changed'},
    s=>{s.messages[0].meta.refs[1].name='changed'},s=>{s.jobs[0].id='other'},
    s=>{s.jobs[0].attempt++},s=>{s.jobs[0].modified++},
  ]){
    const s=sample()
    change(s)
    assert.equal(sameRecovery(source,recoverable(s)),false)
  }
  assert.equal(referenceName('a\u202eb\nc\u2066d'),'a�b�c�d')
  assert.equal(referenceName('Été — chat 📌'),'Été — chat 📌')
})
