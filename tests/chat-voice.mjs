// Run with Node's TypeScript stripping. No hardware, browser or native bridge.
import assert from 'node:assert/strict'
import './spoken-reply.mjs'
import { appendDictation, callReply, callTarget, grantFields, sameTarget, selectSpeech, setupDestination } from '../src/voice/call.ts'
import { VoiceGate } from '../src/voice/signal.ts'
import { createSpeechPreferences, defaultSpeech, speechOutput } from '../src/voice/speechPreferences.ts'

const model = {id:'a'.repeat(64),name:'Fixture'}
{
  const missing={engines:[],whisper:false}
  const input={...missing,whisper:true}
  const reader={engines:[{id:'one',lang:'en',mode:'voice'}],whisper:false}
  assert.equal(setupDestination('dictate',missing,'en'),'whisper')
  assert.equal(setupDestination('dictate',input,'en'),undefined)
  assert.equal(setupDestination('call',missing,'en'),'voice')
  assert.equal(setupDestination('call',input,'en'),'voice')
  assert.equal(setupDestination('call',reader,'en'),'whisper')
  assert.equal(setupDestination('call',{...missing,whisperRepair:'blocked'},'en'),'whisper')
  assert.equal(setupDestination('call',{...reader,whisper:true},'en'),undefined)
  assert.equal(setupDestination('call',input,'de'),'review')
  assert.equal(setupDestination('call',missing,'de'),'review')
  assert.equal(setupDestination('dictate',missing,'de'),'whisper')
}
const local = {models:[model],settings:{model:model.id}}
const gguf = callTarget(local)
assert.deepEqual(gguf,{model:model.id,connection:null,label:model.name})
assert.equal(callTarget({...local,models:[]}),undefined)
const binding = {active:true,id:'unique',managed:true,cloud:false,pending:false,engine:'Basalt',model:'Managed',port:8765}
const managed = callTarget({...local,connection:binding})
assert.equal(managed.connection,binding.id)
assert.equal(callTarget({...local,managedBusy:true}),undefined)
assert.equal(callTarget({...local,managedBusy:true,connection:{...binding,active:false}}),undefined)
assert.deepEqual(callTarget({...local,managedBusy:true,connection:binding}),managed)
assert.equal(sameTarget(gguf,managed),false)
assert.equal(sameTarget(managed,{...managed,connection:'renewed'}),false)
assert.equal(sameTarget(gguf,{...gguf,model:'other'}),false)
assert.equal(sameTarget(gguf,undefined),false)
assert.equal(sameTarget(gguf,callTarget(local)),true)
for(const patch of [{managed:false,host:'127.0.0.1'},{managed:undefined},{pending:true},{cloud:true},
  {active:undefined},{active:0},{active:false,pending:undefined},{pending:undefined},
  {cloud:undefined},{model:''},{id:''},{engine:'Strata'},{port:0},{port:65536},{active:false,pending:true}])
  assert.equal(callTarget({...local,connection:{...binding,...patch}}),undefined)
assert.deepEqual(callTarget({...local,connection:{...binding,active:false}}),gguf)
assert.deepEqual(grantFields({mode:'dictate'}),{input:true,output:false,consent:true})
for (const target of [gguf,managed]) assert.deepEqual(grantFields({mode:'call',target}),{
  input:true,output:true,consent:true,call:true,autoSend:true,model:target.model,connection:target.connection,
})

const engines = [
  {mode:'voice',lang:'it',id:'sapi'},
  {mode:'voice',lang:'fr',id:'fr',recommended:true},
  {mode:'dictation',lang:'it',id:'windows'},
  {mode:'dictation',lang:'en',id:'whisper-turbo:en',recommended:true},
]
assert.equal(selectSpeech({engines,whisper:false},'it').recognizer,'windows')
assert.equal(selectSpeech({engines,whisper:true},'it').recognizer,'whisper')
assert.equal(selectSpeech({engines,whisper:false},'en').reader,'')
assert.equal(selectSpeech({engines,whisper:false},'de').recognizer,'')
engines.push({mode:'dictation',lang:'it',id:'whisper-turbo:it'}, {mode:'voice',lang:'it',id:'kokoro:if_sara',recommended:true})
assert.deepEqual(selectSpeech({engines,whisper:true},'it'),{reader:'kokoro:if_sara',language:'it',recognizer:'whisper-turbo:it'})
assert.equal(selectSpeech({engines,whisper:true},'it','whisper').recognizer,'whisper')
assert.equal(selectSpeech({engines,whisper:true},'it','windows').recognizer,'windows')
assert.equal(selectSpeech({engines,whisper:false},'it','whisper').recognizer,'whisper-turbo:it')
assert.equal(selectSpeech({engines,whisper:true},'it','whisper-turbo:fr').recognizer,'whisper-turbo:it')
assert.equal(selectSpeech({engines,whisper:true},'de','windows').recognizer,'whisper')
engines.push({mode:'dictation',lang:'it',id:'recommended',recommended:true})
assert.equal(selectSpeech({engines,whisper:true},'it').recognizer,'recommended')

