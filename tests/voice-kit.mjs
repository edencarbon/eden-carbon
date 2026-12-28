// Synthetic inventory and IPC only. No package, model, media device or network access.
import assert from 'node:assert/strict'
import test from 'node:test'
import {packageState} from '../src/package-state.ts'
import {componentMatcher,setupAliases} from '../src/setup/find.ts'
import {changed,interrupted,invalid,pending,planSetup,reviewScope,voiceSpace} from '../src/setup/plan.ts'
import {runSetup} from '../src/setup/run.ts'
import {voiceBlocked,voiceFiles,voiceRecovery,voiceRuntime} from '../src/setup/voice-kit.ts'
import {canFetchVoiceArchive,canUseSpeech,needsVoiceCheck,recordVoiceCheck,reviewedSpeech,subscribeVoiceCheck,voiceArchive} from '../src/setup/voice-recheck.ts'

const key='voice-kit'
const assets=[key,'whisper','whisper-turbo','kokoro-lexicon','kokoro-if-sara','kokoro-im-nicola',
 'kokoro-af-heart','kokoro-am-michael','kokoro-ef-dora','kokoro-em-alex','kokoro-ff-siwis']
const archives=['espeak-ng','python','numpy','omnivision','flatbuffers','protobuf','packaging']
const all=[...assets,...archives]
const minimum=(200+32)*1024**2
const margin=32*1024**2
const revision='a'.repeat(40)
const runtime=()=>({version:revision,hash:'b'.repeat(64)})
const pin=(code,i)=>({code,name:code,file:code+'.fixture',id:(i+1).toString(16).padStart(64,'0'),bytes:1024,
 component:'package',source:'https://example.invalid/'+code,url:'https://example.invalid',license:'test',
 repo:'fixture',revision:i===0?revision:'v1'})
const done=meta=>({meta,id:meta.id,state:'done',done:meta.bytes,size:meta.bytes,updated:1})
function fixture({installed=false,cached=[]}={}){
 const items=[...all,'whisper-tiny'].map(pin)
 const inv={items,stage:'',installed:installed?{[key]:runtime()}:{},packageIssues:{},
  groups:{[key]:[...all],whisper:['whisper','whisper-tiny']}}
 const s={profile:{id:'local',offline:false},project:'p',chat:'c',paused:false,stopped:false,
  transfers:items.filter(i=>cached.includes(i.code)).map(done)}
 const data={s,inv,diskFree:2*minimum},calls=[],phases=[]
 const driver={
  now:()=>0,check:()=>{},read:async()=>data,show:work=>phases.push(work.phase),
  delay:async()=>assert.fail('expected immediate fixture completion'),
  enqueue:async id=>{
   const meta=items.find(pin=>pin.id===id)
   assert.ok(meta)
   calls.push(meta.code)
   s.transfers=s.transfers.filter(t=>t.id!==id)
   s.transfers.push({...done(meta),updated:2})
   delete inv.packageIssues[id]
   return {id}
  },
  install:async method=>{
   calls.push(method)
   if(installed){
    assert.equal(method,'component.verify')
    return 'CarbonVoice-1 verificato. Nessun modello avviato.'
   }
   assert.equal(method,'component.install')
   inv.installed[key]=runtime()
   return inv.installed[key]
  },
 }
 return {s,inv,data,driver,calls,phases,plan:()=>planSetup(key,data)}
}

test('Turbo on disk only needs the shared Whisper archive when the CLI is missing',()=>{
 const f=fixture({cached:['whisper-turbo']})
 const review=()=>planSetup('whisper-engine',f.data)
 assert.throws(review,{message:changed})
 f.inv.whisperRepair='blocked'
 assert.throws(review,{message:changed})
 f.inv.whisperRepair='missing'
 const plan=review()
 assert.equal(plan.method,'files')
 assert.deepEqual(plan.files.map(file=>file.pin.code),['whisper'])
 assert.equal(plan.bytes,1024)
 assert.notEqual(plan.signature,planSetup('whisper',f.data).signature)
 assert.deepEqual(planSetup('whisper',f.data).files.map(file=>file.pin.code),['whisper','whisper-tiny'])
 f.inv.groups.whisper=['whisper','unknown']
 assert.throws(review)
 assert.deepEqual(f.calls,[])
})

