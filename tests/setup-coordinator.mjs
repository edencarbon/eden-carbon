// All devices, receipts, timestamps and native operations are in memory.
import assert from 'node:assert/strict'
import test from 'node:test'
import {changed,expired,groupForTransfer,interrupted,interruptedGroup,invalid,pending,planSetup,stopDesktops,visionBlocked,visionRecovery,windows} from '../src/setup/plan.ts'
import {idleMs,runSetup} from '../src/setup/run.ts'

const pkg=(code,i)=>({code,name:code,file:code+'.zip',id:i.toString(16).padStart(64,'0'),bytes:125,
 component:'package',source:'https://example.invalid/'+code,url:'https://example.invalid',license:'test',
 repo:'fixture',revision:'v1'})
const receipt=(meta,state='done')=>({meta,id:meta.id,state,done:state==='done'?meta.bytes:0,size:meta.bytes,updated:1})
function fixture(code='noca'){
 const items=['ubuntu','noca','cosign','ffmpeg','strata'].map(pkg)
 const s={profile:{id:'local',offline:false},project:'p',chat:'c',paused:false,stopped:false,transfers:[]}
 const inv={items,stage:'',installed:{},groups:{noca:['ubuntu','noca','cosign'],ffmpeg:['ffmpeg'],strata:['strata']}}
 const noca={registered:false,owned:false,session:false,record:{},image:'a'.repeat(12),version:'v1',live:{phase:'idle'},
   host:{wsl:true,pending:false,ready:true,compute:true,hypervisor:true}}
 const cuda={cuda:false,packages:[6,7].map(i=>({...pkg('cuda'+i,i),component:'cuda',code:undefined}))}
 const data={s,inv,noca,cuda,diskFree:35e9},actions=[],ui=[]
 let time=100
 const driver={
  now:()=>time,check:()=>{},read:async()=>data,show:t=>ui.push(t),delay:async()=>{time+=idleMs},
  enqueue:async id=>{
   const pin=[...items,...cuda.packages].find(p=>p.id===id)
   actions.push(pin.file)
   s.transfers.push(receipt(pin))
   return {id}
  },
  install:async()=>{
   actions.push('install')
   if(code==='cuda'){cuda.cuda=true;return true}
   if(code==='ffmpeg'){inv.installed.ffmpeg={hash:'d'.repeat(64)};return inv.installed.ffmpeg}
   if(code==='omnivision'){inv.installed.omnivision={hash:'f'.repeat(64),version:'1.32.0'};return inv.installed.omnivision}
   Object.assign(noca,{registered:true,owned:true,session:true,record:{gateway:55},live:{phase:'open'}})
   if(code==='noca-agent'){noca.live.agent=true;noca.record.agent=56}
   return noca.record
  },
 }
 return {s,inv,noca,cuda,data,actions,ui,driver,plan:options=>planSetup(code,data,options)}
}
test('one FFmpeg click completes a verified install, a verified local copy works offline and Strata only saves its installer',async()=>{
 for(const cached of [false,true]){
  const f=fixture('ffmpeg')
  if(cached){f.s.profile.offline=true;f.s.transfers.push(receipt(f.inv.items[3]))}
  await runSetup(f.plan(),f.driver)
  assert.deepEqual(f.actions,cached?['install']:['ffmpeg.zip','install'])
  assert.equal(f.ui.at(-1).phase,'verify')
 }
 const f=fixture('strata')
 await runSetup(f.plan(),f.driver)
 assert.deepEqual(f.actions,['strata.zip'])
})

