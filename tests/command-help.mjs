// Offline command search and destinations. No Tauri bridge or browser.
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {test} from 'node:test'
import {takeControl} from '../src/noca/command.ts'
import {beforeShortcut,triggerAt} from '../src/triggers.ts'
import {guideDestination,preferenceLabel,preferenceTarget} from '../src/command-phrases.ts'

const translations=new Map()
const directory=new URL('../src/locales/',import.meta.url)
for(const name of readdirSync(directory).filter(name=>name.endsWith('.txt'))){
  for(const line of readFileSync(new URL(name,directory),'utf8').split(/\r?\n/)){
    if(!line.trim()||line.startsWith('//'))continue
    const columns=line.split('|')
    translations.set(columns[0],columns)
  }
}
let column=1
export const tr=(key,values={})=>(translations.get(key)?.[column]??key)
  .replace(/\{(\w+)\}/g,(token,k)=>String(values[k]??token))

// Favorites deliberately include competing matches and controls. A query
// about stopping NOCA or clearing history must only navigate to its page.
const state={profile:{id:'local'},project:'p',chat:'c',favorites:['stop','storia','schermi','api-keys','automations','noca','live','modello'],recent:[]}
const destinations=[],recents=[]
export const current=()=>state
let page={view:'home'}
export const route={get:()=>page}
export const go=(...args)=>{
  page={view:args[0],target:args[1]}
  destinations.push(['view',...args.slice(0,2)])
  args[2]?.(page)
}
export function openNocaPanel(section,slot){
  return section?go('noca',slot===undefined?section:'screens:'+slot):go('noca')
}
export const open=(...args)=>destinations.push(['dialog',...args])
export function api(method,params){
  assert.equal(method,'preferences')
  assert.equal(params.key,'recent')
  recents.push(params.value[0])
  return Promise.resolve()
}
const forbidden=()=>assert.fail('A navigation command tried to change data or start work')
export {forbidden as action,forbidden as newChat,forbidden as setSettings,forbidden as getChat,
  forbidden as exportText,forbidden as change,forbidden as notify,forbidden as confirmAction}

async function loadCommands(){
  const entry=new URL('../src/registry.ts',import.meta.url)
  const hooks=registerHooks({
    resolve(specifier,context,next){
      if(context.parentURL===entry.href){
        if(['./client','./i18n','./noca/SetupReturn'].includes(specifier))return {url:import.meta.url,shortCircuit:true}
        if(['./launch/intent','./triggers','./command-phrases','./noca/command'].includes(specifier))
          return next(specifier+'.ts',context)
        assert.equal(specifier,'lucide-react')
      }
      return next(specifier,context)
    },
  })
  try{return await import(entry.href)}
  finally{hooks.deregister()}
}

