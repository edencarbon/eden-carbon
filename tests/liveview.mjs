// node --experimental-strip-types tests/liveview.mjs
// Synthetic snapshots and event rows only. No UI, IPC, saved data or timers.
import assert from 'node:assert/strict'
import {actions, bench, elapsed, excerpt, group, isVoiceTurn, linked, matches, move, ordered, phases, sameTarget, timestamp, trial} from '../src/liveview/jobs.ts'

const job = (id, status, extra={}) => ({
  id, status, kind:'agent', title:id, attempt:1, priority:5, created:1000, modified:2000,
  spec:{settings:{}}, result:{}, ...extra
})
const event = (status,at,info=status) => ({status,at,info})
const active = job('active','running')
const queue = [
  job('history','done'), job('low','queued',{priority:1}), job('later','queued',{created:2000}),
  job('review','approval'), job('first','queued',{priority:9}), active, job('earlier','queued')
]
assert.deepEqual(ordered(queue).map(j=>j.id),['active','first','earlier','later','low','review','history'])
assert.equal(queue[0].id,'history')
assert.equal(group('interrupted'),'attention')
assert.equal(group('cancelled'),'history')
assert.equal(group('writing'),'active')
assert.equal(group('unknown'),'attention')
assert.equal(matches('qualita CODICE','Codice','Verifica qualità'),true)
assert.equal(matches('   ','title'),true)
assert.equal(matches('title missing','title'),false)
assert.equal(move('Home',7,8),0)
assert.equal(move('End',2,8),7)
assert.equal(move('ArrowDown',-1,8),0)
assert.equal(move('ArrowUp',-1,8),0)
assert.equal(move('ArrowUp',0,8),0)
assert.equal(move('ArrowDown',7,8),7)
assert.equal(move('ArrowDown',0,0),-1)
assert.equal(move('Delete',2,8),-1)

assert.deepEqual(actions(active,false),['pause','cancel'])
assert.deepEqual(actions(job('q','queued'),false),['pause','cancel'])
for (const state of ['draft','paused','interrupted']) {
  assert.deepEqual(actions(job('id',state),false),['start','cancel'])
  assert.deepEqual(actions(job('id',state,{attempt:3}),false),['cancel'])
  assert.deepEqual(actions(job('id',state),true),['cancel'])
}
assert.deepEqual(actions(job('a','error'),false),['start'])
assert.deepEqual(actions(job('a','error',{attempt:3}),false),[])
for (const state of ['done','approval','cancelled','starting','writing','removed','unknown']) {
  assert.deepEqual(actions(job('id',state),false),[])
}
const connected = job('s','running',{spec:{connection:'service'}})
assert.equal(linked(connected),true)
assert.deepEqual(actions(connected,false),['cancel'])
assert.deepEqual(actions({...connected,status:'error'},false),[])
assert.deepEqual(actions({...connected,status:'interrupted'},false),['cancel'])
for (const spec of [{voiceCall:true}, {voiceCall:true,connection:'managed'}]) {
  const turn = job('turn','queued',{kind:'chat',spec})
  assert.equal(isVoiceTurn(turn),true)
  assert.equal(linked(turn),!!spec.connection)
  for (const stopped of [false,true]) {
    for (const status of ['queued','running','paused','interrupted','draft']) {
      assert.deepEqual(actions({...turn,status},stopped),['cancel'])
    }
    for (const status of ['done','cancelled','error','starting']) {
      assert.deepEqual(actions({...turn,status},stopped),[])
    }
  }
}
for (const spec of [{}, {voiceCall:false}]) {
  const regular = job('chat','running',{kind:'chat',spec})
  assert.equal(isVoiceTurn(regular),false)
  assert.deepEqual(actions(regular,false),['pause','cancel'])
  assert.deepEqual(actions({...regular,status:'interrupted'},false),['start','cancel'])
}
assert.deepEqual(actions({...active,kind:'servicebench'},false),['cancel'])
assert.equal(bench({...active,kind:'benchmark'}),true)
assert.equal(sameTarget('p',active,'p',{...active}),true)
assert.equal(sameTarget('p',active,'other',active),false)
assert.equal(sameTarget('p',active,'p',{...active,status:'done'}),false)
assert.equal(sameTarget('p',active,'p',{...active,attempt:2}),false)
assert.equal(sameTarget('p',active,'p',connected),false)
assert.equal(sameTarget('p',active,'p'),false)

const first = [event('queued',1000),event('running',2000),event('running',3000,'CPU · prova 1 di 3')]
assert.deepEqual(phases(first,'running'),{states:['queued','running'],start:2000,end:undefined})
const second = [...first,event('paused',4000),event('queued',5000),event('running',6000)]
assert.equal(phases(second,'running').start,6000)
const approval = [...second,event('approval',7000),event('done',20000)]
assert.equal(phases(approval,'done').end,7000)
assert.equal(phases(approval,'done').start,6000)
assert.deepEqual(phases(first,'interrupted'),{states:['queued','running','interrupted'],start:undefined,end:undefined})
assert.equal(phases(first,'cancelled').end,undefined)
assert.equal(phases([event('done',3000)],'done').start,undefined)
assert.equal(phases([event('running',3000),event('done',2000)],'done').start,undefined)
assert.equal(phases([],'running').start,undefined)
assert.equal(timestamp(NaN),false)
assert.equal(timestamp(0),false)
assert.equal(timestamp(8640000000000001),false)
assert.equal(elapsed(1,1+3661999),'01:01:01')
assert.equal(elapsed(2000,1999),'—')
assert.equal(elapsed(1000,NaN),'—')
assert.deepEqual(trial('GPU · prova 2 di 3'),{engine:'GPU',index:2,count:3})
for(const marker of ['GPU · prova 0 di 3','GPU · prova 4 di 3','GPU · riscaldamento','2/3','prova 1 di 3']) {
  assert.equal(trial(marker),undefined)
}

assert.equal(excerpt(active,'text',[]).tail,'text')
const old = {...active,result:{text:'saved'},attempt:2}
assert.equal(excerpt(old,'old'+'new',[]).tail,'')
assert.equal(excerpt({...active,kind:'benchmark'},'marker',[]).tail,'')
for (const status of ['paused','queued','cancelled','interrupted','draft','error']) {
  assert.equal(excerpt({...old,status},'stale',[]).tail,'')
}
assert.equal(excerpt({...old,status:'done'},'stale',[]).tail,'saved')
const chat = job('chat','done',{kind:'chat',spec:{message:'m1'}})
const message = {id:'m1',text:'final',status:'done',role:'assistant'}
assert.equal(excerpt(chat,'stale',[message]).tail,'final')
for(const patch of [{id:'m2'},{role:'user'},{status:'streaming'}]) {
  assert.equal(excerpt(chat,'stale',[{...message,...patch}]).tail,'')
}
const tail = excerpt(active,'🪐'+'x'.repeat(1999),[])
assert.equal(tail.clipped,true)
assert.equal(tail.tail,'x'.repeat(1999))
console.log('Live View data checks passed')