function runtimeFixture(code){
 const f=fixture(code)
 const dependencies=['python','filelock','typing-extensions','setuptools','sympy','networkx','jinja2','fsspec','mpmath','markupsafe']
 const keys=code.startsWith('torch-')?[...dependencies,code]:[code]
 f.inv.groups[code]=keys
 const pins=keys.map((key,i)=>f.inv.items.find(p=>p.code===key)||pkg(key,100+i))
 for(const p of pins)if(!f.inv.items.includes(p))f.inv.items.push(p)
 return {...f,pins}
}
test('Windows setup reserves the extraction allowance plus the exact native safety margin',async()=>{
 for(const [code,allowance] of Object.entries({python:65e6,ffmpeg:480e6,'torch-cpu':850e6,'torch-cu130':9e9})){
  for(const cache of ['none','partial','complete']){
   const f=runtimeFixture(code)
   if(cache!=='none')f.s.transfers=f.pins.map(p=>receipt(p))
   if(cache==='partial')Object.assign(f.s.transfers.at(-1),{state:'paused',done:50})
   const missing=cache==='none'?125*f.pins.length:cache==='partial'?75:0
   f.data.diskFree=allowance+32*1024**2+missing-1
   assert.equal(f.plan().lowSpace,true,code+' '+cache)
   await assert.rejects(runSetup(f.plan(),f.driver),{message:'Spazio insufficiente'})
   assert.deepEqual(f.actions,[])
   f.data.diskFree++
   assert.equal(f.plan().lowSpace,false)
   assert.equal(f.plan().bytes,missing)
  }
 }
})
test('a group link requires the current plan, scope, transfer and exact pinned revision',()=>{
 for(const code of ['torch-cpu','torch-cu130']){
  const f=runtimeFixture(code)
  const row=receipt(f.pins[0])
  f.s.transfers=[row]
  const task={plan:f.plan(),work:{phase:'download'}}
  assert.equal(groupForTransfer(f.s,task,row),code)
  assert.equal(interruptedGroup(f.s,task),undefined)
  task.finished='failed'
  assert.equal(interruptedGroup(f.s,task),code)
  assert.equal(groupForTransfer(f.s,task,row),code)
  for(const scope of [{profile:{id:'next'}},{project:'next'},{chat:'next'}]){
   assert.equal(interruptedGroup({...f.s,...scope},task),undefined)
   assert.equal(groupForTransfer({...f.s,...scope},task,row),undefined)
  }
  assert.equal(groupForTransfer(f.s,undefined,row),undefined)
  assert.equal(groupForTransfer(f.s,task,{...row}),undefined)
  assert.equal(groupForTransfer({...f.s,transfers:[row,row]},task,row),undefined)
  row.meta={...row.meta,revision:'changed'}
  assert.equal(groupForTransfer(f.s,task,row),undefined)
  row.meta=f.pins[0]
  task.work.phase='install'
  assert.equal(interruptedGroup(f.s,task),undefined)
  task.finished='success'
  assert.equal(groupForTransfer(f.s,task,row),undefined)
 }
})

