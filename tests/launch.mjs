import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installerFor, compareInstaller, canReadInstaller } from '../src/updates/installer.ts'
import { firstScreen, checkUpdatesOnLaunch, launchUpdate } from '../src/launch/start.ts'
import { contextHistory, metricHistory, fixedPoints } from '../src/launch/metrics.ts'
import { commandRoute, draftShortcut, createHandoff, draftLength, fits, suggested, destinationText, generationPage } from '../src/launch/intent.ts'
import {serviceShortcut,triggerAt,referenceShortcut} from '../src/triggers.ts'
import {canLeaveForCoordination, prepareCoordination, protectPlan} from '../src/launch/coordination.ts'
import {cardRoute,nocaCommand,nocaSuggestions,offerControl,takeControl} from '../src/noca/command.ts'

function coordinatorState() {
  return {
    profile:{id:'local'}, project:'project', chat:'thread',
    projects:[{id:'project',archived:0}], chats:[{id:'thread'}],
    settings:{model:'chosen'}, managedInstalled:true, stopped:false, paused:false,
    connection:{id:'service',engine:'Basalt',model:'fixture',active:true,managed:true,pending:false,cloud:false},
  }
}

test('coordinator opens an isolated, editable plan without an attachment or permission',()=>{
  const s=coordinatorState()
  const source=structuredClone(s)
  const goal='  Prepare a short outline.\nKeep the closing line.'
  const steps=[{agent:'A01',task:'Outline the work.'},{agent:'A05',task:'Review the outline.'}]
  const expected=structuredClone(steps)
  const draft=prepareCoordination({view:'chat'},source,s,{kind:'plan',goal,steps})
  assert.ok(draft)
  assert.deepEqual(draft.page,{view:'automations'})
  assert.equal(draft.read({...draft.page},s),undefined)
  assert.deepEqual(s,source)
  steps[0].task='Changed after handoff'
  const first=draft.read(draft.page,s)
  assert.deepEqual(first,{kind:'plan',plan:{project:s.project,goal,steps:expected,note:null,saveNote:false}})
  first.plan.steps[0].task='Local edit'
  assert.deepEqual(draft.read(draft.page,s).plan.steps,expected)
  const empty={...s,settings:{model:''},connection:undefined}
  assert.ok(prepareCoordination({view:'home'},empty,empty,{kind:'plan',goal,steps}))
})

test('coordinator enforces the existing proposal shape and UTF-8 limits',()=>{
  const s=coordinatorState()
  const plan=(steps,goal='Outline')=>prepareCoordination({view:'spaces'},s,s,{kind:'plan',goal,steps})
  const step={agent:'A01',task:'List the dependencies.'}
  const tasks=Array.from({length:8},(_,i)=>({agent:'A0'+(i%6+1),task:'Review item '+i}))
  assert.ok(plan([step]))
  assert.ok(plan(tasks,'é'.repeat(4000)))
  assert.ok(plan([{...step,task:'é'.repeat(2000)}]))
  for (const steps of [[],[...tasks,step],[null],new Array(2),[{agent:'A07',task:'Test'}],
    [{...step,consent:true}],[{...step,task:' '}],[{...step,task:'a\nb'}],[{...step,task:'é'.repeat(2001)}],
    [{...step,task:'One\u2066two'}],[{...step,task:42}]]) assert.equal(plan(steps),undefined)
  for(const goal of ['  ','a\u200bb','é'.repeat(4001)]) assert.equal(plan([step],goal),undefined)
})