assert.equal(appendDictation('Old text','  Hi '),'Old text Hi')
assert.equal(appendDictation('Old text\n', 'Hi'),'Old text\nHi')
assert.equal(appendDictation('','Hi'),'Hi')
assert.equal(appendDictation('','\n'),undefined)
assert.equal(appendDictation('', 'bad\0text'),undefined)
assert.equal(appendDictation('a'.repeat(255998),'é'),undefined)
assert.equal(appendDictation('a'.repeat(255997),'é')?.length,255999)
const fallback = {engines: [
  {mode:'voice',lang:'it',id:'kokoro:second'},
  {mode:'voice',lang:'it',id:'sapi'},
  {mode:'voice',lang:'es',id:'kokoro:preferred',recommended:true},
],whisper:false}
assert.equal(selectSpeech(fallback,'it').reader,'sapi')
assert.equal(selectSpeech(fallback,'es').reader,'kokoro:preferred')
assert.equal(selectSpeech(fallback,'fr').reader,'')

// Only an explicit choice is shared by the call review and the saved reader.
// Device, recognition, transcript and permission data must never follow it.
{
  const prefs = createSpeechPreferences()
  const inventory = {engines,whisper:true}
  const option = (source = inventory, profile = 'one', lang = 'it') =>
    speechOutput(source,lang,prefs.get(profile,lang))
  const choose = patch => prefs.update('one','it',inventory,patch)
  let changes = 0
  const stop = prefs.subscribe(() => { changes++ })
  assert.deepEqual(defaultSpeech,{reader:'',rate:0,volume:85})
  assert.equal(option().reader,'kokoro:if_sara')
  assert.equal(option(fallback).reader,'sapi')
  assert.equal(prefs.get('one','it'),defaultSpeech)
  assert.equal(changes,0)
  choose({reader:'sapi',rate:-4,volume:0,session:'private',output:'sink',input:'mic',
    recognizer:'dictation',consent:true,autoSend:true,text:'discard'})
  assert.deepEqual(prefs.get('one','it'),{reader:'sapi',rate:-4,volume:0})
  assert.equal(Object.isFrozen(prefs.get('one','it')),true)
  assert.equal(option().reader,'sapi')
  assert.equal(option().volume,0)
  assert.equal(option(inventory,'two').reader,'kokoro:if_sara')
  assert.equal(option(inventory,'two').rate,0)
  assert.equal(option(inventory,'one','fr').reader,'fr')
  assert.equal(option(inventory,'one','fr').volume,85)
  prefs.update('one','fr',inventory,{reader:'fr',rate:2,volume:55})
  assert.deepEqual(prefs.get('one','fr'),{reader:'fr',rate:2,volume:55})
  for(const reader of ['windows','fr','unknown','']) choose({reader})
  for(const rate of [-5,5,0.5,NaN,'2']) choose({rate})
  for(const volume of [-1,101,0.5,Infinity,'80']) choose({volume})
  assert.deepEqual(prefs.get('one','it'),{reader:'sapi',rate:-4,volume:0})
  assert.equal(changes,2)
  stop()
  const removed = {engines:engines.filter(e=>e.id!=='sapi'),whisper:true}
  assert.equal(option(removed).reader,'kokoro:if_sara')
  const noReader = {engines:engines.filter(e=>e.mode!=='voice'),whisper:true}
  assert.equal(option(noReader).reader,'')
  assert.equal(speechOutput(undefined,'it',prefs.get('one','it')).reader,'')
  prefs.update('one','it',noReader,{rate:3,volume:99})
  assert.equal(option().volume,0)
  prefs.update('one','it',removed,{rate:4,volume:100})
  assert.equal(option().reader,'sapi')
  assert.equal(option(removed).volume,100)
  assert.equal(option().rate,4)
  choose({rate:defaultSpeech.rate})
  assert.deepEqual(prefs.get('one','it'),{reader:'sapi',rate:0,volume:100})
  choose({volume:defaultSpeech.volume})
  assert.deepEqual(prefs.get('one','it'),{reader:'sapi',rate:0,volume:85})
  assert.equal(changes,2)
  assert.equal(createSpeechPreferences().get('one','it'),defaultSpeech)
}

const turn={id:'j',message:'m'}
const reply={id:'m',role:'assistant',status:'done',text:'Approved reply'}
const job={id:'j',kind:'chat',status:'done',spec:{message:'m'}}
const read=(j={},m={})=>callReply({jobs:[{...job,...j}],messages:[{...reply,...m}]},turn)
assert.deepEqual(read(),{state:'done',text:reply.text})
for(const status of ['running','queued','starting']) assert.equal(read({status}).state,'pending')
for(const status of ['error','cancelled','paused','interrupted']) assert.equal(read({status}).state,'error')
for(const patch of [{id:'different'},{role:'user'},{text:'  '},{status:'streaming'}])
  assert.equal(read({},patch).state,'error')
assert.equal(read({kind:'agent'}).state,'error')
assert.equal(read({spec:{message:'different'}}).state,'error')
assert.equal(read({id:'stale'}).state,'missing')
const gate = new VoiceGate()
for(let i=0;i<600;i++) gate.update(new Int16Array(800).fill(100))
assert.equal(gate.hasSpeech,false)
const utterance = new VoiceGate()
for(let i=0;i<4;i++)utterance.update(new Int16Array(800).fill(2500))
assert.equal(utterance.hasSpeech,true)
for(let i=0;i<25;i++)assert.equal(utterance.update(new Int16Array(800)).silence,false)
assert.equal(utterance.update(new Int16Array(800)).silence,true)
console.log('PASS local voice targets, consent, engine selection, turn matching and speech gate')
