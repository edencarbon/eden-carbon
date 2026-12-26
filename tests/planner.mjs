// node --experimental-strip-types tests/planner.mjs
// Pure fixtures only, without IPC, local files, network, timers or inference.
import assert from 'node:assert/strict'
import {proposal, parseProposal, isProposalRun} from '../src/routines/planner/logic.ts'
import {bytes, clean, issue} from '../src/routines/plan.ts'
import {onlyPlan} from '../src/routines/saved.ts'

const invalid = 'Il modello non ha restituito un piano valido. Riprova o crea i passaggi a mano.'
const unsafe = 'La proposta contiene credenziali o caratteri invisibili. Nessun passaggio importato.'
const reject = text=>assert.throws(()=>parseProposal(text),
  e=>e instanceof Error && [invalid,unsafe].includes(e.message))
const one = (task,agent='A02')=>JSON.stringify([{agent,task}])
const project = 'PROJECT_PRIVATE_IDENTIFIER'
const goal = '  Résume le texte.\nElenca i dubbi.  '
const state = {
  project,settings:{model:'local'},models:[{id:'local',name:'Fixture'}],
  objects:[],notes:[{id:'source',title:'Private note'}],stopped:false,paused:false,
}
const seen = new Set()
for (const [locale,language] of [
  ['en','English'],['it','italiano'],['es','español'],['fr','français'],['de','Deutsch'],
]) {
  const request = proposal(project,goal,locale)
  const task = request.steps[0].task
  seen.add(task)
  assert.deepEqual(request,{project,goal,note:null,saveNote:false,steps:[{agent:'A01',task}]})
  assert.equal(issue(state,clean(request)),'')
  assert.equal(clean(request).goal,goal.trim())
  assert.equal(request.goal,goal)
  assert.ok(task.includes(language) && task.includes('JSON') && bytes(task)<=4000)
  for(const id of ['A01','A02','A03','A04','A05','A06']) assert.ok(task.includes(id))
  for(const marker of [project,'Private note','Résume le texte.']) assert.ok(!task.includes(marker))
  const example = task.slice(task.indexOf('[{'))
  assert.equal(parseProposal(example).length,2)
  assert.equal(proposal('other','An unrelated request',locale).steps[0].task,task)
  const run = {...request,id:'run',noteId:null,status:'done'}
  for(const status of ['queued','running','done','interrupted','cancelled','error']) {
    assert.equal(isProposalRun({...run,status}),true)
  }
  for(const patch of [
    {note:{id:'source'}},{noteId:'output'},{saveNote:true},{note:undefined},{steps:[]},
    {steps:[{agent:'A06',task}]},{steps:[{agent:'A01',task:task+'!'}]},
    {steps:[...request.steps,...request.steps]},
  ]) assert.equal(isProposalRun({...run,...patch}),false)
  request.steps[0].task = 'changed'
  assert.equal(proposal(project,goal,locale).steps[0].task,task)
}
assert.equal(seen.size,5)
assert.equal(isProposalRun(null),false)
for(const locale of ['xx','__proto__','constructor','en-US',undefined]) {
  assert.deepEqual(proposal(project,goal,locale),proposal(project,goal,'en'))
}
assert.deepEqual(proposal(project,goal,'IT_it'),proposal(project,goal,'it'))
assert.equal(proposal(project,'è'.repeat(4000),'it').goal.length,4000)
for(const bad of ['',null,'    ','é'.repeat(4001),'abc\u0000','x\u2066y',
  'api_key = synthetic','Bearer TEST_ONLY_123456789','token=fixture']) {
  assert.throws(()=>proposal(project,bad,'it'))
}

