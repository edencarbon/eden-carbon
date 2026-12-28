// No filesystem, devices, models, IPC or browser. The service and clock are synthetic.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blocked,changed,expired,insufficient,issue,progress,task,unavailable,validReview,validStatus,visible} from '../src/modelcopies/logic.ts'
import {FolderSession,reserved} from '../src/modelcopies/session.ts'

const project='a'.repeat(32), profile='b'.repeat(32)
const models=[{id:'a'.repeat(64),name:'Example 1',bytes:4096},{id:'b'.repeat(64),name:'Example 2',bytes:4096}]
const env={project,profile,models,job:false,engine:false,transfer:false,scanning:false,paused:false,stopped:false}
const group={id:'1'.repeat(32),folder:'Z:\\Synthetic\\EDEN-GGUF-test',ids:models.map(m=>m.id),count:2,bytes:8192}
const required=group.bytes+32*1024*1024
const move={...group,action:'move',ticket:'2'.repeat(32),expiresIn:600,required,free:required,fits:true}
const back={...group,action:'return',ticket:'3'.repeat(32),folder:'Y:\\Synthetic\\Originals',expiresIn:600,required:0,free:null,fits:true}
const idle={record:null,running:null}
const record=(state,running=null)=>({record:{...group,state},running})
const active=record('active'),interrupted=record('copying'),retained=record('retained')
const p={id:group.id,action:'move',phase:'copy',done:0,total:group.bytes*2}
const inCopy=record('copying',p)
const result=({id,action,count,bytes,folder})=>({id,action,count,bytes,folder})
const tick=()=>new Promise(resolve=>setImmediate(resolve))
function delayed(){
  let release
  const value=new Promise(resolve=>{release=resolve})
  return {value,release}
}

async function mount(t,state=idle) {
  const calls=[]
  const context={state,env:{...env},clock:100,preview:move,returnPreview:back,commands:{},verified:[]}
  const send=async(method,args)=>{
    calls.push([method,args])
    if (context.commands[method]) return context.commands[method](args)
    if (method==='storage.moveStatus') return context.state
    if (method==='storage.moveDiscard' || method==='storage.moveCancel') return true
    if (method==='storage.movePreview') return context.preview
    if (method==='storage.moveReturnPreview') return context.returnPreview
    throw Error('Unexpected request')
  }
  const session=new FolderSession(project,profile,()=>context.env,send,()=>context.clock,ids=>context.verified.push([...ids]))
  const leave=session.connect()
  t.after(leave)
  await tick()
  return {calls,context,session,leave,commands:()=>calls.filter(([k])=>k!=='storage.moveStatus')}
}

test('journal states distinguish untouched, interrupted, committed and returned folders',()=>{
  for (const [status,action] of [[idle,'move'],[active,'return'],[interrupted,'forget'],[retained,'forget'],[inCopy,undefined]]) {
    assert.ok(validStatus(status))
    assert.equal(task(status),action)
  }
  assert.ok(validStatus({record:null,running:p}))
  assert.ok(validStatus(record('active',{...p,action:'return',phase:'verify',total:group.bytes})))
  assert.ok(validStatus(record('retained',{...p,action:'return',phase:'commit',total:group.bytes,done:group.bytes})))
  for (const bad of [null,{},record('unknown'),{record:null,running:{...p,done:1}},record('active',p),
    ...[{id:'no'},{done:1.75},{done:-1},{done:p.total+1},{phase:'commit'},{phase:'retry'},{total:group.bytes}]
      .map(patch=>record('copying',{...p,...patch})),
    ...[{folder:''},{id:'abc'},{bytes:1},{count:1},{ids:[]},{ids:[models[0].id,models[0].id]}]
      .map(patch=>({record:{...active.record,...patch},running:null}))]) assert.equal(validStatus(bad),false)
  assert.equal(visible('part\u202Edata\u2068'), 'part[U+202E]data[U+2068]')
})