function basaltFixture(cached=0){
 const f=fixture('basalt')
 const codes=['basalt','python','numpy','psutil','pyyaml','pillow','jinja2','markupsafe','colorama',
  'pypdf','regex','tqdm','attrs','jsonschema','jsonschema-specifications','referencing','rpds-py','basalt-cuda','basalt-ffmpeg']
 const items=codes.map((code,i)=>({...pkg(code,20+i),component:code==='basalt-cuda'?'cuda':'package'}))
 items[0].revision='v0.12.0'
 f.inv.groups.basalt=codes
 f.inv.items.push(...items)
 f.s.transfers.push(...items.slice(0,cached).map(m=>receipt(m)))
 return {...f,items}
}
test('Basalt 0.12.0 needs the ordered 19-file runtime while ZIP only still selects one archive',()=>{
 const f=basaltFixture()
 assert.deepEqual(f.plan().files.map(file=>file.pin.code),f.items.map(item=>item.code))
 assert.deepEqual(planSetup('basalt-zip',f.data).files.map(file=>file.pin.code),['basalt'])
 const codes=f.inv.groups.basalt
 codes.splice(12,5)
 assert.throws(f.plan,{message:invalid})
 f.inv.groups.basalt=f.items.map(item=>item.code)
 f.inv.groups.basalt.reverse()
 assert.throws(f.plan,{message:invalid})
 f.inv.groups.basalt.reverse()
 f.items[0].revision='v0.11.0'
 assert.throws(f.plan,{message:invalid})
})
test('Basalt only confirms an intact 0.12.0 runtime after installation',async()=>{
 for(const [version,issue] of [['0.11.0'],[undefined],['0.12.0','incomplete'],['0.12.0']]){
  const f=basaltFixture(19)
  f.driver.install=async()=>{
   f.actions.push('install')
   f.s.managedInstalled=true
   f.inv.basaltIssue=issue
   f.inv.installed.basalt={version,hash:'d'.repeat(64)}
   return f.inv.installed.basalt
  }
  const setup=runSetup(f.plan(),f.driver)
  if(version==='0.12.0'&&!issue)await setup
  else await assert.rejects(setup,{message:changed})
  assert.deepEqual(f.actions,['install'])
 }
})
test('Basalt reserves extraction plus 32 MiB before any transfer, including a retry with all source files cached',async()=>{
 const minimum=1_165_991_983+32*1024**2
 for(const cached of [0,5,14,19]){
  const f=basaltFixture(cached)
  const {items}=f
  const remaining=items.slice(cached).reduce((sum,m)=>sum+m.bytes,0)
  f.data.diskFree=minimum+remaining-1
  assert.equal(f.plan().lowSpace,true)
  await assert.rejects(runSetup(f.plan(),f.driver),{message:'Spazio insufficiente'})
  assert.deepEqual(f.actions,[])
  if(!cached)assert.equal(planSetup('basalt-zip',f.data).lowSpace,false)
  f.data.diskFree++
  const accepted=f.plan()
  if(cached===items.length){
   const cuda=f.s.transfers.find(t=>t.meta.code==='basalt-cuda')
   const task={plan:accepted,work:{phase:'download'}}
   cuda.meta={...cuda.meta,code:undefined}
   assert.equal(groupForTransfer(f.s,task,cuda),'basalt')
   cuda.meta={...cuda.meta,revision:'different'}
   assert.equal(groupForTransfer(f.s,task,cuda),undefined)
   cuda.meta=items.find(pin=>pin.id===cuda.id)
  }
  assert.equal(accepted.lowSpace,false)
  assert.equal(accepted.bytes,remaining)
  // A later read must notice lost headroom even after approval.
  f.data.diskFree--
  await assert.rejects(runSetup(accepted,f.driver),{message:'Spazio insufficiente'})
  assert.deepEqual(f.actions,[])
 }
})
function visionFixture(){
 const f=fixture('omnivision')
 const codes=['omnivision','python','numpy','flatbuffers','protobuf','packaging']
 const parts=codes.map((code,i)=>pkg(code,i+60))
 parts[0].revision='1.32.0'
 f.inv.groups.omnivision=codes
 f.inv.items.push(...parts)
 return {...f,parts}
}
test('OmniVision never offers a download or automatic repair for an occupied destination',async()=>{
 for(const issue of ['script','damaged','blocked','other',null]){
  const f=visionFixture()
  assert.equal(visionRecovery(f.inv),undefined)
  const old=f.plan()
  f.inv.visionIssue=issue
  assert.equal(visionRecovery(f.inv),issue==='script'||issue==='damaged'?issue:'blocked')
  assert.throws(f.plan,{message:visionBlocked})
  await assert.rejects(runSetup(old,f.driver),{message:visionBlocked})
  assert.deepEqual(f.actions,[])
  // The wheel is shared. An issue in OmniVision must not block other kits.
  assert.equal(planSetup('ffmpeg',f.data).method,'component.install')
  f.inv.installed.omnivision={hash:'f'.repeat(64),version:'1.32.0'}
  assert.equal(visionRecovery(f.inv),'blocked')
  assert.throws(f.plan,{message:visionBlocked})
 }
})
test('OmniVision cannot complete when the rechecked receipt carries a runtime issue',async()=>{
 const f=visionFixture()
 f.s.transfers.push(...f.parts.map(p=>receipt(p)))
 const install=f.driver.install
 f.driver.install=async()=>{
  const receipt=await install()
  f.inv.visionIssue='script'
  return receipt
 }
 await assert.rejects(runSetup(f.plan(),f.driver),{message:changed})
 assert.deepEqual(f.actions,['install'])
})
test('OmniVision installs the CPU runtime alone, reuses shared files and supports a fully offline install',async()=>{
 for(const cached of [[],[1,2],[0,1,2,3,4,5]]){
  const f=visionFixture()
  f.s.transfers.push(...cached.map(i=>receipt(f.parts[i])))
  const missing=f.parts.filter((_,i)=>!cached.includes(i))
  f.s.profile.offline=!missing.length
  f.data.diskFree=150*1024**2+missing.length*125-1
  await assert.rejects(runSetup(f.plan(),f.driver),{message:'Spazio insufficiente'})
  assert.deepEqual(f.actions,[])
  f.data.diskFree++
  const plan=f.plan()
  assert.equal(plan.method,'component.install')
  assert.equal(plan.online,missing.length!==0)
  await runSetup(plan,f.driver)
  assert.deepEqual(f.actions,[...missing.map(m=>m.file),'install'])
  assert.equal(f.ui.at(-1).phase,'verify')
  assert.throws(f.plan,{message:'Componente già installato'})
 }
})
test('OmniVision rejects model or external dependencies, profile changes and missing install receipts',async()=>{
 for(const mutate of [
  f=>f.inv.groups.omnivision.push('model'),
  f=>f.parts[0].weightkit=true,
  f=>f.parts[4].external=true,
  f=>f.parts[5].component='cuda',
 ]){
  const f=visionFixture()
  mutate(f)
  assert.throws(f.plan,{message:invalid})
  assert.deepEqual(f.actions,[])
 }
 const f=visionFixture(),plan=f.plan()
 f.s.profile.id='other'
 await assert.rejects(runSetup(plan,f.driver),{message:changed})
 assert.deepEqual(f.actions,[])
 for(const receipt of [undefined,{hash:'f'.repeat(64)},{version:'1.31.0',hash:'f'.repeat(64)}]){
  const lost=visionFixture()
  lost.driver.install=async()=>{
   lost.inv.installed.omnivision=receipt
   return {version:'1.32.0'}
  }
  await assert.rejects(runSetup(lost.plan(),lost.driver),{message:changed})
 }
})

