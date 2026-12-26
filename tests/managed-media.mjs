// Static contract fixtures only. No model, media decoder, IO or application.
import assert from 'node:assert/strict'
import {
  expired, explanation, invalidAnswer, mediaOwner, questionIssue, questionSize, readAnswer,
  requestFor, scope, selection, stillHere, ticketOf,
} from '../src/managed/media/model.ts'

const model='Sample local model'
const link={active:true,managed:true,cloud:false,pending:false,id:'session',engine:'Basalt',model}
const state={project:'project',chat:'chat',profile:{id:'profile',offline:true},stopped:false,paused:false,connection:link}
const owner=mediaOwner(state)
assert.ok(owner)
assert.deepEqual(scope(owner),{project:'project',chat:'chat'})
assert.ok(stillHere(owner,{...state,profile:{...state.profile,offline:false}}))
for(const invalid of [undefined,null,{...state,paused:true},{...state,stopped:true},{...state,connection:null},
  ...[{active:false},{pending:true},{id:''},{managed:false},{engine:'Other'},{cloud:true},{model:''}]
    .map(patch=>({...state,connection:{...link,...patch}}))]){
  assert.equal(mediaOwner(invalid),undefined)
  assert.equal(stillHere(owner,invalid),false)
}
for(const patch of [{chat:'next'},{project:'next'},{profile:{id:'next'}},
  {connection:{...link,id:'next'}},{connection:{...link,model:'other'}}]){
  assert.equal(stillHere(owner,{...state,...patch}),false)
}

const ticket='a'.repeat(32)
const file={ticket,kind:'image',name:'Sample.jpg',bytes:8*1024**2,width:800,height:450,expiresIn:120,model}
assert.equal(ticketOf(file),ticket)
const photo=selection(file,model)
assert.ok(photo)
assert.equal(photo.preview,undefined)
const video={...file,kind:'video',name:'Sample.mp4',bytes:16*1024**2,durationMs:10000}
assert.equal(selection(video,model).durationMs,10000)
assert.ok(selection({...video,width:1080,height:1920},model))
for(const patch of [{durationMs:0},{durationMs:10001},{durationMs:99.5},{width:1921},{width:1081,height:1081},{bytes:video.bytes+1}]){
  assert.equal(selection({...video,...patch},model),undefined)
}
for(const patch of [{kind:'url'},{name:'folder/path.png'},{name:'x\\y.png'},{name:''},{ticket:'bad'},
  {width:0},{height:-1},{bytes:file.bytes+1},{bytes:0},{model:'wrong'},{expiresIn:0},{expiresIn:121}]){
  assert.equal(selection({...file,...patch},model),undefined)
}
assert.equal(selection({...file,name:'a\u202eb.jpg'},model).name,'a�b.jpg')
const prefix='data:image/jpeg;base64,'
assert.equal(selection({...file,preview:prefix+'/9j/2Q=='},model).preview,prefix+'/9j/2Q==')
for(const preview of ['https://unavailable.invalid/picture','blob:sample','data:image/svg+xml,<svg/>',
  prefix+'AAAA',prefix+'/9j/<svg>',prefix+'/9j/^#==']){
  assert.equal(selection({...file,preview},model).preview,undefined)
}
const ask=(patch={})=>{
  const {s=state,now=5,until=6,text='  Which colour? ',checked=true}=patch
  return requestFor(owner,s,photo,until,now,text,checked)
}
assert.deepEqual(ask(),{project:state.project,chat:state.chat,ticket,prompt:'Which colour?',consent:true})
assert.equal(questionSize('  ø  '),2)
assert.equal(questionIssue('ø'.repeat(2000)),'')
for(const invalid of [{checked:false},{s:null},{s:{...state,paused:true}},{s:{...state,project:'other'}},
  {now:6},{until:NaN},{text:'  '},{text:'\u200bhi'},{text:'ø'.repeat(2001)}]){
  assert.equal(ask(invalid),undefined)
}
const answer={text:'Look carefully.',elapsed:0,model}
assert.deepEqual(readAnswer(answer,model),{text:answer.text,elapsed:0})
assert.equal(readAnswer({...answer,partial:true},model).partial,true)
for(const patch of [{model:'different'},{text:' '},{elapsed:NaN},{elapsed:-1}]){
  assert.equal(readAnswer({...answer,...patch},model),undefined)
}
assert.equal(explanation('MD-TICKET','fallback'),expired)
assert.equal(explanation('MD-REPLY','fallback'),invalidAnswer)
assert.match(explanation(new Error('MD-TOOLS'),'fallback'),/FFmpeg/)
assert.equal(explanation('unknown raw error','fallback'),'fallback')
console.log('PASS managed media identity, expiry, consent, formats, inert preview and response checks')