test('copy and readback use one real cumulative counter, including the final transition',()=>{
  const phases=['copy','verify','copy','verify','commit']
  const values=phases.map((phase,i)=>{
    const step={...p,phase,done:4096*i}
    assert.ok(validStatus(record('copying',step)))
    return progress(step)
  })
  assert.deepEqual(values,[0,25,50,75,100])
})

test('move requires the current catalog, exact byte limits and enough free space',()=>{
  assert.ok(validReview(move,idle,models))
  assert.ok(validReview(move,idle,[...models].reverse()))
  for(const patch of [
    {action:'return'},{id:'bad'},{ticket:null},{expiresIn:599},{folder:'x\ny'},
    {ids:[models[0].id,models[0].id]},{bytes:8200},{free:NaN},{free:required-1},
    {free:null},{free:1.5},{required:group.bytes},{fits:false},{folder:''}
  ])assert.equal(validReview({...move,...patch},idle,models),false)
  const noSpace={...move,free:null,fits:false}
  assert.ok(validReview(noSpace,idle,models))
  assert.equal(issue({kind:'verify',item:noSpace,expires:1000},idle,env,100),insufficient)
  const extra=[...models,{id:'c'.repeat(64),bytes:2048,name:'Example 3'}]
  assert.equal(validReview(move,idle,extra),false)
  assert.ok(validReview(back,active,extra))
  assert.equal(validReview(back,retained,models),false)
  assert.equal(validReview(back,active,models.slice(0,1)),false)
  assert.equal(validReview({...back,id:'9'.repeat(32)},active,models),false)
})

test('all decisions remain local and blocked when unsafe',()=>{
  assert.equal(blocked({...env,offline:true},'move'),'')
  assert.ok(blocked({...env,models:[]},'move'))
  assert.ok(blocked({...env,models:Array(1025).fill(models[0])},'move'))
  for (const key of ['scanning','stopped','paused','engine','job','transfer']){
    const busy={...env,[key]:true}
    assert.ok(blocked(busy,'move'))
    assert.ok(blocked(busy,'return'))
    if(['engine','job','transfer'].includes(key))assert.equal(blocked(busy,'forget'),'')
    else assert.ok(blocked(busy,'forget'))
  }
})

test('no picker or transfer on mount, picker cancellation leaves no offer',async t=>{
  const {session,calls,context}=await mount(t)
  assert.deepEqual(calls,[['storage.moveStatus',{project}]])
  context.env.engine=true
  await session.prepare()
  assert.equal(calls.length,1)
  context.env.engine=false
  context.preview=null
  await session.prepare()
  assert.deepEqual(calls.at(-1),['storage.movePreview',{project}])
  assert.equal(session.snapshot().offer,undefined)
  assert.equal(reserved(session.snapshot()),false)
})

test('one verified offer needs separate consent, cannot replay, and never sends paths or model IDs',async t=>{
  const {session,context,commands}=await mount(t)
  context.commands['storage.moveStart']=()=>{context.state=active;return result(move)}
  await session.prepare()
  const offer=session.snapshot().offer
  assert.ok(offer)
  assert.ok(reserved(session.snapshot()))
  await session.confirm(offer,false)
  await session.confirm({...offer},true)
  await session.prepare()
  assert.equal(commands().length,1)
  await Promise.all([session.confirm(offer,true),session.confirm(offer,true)])
  await session.confirm(offer,true)
  assert.deepEqual(commands(),[
    ['storage.movePreview',{project}],
    ['storage.moveStart',{project,ticket:move.ticket,consent:true}],
  ])
  assert.equal(session.snapshot().status,active)
  assert.ok(session.snapshot().notice)
  assert.equal(session.snapshot().error,undefined)
})