test('coordinator declines a stale scope both on departure and on delivery',()=>{
  const s=coordinatorState()
  const from={view:'chat'}
  const requests=[{kind:'team',goal:'Plan'}, {kind:'plan',goal:'Plan',steps:[{agent:'A01',task:'Summarise.'}]}]
  for (const request of requests) {
    const offer=prepareCoordination(from,s,s,request)
    assert.ok(offer)
    for (const patch of [
      {profile:{id:'other'}},{personalProfile:true},{restored:true},{project:'other',projects:[{id:'other'}]},
      {chat:'other',chats:[{id:'other'}]},{projects:[{id:s.project,archived:1}]},{chats:[]},{settings:{model:'other'}},
      {connection:undefined},{connection:{...s.connection,id:'new'}},{connection:{...s.connection,model:'other'}},
      {connection:{...s.connection,managed:false}},{connection:{...s.connection,pending:true}},
      {paused:true},{stopped:true},
    ]) {
      const stale={...s,...patch}
      assert.equal(prepareCoordination(from,s,stale,request),undefined)
      assert.equal(offer.read(offer.page,stale),undefined)
    }
    assert.equal(offer.accepts(null),false)
    assert.ok(offer.accepts({...s,connection:{...s.connection,latency:80}}))
  }
})

test('a managed team can receive a goal outside Home without changing the model',()=>{
  const s=coordinatorState()
  const goal='é'.repeat(2000)
  const request={kind:'team',goal}
  for (const view of ['chat','home','library','settings','automations','studio']) {
    const offer=prepareCoordination({view},s,s,request)
    assert.deepEqual(offer.page,{view:'agents',target:'parallel'})
    assert.deepEqual(offer.read(offer.page,s),{kind:'team',goal})
  }
  for(const bad of [{managed:false},{active:false},{model:''},{id:''},{pending:true},{cloud:true}]) {
    const manual={...s,connection:{...s.connection,...bad}}
    assert.equal(prepareCoordination({view:'chat'},manual,manual,request),undefined)
  }
  const uninstalled={...s,managedInstalled:false}
  assert.equal(prepareCoordination({view:'chat'},uninstalled,uninstalled,request),undefined)
  assert.equal(prepareCoordination({view:'chat'},s,s,{kind:'team',goal:goal+'x'}),undefined)
})

test('the coordinator leaves protected editors untouched and keeps plain navigation available during a pause',()=>{
  const s=coordinatorState()
  const routine={view:'automations'}
  const plan={kind:'plan',goal:'Review',steps:[{agent:'A01',task:'Prepare.'}]}
  const team={kind:'team',goal:'Prepare.'}
  assert.equal(prepareCoordination(routine,s,s,plan),undefined)
  for(const target of [undefined,'live','jobs','job001']) {
    assert.ok(prepareCoordination({view:'agents',target},s,s,team))
  }
  for(const target of ['team','parallel','parallel:history','parallel:specific']) {
    assert.equal(prepareCoordination({view:'agents',target},s,s,team),undefined)
    assert.equal(canLeaveForCoordination({view:'agents',target},s,s),false)
    assert.equal(prepareCoordination({view:'agents',target},s,s,plan),undefined)
  }
  const release=protectPlan(routine)
  assert.equal(canLeaveForCoordination(routine,s,s),false)
  assert.equal(prepareCoordination(routine,s,s,team),undefined)
  release()
  assert.ok(prepareCoordination(routine,s,s,team))
  for (const patch of [{paused:true},{stopped:true}]) {
    const paused={...s,...patch}
    assert.equal(canLeaveForCoordination({view:'chat'},paused,paused),true)
    assert.equal(prepareCoordination({view:'chat'},paused,paused,plan),undefined)
    assert.equal(prepareCoordination({view:'chat'},paused,paused,team),undefined)
  }
})