test('Guide and command palette resolve common questions to one safe destination',async()=>{
  const {registry,searchCommands,runCommand,serviceAction}=await loadCommands()
  assert.equal(new Set(registry.map(c=>c.id)).size,registry.length)
  assert.equal(registry.length,84)
  assert.ok(registry.some(c=>c.id==='strumenti'))
  const cases=[
    ['installati',['view','hub','installed'],['/installati','Dove sono i miei modelli?','modelli gia scaricati','My models','installed models','missing model','modelli','Glimmer','Muse-Glimmer']],
    ['modello',['view','hub'],['Model Hub','import gguf','scarica modello']],
    ['libera',['dialog','modelMemory'],['/libera','/unload','/vram','Libera VRAM','Libera RAM','free vram','unload model','togli il modello dalla vram']],
    ['connessioni',['view','connections'],['scollega servizio','modifica connessione','disconnect chat','switch provider','/connections']],
    ['basalt',['view','components','basalt'],['Basalt','/basalt']],
    ['api-keys',['view','connections','api'],['/api','api keys','chiave API']],
    ['api-usage',['view','connections','activity'],['API usage','costi API','/usage']],
    ['agente',['view','agents'],['agenti','agents','scegli un agente','resume task','risposte basalt']],
    ['lavoro',['dialog','delegate'],['assegna un compito','affida un compito','assign a task']],
    ['noca',['view','noca'],['NOCA','attiva NOCA','NVIDIA NOCA','set up noca','stop noca']],
    ['visione',['view','desktop','vision'],['/visione','Visione locale','Local vision','Visión local','Vision locale','Lokale Bildanalyse','OmniParser','Qwen3-VL']],
    ['schermi',['view','desktop','screens'],['/schermi','schermo','second monitor','monitor','show windows','anteprima dal vivo']],
    ['live',['view','agents','live'],['live view','stato lavori','job queue']],
    ['download',['view','downloads'],['download','svuota cronologia download','cronologia dei download','clear download history','download history','hide from history','elimina file parziale']],
    ['storia',['dialog','history'],['cronologia chat','chat history']],
    ['trova-chat',['view','chat','find'],['Ctrl+F','F3','find in chat','cerca messaggi']],
  ]
  const buttons={
    libera:['Libera VRAM','Libera RAM'],
    installati:['Cambia profilo','Controlla i file locali','Verifica e recupera','Importa GGUF'],
    connessioni:['Scollega servizio','Scollega chat','Ferma Basalt','Scegli un servizio'],
    'api-keys':['Carica modelli','Verifica accesso','Usa nella chat'],
    agente:['Assegna','Inserisci esempio','Risposte Basalt','Riprendi incarico'],
    lavoro:['Controlla la richiesta','Conferma e avvia'],
    noca:['Prossima azione','Esamina collegamento','Collega e avvia NOCA','Ferma NOCA'],
    schermi:['Mostra finestre','Scegli cosa mostrare'],
    visione:['Visione locale','Descrivi l’immagine','Rileva icone e indicatori'],
    download:['Svuota cronologia','Rimuovi risultati','Rimuovi dalla cronologia','Nascondi dalla cronologia','File parziali da recuperare','Elimina file parziale'],
  }
  for(column=0;column<5;column++){
    for(const [id,,queries] of cases){
      const entry=registry.find(item=>item.id===id)
      assert.ok(entry,id)
      if(id==='trova-chat'){
        assert.equal(searchCommands(state,tr(entry.name),true)[0]?.id,id)
        assert.match(tr(entry.help),/F3/)
      }
      for(const key of buttons[id]??[]){
        assert.ok(translations.has(entry.help)&&translations.has(key))
        assert.ok(tr(entry.help).includes(tr(key)),id+' / '+column+' / '+tr(key))
      }
      for(const query of queries){
        const found=searchCommands(state,query,true)
        assert.equal(found[0]?.id,id,query+' / '+column)
        assert.equal(found.filter(item=>item.id===id).length,1)
      }
    }
  }
  column=1
  assert.equal(serviceAction('/api do-not-save').extra,true)
  assert.equal(searchCommands(state,'',true)[0].id,'stop')
  assert.equal(searchCommands(state,'/image',true)[0].id,'genera-immagine')
  assert.deepEqual(destinations,[])
  assert.deepEqual(recents,[])
  for(const [id,expected,queries] of cases){
    await runCommand(searchCommands(state,queries.at(-1),true)[0])
    assert.deepEqual(destinations.shift(),expected)
    assert.equal(recents.shift(),id)
  }
  assert.deepEqual(destinations,[])
  assert.deepEqual(recents,[])
})

test('Exact interface labels open the selected control without changing preferences',async()=>{
  const {searchCommands,runCommand}=await loadCommands()
  const labels=[
    ['Tema','ui-theme'],['Colore in evidenza','ui-accent'],['Sfondo EDEN','ui-backdrop'],
    ['Modalità interfaccia','ui-mode'],['Zoom interfaccia','ui-zoom'],['Lingua','ui-language'],
    ['Animazioni','ui-motion'],['Onda della Home','ui-wave'],['Area iniziale','ui-start'],['Densità','ui-density'],
  ]
  for(column=0;column<5;column++){
    for(const action of ['Metti in pausa l’onda','Riprendi l’onda']){
      const query=tr(action)
      assert.equal(preferenceTarget(query),'ui-wave',query)
      assert.equal(searchCommands(state,query,true)[0]?.id,'impostazioni',query)
    }
    for(const [key,target] of labels){
      assert.ok(translations.has(key),key)
      const query='  '+tr(key).toUpperCase()+'? '
      assert.equal(guideDestination(query),'impostazioni',query)
      assert.equal(preferenceTarget(query),target,query)
      assert.equal(preferenceLabel[target],key)
      const item=searchCommands(state,query,true)[0]
      assert.equal(item?.id,'impostazioni',query)
      await runCommand(item,preferenceTarget(query))
      assert.deepEqual(destinations.splice(0),[['view','settings',target]])
      assert.deepEqual(recents.splice(0),['impostazioni'])
    }
  }
  for(const query of ['','/theme','my project background','lingua italiana','ui-theme']){
    assert.equal(preferenceTarget(query),undefined)
  }
  column=1
})

