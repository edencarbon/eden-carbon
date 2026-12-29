// Run from the repository root, not in the live application. No files are bundled to disk.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { rolldown } from 'rolldown'
import { localeModules } from '../tools/locale-modules.ts'
import assert from 'node:assert/strict'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'

const app=path.resolve('src')
const require=createRequire(import.meta.url)
const locales={}
const localesDir=path.join(app,'locales')
for(const name of fs.readdirSync(localesDir).filter(x=>x.endsWith('.txt'))){
 locales[name]=fs.readFileSync(path.join(localesDir,name),'utf8')
}
const keys = new Map()
const expected = new Map()
const columns = ['it','en','es','fr','de']
const fields=s=>[...s.matchAll(/\{[a-zA-Z0-9_]+\}/g)].map(m=>m[0]).sort()
for (const [file,body] of Object.entries(locales)){
 for(const line of body.split(/\r?\n/)){
  if(!line.trim()||line.startsWith('//'))continue
  const parts=line.split('|'), k=parts[0]
  assert.equal(parts.length,5,file+' / '+k)
  assert.ok(!keys.has(k),file+' duplicates '+keys.get(k)+' / '+k)
  keys.set(k,file)
  expected.set(k,parts)
  for(const s of parts){
   assert.ok(s.trim(),file+' / '+k)
   assert.deepEqual(fields(s),fields(k),file+' / '+k+' / '+s)
  }
 }
}
console.log(keys.size+' keys in five languages')
const entry=`
import {snapshot,telemetry,route,modal,statusLabel} from './client'
import {tr,applyLanguage} from './i18n'
export {prepareLanguage,labelIn} from './i18n'
import Hub,{Downloads,DownloadDialog,ImportDialog} from './Hub'
import Catalog,{FileChoices,memoryLabel,destination} from './Catalog'
import Home,{Requirements} from './Home'
import Routines from './routines'
import Research from './Research'
import Agents,{EditAgent,Delegate,JobPanel} from './Agents'
import Connections from './Connections'
import Remote from './remote'
import Generation from './studio/generation'
import Engines,{Devices,Modules,Comparison,Results} from './Engines'
import {ServiceTests} from './BenchExtras'
import {ConfigBar,ProjectRows} from './controls'
import {Dialogs,helpText} from './Dialogs'
import {ResponseMetrics} from './Chat'
import Maps from './Maps'
import {registry} from './registry'
export {tr,applyLanguage,snapshot,telemetry,route,modal,statusLabel,Hub,Downloads,DownloadDialog,ImportDialog,Catalog,FileChoices,memoryLabel,destination,Home,Requirements,Routines,Research,Agents,EditAgent,Delegate,JobPanel,Connections,Remote,Generation,Engines,Devices,Modules,Comparison,Results,ServiceTests,ConfigBar,ProjectRows,Dialogs,helpText,ResponseMetrics,Maps,registry}
`
const bundle=await rolldown({
 input:'preview.ts',platform:'node',external:id=>!!id&&!id.startsWith('.')&&!id.startsWith('~')&&
   !id.startsWith('virtual:eden-language/')&&!id.startsWith('\0')&&id!=='preview.ts',
 plugins:[localeModules(),{
  name:'preview',
  resolveId(id,importer){
   if(id==='preview.ts')return '~entry.ts'
   if(!id.startsWith('.'))return
   // Keep virtual paths relative to src, including nested ../ imports on Windows.
   const base=importer?.startsWith('~')?path.posix.dirname(importer.slice(1).replaceAll('\\','/')):'.'
   const local=path.posix.join(base,id.replaceAll('\\','/'))
   if(local==='..'||local.startsWith('../')||path.posix.isAbsolute(local))throw Error('Import outside src: '+id)
   if(local.endsWith('.css'))return '~style.ts'
   if(local==='voice/pcm-worklet.js?url&no-inline'&&fs.existsSync(path.join(app,'voice/pcm-worklet.js')))return '~worklet-url.ts'
   if(['WindowButtons','ChatTools','Vault','TrafficChart'].includes(local))return '~stub.ts'
   const names=path.posix.extname(local)?[local]:['.ts','.tsx','/index.ts','/index.tsx'].map(ext=>local+ext)
   for(const name of names){
    const file=path.join(app,name)
    if(fs.existsSync(file)&&fs.statSync(file).isFile())return '~'+name
   }
   throw Error('Unknown local import '+id+' from '+importer)
  },
  load(id){
   if(id==='~entry.ts')return entry
   if(id==='~style.ts')return 'export default {}'
   if(id==='~worklet-url.ts')return 'export default "pcm-worklet.js"'
   if(id==='~stub.ts')return 'export function WindowButtons(){return null};export function TrafficChart(){return null};export default function Stub(){return null}'
   const name=id.slice(1)
   const source=path.join(app,name)
   if(!fs.existsSync(source))throw Error('Missing local import '+name)
   let text=fs.readFileSync(source,'utf8')
   if(name==='client.ts'){
    text=text.replace(/^import .+ from '@tauri-apps.+$/gm,'').replace('useSyncExternalStore(subscribe,get)','useSyncExternalStore(subscribe,get,get)')
    text='const invoke=()=>{throw Error("unexpected IPC")};const isTauri=()=>false;const listen=invoke;\n'+text
   }
   if(['Engines.tsx','Catalog.tsx','Chat.tsx'].includes(name))text=text.replace(/^function (Devices|Modules|Comparison|Results|FileChoices|ResponseMetrics)\(/gm,'export function $1(')
   return text
  }
 }]
})
const {output}=await bundle.generate({format:'cjs',exports:'named',codeSplitting:false})
await bundle.close()
const box={exports:{}}
new Function('module','exports','require',output.find(x=>x.type==='chunk').code)(box,box.exports,require)
const v=box.exports
const teamCommand=v.registry.find(command=>command.id==='squadra')
assert.equal(typeof teamCommand?.run,'function')
assert.ok(!teamCommand.disabled)
for (const id of ['live','deepresearch','genera-immagine','genera-video']) {
 const command=v.registry.find(command=>command.id===id)
 assert.equal(typeof command?.run,'function')
 assert.ok(!command.disabled && !command.view)
}
assert.equal(v.registry.find(command=>command.id==='remote')?.view,'remote')
globalThis.document={documentElement:{}}
globalThis.innerWidth=1320
v.applyLanguage('unknown')
assert.equal(document.documentElement.lang,'en')
// The voice can use a language whose UI pack has never been requested.
for(const [key,file] of keys)if(file==='spoken-reply.txt'){
 for(const [column,code] of columns.entries())assert.equal(v.labelIn(code,key),expected.get(key)[column])
}
const sys={gpu:{name:'Synthetic GPU',used:1e9,total:6e9,load:8},cpu:10,threads:8,cores:4,total:12e9,used:4e9,available:8e9,diskFree:200e9,diskTotal:500e9,adapters:[],at:1234}
const model={name:'Nessun modello',file:'prova.gguf',repo:'test/prova',id:'fixture',source:'Importazione locale',bytes:1e9,context:4096,arch:'test',architecture:'test',revision:'a',format:'Q4',ram:'2 GB',license:'test',tags:[],formats:['GGUF'],origin:'hf',container:'GGUF'}
const data={items:[{id:'CPU',name:'Processore'}],adapters:[],issues:[],packages:[],effective:'CPU',prompt:'Synthetic prompt'}
const job={id:'j',kind:'agent',title:'Comandi',status:'draft',priority:5,attempt:1,spec:{settings:{},agent:'custom',name:'Agenti'},result:{text:'### Hello'}}
const s={profile:{mode:'advanced',name:'Fixture',greeting:'Bentornato',density:'normal',zoom:100,start:'home',offline:false,energy:'balanced'},settings:{model:model.id,mode:'Diretta',task:'Chat',context:4096,limit:1024,temperature:.55,instructions:'',budget:80000,preset:'Bilanciato'},objects:[{id:'a',rev:1,kind:'agent',name:'Comandi',data:{instructions:'Aggiungi',model:''}}],tags:[],transfers:[],catalog:[model],models:[model],project:'p',chat:'c',chats:[{id:'c',title:'Nuova chat',draft:'',refs:[]}],projects:[{id:'p',name:'Impostazioni',space:'s'}],spaces:[{id:'s',name:'Studio e compiti'}],notes:[],assets:[],messages:[],jobs:[job],downloads:{waiting:[]}}
const expect=(html,items,key)=>{
 for(const term of items)assert.ok(html.includes(term),key+' missing '+term+' · '+html.slice(0,200))
 if(document.documentElement.lang!=='it')assert.doesNotMatch(html,/Importazione locale|Cerca online|Modello agente|Motore per i GGUF|Nessuna selezione|Copia link alla revisione|Contesto dichiarato|Dimensione massima|Consigliati|Scegli un servizio|Contesto · \{size\}|Nuovo agente|Riabilita le richieste/)
 assert.doesNotMatch(html,/\{(?:size|model|name|count|metric|license|index|total|first|seed|samples|used|port|view|help|shown|topic)\}/)
}
const reports={}
for(const lang of ['en','it','fr','de','es']){
 const previous=document.documentElement.lang
 const pending=v.prepareLanguage(lang)
 assert.equal(v.prepareLanguage(lang),pending,'Concurrent reads share the same pack')
 await pending
 assert.equal(document.documentElement.lang,previous,'Loading a pack cannot select a language')
 assert.equal(v.prepareLanguage(lang),undefined,'Ready packs need no further request')
 v.applyLanguage(lang);v.snapshot.set(s);v.telemetry.set([sys]);v.route.set({view:'home'});v.modal.set([])
 assert.equal(document.documentElement.lang,lang)
 for(const [key,row] of expected){
  const text=key==='Budget insufficiente per testo e risposta'
   ?expected.get('Questa chat ha raggiunto il limite del servizio. Riduci la risposta massima o avvia una nuova chat.'):row
  assert.equal(v.tr(key),text[columns.indexOf(lang)],lang+' / '+key)
 }
 let count=0
 const render=(name,props={},checks=[],raw=[])=>{
  const html=renderToStaticMarkup(React.createElement(v[name],props)).replaceAll('&#x27;',"'").replaceAll('&amp;','&')
  // tr() falls back to the source string if an entry disappears.
  for(const key of checks)assert.ok(keys.has(key),name+' missing locale key '+key)
  expect(html,[...checks.map(k=>v.tr(k)),...raw],lang+' '+name)
  count++;return html
 }
 const hub=render('Hub',{},['Importazione locale','Consigliati','Preferiti','Catalogo online','Installati'],['Nessun modello'])
 if(lang==='en')assert.match(hub,/Local import/)
 render('ImportDialog',{item:model},['Contesto dichiarato'])
 render('DownloadDialog',{item:model},['Copia link alla revisione'])
 render('Downloads',{},['Coda download','Cronologia vuota'])
 const catalogue=render('Catalog',{},['Cerca online','Tutte le lingue','Tutte le varianti','Prima di scaricare','Basalt, Strata e altri'])
 assert.match(catalogue,/value="it">/)
 if(lang==='it')assert.match(catalogue,/value="it">Italiano/)
 if(lang==='en')assert.match(catalogue,/value="it">Italian/)
 const estimate=v.memoryLabel('Circa 1.0–2.2 GiB a 4K, stima indicativa')
 if(lang==='en')assert.match(estimate,/About 1\.0–2\.2 GiB/)
 if(lang==='fr')assert.match(estimate,/Environ 1,0–2,2 Gio/)
 assert.equal(v.memoryLabel('2 GB'),'2 GB')
 assert.equal(v.memoryLabel('Aggiungi'),'Aggiungi')
 render('FileChoices',{items:[model],format:'',hit:model},['Dimensione massima','File disponibili','Integrità e origine'])
 render('Agents',{},['Nuovo agente','Clona agente','Squadra'],['Comandi','Aggiungi'])
 v.route.set({view:'automations'})
 render('Routines',{initialGoal:'Build a plan for testing'},['Piano della routine','Nota di partenza','Rivedi il piano','Esecuzione locale','Suggerisci passaggi con l’IA locale','Piani salvati','Nessun piano salvato in questo progetto.'],['Build a plan for testing'])
 v.route.set({view:'research',target:'deep'})
 render('Research',{},['Ricerca approfondita','Piano di ricerca'])
 v.route.set({view:'agents',target:'team'})
 render('Agents',{},['Nome della squadra','Obiettivo comune','Salva piano','Responsabilità'])
 v.route.set({view:'agents',target:'live'})
 render('Agents',{},['Live View','Coda del progetto','Fasi del lavoro','Lettura del registro…','Dettagli lavoro','Arresta tutto','Avvia'],['Comandi'])
 v.snapshot.set({...s,profile:{...s.profile,mode:'simple'},jobs:[]})
 render('Agents',{},['Live View','Nessun lavoro assegnato','Nuovo lavoro'])
 v.snapshot.set(s)
 v.route.set({view:'agents',target:job.id})
 render('Agents',{},['Registro','Avvia'],['Comandi'])
 v.route.set({view:'remote'})
 v.snapshot.set({...s,profile:{...s.profile,offline:true}})
 render('Remote',{},['Host disattivato','EDEN Remote non è disponibile in modalità solo locale.'])
 v.snapshot.set(s)
 v.route.set({view:'studio',target:'generation'})
 render('Generation',{},['Apertura…'])
 v.route.set({view:'home'})
 render('EditAgent',{},['Salva agente'])
 render('Delegate',{},['Priorità','Agente','Salva bozza'],['Impostazioni'])
 render('JobPanel',{job},['Registro','Avvia'],['Agenti','Comandi'])
 for(const status of ['queued','running','paused','interrupted','error']){
  const turn={...job,kind:'chat',status,spec:{settings:{},voiceCall:true},result:{}}
  const panel=render('JobPanel',{job:turn})
  const buttons=[...panel.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)]
   .map(([,body])=>body.replace(/<[^>]*>/g,'').trim())
  for(const key of ['Pausa','Avvia','Riprendi','Riprova']){
   assert.ok(!buttons.includes(v.tr(key)),lang+' voice turn '+status+' exposed '+key)
  }
  if(['queued','running','paused'].includes(status))assert.ok(buttons.includes(v.tr('Interrompi')))
 }
 render('Home',{},['Azioni rapide','Automatizza','Immagine','Video','Nuova chat','Parametri'])
 // The action follows the restored task. Check the automation label in its own mode.
 const originalStorage=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage')
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{getItem:key=>
   key==='eden.draft.p.home'?'Synthetic plan':key==='eden.draft.p.home.mode'?'automations':null}})
 try { render('Home',{},['Prepara il piano']) }
 finally {
   if(originalStorage)Object.defineProperty(globalThis,'sessionStorage',originalStorage)
   else delete globalThis.sessionStorage
 }
 v.snapshot.set({...s,profile:{...s.profile,mode:'simple'},models:[]})
 render('Home',{},['Azioni rapide','Automatizza','Immagine','Video','Collega API','Importa GGUF'])
 v.snapshot.set(s)
 render('Home',{system:true},['Processi locali'])
 render('Requirements',{},['Verifica motore'])
 v.route.set({view:'connections'})
 render('Connections',{},['Che cosa vuoi collegare?','Installa Basalt','Server manuale','API cloud','I miei modelli','Strumenti MCP'],
   ['data-connection-install="basalt"','data-connection-choice="local"','data-connection-choice="api"','data-connection-choice="mcp"'])
 v.snapshot.set({...s,managedInstalled:true})
 v.route.set({view:'connections',target:'choose'})
 render('Connections',{},['Basalt sul PC','Verifica in corso…'],['data-connection-choice="managed"'])
 v.snapshot.set(s)
 v.route.set({view:'connections',target:'local'})
 render('Connections',{},['Scegli un servizio','Servizi sul PC','Pacchetti per Blackwell','Prova collegamento'])
 v.route.set({view:'connections',target:'api'})
 render('Connections',{},['Con una chiave API','Chiave API','Incolla la chiave qui','Carica modelli'])
 v.route.set({view:'bench',target:'Servizi locali'})
 render('Engines',{},['Servizi locali','Motori e GPU','Misure servizi'])
 v.route.set({view:'bench',target:'Motori'})
 const reviewed={...data,selection:{ticket:'synthetic',model:s.settings.model,context:s.settings.context,previous:'auto',automatic:'CPU'}}
 render('Devices',{data:reviewed},['Motore per i GGUF','Parametri GGUF','Processore','CPU fino al primo confronto','GPU e requisiti','Chiavi API'])
 v.route.set({view:'components',target:'cuda'})
 render('Modules',{data},['Importa due ZIP','Componenti di calcolo'])
 v.route.set({view:'bench',target:'Confronto'})
 render('Comparison',{data:reviewed},['Dispositivi','Misura prestazioni','Temperatura e seed'])
 v.route.set({view:'bench',target:'Misure servizi'})
 render('ServiceTests',{data},['Scegli un servizio','Confronto servizi'])
 const good={variant:'Fixture',maxTokens:64,prompt:data.prompt,context:s.settings.context,model:'fixture',samples:3,temperature:0,version:'1.0',
   hardware:{cpu:'Synthetic',logicalCores:8,ram:12e9,adapters:data.adapters,os:'Test',app:'fixture'}}
 const completed='Prova completata. Consulta i tempi in Motori e GPU.'
 v.snapshot.set({...s,jobs:['Basalt','Strata'].map((engine,i)=>{
   const elapsed=100+i, summary={valid:true,elapsed,input:64,tps:64000/elapsed,ttft:15}
   const runs=Array.from({length:3},()=>({external:true,cloud:false,backend:engine,model:good.model,context:good.context,prompt:64,output:64,total:128,estimated:false,partialUsage:false,duration:elapsed,ttft:15}))
   const spec={engine,variant:good.variant,version:good.version,prompt:data.prompt,settings:{model:good.model,temperature:0,context:good.context}}
   return {...job,id:engine,status:'done',kind:'servicebench',spec,result:{service:{...good,engine,at:i+1,summary,runs},text:completed}}
 })})
 const services=render('ServiceTests',{data},['Più rapido',completed])
 if(lang==='it')assert.match(services,/Più rapido · Basalt/)
 v.snapshot.set(s)
 v.route.set({view:'agents'})
 render('ConfigBar',{expanded:true},['Compito','Contesto','Modalità','Riduci parametri'])
 v.route.set({view:'chat'})
 render('ConfigBar',{},['Parametri'],['aria-expanded="false"'])
 render('ProjectRows',{},['Risposta max'],['Impostazioni'])
 render('ResponseMetrics',{meta:{external:true,total:185,estimated:true}},['Stima','Metriche della risposta del servizio'])
 v.route.set({view:'map'})
 render('Maps',{engine:true},['Lavori','In coda','In attesa di misure'])
 v.telemetry.set([{...sys,at:Date.now(),engineAvailable:true}])
 render('Maps',{engine:true},['Su richiesta','Motore presente','GGUF selezionato'])
 v.telemetry.set([sys])
 v.route.set({view:'chat'})
 for(const name of ['profile','guide','palette','newSpace','presets','settings','chatPreview']){
  v.modal.set([{name,data:name==='chatPreview'?[{name:'Istruzioni',text:'Sono file'}]:undefined}])
  render('Dialogs',{},name==='settings'?['Contesto rapido','Informazioni sul modello','Limite risposta','Variabilità delle risposte']:[],name==='chatPreview'?['Istruzioni','Sono file']:[])
 }
 if(lang!=='it'){
  assert.notEqual(v.helpText(v.tr('Contesto')),v.helpText('not-a-topic'))
  assert.doesNotMatch(v.helpText(v.tr('Contesto')),/Finestra per una singola/)
  assert.notEqual(v.statusLabel('approval'),'Da approvare')
  assert.notEqual(v.tr('Importazione locale'),'Importazione locale')
  for(const key of v.registry)if(key.help.length>25) assert.notEqual(v.tr(key.help),key.help,lang+' help '+key.id+' '+key.help)
 }
 reports[lang]=count
}
console.log(JSON.stringify({reports,commands:v.registry.length}))