test('A GitHub release receipt is bound to the exact installer name, tag and bytes',async()=>{
  const text='abc',sha256='ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  const name='EDEN-Carbon-Setup-1.2.3-x64.exe', installer={name,size:3,sha256}
  const record={tag:'v1.2.3',version:'1.2.3',installer}
  assert.deepEqual(installerFor(record),installer)
  assert.deepEqual(installerFor({...record,tag:record.version}),installer)
  for(const entry of [undefined,{},null,{...record,version:'1.2.4'},{...record,tag:'v1.2.4'},
    {...record,tag:'v1.2.3-alpha'}, {...record,version:'1.2.3/extra'}, {...record,installer:undefined}])
    assert.equal(installerFor(entry),undefined)
  for(const bad of [{size:0},{size:3.1},{size:'3'},{size:-12},{size:Infinity},
    {name:'other.exe'},{name:'../'+name},{name:name+'.txt'},{sha256:sha256+'0'},{sha256:'f'.repeat(63)+'g'}])
    assert.equal(installerFor({...record,installer:{...installer,...bad}}),undefined)
  assert.equal(await compareInstaller(new File([text],name),installer),'match')
  assert.equal(await compareInstaller(new File([text], 'copy (1).EXE'),installer),'match')
  assert.equal(await compareInstaller(new File(['abd'],name),installer),'mismatch')
  assert.equal(await compareInstaller(new File([text], name+'.txt'),installer),'extension')
  const unreadable={name,size:3,arrayBuffer(){throw Error('local file removed')}}
  assert.equal(await compareInstaller({...unreadable,size:9},installer),'size')
  assert.equal(await compareInstaller(unreadable,installer),'unreadable')
  const large={...installer,size:256*1024*1024}
  assert.equal(canReadInstaller(large),false)
  assert.equal(canReadInstaller({...installer,size:128*1024*1024}),true)
  assert.equal(canReadInstaller({...installer,size:128*1024*1024+1}),false)
  assert.equal(await compareInstaller({...unreadable,size:large.size},large),'unsupported')
  assert.equal(await compareInstaller(new File([text],name),installer,()=>false),'cancelled')
  let valid=true
  const late={name,size:3,arrayBuffer:async()=>{valid=false;return new TextEncoder().encode(text).buffer}}
  assert.equal(await compareInstaller(late,installer,()=>valid),'cancelled')
  assert.equal(await compareInstaller({...late,arrayBuffer:async()=>new ArrayBuffer(4)},installer),'size')
})

test('A failed startup check reads local state once and never retries the network',async()=>{
  const state={profile:{offline:false},intro:true,stopped:false,update:{auto:true}}
  const calls=[]
  const failed=async()=>{calls.push('check');throw Error('offline fixture')}
  const read=async()=>{calls.push('snapshot')}
  for(const change of [{lightLaunch:true},{stopped:true},{profile:{offline:true}},{update:{auto:false}}])
    assert.equal(await launchUpdate({...state,...change},failed,read),'skipped')
  assert.deepEqual(calls,[])
  assert.equal(await launchUpdate(state,failed,read),'failed')
  assert.deepEqual(calls,['check','snapshot'])
  calls.length=0
  assert.equal(await launchUpdate(state,async()=>calls.push('check'),read),'complete')
  assert.deepEqual(calls,['check'])
})

test('Light start leaves preferences untouched and skips automatic update traffic',()=>{
  const state=Object.freeze({
    profile:Object.freeze({start:'arena',offline:false}),intro:true,stopped:false,
    update:Object.freeze({auto:true}),
  })
  assert.equal(firstScreen(state),'arena')
  assert.equal(checkUpdatesOnLaunch(state),true)
  const light={...state,lightLaunch:true}
  for(const start of ['bench','arena','components','chat','settings','home']){
    const profile={...state.profile,start}
    assert.equal(firstScreen({...light,profile}),'home')
    assert.equal(firstScreen({...state,profile}),start)
  }
  for(const change of [{lightLaunch:true},{intro:false},{stopped:true},{profile:{offline:true}},{update:{auto:false}}])
    assert.equal(checkUpdatesOnLaunch({...state,...change}),false)
  assert.equal(state.profile.start,'arena')
  assert.equal(state.update.auto,true)
})

test('Chat offers an inline reference only at the end of its token',()=>{
  assert.equal(triggerAt('Hello @provider',15)?.mode,'@')
  const file='Review @Brief tomorrow'
  assert.equal(triggerAt(file,file.indexOf('ief')),null)
  assert.equal(triggerAt(file,file.indexOf(' tomorrow'))?.search,'Brief')
  assert.equal(triggerAt('Review @ next',8)?.search,'')
})