test('voice discovery keeps Tiny standalone and reviews all 18 audio files before the first installation',async()=>{
 for(const term of ['Kokoro 82M','Whisper Large v3 Turbo','eSpeak NG','TTS','speech','voice-kit']){
  assert.ok(componentMatcher(term)(key,setupAliases.voice),term)
 }
 assert.equal(componentMatcher('tiny')(setupAliases.voice),false)
 for(const cached of [[],['whisper','python','numpy','omnivision'],all]){
  const f=fixture({cached})
  const missing=all.filter(code=>!cached.includes(code))
  f.s.profile.offline=missing.length===0
  f.data.diskFree=minimum+missing.length*1024-1
  assert.equal(f.plan().lowSpace,true)
  await assert.rejects(runSetup(f.plan(),f.driver),{message:'Spazio insufficiente'})
  assert.deepEqual(f.calls,[])
  f.data.diskFree++
  const plan=f.plan()
  assert.equal(plan.method,'component.install')
  assert.equal(plan.bytes,missing.length*1024)
  assert.equal(plan.online,missing.length!==0)
  assert.deepEqual(plan.files.map(f=>f.pin.code),all)
  await runSetup(plan,f.driver)
  assert.deepEqual(f.calls,[...missing,'component.install'])
  assert.equal(f.phases.at(-1),'verify')
  assert.equal(voiceRuntime(f.inv),'installed')
  assert.equal(f.plan().online,false)
  assert.deepEqual(planSetup('whisper',f.data).files.map(f=>f.pin.code),['whisper','whisper-tiny'])
 }
})

test('repair checks only the 11 external audio files and verifies the installed engine once',async()=>{
 for(const lost of assets){
  const f=fixture({installed:true,cached:assets})
  const missing=f.s.transfers.find(t=>t.meta.code===lost)
  f.inv.packageIssues[missing.id]={kind:'missing',updated:missing.updated}
  // Removing the original Python/ONNX packages is a supported state.
  f.inv.items=f.inv.items.filter(pin=>!archives.includes(pin.code))
  const view=packageState(voiceFiles(f.inv),key,f.s.transfers)
  assert.equal(view.retry,true)
  assert.deepEqual(view.missing.map(item=>item.code),[lost])
  assert.equal(view.size-view.done,1024)
  f.data.diskFree=margin+1023
  assert.equal(f.plan().lowSpace,true)
  await assert.rejects(runSetup(f.plan(),f.driver),{message:'Spazio insufficiente'})
  assert.deepEqual(f.calls,[])
  f.data.diskFree++
  const plan=f.plan()
  assert.equal(plan.lowSpace,false)
  assert.equal(plan.method,'files')
  assert.deepEqual(plan.files.map(file=>file.pin.code),assets)
  assert.equal(plan.bytes,1024)
  f.s.profile.offline=true
  assert.throws(()=>reviewScope(f.s,plan),{message:interrupted})
  f.s.profile.offline=false
  await runSetup(plan,f.driver)
  assert.deepEqual(f.calls,[lost,'component.verify'])
  assert.equal(f.phases.at(-1),'verify')
  assert.equal(packageState(voiceFiles(f.inv),key,f.s.transfers).complete,true)
 }
})

test('repair counts one reserve for the entire transfer, never for a read-only check',()=>{
 assert.equal(voiceSpace(0,true,false),0)
 assert.equal(voiceSpace(0,true,true),margin)
 assert.equal(voiceSpace(522240,true,true),margin+522240)
 assert.equal(voiceSpace(0,false,false),minimum)
 const f=fixture({installed:true,cached:assets})
 f.data.diskFree=0
 assert.equal(f.plan().lowSpace,false)
 f.s.transfers[3].state='removed'
 f.s.transfers[3].done=0
 f.s.transfers[4].state='paused'
 f.s.transfers[4].done=20
 f.data.diskFree=margin+2048-21
 assert.equal(f.plan().lowSpace,true)
 f.data.diskFree++
 assert.equal(f.plan().lowSpace,false)
 assert.equal(f.plan().bytes,2048-20)
 f.s.transfers[4].done=1024
 f.s.transfers[3]=done(f.s.transfers[3].meta)
 f.data.diskFree=margin-1
 assert.equal(f.plan().lowSpace,true)
})