test('close, expiry, blocked space and changed catalog revoke only the preview',async t=>{
  const {session,context,commands}=await mount(t)
  const scenarios=['close','expiry','space','catalog','pause']
  for (const step of scenarios) {
    context.env={...env}
    context.preview=step==='space'?{...move,free:required-1,fits:false}:move
    await session.prepare()
    const offer=session.snapshot().offer
    assert.ok(offer)
    if (step==='close') session.close(offer)
    if (step==='expiry') context.clock=offer.expires
    if (step==='catalog') context.env.models=[models[0]]
    if (step==='pause') context.env.paused=true
    session.reconcile()
    await session.confirm(offer,true)
    assert.equal(session.snapshot().offer,undefined)
    assert.deepEqual(commands().at(-1),['storage.moveDiscard',{project,ticket:move.ticket}])
    if (step==='expiry') assert.equal(session.snapshot().error,expired)
    if (step==='catalog') assert.equal(session.snapshot().error,changed)
    if (step==='space') assert.equal(session.snapshot().error,insufficient)
  }
  assert.equal(commands().length,scenarios.length*2)
})

test('leaving during the picker revokes a late ticket with its original project',async t=>{
  const {session,context,leave,commands}=await mount(t)
  const picker=delayed()
  context.commands['storage.movePreview']=()=>picker.value
  const opening=session.prepare()
  context.env.project='c'.repeat(32)
  leave()
  picker.release(move)
  await opening
  assert.deepEqual(commands(),[
    ['storage.movePreview',{project}],
    ['storage.moveDiscard',{project,ticket:move.ticket}]
  ])
  assert.equal(session.snapshot().offer,undefined)
})

test('an open offer cannot cross owners or survive a new job or model load',async t=>{
  for (const patch of [{project:'d'.repeat(32)},{profile:'e'.repeat(32)},{job:true},{engine:true},{transfer:true}]) {
    const {session,context,commands,leave}=await mount(t)
    await session.prepare()
    const offer=session.snapshot().offer
    context.env={...env,...patch}
    session.reconcile()
    await session.confirm(offer,true)
    leave()
    assert.deepEqual(commands(),[
      ['storage.movePreview',{project}],
      ['storage.moveDiscard',{project,ticket:move.ticket}]
    ])
  }
})

test('interrupted return leaves the active group in place and releases an unused preview',async t=>{
  const {session,context,commands}=await mount(t,active)
  const stopped='Spostamento interrotto. La posizione attiva non è cambiata.'
  context.commands['storage.moveReturn']=()=>{throw Error(stopped)}
  await session.prepare()
  await session.confirm(session.snapshot().offer,true)
  assert.equal(session.snapshot().status,active)
  assert.equal(session.snapshot().error,stopped)
  assert.deepEqual(context.verified,[])
  await session.reload()
  assert.equal(session.snapshot().error,undefined)
  await session.prepare()
  session.close(session.snapshot().offer)
  assert.deepEqual(commands().at(-1),['storage.moveDiscard',{project,ticket:back.ticket}])
})

test('return needs a new review, the same group and no access to the second volume',async t=>{
  const {session,context,commands}=await mount(t,active)
  context.env.models=[...models,{id:'d'.repeat(64),bytes:2048,name:'Added later'}]
  context.commands['storage.moveReturn']=()=>{context.state=retained;return result(back)}
  await session.prepare()
  const offer=session.snapshot().offer
  assert.equal(offer.item.folder,back.folder)
  await session.confirm(offer,true)
  assert.deepEqual(commands(),[
    ['storage.moveReturnPreview',{project,id:group.id}],
    ['storage.moveReturn',{project,ticket:back.ticket,consent:true}],
  ])
  assert.equal(session.snapshot().status,retained)
  assert.deepEqual(context.verified,[back.ids])
  assert.ok(session.snapshot().notice)
})

for (const state of [interrupted,retained]) test('forget '+state.record.state+' requires its own consent and preserves every file',async t=>{
  const {session,context,commands}=await mount(t,state)
  context.commands['storage.moveDismiss']=()=>{context.state=idle;return true}
  await session.prepare()
  const first=session.snapshot().offer
  assert.equal(first.kind,'forget')
  assert.equal(first.item.folder,group.folder)
  session.close(first)
  await session.confirm(first,true)
  await session.prepare()
  const offer=session.snapshot().offer
  await session.confirm(offer,false)
  assert.deepEqual(commands(),[])
  await session.confirm(offer,true)
  assert.deepEqual(commands(),[['storage.moveDismiss',{project,id:group.id,consent:true}]])
  assert.equal(task(session.snapshot().status),'move')
})