test('Inserting a reference keeps selected text and never starts inside a word or code',()=>{
  const phrase='Review tomorrow'
  for(const [text,start,end] of [[phrase,0,0],[phrase,3,3],[phrase,0,phrase.length],[phrase,6,6],
    [phrase,phrase.length,phrase.length],['> Review',7,7],['`a + b`',4,4],['',0,0]]){
    const ref=referenceShortcut(text,start,end)
    const query=triggerAt(ref.value,ref.offset)
    assert.equal(query?.mode,'@')
    assert.equal(query?.search,'')
    assert.equal(ref.before+ref.after,text)
    assert.equal(ref.value.slice(0,ref.offset-1).trimEnd(),ref.before.trimEnd())
    assert.equal(ref.value.slice(ref.offset).trimStart(),ref.after.trimStart())
  }
})

test('NOCA parses only an explicit first command and never reinterprets goal text',()=>{
  assert.deepEqual(nocaCommand(' /NOCA '),{kind:'open'})
  for(const text of ['spiega /noca stop','/noca/path','> /noca','\u0060/noca status\u0060','https://test/noca','/nocache']){
    assert.equal(nocaCommand(text),undefined)
  }
  for(const [action,words] of Object.entries({
    status:['stato','status','estado','état','zustand'],setup:['configura','setup','configurar','configurer','einrichten'],
    start:['avvia','start','iniciar','démarrer','starten'],stop:['ferma','stop','detener','arrêter','stoppen'],
    plan:['piano','plan','planen'],
  }))for(const word of words){
    assert.deepEqual(nocaCommand('/noca '+word),{kind:'control',control:{action,goal:''}})
  }
  for(let n=1;n<=8;n++)assert.deepEqual(nocaCommand('/NOCA screens '+n),{kind:'screens',number:n})
  for(const arg of ['0','9','-1','1.0','01','1 2','2\n/stop'])assert.equal(nocaCommand('/noca schermi '+arg)?.kind,'invalid')
  for(const invalid of ['\nstart',' help extra',' start now',' shutdown',' plan '+'x'.repeat(1025),' piano sk-'+'x'.repeat(40)]){
    assert.equal(nocaCommand('/noca'+invalid)?.kind,'invalid')
  }
  const goal='Read These Notes\n/stop'
  const request='/noca piano '+goal
  assert.deepEqual(nocaCommand(request),{kind:'control',control:{action:'plan',goal}})
  assert.equal(triggerAt(request,request.length),null)
  for(const sentence of ['Please explain /noca','This is a quote\n/stop','See /setup','> /noca','\u0060/stop']){
    assert.equal(triggerAt(sentence,sentence.length),null)
  }
  assert.deepEqual(nocaSuggestions('/noca st'),['status','start','stop'])
  assert.equal(triggerAt(' /noca avv',10)?.search,'noca avv')
  for(const [word,id] of Object.entries({setup:'componenti',components:'componenti',schermi:'schermi',screens:'schermi',help:'aiuto',team:'squadra',models:'installati',agents:'agente',plugins:'plugin'})){
    assert.deepEqual(serviceShortcut('/'+word),{id,extra:false})
    assert.deepEqual(serviceShortcut('/'+word+' private'),{id,extra:true})
  }
})

test('NOCA desktop controls accept one slot and a single explicit verb in five languages',()=>{
  for(const [screens,start,stop] of [
    ['schermi','avvia','ferma'],['screens','start','stop'],['pantallas','iniciar','detener'],
    ['écrans','démarrer','arrêter'],['bildschirme','starten','stoppen'],
  ]){
    for(let n=1;n<=8;n++){
      const base='/NOCA '+screens+' '+n
      assert.deepEqual(nocaCommand(base),{kind:'screens',number:n})
      const controls=[{action:'desk-start',goal:String(n)},{action:'desk-stop',goal:String(n)}]
      assert.deepEqual(nocaSuggestions(base),controls)
      assert.deepEqual(nocaSuggestions(base+' '),controls)
      for(const [i,verb] of [start,stop].entries()){
        const request=base+' '+verb.toUpperCase()
        assert.deepEqual(nocaCommand(request),{kind:'control',control:controls[i]})
        assert.deepEqual(nocaSuggestions(request),[controls[i]])
        assert.equal(triggerAt(request,request.length)?.search,request.slice(1))
      }
    }
  }
  for(const tail of ['0 start','9 stop','01 start','1.0 stop','1,2 start','3 4 stop','3 stop 1',
    '3 start now','1 restart','4\nstart','3\n/stop','2 start\n/stop','3 stop extra','all start','start 3']){
    const text='/noca screens '+tail
    assert.equal(nocaCommand(text)?.kind,'invalid',tail)
    assert.deepEqual(nocaSuggestions(text),[],tail)
    assert.equal(triggerAt(text,text.length),null,tail)
  }
  const goal='Look at this example\n/noca screens 2 stop'
  assert.deepEqual(nocaCommand('/noca plan '+goal),{kind:'control',control:{action:'plan',goal}})
  assert.deepEqual(nocaSuggestions('/noca plan '+goal),[])
})