test('an occupied engine cannot authorize a download or a silent reinstall',async()=>{
 for(const issue of ['script','python','path','archive','blocked','unexpected','',null]){
  const f=fixture({cached:['whisper','whisper-tiny']})
  const first=f.plan()
  f.inv.voiceIssue=issue
  assert.throws(f.plan,{message:voiceBlocked})
  await assert.rejects(runSetup(first,f.driver),{message:voiceBlocked})
  assert.deepEqual(f.calls,[])
  assert.equal(voiceRuntime(f.inv),'invalid')
  const files={script:'speak.py',python:'python.exe',path:'python313._pth'}
  assert.deepEqual(voiceRecovery(f.inv),files[issue]?{kind:'file',file:files[issue],repair:issue}:
   issue==='archive'?{kind:'archive',file:'python.fixture'}:{kind:'blocked'})
  const tiny=planSetup('whisper',f.data)
  assert.equal(tiny.online,false)
  assert.deepEqual(tiny.files.map(f=>f.pin.code),['whisper','whisper-tiny'])
  f.inv.installed[key]=runtime()
  assert.deepEqual(voiceRecovery(f.inv),{kind:'blocked'})
  assert.throws(f.plan,{message:voiceBlocked})
 }
 const missing=fixture()
 assert.equal(voiceRecovery(missing.inv),undefined)
 missing.inv.voiceIssue='archive'
 missing.inv.items=missing.inv.items.filter(pin=>pin.code!=='python')
 assert.deepEqual(voiceRecovery(missing.inv),{kind:'blocked'})
})

test('a failed voice check follows only this profile until a full verification succeeds',()=>{
 const first='voice-a',other='voice-b'
 assert.equal(needsVoiceCheck(first),false)
 recordVoiceCheck(first,false)
 assert.equal(needsVoiceCheck(first),true)
 assert.equal(needsVoiceCheck(other),false)
 recordVoiceCheck(other,true)
 assert.equal(needsVoiceCheck(first),true)
 recordVoiceCheck(first,true)
 assert.equal(needsVoiceCheck(first),false)
})

test('rejected voice kit leaves Windows voices and independent Tiny available',()=>{
 const first='voice-broken',other='voice-elsewhere'
 const engines=[
  {id:'kokoro:if_sara',mode:'voice'},
  {id:'whisper-turbo:it',mode:'dictation'},
  {id:'sapi-voice',mode:'voice'},
  {id:'sapi-input',mode:'dictation'},
 ]
 const inventory={engines,whisper:true}
 const events=[]
 const release=subscribeVoiceCheck(()=>events.push(needsVoiceCheck(first)))
 try{
  recordVoiceCheck(first,false)
  recordVoiceCheck(first,false)
  assert.deepEqual(reviewedSpeech(first,inventory),{engines:engines.slice(2),whisper:true})
  assert.equal(engines.length,4)
  assert.equal(reviewedSpeech(other,inventory),inventory)
  assert.equal(canUseSpeech(first,'whisper-turbo:it','sapi-voice'),false)
  assert.equal(canUseSpeech(first,'whisper','kokoro:if_sara'),false)
  assert.equal(canUseSpeech(first,'whisper','sapi-voice'),true)
  assert.equal(canUseSpeech(other,'whisper-turbo:it','kokoro:if_sara'),true)
  recordVoiceCheck(first,true)
  assert.equal(reviewedSpeech(first,inventory),inventory)
  assert.deepEqual(events,[true,false])
 }finally{release();recordVoiceCheck(first,true)}
})

function missingArchive(){
 const f=fixture({cached:assets})
 f.inv.voiceIssue='archive'
 f.inv.installed.python={hash:'a'.repeat(64)}
 const python=f.inv.items.find(p=>p.code==='python')
 Object.assign(python,{origin:'vendor',format:'ZIP',file:'embedded-123.zip'})
 const plan=()=>voiceArchive(f.inv,f.s)
 return {...f,python,archive:plan}
}

test('Python ZIP repair is scoped to the missing archive even when standalone Python is installed',()=>{
 const f=missingArchive()
 const offer=f.archive()
 assert.equal(offer.pin.id,f.python.id)
 assert.equal(offer.remaining,1024)
 assert.equal(offer.required,33*1024**2+1024)
 assert.equal(canFetchVoiceArchive(offer,f.s,offer.required),true)
 for(const free of [undefined,NaN,Infinity,0,offer.required-1])
  assert.equal(canFetchVoiceArchive(offer,f.s,free),false)
 for(const [obj,field] of [[f.s,'paused'],[f.s,'stopped'],[f.s.profile,'offline']]){
  obj[field]=true
  assert.equal(canFetchVoiceArchive(f.archive(),f.s,offer.required),false)
  assert.notEqual(f.archive().key,offer.key)
  obj[field]=false
 }
 const t=done(f.python)
 f.s.transfers.push(done({...f.python,id:'b'.repeat(64),revision:'older'}))
 assert.equal(f.archive().key,offer.key)
 f.s.transfers.push(t)
 assert.equal(f.archive(),undefined)
 f.inv.packageIssues[t.id]={kind:'missing',updated:t.updated-1}
 assert.equal(f.archive(),undefined)
 f.inv.packageIssues[t.id].updated=t.updated
 assert.equal(f.archive().remaining,1024)
 delete f.inv.packageIssues[t.id]
 t.done=256
 for(const state of ['running','queued','checking']){
  t.state=state
  assert.equal(f.archive().busy,true)
  assert.equal(canFetchVoiceArchive(f.archive(),f.s,offer.required),false)
 }
 for(const state of ['paused','error']){
  t.state=state
  assert.equal(f.archive().remaining,768)
  assert.equal(f.archive().required,offer.required-256)
 }
 assert.deepEqual(f.calls,[])
})

