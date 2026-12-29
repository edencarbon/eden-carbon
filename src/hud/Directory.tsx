import {useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent} from 'react'
import {ChevronRight, Library, SlidersHorizontal, Workflow, Boxes} from 'lucide-react'
import {Button, Dialog, SearchBox} from '../ui'
import {pages,registry} from '../registry'
import {guideDestination,phraseMatches,preferenceLabel,preferenceTarget,type PreferenceTarget} from '../command-phrases'
import {tr} from '../i18n'
import type {View} from '../types'

const groups = [
  {name:'Note e ricerca',icon:Library,items:[
    ['library','Scrivi e organizza le note'],['search','Trova testo nel progetto'],
    ['research','Cerca sul web e conserva le fonti'],['graph','Esplora i collegamenti fra le note'],
    ['canvas','Disponi idee e collegamenti su una tela'],['reports','Riapri i risultati salvati'],
  ]},
  {name:'Agenti e strumenti', icon:Workflow, items:[
    ['noca','Configura NOCA e apri i desktop virtuali'],['desktop','Leggi lo schermo e organizza le finestre'],
    ['voice','Configura dettatura e lettura ad alta voce'],['live','Segui i lavori degli agenti'],
    ['nodes','Crea un flusso collegando i nodi'],['extensions','Aggiungi plugin, skill e server MCP'],
  ]},
  {name:'Modelli e servizi',icon:Boxes,items:[
    ['connections','Collega Basalt, un server o un servizio API'],['bench','Scegli il motore per la GPU'],
    ['arena','Confronta le risposte di due modelli'],['map','Esplora il motore locale'],
  ]},
  {name:'Sistema',icon:SlidersHorizontal,items:[
    ['system','Controlla GPU, memoria e processi'],['storage','Gestisci lo spazio su disco'],
    ['backup','Salva o ripristina i tuoi progetti'],['remote','Autorizza un altro dispositivo'],
  ]},
] as const satisfies readonly {name:string;icon:typeof Library;items:readonly (readonly [View,string])[]}[]

// Keep the four browsing groups short. A search also covers destinations
// that already have a sidebar button, including when the sidebar is collapsed.
const sidebar = {
  name:'Sezioni',
  items:[
    ['home','Riprendi un’attività recente'],
    ['chat','Scrivi un messaggio o riapri una conversazione'],
    ['spaces','Organizza gli spazi e i progetti'],
    ['studio','Crea immagini, video e contenuti 3D'],
    ['automations','Organizza le attività ricorrenti'],
    ['agents','Crea un agente o assegnagli un incarico'],
    ['hub','Trova i modelli installati o scaricane altri'],
    ['components','Installa ciò che ti serve per i modelli e gli strumenti'],
    ['downloads','Controlla i download e la cronologia'],
    ['settings','Cambia tema, sfondo, colori e lingua'],
  ],
} as const satisfies {name:string;items:readonly (readonly [View,string])[]}
const searchable=[...groups,sidebar]
// Only open the relevant page. A match never runs a command or changes data.
const topicPages:Partial<Record<string,View>>={
  installati:'hub',modello:'hub',libera:'hub',download:'downloads',storia:'chat',
  connessioni:'connections','api-keys':'connections','api-usage':'connections',
  agente:'agents',lavoro:'agents',noca:'noca',visione:'desktop',schermi:'desktop',
  live:'live',impostazioni:'settings',
}
const normalize=(value:string)=>value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/’/gu,"'").replace(/\s+/gu,' ').trim()