test('NOCA in-memory command delivery is single-use and bound to profile, chat, project and route',()=>{
  const scope={profile:{id:'p'},project:'project',chat:'c'}
  const command={action:'plan',goal:'Workshop details'}
  for(const change of [{profile:{id:'other'}},{project:'other'},{chat:'other'}]){
    const page={view:'chat',target:cardRoute}
    offerControl(page,scope,command)
    assert.equal(takeControl(page,{...scope,...change}),undefined)
    assert.equal(takeControl(page,scope),undefined)
  }
  const page={view:'chat',target:cardRoute}
  for(const goal of ['0','9','3 start','99',' 1','3\n','']){
    offerControl(page,scope,{action:'desk-stop',goal})
    assert.equal(takeControl(page,scope),undefined)
  }
  offerControl(page,scope,command)
  assert.equal(takeControl({...page},scope),undefined)
  assert.ok(!JSON.stringify(page).includes(command.goal))
  assert.deepEqual(takeControl(page,scope),command)
  assert.equal(takeControl(page,scope),undefined)
})

test('service shortcuts are exact, local, multilingual and take no arguments',()=>{
  const aliases={'api-keys':['api','API-KEYS'],offline:['offline'],connessioni:['connections','connessioni','conexiones','connexions','verbindungen'],'api-usage':['costi','usage','costs','costes','coûts','kosten']}
  for(const [id,words] of Object.entries(aliases))for(const word of words){
    assert.deepEqual(serviceShortcut(' /'+word+'  '),{id,extra:false})
    assert.deepEqual(serviceShortcut('/'+word+'\nargument'),{id,extra:true})
  }
  for(const input of ['foo /api','https://service.test/api','/api/docs','/api:v1','/api\\path','> /offline','`/usage`','/apiKey','/costing','/api?x=y']){
    assert.equal(serviceShortcut(input),undefined)
  }
})

test('only explicit requests have a suggested route, and choice is reversible', () => {
  for (const value of ['Please explain video generation', 'Come automatizzo un file?', 'Crea una lista di idee', 'https://example.test/video', '> /video test', '']) {
    assert.equal(suggested(value), 'chat')
  }
  for (const value of ['  GENERA un video di una rosa', 'Create a short clip', 'Dessine une animation', 'Erstelle ein Video', 'Genera un vídeo', '/video city']) {
    assert.equal(suggested(value), 'video')
  }
  for (const value of ['Crea un’immagine di un video', 'Create an image', 'Génère une photo', 'Erzeuge ein Bild', 'Crea una ilustración']) {
    assert.equal(suggested(value), 'image')
  }
  for (const value of ['Turn my notes into a launch plan', 'Trasforma gli appunti in un piano', 'Transforme mes notes en rapport', 'Convierte las notas en un plan', 'Verwandle meine Notizen in einen Plan', 'Automate my tasks', 'automatizza la relazione', 'Prepara un report', 'Automatiza', 'Automatise', 'Automatisiere', '/routine abc']) {
    assert.equal(suggested(value), 'automations')
  }
})