test('recovery cannot change the approved ZIP, session or transfer revision',()=>{
 for(const edit of [
  f=>f.s.profile.id='second',f=>f.s.project='p2',f=>f.s.chat='c2',
  f=>f.inv.voiceIssue='python',f=>f.inv.voiceIssue='blocked',f=>f.inv.installed[key]=runtime(),
  f=>f.python.id='b'.repeat(64),f=>f.python.revision='v2',f=>f.python.source='https://other.invalid',
  f=>f.python.external=true,f=>f.python.origin='hf',f=>f.python.format='WHL',f=>f.python.file='../python.zip',
  f=>f.python.ticket='draft',f=>f.python.weightkit=true,f=>f.inv.items.push({...f.python}),
  f=>f.inv.packageIssues[f.python.id]={kind:'blocked',updated:2},
  f=>f.s.transfers.push(done({...f.python,revision:'old'})),
  f=>f.s.transfers.push(done(f.python),done(f.python)),
 ]){
  const f=missingArchive(),before=f.archive()
  edit(f)
  assert.notEqual(f.archive()?.key,before.key)
  assert.deepEqual(f.calls,[])
 }
})

test('audio setup never silently changes source, scope, runtime or consent group',async()=>{
 for(const mutate of [
  f=>f.inv.groups[key].push('whisper-tiny'),
  f=>f.inv.groups[key].pop(),
  f=>f.inv.groups[key][1]='whisper-tiny',
  f=>f.inv.items[0].external=true,
  f=>f.inv.items[1].weightkit=true,
  f=>f.inv.items[2].id=f.inv.items[0].id,
  f=>f.inv.items[3].component='cuda',
  f=>f.inv.items.push({...f.inv.items[0]}),
 ]){
  const f=fixture()
  mutate(f)
  assert.throws(f.plan,{message:invalid})
  assert.deepEqual(f.calls,[])
 }
 for(const mutate of [
  f=>f.s.profile.id='other',f=>f.s.chat='new',f=>f.s.project='new',
  f=>f.inv.installed[key].hash='e'.repeat(64),
  f=>delete f.inv.installed[key],f=>f.inv.items[4].source='https://other.invalid',
 ]){
  const f=fixture({installed:true}),plan=f.plan()
  mutate(f)
  await assert.rejects(runSetup(plan,f.driver),{message:changed})
  assert.deepEqual(f.calls,[])
 }
 const busy=fixture()
 busy.s.transfers.push({...done(busy.inv.items[1]),state:'running',done:2})
 await assert.rejects(runSetup(busy.plan(),busy.driver),{message:pending})
 assert.deepEqual(busy.calls,[])
 const blocked=fixture({installed:true,cached:assets})
 blocked.inv.packageIssues[blocked.s.transfers[1].id]={kind:'blocked',updated:1}
 assert.throws(blocked.plan,{message:invalid})
 assert.deepEqual(blocked.calls,[])
})

test('voice installation and repair reject invalid native receipts, verification failure or lost files',async()=>{
 for(const receipt of [null,{}, {hash:'a'.repeat(64)}, {version:revision,hash:'bad'}, {...runtime(),version:'v2'}]){
  const f=fixture({cached:all})
  f.driver.install=async()=>{f.inv.installed[key]=receipt;return runtime()}
  await assert.rejects(runSetup(f.plan(),f.driver),{message:changed})
  assert.equal(voiceRuntime(f.inv),'invalid')
  assert.throws(f.plan,{message:changed})
 }
 const lost=fixture({cached:all})
 lost.driver.install=async()=>{
  lost.s.transfers.shift()
  lost.inv.installed[key]=runtime()
  return runtime()
 }
 await assert.rejects(runSetup(lost.plan(),lost.driver),{message:changed})
 const bad=fixture({installed:true,cached:assets.slice(1)})
 bad.driver.install=async()=>true
 await assert.rejects(runSetup(bad.plan(),bad.driver),{message:invalid})
 assert.deepEqual(bad.calls,[key])
})
