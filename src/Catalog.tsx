import {tr,regional} from './i18n'
import {useRef,useState} from 'react'
import {Box,ArrowRight,Check,ChevronRight,Copy,Download,FileBox,FolderOpen,HardDrive,Search,ShieldCheck,SlidersHorizontal,Star,X} from 'lucide-react'
import {action,api,change,exportText,formatBytes,go,notify,open,telemetry,useStateData,statusLabel} from './client'
import {RemoveModelButton} from './model-memory/RemoveModel'
import {Button,Empty,Row,Select,SearchBox} from './ui'
import type {Catalog,System,Transfer} from './types'
import {candidate,catalogTransfer,hostEstimate,samePackage} from './catalog-advice'
import {useFreshReading} from './pressure/fresh'
import {UseModel,useModelChoice} from './continuity'
import {weightEngine} from './engineguide/logic'
import {fileIssue,library} from './model-library/logic'
import {useInventory} from './model-library/checks'
import './catalog.css'
interface Hit {name:string;revision:string;downloads:number;likes:number;kind?:string;license?:string;updated?:string;tags:string[];formats:string[];variants:string[];quants:string[];count:number}
type Page={items:Hit[];cursor?:string}
type Filters={query:string;author:string;format:string;variant:string;language:string;sort:string}
const empty:Filters={query:'',author:'',format:'',variant:'',language:'',sort:'downloads'}
const kinds=['GGUF','Basalt','Strata','Safetensors','ONNX','TFLite']
const languages:[string,string][]=[['','Tutte le lingue'],['it','Italiano'],['en','Inglese'],['fr','Francese'],['de','Tedesco'],['es','Spagnolo'],['pt','Portoghese'],['zh','Cinese'],['ja','Giapponese'],['ko','Coreano'],['ar','Arabo'],['hi','Hindi'],['ru','Russo'],['nl','Olandese'],['pl','Polacco'],['uk','Ucraino'],['tr','Turco'],['mul','Multilingue']]
const variants:[string,string][]=[['','Tutte le varianti'],['abliterated','Abliterated'],['uncensored','Uncensored'],['unrestricted','Unrestricted'],['unfiltered','Unfiltered'],['unbound','Unbound']]
const fmt=(n:number)=>Intl.NumberFormat(regional(),{notation:'compact',maximumFractionDigits:1}).format(n||0)
export function memoryLabel(value:string){
 const bounds=/^Circa ([0-9]+(?:\.[0-9]+)?)–([0-9]+(?:\.[0-9]+)?) GiB a 4K, stima indicativa$/.exec(value)
 if(!bounds)return value==='Dipende dal motore esterno'?tr(value):value
 const number=(s:string)=>Number(s).toLocaleString(regional(),{minimumFractionDigits:1,maximumFractionDigits:1})
 return tr('Circa {minimum}–{maximum} GiB a 4K, stima indicativa',{minimum:number(bounds[1]),maximum:number(bounds[2])})
}
function source(repo:string,rev?:string){
 return navigator.clipboard.writeText('https://huggingface.co/'+repo+(rev?'/tree/'+rev:'')).then(()=>notify('Link alla fonte copiato'))
}
export const destination=(f:Catalog)=>f.external?(f.container==='Basalt'||f.container==='Strata'?tr('{engine} · servizio separato',{engine:f.container}):f.container==='GGUF'?tr('GGUF ausiliario o diviso · solo file'):tr('Solo file · programma esterno')):tr('GGUF · chat locale da verificare')