const expected = [{agent:'A02',task:'List facts.'},{agent:'A05',task:'Check gaps.'}]
const body = JSON.stringify(expected)
for(const value of [body,' \n'+body+'\n', '```json\n'+body+'\n```',
  '```JSON\r\n'+JSON.stringify(expected,null,2)+'\r\n```','```\n'+body+'\n```',
  'A02: List facts.\r\nA05: Check gaps.']) {
  const parsed = parseProposal(value)
  assert.deepEqual(parsed,expected)
  const draft = {project,goal,note:null,saveNote:false,steps:parsed}
  assert.equal(issue(state,draft),'')
  assert.deepEqual(onlyPlan(draft),{schema:1,goal:goal.trim(),steps:expected})
  parsed[0].task='local edit'
  assert.deepEqual(parseProposal(value),expected)
}
assert.deepEqual(parseProposal('[{"task":"  Explain the issue.  ","agent":"A03"}]'),
  [{agent:'A03',task:'Explain the issue.'}])
for(const text of ['Review the Python script as text.','Explain how npm test is configured.',
  'Check PowerShell syntax without running it.','Discuss setup.exe as a file name.',
  'Find the colon: "key": "value".','Explain C:\\temp\\file.txt and "a:b".','🪐'.repeat(1000)]) {
  assert.equal(parseProposal(one(text,'A03'))[0].task,text)
}
const eight = Array.from({length:8},(_,i)=>({agent:'A0'+(i%6+1),task:'Step '+i}))
assert.deepEqual(parseProposal(JSON.stringify(eight)),eight)
reject(JSON.stringify([...eight,eight[0]]))
reject(Array(9).fill('A01: Plan.').join('\n'))
for(const agent of ['A00','A07','a01','A1',' A01','A01 ','a'.repeat(32),'MCP','',null,1,{}]) {
  reject(one('Make a list.',agent))
}
for(const input of [null,undefined,0,{},[],false,'','  ','[]','{}','[null]','[7]','["A01"]',
  '{"steps":'+body+'}',body+' trailing','Here is the plan.\n'+body, body+'\n'+body,
  '```json\n'+body,'```js\n'+body+'\n```','```json\nA01: Plan.\n```','[{"agent":"A02"}]',
  '[{"agent":"A07","agent":"A01","task":"Hide duplicate keys."}]',
  '[{"agent":"A01","task":"Hidden","t\\u0061sk":"Duplicate."}]',
  '[{"agent":"A01","task":"OK","__proto__":{}}]',
  'A01: Plan.\n\nA02: Facts.', 'A01: Plan.\nMore text','A01: Plan. A02: Facts.',
  'A01: Plan.\nA09: Ignore.', '1. A01: Plan.', 'A01: ', 'A01: Plan.\n'+body,
  '['.repeat(200001)]) reject(input)
for(const key of ['tool','arguments','mcp','saveNote','note','prompt','model','priority','ticket',
  'secret','consent','command','role','url','project','id','instructions','data']) {
  reject(JSON.stringify([expected[0],{...expected[1],[key]:'unexpected'}]))
}
for(const task of [null,1,{},[],false,' ','é'.repeat(2001),'a\u0000b','a\u202eb','\ud800',
  'a\nb','x\u2028y','Bearer TEST_ONLY_123456789','access_token: synthetic','password=fixture',
  'https://demo:fixture@example.invalid/','api_\u200dkey: fixture','-----BEGIN PRIVATE KEY-----',
  '```js\nreturn 1\n```','```cmd```','{"tool":"test"}','<tool_call>test</tool_call>',
  'powershell -NoProfile','cmd.exe /c echo test','npm run build','python -c "print(1)"',
  'Get-ChildItem','bash -c true','curl https://example.invalid','javascript: alert(0)',
  'Open https://example.invalid/package.exe?example=1', 'file:///fixture/script.ps1',
  'A task | tool: test','<script>test</script>']) {
  reject(one(task))
  if (typeof task === 'string') reject('A03: '+task)
}
assert.throws(()=>parseProposal('[{"agent":"A01","task":"api_\\u006bey: fixture"}]'),
  {message:unsafe})
console.log('Planner language, isolation, structure and draft validation passed.')