test('a late native error stays private and cannot cause automatic command replay',async t=>{
  const {session,context,commands}=await mount(t)
  context.commands['storage.moveStart']=()=>{
    context.state=interrupted
    throw Error('OS error '+group.folder+' '+move.ticket)
  }
  await session.prepare()
  const offer=session.snapshot().offer
  await session.confirm(offer,true)
  await session.refresh()
  await session.confirm(offer,true)
  assert.equal(session.snapshot().error,unavailable)
  assert.equal(session.snapshot().status,interrupted)
  assert.equal(session.snapshot().notice,undefined)
  assert.equal(commands().length,2)
})

test('navigation leaves an approved operation alone, re-entry reads status and can stop once',async t=>{
  const {session,context,leave,commands}=await mount(t)
  const resultPending=delayed()
  context.commands['storage.moveStart']=()=>resultPending.value
  await session.prepare()
  const pending=session.confirm(session.snapshot().offer,true)
  leave()
  assert.equal(commands().length,2)
  context.state=inCopy
  const leaveAgain=session.connect()
  t.after(leaveAgain)
  await tick()
  assert.equal(session.snapshot().status,inCopy)
  assert.ok(reserved(session.snapshot()))
  await session.prepare()
  await Promise.all([session.cancel(p),session.cancel(p)])
  assert.equal(session.snapshot().cancel,'accepted')
  context.state=interrupted
  resultPending.release(null)
  await pending
  await session.refresh()
  assert.equal(session.snapshot().status,interrupted)
  assert.equal(session.snapshot().cancel,undefined)
  assert.equal(session.snapshot().error,undefined)
  assert.equal(commands().length,3)
  assert.deepEqual(commands().at(-1),['storage.moveCancel',{project,id:group.id}])
})

test('cancel is disabled at commit and a refused request waits for the real status',async t=>{
  const {session,context,commands}=await mount(t,inCopy)
  context.commands['storage.moveCancel']=()=>false
  await session.cancel(p)
  assert.equal(session.snapshot().cancel,'late')
  const commit={...p,phase:'commit',done:p.total}
  context.state=record('active',commit)
  await session.refresh()
  await session.cancel(commit)
  context.state=active
  await session.refresh()
  assert.equal(session.snapshot().status,active)
  assert.equal(session.snapshot().cancel,undefined)
  assert.equal(commands().length,1)
  const another=await mount(t,record('copying',commit))
  await another.session.cancel(commit)
  assert.deepEqual(another.commands(),[])
})

test('invalid status blocks the picker and an outdated response cannot override a newer read',async t=>{
  const {session,context,commands}=await mount(t,{record:active.record,running:{}})
  assert.equal(session.snapshot().statusError,unavailable)
  await session.prepare()
  assert.deepEqual(commands(),[])
  const earlier=delayed()
  context.commands['storage.moveStatus']=()=>earlier.value
  const stale=session.refresh()
  context.commands['storage.moveStatus']=()=>active
  await session.refresh()
  earlier.release(idle)
  await stale
  assert.equal(session.snapshot().status,active)
  assert.equal(session.snapshot().statusError,undefined)
})

test('a plausible result alone does not count as success, and neither does a mismatched response',async t=>{
  const {session,context}=await mount(t)
  context.commands['storage.moveStart']=()=>result(move)
  await session.prepare()
  await session.confirm(session.snapshot().offer,true)
  assert.equal(session.snapshot().error,unavailable)
  assert.equal(session.snapshot().notice,undefined)
  context.commands['storage.moveStart']=()=>{context.state=active;return {...result(move),id:'9'.repeat(32)}}
  await session.prepare()
  await session.confirm(session.snapshot().offer,true)
  assert.equal(session.snapshot().error,unavailable)
  assert.equal(session.snapshot().notice,undefined)
})