test('handoff binds a single route identity, kind and project without serialization', () => {
  const pending = createHandoff()
  const page = {view:'studio', target:'generate-video'}
  assert.equal(pending.give(page, 'a', 'image', 'secret'), false)
  assert.equal(pending.give(page, 'a', 'video', 'secret'), true)
  assert.equal(pending.give(page, 'a', 'video', 'overwrite'), false)
  assert.equal(pending.read(page, 'b'), '')
  assert.equal(pending.read({...page}, 'a'), '')
  assert.equal(pending.read(page, 'a'), 'secret')
  assert.ok(!JSON.stringify(page).includes('secret'))
  page.target = 'generate-image'
  assert.equal(pending.read(page, 'a'), '')
  const plan = {view:'automations'}
  assert.equal(pending.give(plan, 'a', 'automations', 'A task'), true)
  assert.equal(pending.read(plan, 'a'), 'A task')
})
test('input limits match the destination and preserve Unicode', () => {
  assert.ok(fits('video', '🌍'.repeat(700)))
  assert.ok(!fits('image', '🌍'.repeat(701)))
  assert.ok(fits('automations', 'ü'.repeat(4000)))
  assert.ok(!fits('automations', 'ü'.repeat(4001)))
  assert.ok(!fits('chat', 'a'.repeat(20001)))
  assert.deepEqual(draftLength('chat','🌍'),{count:2,max:20000,unit:''})
  assert.deepEqual(draftLength('image','🌍'),{count:1,max:700,unit:''})
  assert.deepEqual(draftLength('automations',' è '),{count:2,max:8000,unit:'B'})
  assert.deepEqual(draftLength('automations',' è ',true),{count:4,max:4000,unit:'B'})
})
test('generation is the default Studio view and the editors cannot claim its session', () => {
  for (const target of [undefined, 'generation', 'generate-video', 'generate-image']) {
    assert.ok(generationPage({view:'studio',target}))
    assert.ok(!generationPage({view:'chat',target}))
  }
  for (const target of ['images', 'media', 'three', 'unknown']) assert.ok(!generationPage({view:'studio',target}))
})

test('a matching slash command is routing metadata and leaves the rest intact', () => {
  assert.equal(destinationText('video','  /Video 🌍\nB'), '🌍\nB')
  assert.equal(destinationText('image','/immagine\tun fiore'), 'un fiore')
  assert.equal(destinationText('automations','/routine\n  daily report'), '  daily report')
  assert.equal(destinationText('image','/image'), '')
  assert.equal(destinationText('video','/video-link keep'), '/video-link keep')
  assert.equal(destinationText('video','/image a still'), '/image a still')
  assert.equal(destinationText('chat','/video sunrise'), '/video sunrise')
  assert.equal(destinationText('image','Literal /image'), 'Literal /image')
})

test('explicit Chat and Home draft shortcuts preserve the prompt and exclude editors and paths',()=>{
  for (const [kind,list] of [
    ['video',['video','Vidéo','GENERA-VIDEO']],
    ['image',['image','immagine','imagen','BILD','genera-immagine']],
    ['automations',['automate','routine','automations','automazioni','automatizza','automatizar','automatiser','automatisieren']],
  ]) {
    for(const alias of list){
      const command='  /'+alias
      const value=command+'\n  🌊\nseconda riga'
      assert.deepEqual(draftShortcut(command),{kind,text:''})
      assert.deepEqual(draftShortcut(value),{kind,text:'  🌊\nseconda riga'})
      assert.equal(suggested(value),kind)
      assert.equal(destinationText(kind,value),'  🌊\nseconda riga')
    }
  }
  for(const name of ['/video:','/video/raw.mkv','/video-backup','/image.bmp','/etc','/automate/today','a /video b','`/video`', '> /video test','/edit-video']){
    assert.equal(draftShortcut(name),undefined)
    assert.equal(suggested(name),'chat')
  }
  assert.equal(commandRoute('genera-video'),'video')
  assert.equal(commandRoute('genera-immagine'),'image')
  assert.equal(commandRoute('automations'),'automations')
  for (const editor of ['immagine','video','audio','3d']) assert.equal(commandRoute(editor),undefined)
})

