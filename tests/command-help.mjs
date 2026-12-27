// Offline command search and destinations. No Tauri bridge or browser.
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {test} from 'node:test'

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
export const tr=key=>translations.get(key)?.[column]??key

// Favorites deliberately include competing matches and controls. A query
// about stopping NOCA or clearing history must only navigate to its page.
const state={favorites:['stop','storia','schermi','api-keys','automations','noca','live','modello'],recent:[]}
const destinations=[],recents=[]
export const current=()=>state
export const go=(...args)=>destinations.push(['view',...args])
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
        if(['./client','./i18n'].includes(specifier))return {url:import.meta.url,shortCircuit:true}
        if(['./launch/intent','./triggers','./command-phrases'].includes(specifier))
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
  assert.equal(registry.length,77)
  const cases=[
    ['installati',['view','hub','installed'],['/installati','Dove sono i miei modelli?','modelli gia scaricati','My models','installed models','missing model','modelli','Glimmer','Muse-Glimmer']],
    ['modello',['view','hub'],['Model Hub','import gguf','scarica modello']],
    ['connessioni',['view','connections'],['scollega servizio','modifica connessione','disconnect chat','switch provider','Basalt','/connections']],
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
  ]
  const buttons={
    installati:['Cambia profilo','Controlla i file locali','Verifica e recupera','Importa GGUF'],
    connessioni:['Scollega servizio','Scollega chat','Ferma Basalt','Scegli un servizio'],
    'api-keys':['Carica modelli','Verifica accesso','Usa nella chat'],
    agente:['Assegna','Inserisci esempio','Risposte Basalt','Riprendi incarico'],
    lavoro:['Controlla la richiesta','Conferma e avvia'],
    noca:['Prossima azione','Esamina collegamento','Collega e avvia NOCA','Ferma NOCA'],
    schermi:['Mostra finestre','Scegli cosa mostrare'],
    visione:['Visione locale','Descrivi l’immagine','Rileva icone e indicatori'],
    download:['Svuota cronologia','Rimuovi risultati','Rimuovi','Nascondi','Elimina file parziale'],
  }
  for(column=0;column<5;column++){
    for(const [id,,queries] of cases){
      const entry=registry.find(item=>item.id===id)
      assert.ok(entry,id)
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