test('Coordinator shortcuts keep explicit goals out of navigation, recents and provider references',async()=>{
  const {registry,searchCommands,runCommand,serviceAction}=await loadCommands()
  const item=registry.find(c=>c.id==='coordina')
  assert.ok(item?.example&&translations.has(item.example)&&translations.has(item.help))
  for(column=0;column<5;column++){
    const word=tr(item.example).toUpperCase()
    const goal='Test ✎ Private\nDo Not Log @provider'
    const raw='  '+word+' \t '+goal+'  '
    const request=serviceAction(raw)
    assert.equal(request?.extra,false)
    assert.equal(request.command.id,'coordina')
    assert.equal(triggerAt(raw,raw.length),null)
    assert.equal(JSON.stringify(request).includes('Private'),false)
    const only=searchCommands(state,raw,true)
    assert.deepEqual(only.map(row=>row.id),['coordina'])
    await runCommand(only[0])
    assert.deepEqual(destinations.splice(0),[['dialog','coordinator',{goal}]])
    assert.deepEqual(recents.splice(0),[])
    await runCommand(serviceAction(word).command)
    assert.deepEqual(destinations.splice(0),[['dialog','coordinator']])
    assert.deepEqual(recents.splice(0),[])
    for(const literal of ['About '+word,word+'s',word+'/tmp',word+'\\sub',word+':demo','> '+word,'`'+word+'`']){
      assert.equal(serviceAction(literal),undefined,literal)
    }
  }
  column=1
  assert.equal(serviceAction('/coordinator')?.command.id,'coordina')
  const over='/coordinate '+'x'.repeat(20001)
  assert.equal(serviceAction(over)?.extra,true)
  assert.deepEqual(searchCommands(state,over,true),[])
  const prior=beforeShortcut('Draft to keep','/','')
  assert.equal(beforeShortcut('/','/coordina test',prior),'Draft to keep')
})

test('Localized navigation shortcuts only show a page or a dialog and never accept command arguments',async()=>{
  const {registry,searchCommands,runCommand,serviceAction}=await loadCommands()
  const routes={
    libera:['dialog','modelMemory'],
    lavoro:['dialog','delegate'],
    basalt:['view','components','basalt'],
    squadra:['view','agents','team'],
    parallela:['view','components','basalt'],
    incarichi:['view','agents','jobs'],
    storia:['dialog','history'],
    backup:['view','backup'],
    confronta:['view','arena'],
  }
  for(column=0;column<5;column++){
    for(const [id,expected] of Object.entries(routes)){
      const item=registry.find(row=>row.id===id)
      assert.ok(item?.example&&translations.has(item.example)&&translations.has(item.help),id)
      const local=tr(item.example).normalize('NFD')
      assert.equal(serviceAction(local)?.command.id,id,local)
      assert.equal(serviceAction(local)?.extra,false)
      assert.equal(searchCommands(state,local,true)[0].id,id)
      assert.equal(serviceAction('About '+local),undefined)
      assert.equal(serviceAction(local+'/path'),undefined)
      const invalid=local+' private @provider'
      assert.equal(serviceAction(invalid)?.extra,true)
      assert.deepEqual(searchCommands(state,invalid,true),[])
      assert.equal(triggerAt(invalid,invalid.length),null)
      await runCommand(serviceAction(local).command)
      assert.deepEqual(destinations.splice(0),[expected])
      assert.deepEqual(recents.splice(0),[id])
    }
  }
  column=1
  state.managedInstalled=true
  try{
    for(const [word,id] of [['/basalt','basalt'],['/parallel','parallela'],['/team','squadra'],['/jobs','incarichi']]){
      await runCommand(serviceAction(word).command)
      assert.deepEqual(recents.splice(0),[id])
    }
    assert.deepEqual(destinations.splice(0),[
      ['view','connections','managed'],['view','agents','parallel'],['view','agents','team'],['view','agents','jobs'],
    ])
  }finally{delete state.managedInstalled}
  const prior=beforeShortcut('Draft to keep','/','')
  assert.equal(beforeShortcut('/','/jobs',prior),'Draft to keep')
  assert.equal(beforeShortcut('/jobs','',prior),'')
  assert.equal(beforeShortcut('/noca plan private','/history',''),'')
  assert.equal(beforeShortcut('/api secret','/history',''),'')
})

