import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contextHistory, metricHistory, fixedPoints } from '../src/launch/metrics.ts'
import { commandRoute, draftShortcut, createHandoff, fits, suggested, destinationText, generationPage } from '../src/launch/intent.ts'
import {serviceShortcut,triggerAt} from '../src/triggers.ts'
import {cardRoute,nocaCommand,nocaSuggestions,offerControl,takeControl} from '../src/noca/command.ts'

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
  assert.equal(triggerAt('Hello @provider',15)?.mode,'@')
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
test('completed context samples never borrow a later setting or a user draft', () => {
 const reply={role:'assistant',status:'done',meta:{total:1024,context:4096}}
 const rows=[reply,{...reply,status:'queued'},{...reply,role:'user'},{...reply,meta:{total:512}},
    {...reply,meta:{total:512,context:8192}}]
 assert.deepEqual(contextHistory(rows),[{used:1024,limit:4096,percent:25},{used:512,limit:8192,percent:6.25}])
})