test('NOCA setup reuses Ubuntu and downloads NOCA and Cosign in order. Start and optional agent do not reinstall',async()=>{
 const f=fixture()
 f.s.transfers.push(receipt(f.inv.items[0]))
 assert.equal(f.plan().method,'noca.setup')
 await runSetup(f.plan(),f.driver)
 assert.deepEqual(f.actions,['noca.zip','cosign.zip','install'])
 const start=fixture()
 Object.assign(start.noca,{registered:true,record:{gateway:1}})
 assert.equal(start.plan().method,'noca.start')
 await runSetup(start.plan(),start.driver)
 assert.deepEqual(start.actions,['install'])
 const agent=fixture('noca-agent')
 Object.assign(agent.noca,start.noca)
 assert.equal(agent.plan().method,'noca.agent')
 await runSetup(agent.plan(),agent.driver)
 assert.deepEqual(agent.actions,['install'])
})

function optional(start=true){
 const f=fixture()
 if(start)Object.assign(f.noca,{registered:true,record:{gateway:30}})
 const status={available:true,installed:false,busy:false,running:[]}
 const native=f.driver.install
 f.driver.delay=async()=>{}
 f.driver.desktopStatus=async()=>{
  f.actions.push('status')
  return structuredClone(status)
 }
 f.driver.install=async method=>{
  if(method==='noca.screens.prepare'){
   f.actions.push('prepare')
   assert.equal(status.installed,false)
   Object.assign(status,{installed:true})
   return structuredClone(status)
  }
  if(method==='noca.agent'){
   f.actions.push('agent')
   f.noca.live.agent=true
   f.noca.record.agent=101
   return {...f.noca.record}
  }
  assert.equal(method,start?'noca.start':'noca.setup')
  return {...await native()}
 }
 return {...f,status}
}
const allOptions={desktops:true,agent:true}
function chatDesktop(mode){
 const f=optional(mode!=='new')
 if(mode==='open')Object.assign(f.noca,{registered:true,session:true,owned:true,record:{gateway:55},
   live:{phase:'open',basalt:{connected:true,model:'fixture',borrow:false,port:8082}}})
 if(mode==='open')Object.assign(f.noca.record,{port:8090,planning:'fixture',general:'fixture'})
 f.driver.startDesktop=async slot=>{
  assert.equal(f.status.installed,true)
  assert.deepEqual(f.status.running,[])
  f.actions.push('launch '+slot)
  f.status.running=[slot]
  return structuredClone(f.status)
 }
 return f
}
const singleDesktop={desktops:true,agent:false,launch:3}
test('one reviewed chat action sets up and starts only the requested desktop on a new, idle or open gateway',async()=>{
 for(const mode of ['new','idle','open'])for(const cached of [false,true]){
  const f=chatDesktop(mode)
  f.status.installed=cached
  const options={...singleDesktop},plan=f.plan(options)
  options.launch=8
  await runSetup(plan,f.driver)
  assert.deepEqual(f.actions,[...mode==='new'?['ubuntu.zip','noca.zip','cosign.zip']:[],
   ...mode==='open'?[]:['install'],'status',...cached?[]:['prepare'],'status','launch 3'])
  assert.deepEqual(f.status.running,[3])
  assert.equal(f.ui.at(-1).phase,'launch')
 }
 for(const slot of [0,9,-1,1.5,'1',null])assert.throws(()=>chatDesktop('idle').plan({...singleDesktop,launch:slot}))
 for(const altered of [{desktops:false},{agent:true}])assert.throws(()=>chatDesktop('open').plan({...singleDesktop,...altered}))
})
test('a different gateway, bridge, project or active desktop prevents the queued chat launch',async()=>{
 for(const mutate of [
  f=>{f.noca.record.gateway++},f=>{f.noca.live.basalt.port++},f=>{f.s.project='other'},
  f=>{f.status.running=[2]},f=>{f.status.busy=true},f=>{f.noca.live.desktops=true},
  f=>{f.noca.live.testing=true},f=>{f.s.paused=true},f=>{f.s.profile.offline=true},
 ]){
  const f=chatDesktop('open'),plan=f.plan(singleDesktop)
  const install=f.driver.install
  f.driver.install=async method=>{const res=await install(method);mutate(f);return res}
  await assert.rejects(runSetup(plan,f.driver))
  assert.ok(f.actions.includes('prepare'))
  assert.ok(!f.actions.some(action=>action.startsWith('launch')))
 }
})
test('a live Linux desktop blocks standalone and queued NVIDIA agent setup before installing anything else',async()=>{
 const direct=fixture('noca-agent')
 Object.assign(direct.noca,{registered:true,session:true,owned:true,record:{gateway:1},live:{phase:'open'}})
 const plan=direct.plan()
 direct.noca.live.desktops=true
 assert.throws(direct.plan,{message:stopDesktops})
 await assert.rejects(runSetup(plan,direct.driver),{message:stopDesktops})
 assert.deepEqual(direct.actions,[])
 const queued=optional()
 queued.driver.delay=async()=>{queued.noca.live.desktops=true}
 await assert.rejects(runSetup(queued.plan({agent:true,desktops:false}),queued.driver),{message:stopDesktops})
 assert.deepEqual(queued.actions,['install'])
})
test('one standard NOCA setup supports all four independent opt-in combinations and one shared image',async()=>{
 for(const start of [false,true])for(const desktops of [false,true])for(const agent of [false,true]){
  const f=optional(start)
  const options={desktops,agent}
  const plan=f.plan(options)
  options.desktops=!desktops
  options.agent=!agent
  await runSetup(plan,f.driver)
  assert.deepEqual(f.actions,[...start?[]:['ubuntu.zip','noca.zip','cosign.zip'],'install',
   ...desktops?['status','prepare']:[],...agent&&desktops?['status']:[],...agent?['agent']:[]])
  assert.equal(f.status.installed,desktops)
  assert.equal(!!f.noca.live.agent,agent)
  assert.deepEqual(f.status.running,[])
 }
 const cached=optional()
 cached.status.installed=true
 await runSetup(cached.plan(allOptions),cached.driver)
 assert.deepEqual(cached.actions,['install','status','status','agent'])
})
test('a declined or interrupted NOCA step cannot grant a later action or replay setup',async()=>{
 for(const [alter,message] of [
  [f=>{f.s.profile.id='other'},changed],[f=>{f.s.chat='other'},changed],
  [f=>{f.s.paused=true},interrupted],[f=>{f.s.stopped=true},interrupted],
  [f=>{f.s.profile.offline=true},interrupted],[f=>{f.noca.record.gateway++},changed],
  [f=>{f.noca.version='v2'},changed],[f=>{f.noca.image='b'.repeat(12)},changed],
  [f=>{f.inv.stage='other'},changed],[f=>{f.data.diskFree=0},'Spazio insufficiente'],
  [f=>{f.status.busy=true},changed],[f=>{f.status.available=false},changed],
  [f=>{f.status.running=[1]},changed],[f=>{f.status.unknown=true},changed],
  [f=>{f.driver.check=()=>{throw Error(interrupted)}},interrupted],
 ]){
  const f=optional()
  f.driver.delay=async()=>alter(f)
  await assert.rejects(runSetup(f.plan(allOptions),f.driver),{message})
  assert.equal(f.actions.includes('prepare'),false)
  assert.equal(f.actions.includes('agent'),false)
 }
 const prevented=optional(false)
 prevented.data.diskFree=8*1024**3
 await assert.rejects(runSetup(prevented.plan(allOptions),prevented.driver),{message:'Spazio insufficiente'})
 assert.deepEqual(prevented.actions,[])
 assert.throws(()=>fixture('ffmpeg').plan(allOptions),{message:invalid})
})
test('the agent requires a successful desktop result, original gateway and fresh approval between phases',async()=>{
 for(const after of ['pause','cancel','start','gateway','offline','managed','busy','fail','malformed']){
  const f=optional(),native=f.driver.install
  f.driver.install=async method=>{
   const reply=await native(method)
   if(method==='noca.screens.prepare'){
    if(after==='fail')throw Error('prepare failed')
    if(after==='malformed')return {...reply,installed:false}
    f.driver.delay=async()=>{
     if(after==='pause')f.s.paused=true
     if(after==='offline')f.s.profile.offline=true
     if(after==='cancel')f.driver.check=()=>{throw Error(interrupted)}
     if(after==='start')f.status.running=[1]
     if(after==='gateway')f.noca.record.gateway++
     if(after==='busy')f.status.busy=true
     if(after==='managed')f.noca.live.basalt={connected:true}
    }
   }
   return reply
  }
  await assert.rejects(runSetup(f.plan(allOptions),f.driver))
  assert.equal(f.actions.filter(a=>a==='prepare').length,1)
  assert.equal(f.actions.includes('agent'),false)
 }
})
test('missing prerequisites, unexpected models, an existing active transfer and lost ownership block setup',async()=>{
 for(const [alter,message] of [
   [f=>{f.noca.host.pending=true},windows],
   [f=>{f.noca.host.compute=false},windows],
   [f=>{f.s.profile.id='other'},changed],
   [f=>{f.s.project='other'},changed],
   [f=>{f.s.stopped=true},interrupted],
   [f=>{f.s.profile.offline=true},interrupted],
   [f=>{f.inv.items[0].component=undefined},invalid],
   [f=>{f.inv.groups.noca.push('ffmpeg')},invalid],
   [f=>{f.inv.items[0].url='changed'},changed],
   [f=>{f.s.transfers.push(receipt(f.inv.items[0],'running'))},pending],
 ]){
  const f=fixture(),plan=f.plan()
  alter(f)
  await assert.rejects(runSetup(plan,f.driver),{message})
  assert.deepEqual(f.actions,[])
 }
})
test('a different transfer, a pause, a timeout and a Windows change after approval can never lead to installation',async()=>{
 for(const [alter,message] of [
  [f=>{f.s.transfers[0].meta={...f.inv.items[0],revision:'other'}},invalid],
  [f=>{f.s.transfers.push(receipt(f.inv.items[1]))},changed],
  [f=>{f.s.paused=true},interrupted],
  [f=>{f.s.transfers[0].state='paused'},interrupted],
  [f=>{f.noca.host.ready=false},windows],
  [f=>{f.s.transfers[0].state='running'},expired],
 ]){
  const f=fixture(),old=f.driver.enqueue
  f.driver.enqueue=async id=>{const r=await old(id);if(f.actions.length===1)alter(f);return r}
  await assert.rejects(runSetup(f.plan(),f.driver),{message})
  assert.equal(f.actions.includes('install'),false)
 }
})
test('CUDA checks both archive identities, ownership and the installed module before completion',async()=>{
 const f=fixture('cuda')
 f.s.transfers.push(receipt(f.cuda.packages[0]))
 f.data.diskFree=800_000_000+32*1024**2+f.cuda.packages[1].bytes-1
 await assert.rejects(runSetup(f.plan(),f.driver),{message:'Spazio insufficiente'})
 assert.deepEqual(f.actions,[])
 f.data.diskFree++
 await runSetup(f.plan(),f.driver)
 assert.deepEqual(f.actions,['cuda7.zip','install'])
 const wrong=fixture('cuda')
 wrong.driver.enqueue=async()=>({id:'other'})
 await assert.rejects(runSetup(wrong.plan(),wrong.driver),{message:invalid})
 const missing=fixture('cuda')
 missing.driver.install=async()=>true
 await assert.rejects(runSetup(missing.plan(),missing.driver),{message:changed})
})