test('NOCA controls stay local, preserve case in ephemeral goals and separate virtual screens from PC monitors',async()=>{
  const {searchCommands,runCommand,serviceAction}=await loadCommands()
  for(column=0;column<5;column++){
    const options=searchCommands(state,'/noca',true)
    assert.deepEqual(options.map(row=>row.id),['noca','noca-status','noca-setup','noca-start','noca-stop','noca-plan','noca-screens','noca-pc','noca-help'])
    for(const option of options.slice(1)){
      assert.equal(serviceAction(option.usage)?.command.id,option.id)
      assert.ok(translations.has(option.help)&&translations.has(option.name))
    }
    assert.ok(tr(options.at(-1).help).includes(tr('/noca aiuto')))
    assert.equal(serviceAction(tr('/componenti')).command.id,'componenti')
    assert.deepEqual(serviceAction(tr('/noca piano')+' ').command.control,{action:'plan',goal:''})
    for(const text of ['/noca pc','/noca windows','/NOCA PC','/noca '+['computer','computer','equipo','ordinateur','rechner'][column]]){
      const pc=serviceAction(text)
      assert.equal(pc.noca,true)
      assert.equal(pc.extra,false)
      assert.equal(pc.command.id,'noca-pc')
      assert.equal(pc.command.usage,'/noca pc')
      assert.equal(pc.command.control,undefined)
      assert.deepEqual(searchCommands(state,text,true).map(item=>item.id),['noca-pc'])
      await runCommand(pc.command)
      assert.deepEqual(destinations.splice(0),[['view','desktop','screens']])
    }
    const base=tr('/noca schermi')+' 3'
    const choices=searchCommands(state,base,true)
    assert.deepEqual(choices.map(c=>c.id),['noca-screens:3','noca-desk-start:3','noca-desk-stop:3'])
    assert.ok(!choices[0].control)
    for(const [i,choice] of choices.slice(1).entries()){
      const action=i?'desk-stop':'desk-start'
      assert.equal(choice.usage,base+' '+tr(i?'/noca ferma':'/noca avvia').split(' ')[1])
      assert.ok(choice.name.includes('3')&&translations.has(choice.help))
      assert.deepEqual(serviceAction(choice.usage)?.command.control,{action,goal:'3'})
      assert.deepEqual(searchCommands(state,choice.usage,true).map(c=>c.id),[choice.id])
      await runCommand(choice)
      assert.deepEqual(destinations.splice(0),[['view','chat','noca-command']])
      assert.deepEqual(takeControl(route.get(),state),{action,goal:'3'})
      assert.equal(takeControl(route.get(),state),undefined)
    }
  }
  for(const text of ['/noca pc 1','/noca windows left','/noca pc\n/stop','/noca pc Sample Notes','/noca windows /share']){
    assert.equal(serviceAction(text)?.extra,true)
    assert.equal(serviceAction(text)?.noca,true)
    assert.deepEqual(searchCommands(state,text,true),[])
  }
  for(const argument of ['3 start extra','3 4 stop','9 stop','3 stop\n/noca start']){
    const text='/noca screens '+argument
    assert.equal(serviceAction(text)?.extra,true)
    assert.ok(translations.has(serviceAction(text)?.issue))
    assert.deepEqual(searchCommands(state,text,true),[])
  }
  assert.equal(searchCommands(state,'/noca avv',true)[0].id,'noca-start')
  const decomposed='/noca écrans 3 démarrer'.normalize('NFD')
  assert.equal(triggerAt(decomposed,decomposed.length)?.search,decomposed.slice(1))
  assert.deepEqual(serviceAction(decomposed)?.command.control,{action:'desk-start',goal:'3'})
  assert.equal(searchCommands(state,'/noca écrans 3 dé'.normalize('NFD'),true)[0].id,'noca-desk-start:3')
  assert.equal(serviceAction('/écrans'.normalize('NFD'))?.command.id,'schermi')
  const literal='Déjà vu · NoCa\n/stop'.normalize('NFD')
  assert.equal(serviceAction('/noca plan '+literal)?.command.control.goal,literal)
  assert.equal(searchCommands(state,'/noca screens 12',true).length,0)
  assert.equal(serviceAction('/noca start secret').extra,true)
  assert.equal(serviceAction('/setup').command.id,'componenti')
  assert.equal(serviceAction('/screens').command.id,'schermi')
  await runCommand(serviceAction('/noca schermi 8').command)
  await runCommand(serviceAction('/noca screens').command)
  assert.deepEqual(destinations.splice(0),[['view','noca','screens:8'],['view','noca','screens']])
  const goal='Brief for Project Qx\n/stop'
  const [command]=searchCommands(state,'/noca plan '+goal,true)
  assert.equal(command.id,'noca-plan')
  assert.ok(!command.usage.includes(goal))
  await runCommand(command)
  assert.deepEqual(destinations.splice(0),[['view','chat','noca-command']])
  assert.deepEqual(takeControl(route.get(),state),{action:'plan',goal})
  assert.equal(takeControl(route.get(),state),undefined)
  for(const name of ['start','stop','status','setup']){
    await runCommand(serviceAction('/noca '+name).command)
    assert.deepEqual(destinations.splice(0),[['view','chat','noca-command']])
    assert.deepEqual(takeControl(route.get(),state),{action:name,goal:''})
  }
  await runCommand(serviceAction('/noca help').command)
  assert.equal(destinations.length,1)
  assert.deepEqual(destinations.shift().slice(0,2),['dialog','help'])
  assert.deepEqual(recents,[])
})