export function Directory({active, select, close}: {active:View;select:(view:View,preference?:PreferenceTarget)=>void;close:()=>void}){
  const [section,show]=useState(()=>Math.max(0,groups.findIndex(group=>group.items.some(([id])=>id===active))))
  const [query,search]=useState('')
  const resultsRef=useRef<HTMLDivElement>(null)
  const pageCommands=useMemo(()=>new Map(registry.flatMap(c=>c.view?[[c.view,c] as const]:[])),[])
  const preference=preferenceTarget(query)
  const openPage=(id:View)=>select(id,id==='settings'?preference:undefined)
  const queryText=normalize(query)
  const words=queryText.split(/\s+/).filter(Boolean)
  const topic=guideDestination(query)??phraseMatches(query).exact
  const destination=topic?topicPages[topic]:undefined
  const entries:{id:View;purpose:string;rank:number}[]=[]
  for(const [index,group] of searchable.entries()){
    if(!words.length&&index!==section)continue
    for(const [id,purpose] of group.items){
      const [name,,help]=pages[id]
      const title=normalize(tr(name))
      const page=pageCommands.get(id)
      const text=normalize([tr(group.name),title,tr(purpose),id,name,page?.id,page?.aliases].join(' '))
      // A component name such as Whisper or Strata may occur only in the
      // existing page help. Keep these matches below visible labels.
      const visibleMatch=words.every(word=>text.includes(word))
      if(!visibleMatch&&id!==destination){
        const detail=normalize(tr(help))
        if(!words.every(word=>text.includes(word)||detail.includes(word)))continue
      }
      const rank=id===destination?-1:title===queryText||id===queryText?0:title.startsWith(queryText)?1:
        title.includes(queryText)?2:visibleMatch?3:4
      entries.push({id,purpose:id==='settings'&&preference?preferenceLabel[preference]:purpose,rank})
    }
  }
  if(words.length)entries.sort((a,b)=>a.rank-b.rank)
  const first=words.length?entries[0]:undefined
  useLayoutEffect(()=>{
    // Enter opens the first match, even after scrolling a different list.
    if(resultsRef.current)resultsRef.current.scrollTop=0
  },[queryText,section])
  function navigate(event:KeyboardEvent<HTMLDivElement>){
    if(event.nativeEvent.isComposing||event.altKey||event.metaKey||event.ctrlKey||event.shiftKey)return
    const edge=event.key==='Home'||event.key==='End'
    if(!edge&&event.key!=='ArrowDown'&&event.key!=='ArrowUp')return
    const input=event.currentTarget.querySelector('input')
    if(edge&&event.target===input)return
    const results=Array.from(resultsRef.current?.querySelectorAll<HTMLButtonElement>('button[data-view]')??[])
    if(!results.length)return
    const at=results.findIndex(b=>b===event.target)
    if(event.target!==input&&at===-1)return
    event.preventDefault()
    if(edge)results[event.key==='Home'?0:results.length-1].focus()
    else if(event.key==='ArrowDown')(results[at+1]??input)?.focus()
    else if(event.target===input)results[results.length-1].focus()
    else (results[at-1]??input)?.focus()
  }
  return <Dialog wide title={tr('Strumenti')} onClose={close}
    submit={()=>{if(first)openPage(first.id)}}>
    <div className="hud-directory" onKeyDown={navigate} data-filtered={first?true:undefined}>
      <SearchBox value={query} onChange={search} placeholder={tr('Cerca strumenti')} autoFocus/>
      <span className="hud-directory-count" role="status">{first&&tr('Risultati trovati · {count}. Premi Invio per aprire {name}.',
        {count:entries.length,name:tr(pages[first.id][0])})}</span>
      <div className="hud-directory-body">
        <div className="hud-directory-tabs" role="group" aria-label={tr('Sezioni')}>
          {groups.map(({name,icon:Icon},i)=><Button key={name} className="plain" aria-pressed={!words.length&&i===section}
            onClick={()=>{search('');show(i)}}><Icon size={17} aria-hidden/><span>{tr(name)}</span></Button>)}
        </div>
        <div ref={resultsRef} className="hud-directory-results" role="group" aria-label={tr('Risultati')}>
          {entries.map(({id,purpose})=>{
            const [label,Icon]=pages[id]
            return <Button key={id} className="plain" data-view={id} aria-current={id===active?'page':undefined}
              onClick={()=>openPage(id)}>
              <Icon size={19} aria-hidden/>
              <span><strong>{tr(label)}</strong><small>{tr(purpose)}</small></span>
              <ChevronRight size={15} aria-hidden/>
            </Button>
          })}
          {!entries.length&&<p role="status">{tr('Nessun risultato. Prova con un altro nome.')}</p>}
        </div>
      </div>
    </div>
  </Dialog>
}
