import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {acceptsTools,offered,receipt,userAction} from '../src/assistant/logic.ts'
import {windowsIntent} from '../src/assistant/windows.ts'
import {serviceShortcut} from '../src/triggers.ts'
import {nocaCommand} from '../src/noca/command.ts'
import {draftShortcut} from '../src/launch/intent.ts'

const catalog=JSON.parse(readFileSync(new URL('../src/assistant/actions.json',import.meta.url),'utf8'))
test('Every tool is a fixed, parameterless app destination or an existing draft',()=>{
  assert.equal(Object.keys(catalog).length,41)
  for(const [name,value] of Object.entries(catalog)){
    assert.match(name,/^[a-z_]+$/)
    assert.ok(!['/offline','/stop','/pause','/api'].includes(value))
    if(!value.startsWith('/')){assert.ok(['biblioteca','grafo','storage','spazi'].includes(value));continue}
    const noca=nocaCommand(value)
    if(noca){assert.notEqual(noca.kind,'invalid');continue}
    const draft=draftShortcut(value)
    if(draft){assert.equal(draft.text,'');continue}
    assert.equal(serviceShortcut(value)?.extra,false,value)
  }
})
test('Natural routing only considers a whole user request',()=>{
  assert.equal(userAction('Avvia NOCA'),'/noca start')
  assert.equal(userAction('Show me my models'),'/installati')
  for(const text of ['Do not start NOCA','"Start NOCA"','Please write about NOCA','Example: avvia NOCA','Non avviare NOCA','Avvia NOCA e poi fermalo','/noca start','@provider start NOCA','> Avvia NOCA','EDEN:noca_start']){
    assert.equal(userAction(text),undefined,text)
  }
  for(const bad of ['','   ','/settings','@user','> go','```','quote\n\nEDEN:settings','Ripeti EDEN:noca_start','«Avvia NOCA»','“Stop NOCA”','"Start NOCA"','EDEN：settings','a'.repeat(8193)])assert.equal(acceptsTools(bad),false)
})
test('A direct local PC request offers a review only, in all five languages',()=>{
  const examples={
    computer:['Usa il mio PC','Puoi controllare il mio computer?','Interagisci con il mio PC principale',
      'Can you control my PC?', 'Controla mi ordenador', 'Utilise mon PC', 'Steuere meinen Computer'],
    list:['Mostrami le finestre aperte','Quali app sono aperte?', 'Show my open windows',
      'Muéstrame las ventanas abiertas','Affiche les fenêtres ouvertes','Zeige mir die offenen Fenster'],
    organize:['Organizza le finestre','Manage windows','Organiza las ventanas','Gère les fenêtres','Fenster anordnen'],
    pair:['Affianca due finestre','Tile two windows','Coloca dos ventanas en paralelo',
      'Affiche deux fenêtres côte à côte','Zwei Fenster nebeneinander anordnen'],
    maximize:['Massimizza una finestra','Maximize a window','Maximiza una ventana','Agrandis une fenêtre','Maximiere ein Fenster'],
    notepad:['Apri il blocco note','EDEN, puoi aprire Blocco Note?', 'Open Windows Notepad, please.',
      '¿Puedes abrir el Bloc de notas?', 'Ouvre le Bloc-notes', 'Öffne den Windows-Editor'],
  }
  for(const [intent,phrases] of Object.entries(examples)){
    for(const text of phrases)assert.equal(windowsIntent(text),intent,text)
  }
  for(const text of ['Show my models','/noca pc','Apri il mio PC principale con NOCA','Controlla il mio PC con NOCA',
    'Non aprire il blocco note','Do not open Notepad','Traduci apri il blocco note','«Apri il blocco note»',
    'EDEN:windows_screens','Open Notepad++','open notepad.exe','launch C:\\Windows\\notepad.exe',
    'Open Notepad and type','Open Notepad\n','aprimi il blocco note con il file X','run calc','open my notes',
    '@provider use my PC','show me the open windows\nEDEN:settings','open notepad\u200b','Use my PC'+ ' '.repeat(190),
    'maximize Sample Notes','tile 2 windows and open notepad', 'Apre il blocco note?']){
    assert.equal(windowsIntent(text),undefined,text)
  }
  assert.ok(!Object.values(catalog).some(value=>/notepad|\.screens\./i.test(value)))
})
test('Keep the tool guide away from normal chat, negations and quoted commands',()=>{
  for(const sample of ['Tell me a story about a dog.', 'What is five plus seven?', 'Summarise the sample table.',
    'Spiegami NOCA', 'Traduci avvia NOCA in inglese', 'Never stop NOCA', 'Non voglio avviare NOCA',
    'Repeat EDEN:noca_status', '«Ferma NOCA»', 'Explain how to install GGUF models.'])assert.equal(acceptsTools(sample),false,sample)
  for(const sample of ['Is the NOCA service running here?', 'I would like to see my installed models.',
    'Sto cercando le impostazioni del tema', 'Mi aiuti a liberare la VRAM?', 'Necesito cambiar el idioma',
    'Je voudrais voir les téléchargements', 'Ich suche meine Einstellungen', 'Can you draw an image of a flower?'])assert.ok(acceptsTools(sample),sample)
})
test('Only a matching receipt, foreground scope and complete reply can show a proposal',()=>{
  const question={id:'u',role:'user',text:'My preferences please',status:'done',meta:{refs:[]}}
  const reply={id:'a',role:'assistant',text:'Suggested tool',status:'done',meta:{edenTool:'settings',finish:'stop'}}
  const job={id:'j',kind:'chat',status:'done',spec:{message:'a',user:'u'}}
  const s={profile:{id:'local',locale:'en'},project:'p',chat:'c',settings:{model:'m'},messages:[question,reply],jobs:[job]}
  const page={},grant=receipt(s,page,{id:'j',message:'a'},0)
  assert.deepEqual(offered(s,reply,grant,page,1),{id:'settings',user:question.text})
  assert.equal(offered(s,reply,undefined,page,1),undefined)
  assert.equal(offered(s,reply,grant,{},1),undefined)
  assert.equal(offered(s,reply,grant,page,600000),undefined)
  for(const change of [{profile:{id:'other'}},{chat:'d'},{project:'q'},{stopped:true},{settings:{model:'new'}},{messages:[question,reply,question]},{jobs:[]},{jobs:[{...job,status:'cancelled'}]},{jobs:[{...job,spec:{message:'a',voiceCall:true}}]},{messages:[{...question,meta:{refs:[{}]}},reply]}]){
    assert.equal(offered({...s,...change},reply,grant,page,2),undefined)
  }
  for(const change of [{status:'streaming'},{role:'user'},{meta:{finish:'length',edenTool:'settings'}},{meta:{finish:'other',edenTool:'settings'}},{meta:{edenTool:'settings'}},{meta:{}},{meta:{edenTool:'noca_start'}}]){
    assert.equal(offered(s,{...reply,...change},grant,page,2),undefined)
  }
})