export function PackageActions({t,history=false,hideSetup=false}:{t:Transfer;history?:boolean;hideSetup?:boolean}){
 const engine=weightEngine(t)
 const copy=async()=>{const p=await api<string>('download.location',{id:t.id});await navigator.clipboard.writeText(p);notify('Percorso del file copiato')}
 return <div className="actions wrap package-actions">
 <Button onClick={()=>api('download.folder',{id:t.id})}><FolderOpen size={17}/>{tr("Mostra file")}</Button>
 <Button className="icon" label={tr("Copia percorso")} onClick={copy}><Copy size={17}/></Button>
 <Button className="icon" label={tr("Verifica integrità")} onClick={()=>change('download.verify',{id:t.id},'Integrità confermata')}><ShieldCheck size={18}/></Button>
 {!history&&<RemoveModelButton transfer={t}/>}
 {engine&&!hideSetup&&<Button data-connect-engine={engine} onClick={()=>go('connections',engine)}>{tr('Configura {engine}',{engine})} <ArrowRight size={16}/></Button>}
 </div>
}
export function CatalogMemory({file,sys:reading,compact=false}:{file:Catalog;sys?:System;compact?:boolean}){
 const sys=useFreshReading(reading?.at)?reading:undefined
 const check=hostEstimate(file,sys)
 if(!check)return compact?<Row label={tr("RAM stimata")}>{memoryLabel(file.ram)}</Row>:null
 const message=check.state==='ram'?tr('La RAM libera è insufficiente per la stima a 4K. Libera memoria o scegli un GGUF più piccolo.')
  :check.state==='commit'?tr('Windows ha poca memoria impegnabile per la stima a 4K. Chiudi altre app o scegli un GGUF più piccolo.')
  :check.state==='possible'?tr('La memoria disponibile supera la stima a 4K. Puoi confrontare i dispositivi in Motori e GPU.')
  :tr('Dati di memoria incompleti. EDEN controlla la memoria prima del caricamento.')
 const size=check.required?tr('Nuovo caricamento a 4K con margine · circa {size}',{size:formatBytes(check.required,2)}):memoryLabel(file.ram)
 if(compact)return <><Row label={tr("RAM stimata")}>{size}</Row><small>{message}</small></>
 const gpu=sys?.gpu
 return <div className="compatibility">
   <strong>{tr('Su questo PC')}</strong><small>{size}</small>
   <p>{message}</p>
   <details>
     <summary>{tr('Memoria disponibile')}</summary>
     <small>{tr('RAM libera')} · {formatBytes(sys?.available)} / {tr('Memoria impegnabile su Windows')} · {formatBytes(sys?.commitAvailable??undefined)}</small>
     {gpu&&<small>{gpu.name} · {tr('VRAM libera')} · {formatBytes(Math.max(0,gpu.total-gpu.used))}</small>}
     <small>{tr('EDEN ricontrolla la memoria al caricamento. La compatibilità dipende anche dal contesto e dall’architettura supportata da llama.cpp.')}</small>
   </details>
 </div>
}
type LocalLink={onInstalled?:(id:string)=>void}
function FileChoices({hit,items,format,onInstalled}:{hit:Hit;items:Catalog[];format:string}&LocalLink){
 const s=useStateData(),sys=telemetry.use().at(-1)
 const {agent,routine,media}=useModelChoice()
 const forChat=!agent&&!routine&&!media
 const [q,Q]=useState(''),[max,M]=useState(''),[kind,K]=useState(format),[chat,onlyChat]=useState(false),[selected,S]=useState(''),[minContext,context]=useState(0)
 const filtered=items.filter(f=>(!kind||f.container?.toLowerCase()===kind)&&(!chat||!f.external)&&(!max||f.bytes<=Number(max)*1e9)&&(!minContext||Number(f.context||0)>=minContext)&&[f.file,f.format].join(' ').toLowerCase().includes(q.trim().toLowerCase())).sort((a,b)=>a.bytes-b.bytes)
 const f=candidate(filtered,selected)
 const t=f&&catalogTransfer(f,s.transfers)
 const installed=f&&s.models.some(m=>m.id===f.id)
 const inventory=useInventory(s)
 const issue=f&&fileIssue(inventory,f.id)
 const copy=f&&library(s,inventory).find(m=>m.id===f.id)
 const listed=copy&&(copy.recoverable||t?.state==='done')
 const fileFilterCount=[kind,max,minContext,chat].filter(Boolean).length
 const showCopy=f&&<Button primary onClick={()=>onInstalled?onInstalled(f.id):go('hub','installed:'+f.id)}>{tr('Vedi in Installati')} <ArrowRight size={18}/></Button>
 const low=!!f&&!!sys&&f.bytes>sys.diskFree
 return <>
 <div className="inline spread"><h2>{tr("File disponibili")}</h2><Button className="icon" label={tr("Copia link alla revisione")} onClick={()=>source(hit.name,hit.revision)}><Copy size={17}/></Button></div>
 <strong className="repository">{hit.name}</strong>
 {f&&<div className="selectedfile">
   <div><strong>{f.format}</strong> · {formatBytes(f.bytes)}<small><bdi>{f.file}</bdi></small>
     <small>{installed&&!f.external&&!issue?tr('File locale'):destination(f)}</small>
   </div>
 {f.blocked?<p className="callout">{tr(f.blocked)}</p>
  :issue&&(installed||listed)?<><p role="status">{tr(issue)}</p>{showCopy}</>
  :copy?.kind==='recover'?<><p>{tr('Da recuperare')}</p>{showCopy}</>
  :installed?f.external?<><p>{tr('Un GGUF installato ha già lo stesso SHA-256.')}</p>{showCopy}</>:<>
     {forChat&&s.connection?.active&&<small>{tr('Scegliendo un GGUF scolleghi la chat da {name}.',{name:s.connection.engine})}</small>}
     <UseModel id={f.id} current={!s.connection?.active&&!s.connection?.pending&&s.settings.model===f.id}/>
   </>
  :listed?showCopy
  :t&&samePackage(f,t)?<PackageActions t={t}/>
  :t?.state==='done'&&t.meta.component==='cuda'?<Button onClick={()=>go('components','cuda')}>{tr('Apri componenti')}</Button>
  :t?.state==='done'&&t.meta.component?<Button onClick={()=>go('components',t.meta.component==='comfypack'?'comfypack:'+t.id:t.meta.code)}>{tr('Apri componenti')}</Button>
  :t?.state==='done'&&t.historyEntry===null?<p>{tr('La registrazione di questo file è incompleta. Controlla i file locali in Installati.')}</p>
  :t&&['running','checking','paused','queued','error','done'].includes(t.state)?<Button primary onClick={()=>go('downloads')}>{tr("Download")} · {statusLabel(t.state)} <ArrowRight size={18}/></Button>:<>
 {low&&<p role="alert">{tr("Spazio insufficiente per questo file.")}</p>}
 <Button primary disabled={!f.ticket||low||s.profile.offline||s.stopped} onClick={()=>open('download',f)}><Download size={18}/>{tr("Scarica")} {formatBytes(f.bytes)}</Button>
 </>}
 </div>}
 <SearchBox placeholder={tr('Nome del file o quantizzazione')} value={q} onChange={Q}/>
 <details className="model-filters">
 <summary><SlidersHorizontal size={15} aria-hidden/>{tr('Filtra i file')}{!!fileFilterCount&&' · '+fileFilterCount}</summary>
 <div className="filefilters">
 <Select label={tr("Formato del file")} items={[[ '', tr('Tutti i file')],...hit.formats.map(k=>[k.toLowerCase(),k] as [string,string])]} value={kind} onChange={K}/>
 <Select label={tr("Dimensione massima")} value={max} items={[['',tr('Dimensione')],...['1','2','4','8','12','16','24','32','48','64','128'].map(n=>[n,tr('Fino a {size} GB',{size:n})] as [string,string])]} onChange={M}/>
 <Select label={tr("Contesto minimo dichiarato")} value={String(minContext)} items={[[ '0',tr('Contesto')],...['4','8','16','32','64','128'].map(n=>[String(1024*Number(n)),tr('Almeno {size}K',{size:n})] as [string,string])]} onChange={v=>context(+v)}/>
 </div>
 <label className="check"><input type="checkbox" checked={chat} onChange={e=>onlyChat(e.target.checked)}/>{tr("Solo GGUF singoli per la chat")}</label>
 </details>
 <div className="fileoptions" aria-label={tr("File della revisione")}>{filtered.map(i=><Button key={i.file} className={'filechoice '+(i===f?'selected':'')} aria-pressed={i===f} onClick={()=>S(i.file)}>
 <span><strong>{i.format}</strong> · {formatBytes(i.bytes)}<small>{i.file}</small></span>{i===f&&<Check size={17}/>}</Button>)}</div>
 {!f?<><p>{tr("Non ci sono file con questi filtri. Il contesto è disponibile solo quando dichiarato nei metadati.")}</p><Button onClick={()=>{K('');Q('');M('');context(0);onlyChat(false)}}>{tr("Azzera filtri file")}</Button></>:<>
 <div className="rows">
   <Row label={tr('Licenza')}>{f.license||tr('Non indicata')}</Row>
   <Row label={tr('Spazio libero')}>{formatBytes(sys?.diskFree)}</Row>
 </div>
 {f.external?<small>{tr("EDEN conserva il file nella cartella dei pacchetti. Il servizio esterno potrebbe richiedere più file o una configurazione dedicata.")}</small>:<CatalogMemory file={f} sys={sys}/>}
 <details key={f.file} className="model-tech">
   <summary>{tr('Integrità e origine')}</summary>
   <Row label={tr('Contesto dichiarato dal repository')}>{f.context?f.context.toLocaleString(regional()):tr('Non indicato')}</Row>
   <p className="mono">{f.file}</p>
   <small>{tr('Revisione')}</small><p className="mono">{f.revision}</p>
   <small>SHA-256</small><p className="mono">{f.id||tr('Non disponibile')}</p>
   <small>{f.scanned?tr('Scansione segnalata come completata alla fonte.'):tr('Stato scansione non confermato.')} {tr('Il digest controlla l’integrità della copia.')}</small>
 </details>

 </>}
 </>
}
export default function CatalogSearch({preset,onInstalled}:{preset?:Pick<Filters,'format'|'query'>&{author?:string}}&LocalLink){
 const s=useStateData(),[filters,set]=useState<Filters>(()=>({...empty,...preset})),[sent,last]=useState<Filters>(),[results,show]=useState<Hit[]>([]),[next,more]=useState<string>(),[hit,select]=useState<Hit>(),[files,details]=useState<Catalog[]>()
 const [busy,B]=useState(''),[error,E]=useState(''),[narrow,N]=useState(''),[license,L]=useState(''),[task,F]=useState(''),[likedOnly,likeOnly]=useState(false)
 const seq=useRef(0),aside=useRef<HTMLElement>(null)
 const disabled=s.profile.offline||s.stopped,changed=sent&&JSON.stringify(sent)!==JSON.stringify(filters)
 const liked=s.hubFavorites||[]
 const languageNames=new Intl.DisplayNames(regional(),{type:'language'})
 const listedLanguages=languages.map(([code,label]):[string,string]=>[code,!code||code==='mul'?tr(label):regional()==='it-IT'?label:languageNames.of(code)||label])
 const update=(v:Partial<Filters>)=>set({...filters,...v})
 const allow=async(cursor?:string)=>{
  if(disabled||busy)return
  const idx=++seq.current
  B('search');E('')
  try{
    const page=await api<Page>('hub.search',{...filters,cursor,consent:true})
    if(idx!==seq.current)return
    if(!cursor){last({...filters});select(undefined);details(undefined);N('');L('');F('');likeOnly(false)}
    show(cursor?[...results,...page.items.filter(a=>!results.some(b=>a.name===b.name))]:page.items)
    more(page.cursor)
  }catch(e){if(idx===seq.current)E(String(e))}
  finally{if(seq.current===idx)B('')}
 }
 const choose=async(h:Hit,button:HTMLButtonElement)=>{
    if(disabled)return
    const idx=++seq.current
    select(h);details(undefined);E('');B('files')
    try{
     const list=await api<Catalog[]>('hub.files',{repo:h.name,revision:h.revision,consent:true})
     if(seq.current===idx){
       details(list)
       requestAnimationFrame(()=>{
         const panel=aside.current,results=panel?.previousElementSibling
         if(!panel||!results||!button.isConnected||seq.current!==idx||
            panel.getBoundingClientRect().top<results.getBoundingClientRect().bottom)return
         if(document.activeElement!==button&&document.activeElement!==document.body)return
         panel.focus({preventScroll:true})
         if(document.activeElement===panel)panel.scrollIntoView({block:'start'})
       })
     }
    }catch(e){if(idx===seq.current)E(String(e))}
    finally{if(idx===seq.current)B('')}
 }
 const licenses=[...new Set(results.flatMap(r=>r.license?[r.license]:[]))].sort()
 const tasks=[...new Set(results.flatMap(r=>r.kind?[r.kind]:[]))].sort()
 const filtered=results.filter(r=>(!license||r.license===license)&&(!task||r.kind===task)&&(!likedOnly||liked.includes(r.name))&&[r.name,...r.tags,...r.quants].join(' ').toLowerCase().includes(narrow.toLowerCase()))
 const clear=()=>{seq.current++;set(empty);last(undefined);show([]);more(undefined);details(undefined);select(undefined);E('');B('');N('');L('');F('');likeOnly(false)}
 const resultFilterCount=[narrow.trim(),license,task].filter(Boolean).length
 return <div className="twocol hub discovery">
 <section className="panel column">
 <div className="catalogheading"><h2>{tr("Cerca su Hugging Face")}</h2><Button className="plain small" onClick={clear}><X size={15}/>{tr("Azzera")}</Button></div>
 <form onSubmit={e=>{e.preventDefault();void allow()}} className="hubform">
 <div className="inline"><SearchBox placeholder={tr("Cerca per nome o famiglia")} value={filters.query} onChange={query=>update({query})}/><Button primary type="submit" disabled={disabled||!!busy}><Search size={18}/>{busy==='search'?tr("Ricerca…"):tr("Cerca online")}</Button></div>
 <div className="chipline" role="group" aria-label={tr('Formato del file')}>
   {['Tutti',...kinds].map((k,i)=>{
     const value=i?k.toLowerCase():''
     return <Button key={k} className="small" aria-pressed={filters.format===value} onClick={()=>update({format:value})}>{i?k:tr(k)}</Button>
   })}
 </div>
 {preset?.format==='gguf'&&filters.format==='gguf'&&filters.query===preset.query&&<small data-guide="gguf-warning">
   {tr('Esempio per Strata. Verifica nella guida del produttore il file e la quantizzazione. La chat GGUF di EDEN usa llama.cpp. Per usare Strata devi caricare il modello nel suo server.')}
 </small>}
 <div className="discoveryfilters">
 <label>{tr("Autore")}<input placeholder={tr("Tutti gli autori")} maxLength={96} value={filters.author} onChange={e=>update({author:e.target.value})}/></label>
 <label>{tr("Variante")}<Select label={tr("Variante")} value={filters.variant} items={variants.map(([id,label]):[string,string]=>[id,id?label:tr(label)])} onChange={variant=>update({variant})}/></label>
 <label>{tr("Lingua")}<Select label={tr("Lingua dichiarata")} value={filters.language} items={listedLanguages} onChange={language=>update({language})}/></label>
 <label>{tr("Ordina per")}<Select label={tr("Ordina per")} value={filters.sort} items={[[ 'downloads',tr('Download')],['recent',tr('Ultimi aggiornamenti')],['likes',tr('Più apprezzati')]]} onChange={sort=>update({sort})}/></label>
 </div></form>
 <small>{disabled?tr("La rete è sospesa. Per cercare controlla Solo locale nel Profilo e lo stop globale."):tr("Cerca online invia ricerca e filtri a Hugging Face. Seleziona un risultato per richiedere i metadati dei file. I download richiedono conferma.")}</small>
 {disabled&&<Button onClick={()=>open('profile')}>{tr("Apri profilo")}</Button>}
 {error&&<p className="callout" role="alert">{tr(error)}</p>}
 {changed&&<p role="status">{tr("Filtri modificati. Premi Cerca online per aggiornare i risultati.")}</p>}
 {sent&&<>
 <div className="inline spread wrap"><h3>{tr('Risultati visualizzati · {shown} su {total}',{shown:filtered.length,total:results.length})}</h3><Button className="plain small" aria-pressed={likedOnly} onClick={()=>likeOnly(!likedOnly)}><Star size={16} fill={likedOnly?'currentColor':'none'}/>{tr("Preferiti")}</Button></div>
 <details className="model-filters">
 <summary><SlidersHorizontal size={15} aria-hidden/>{tr('Filtra i risultati')}{!!resultFilterCount&&' · '+resultFilterCount}</summary>
 <div className="discoveryfilters">
 <SearchBox placeholder={tr("Tag o quantizzazione")} value={narrow} onChange={N}/>
 <Select label={tr("Licenza")} items={[[ '', tr('Ogni licenza')],...licenses]} value={license} onChange={L}/>
 <Select label={tr("Funzione")} items={[[ '', tr('Ogni funzione')],...tasks]} value={task} onChange={F}/>
 </div>
 </details>
 {filtered.some(r=>r.variants.length>0)&&<small>{tr('Le varianti derivano dal nome o dai tag del repository. EDEN non verifica il comportamento dichiarato.')}</small>}
 <div className="cataloghits">
 {filtered.map(r=><div key={r.name} className={'modelitem '+(hit?.name===r.name?'active':'')}>
 <Button className="plain grow" aria-pressed={hit?.name===r.name} onClick={e=>void choose(r,e.currentTarget)} disabled={disabled||busy==='search'} hint={tr("Richiedi l’elenco dei file a Hugging Face")}>
   <Box size={19} aria-hidden/><span className="model-name"><strong><bdi>{r.name}</bdi></strong>
     <small>{[r.formats.join(' / '),...r.variants,r.license||tr('Licenza non indicata'),tr('Download')+' '+fmt(r.downloads)].filter(Boolean).join(' · ')}</small>
     <small>{[...listedLanguages].sort(([a],[b])=>a===sent.language?-1:b===sent.language?1:0).filter(([key])=>key&&r.tags.includes(key)).slice(0,3).map(([,label])=>label+' · ')}{tr('Numero di file')} · {r.count} · {r.quants.slice(0,4).join(' · ')||r.kind||tr('Dati del modello')}</small>
   </span><ChevronRight className="library-direction" size={17} aria-hidden/>
 </Button>
 <Button className="icon" label={tr('Preferito')+' · '+r.name} aria-pressed={liked.includes(r.name)} onClick={()=>change('preferences',{key:'hubFavorites',value:liked.includes(r.name)?liked.filter(n=>n!==r.name):[...liked,r.name]})}><Star size={18} fill={liked.includes(r.name)?'currentColor':'none'}/></Button>
 </div>)}
 {!filtered.length&&<p>{tr("Nessun risultato corrispondente in questa pagina. Prova a cambiare filtri o a caricare altri risultati.")}</p>}
 </div>
 {next&&<Button disabled={!!changed||!!busy||disabled} onClick={()=>allow(next)}>{tr("Carica altri risultati")}</Button>}
 </>}
 {!sent&&<details className="model-tech"><summary>{tr('Motori, formati e varianti')}</summary>
   <p className="muted">{tr('Puoi cercare anche solo per formato o variante. Le diciture Abliterated, Uncensored e Unrestricted sono etichette degli autori. Non certificano comportamento, qualità o licenza.')}</p>
 </details>}
 </section>
 <aside ref={aside} className="panel column catalogside" tabIndex={-1} aria-label={tr('File disponibili')}>
 {hit&&files&&filtered.includes(hit)?<FileChoices key={hit.name+hit.revision} hit={hit} items={files} format={sent?.format||''} onInstalled={onInstalled}/>:busy==='files'?<p role="status">{tr('Verifica dei file di {name}…',{name:hit?.name||''})}</p>:<>
 <h2>{tr("Prima di scaricare")}</h2>
 <div className="hubintro"><FileBox/><div><h3>GGUF</h3><p className="muted">{tr("Scegli un file singolo per provarlo nella chat locale con CPU, Vulkan o CUDA.")}</p></div></div>
 <div className="hubintro"><HardDrive/><div><h3>{tr("Basalt, Strata e altri")}</h3><p className="muted">{tr("Scarica i pesi dal launcher. Per usarli, caricali nel servizio compatibile e collegalo a EDEN.")}</p></div></div>
 <details className="model-tech"><summary>{tr('Verifica del file')}</summary>
   <p className="muted">{tr('Solo repository pubblici aperti. EDEN controlla revisione, dimensione e SHA-256 prima di rendere disponibile la copia.')}</p>
 </details>
 {liked.length>0&&<details><summary>{tr('Repository preferiti')} · {liked.length}</summary>{liked.map(x=><Button key={x} className="plain wrapurl" onClick={()=>set({...empty,query:x.split('/')[1]||x,author:x.split('/')[0]})}>{x}</Button>)}</details>}
 <Button className="plain small" onClick={()=>go('downloads')}>{tr('Centro Download')} <ArrowRight size={16} aria-hidden/></Button>
 </>}
 </aside></div>
}