test('previous measurements keep their height and sampling distance when a spike arrives', () => {
  const old = fixedPoints([25,10,50],90)
  const next = fixedPoints([25,10,50,100],90)
  assert.deepEqual(old.map(x=>x[1]),next.slice(0,3).map(x=>x[1]))
  assert.ok(Math.abs((old[2][0]-old[1][0])-(next[3][0]-next[2][0]))<1e-8)
  const gpu={name:'GPU',total:32,used:22,load:40}
  assert.deepEqual(metricHistory([{cpu:95},{cpu:47,gpu},{cpu:49,gpu}],0),[40,40])
  assert.deepEqual(metricHistory([{cpu:15,gpu},{cpu:10}],0),[10])
  assert.deepEqual(metricHistory([{cpu:80},{cpu:null},{cpu:5}],0),[5])
})
test('drive usage keeps a full drive distinct from missing or invalid space readings', () => {
  const drive=diskFree=>({diskFree,diskTotal:500})
  assert.deepEqual(metricHistory([drive(500),drive(200),drive(0)],2),[0,60,100])
  for (const free of [null,undefined,-1,501,Infinity]) {
    assert.deepEqual(metricHistory([drive(200),drive(free)],2),[])
    assert.deepEqual(metricHistory([drive(200),drive(free),drive(250)],2),[50])
  }
})
test('missing GPU utilization never falls back to CPU activity or creates a false zero', () => {
  const sample=load=>({cpu:81,gpu:{name:'Synthetic GPU',load}})
  assert.deepEqual(metricHistory([sample(0)],0),[0])
  for(const load of [null,undefined,NaN,101,-1]) {
    assert.deepEqual(metricHistory([sample(21),sample(load),sample(49)],0),[49])
  }
})
test('unknown memory counters do not create samples',()=>{
  for (const used of [null,-1,33,Infinity]) {
    assert.deepEqual(metricHistory([{used,total:32}],1),[])
    assert.deepEqual(metricHistory([{gpu:{name:'GPU',used,total:32}}],1),[])
    assert.deepEqual(metricHistory([{gpu:{name:'GPU'},used,total:32}],2),[])
  }
})
test('a resumed sampler starts a new trace instead of drawing over a suspension',()=>{
  assert.deepEqual(metricHistory([
    {cpu:11,at:1_000}, {cpu:23,at:3_000}, {cpu:73,at:63_000}, {cpu:0,at:65_000},
  ],0),[73,0])
  // Two missed sampling periods expire the previous reading, even if the
  // next measurement arrives exactly at the expiry deadline.
  assert.deepEqual(metricHistory([{cpu:11,at:1_000},{cpu:0,at:5_000}],0),[0])
})
test('RAM history stays tied to RAM when the card changes position',()=>{
  const cpu={used:8,total:32,diskFree:200,diskTotal:500}
  const gpu={...cpu,used:16,gpu:{name:'Example',used:7,total:8,load:33}}
  assert.deepEqual(metricHistory([cpu,gpu],2),[25,50])
  assert.deepEqual(metricHistory([gpu,cpu],1),[50,25])
  assert.deepEqual(metricHistory([cpu,gpu],1),[87.5])
  assert.deepEqual(metricHistory([gpu,cpu],2),[60])
})
test('completed context samples never borrow a later setting or a user draft', () => {
 const reply={role:'assistant',status:'done',meta:{total:1024,context:4096}}
 const rows=[reply,{...reply,status:'queued'},{...reply,role:'user'},{...reply,meta:{total:512}},
    {...reply,meta:{total:512,context:8192}}]
 assert.deepEqual(contextHistory(rows),[{used:1024,limit:4096,percent:25},{used:512,limit:8192,percent:6.25}])
})
test('a missing or malformed token count does not hide the last usable reply',()=>{
  const samples=[{total:128,context:1024},null,undefined,{total:3.5,context:512},{total:1,context:0.1}]
  const replies=samples.map(meta=>({role:'assistant',status:'done',meta}))
  assert.deepEqual(contextHistory(replies),[{used:128,limit:1024,percent:12.5}])
})
