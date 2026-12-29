import {tr,regional} from './i18n'
import {UseModel,useModelChoice,usePreparation} from './continuity'
import {continuity} from './continuity/session'
import {agentVisit,useAgentVisit} from './agents-guide/modelVisit'
import {useEffect,useRef,useState} from 'react'
import {ArrowRight, Box, Check, ChevronRight, CircleAlert, Download, FolderOpen, HardDrive, Plus, Search, Star} from 'lucide-react'
import {api,change,open,go,getModel,route,snapshot,formatBytes,statusLabel,notify,importProgress,close,telemetry,useStateData,favorite,modal,refresh} from './client'
import {MemoryButton} from './model-memory'
import {RemoveModelButton} from './model-memory/RemoveModel'
import {Button,Dialog,PageHead,Row,Tabs,Empty,SearchBox} from './ui'
import CatalogSearch,{CatalogMemory,destination,memoryLabel} from './Catalog'
import ModelLibrary from './model-library'
import {useVerification} from './model-library/useVerification'
import {resolvedFiles,useInventory} from './model-library/checks'
import {fileIssue,library,matchesModel} from './model-library/logic'
import {labeledModels} from './model-library/labels'
import {catalogPreset} from './engineguide/logic'
import {followBasalt} from './noca/SetupReturn'
import type {Catalog,Model,Transfer} from './types'
export type Candidate={ticket:string;name:string;bytes:number;arch:string;context:number;checkExisting?:boolean}
export async function pickModel(){
 const page=route.get(), from=snapshot.get(), trip=continuity.current(), agent=agentVisit(), dialogs=modal.get()
 const picked=await api<Candidate|null>('model.pick')
 const now=snapshot.get()
 if(picked && from && now && route.get()===page && now.profile.id===from.profile.id && now.project===from.project &&
    now.chat===from.chat && continuity.current()===trip && agentVisit()===agent && dialogs===modal.get()){
  importProgress.set(0);open('import',picked)
 }
}
type Imported=Pick<Model,'id'> & {reused?:boolean}
export function ImportDialog({item}:{item:Candidate}){
 return <ImportForm key={item.ticket} item={item}/>
}
function ImportForm({item}:{item:Candidate}){
 const value=importProgress.use(), choice=useModelChoice(), s=useStateData()
 const [origin]=useState(()=>choice), spent=useRef(false)
 const [saved,remember]=useState<Imported>(), [failed,setFailed]=useState(false)
 const live=()=>origin.valid() && modal.get().at(-1)?.data===item
 async function submit(){
   if(!live())throw Error(tr('La selezione è cambiata. Scegli di nuovo il modello.'))
   let model=saved
   try{
     if(!model){
       if(spent.current)return
       spent.current=true
       // The native ticket is single-use. Keep the receipt even when the
       // following refresh or service switch fails.
       model=await api<Imported>('model.import',{ticket:item.ticket,consent:true})
       resolvedFiles(s,[model.id])
       await refresh()
     }
     if(!live()){remember(model);return}
     if(await origin.choose(model.id))notify(model.reused?'Copia locale verificata e selezionata.':'Modello importato e selezionato')
   }catch(error){
     if(model)remember(model)
     else setFailed(true)
     throw error
   }
 }
 return <Dialog title={tr("Importa GGUF")} submit={submit} footer={<>
   {saved?<Button disabled={!origin.valid()} onClick={()=>{if(live())go('hub','installed:'+saved.id)}}>{tr('Vedi in Installati')}</Button>:
     <Button onClick={close}>{tr("Annulla")}</Button>}
   {failed?<Button primary disabled={!origin.valid()} onClick={()=>{if(live()){close();return pickModel()}}}>{tr('Seleziona un altro file')}</Button>:
    <Button primary type="submit" disabled={!origin.valid()}>{saved?tr('Riprova selezione'):origin.agent?tr('Importa per gli agenti'):
       origin.routine?tr('Importa per il piano'):tr("Importa e usa")}</Button>}
 </>}>
 <h3>{item.name}</h3>
 {!origin.valid()?<p role="alert">{tr('La selezione è cambiata. Scegli di nuovo il modello.')}</p>:
 saved?<p role="status">{tr('Il modello è già in Installati. Puoi riprovare la selezione senza importarlo di nuovo.')}</p>:<>
 <div className="rows"><Row label={tr("Sorgente")}>{tr("File locale")}</Row><Row label={tr(item.checkExisting?'Dimensione':'Spazio per la copia')}>{formatBytes(item.bytes)}</Row><Row label={tr("Architettura")}>{item.arch}</Row><Row label={tr("Contesto dichiarato")}>{item.context.toLocaleString(regional())}</Row></div>
 {item.checkExisting&&<p>{tr('EDEN verifica prima la copia locale. Se i file sono identici, non usa altro spazio.')}</p>}
 <p>{tr("Usa solo modelli di provenienza attendibile. EDEN Carbon controlla l’intestazione e calcola l’hash della copia, senza alterare l’originale. Compatibilità e qualità vanno provate alla prima risposta.")}</p>
 {!failed&&value>0&&<progress value={value} max={1}/>}</>}
 {!failed&&origin.valid()&&!origin.agent&&!origin.routine&&s.connection?.active&&
   <small>{tr('Scegliendo un GGUF scolleghi la chat da {name}.',{name:s.connection.engine})}</small>}
 </Dialog>
}
export function DownloadDialog({item}:{item:Catalog}){
 const sys=telemetry.use().at(-1)
 return <Dialog title={tr("Conferma download")} submit={async()=>{await change('download.start',{id:item.id,ticket:item.ticket,consent:true});go('downloads')}} footer={<><Button onClick={close}>{tr("Annulla")}</Button><Button primary type="submit">{tr("Scarica")} {formatBytes(item.bytes)}</Button></>}>
 <h3>{item.name}</h3><div className="rows"><Row label={tr("Origine")}>huggingface.co · {item.repo}</Row><Row label={tr("Licenza")}>{item.license}</Row><CatalogMemory file={item} sys={sys} compact/><Row label={tr("Spazio libero")}>{formatBytes(sys?.diskFree)}</Row></div>
 {item.origin==='hf'&&<><Row label={tr("Destinazione")}>{destination(item)}</Row><p>{tr("Verifica i termini del repository e l’attendibilità dell’autore. EDEN scarica soltanto il file di dati selezionato. Nessun programma del repository viene eseguito.")}</p><Button onClick={async()=>{await navigator.clipboard.writeText('https://huggingface.co/'+item.repo+'/tree/'+item.revision);notify('Link alla revisione copiato')}}>{tr("Copia link alla revisione")}</Button></>}
 <p className="mono">{item.file}</p><small>{tr("Revisione")}</small><p className="mono">{item.revision}</p><small>{tr("SHA-256 atteso")}</small><p className="mono">{item.id}</p>
 <p>{tr("Il download contatta Hugging Face e la sua rete di distribuzione. Al termine viene verificata l’integrità. Nessuna chat viene inviata.")}</p></Dialog>
}
// download.folder verifies the saved transfer and resolves its current storage
// location natively. An import with no transfer cannot use this endpoint.
function registeredFile(t:Transfer) {
 return t.state==='done'&&t.id===t.meta.id&&!t.meta.external&&!t.meta.component&&!t.meta.blocked&&
   typeof t.meta.file==='string'&&t.meta.file.toLowerCase().endsWith('.gguf')
}
function ShowModelFile({id}:{id:string}) {
 return <Button className="small" data-guide="gguf-file" onClick={()=>api('download.folder',{id})}><FolderOpen size={16}/>{tr('Mostra file')}</Button>
}
export default function Hub(){
 const page=route.use(),target=page.target
 const [preset,setPreset]=useState<{format:string;query:string;author?:string}|undefined>(()=>catalogPreset(target))
 const detail=useRef<HTMLElement>(null)
 const s=useStateData()
 const [tab,T]=useState<string>(()=>preset?'Catalogo online':target==='recommended'?'Consigliati':target==='installed'||target?.startsWith('installed:')||
   library(s).length||!target&&s.personalCount&&!s.personalProfile&&!s.restored?'Installati':'Consigliati')
 const [query,Q]=useState(''),[selection,select]=useState(getModel(s)?.id||s.catalog[0]?.id||'')
 const all=labeledModels<Catalog|Model>([...s.catalog,...s.models.filter(m=>!s.catalog.some(c=>c.id===m.id))])
 const term=query.trim().toLowerCase()
 const items=all.filter(x=>(tab==='Consigliati'?'repo'in x:s.favorites?.includes(x.id))&&
   [x.name,'GGUF',...('repo'in x?[x.repo,x.license,x.format,x.file]:[x.architecture])].join(' ').toLowerCase().includes(term))
 const repositories=tab==='Preferiti'?(s.hubFavorites||[]).filter(repo=>repo.toLowerCase().includes(term)):[]
 const chosen=items.find(m=>m.id===selection)||items[0]
 const data=s.catalog.find(c=>c.id===chosen?.id)||s.transfers.find(t=>t.id===chosen?.id)?.meta
 const local=s.models.find(c=>c.id===chosen?.id)
 const inventory=useInventory(s)
 const copies=tab==='Consigliati'||tab==='Preferiti'?library(s,inventory):[]
 // A repository opens the catalog. Only a row for the same file can replace
 // its local shortcut, even when both names match the search.
 const listed=new Set(items.map(item=>item.id))
 const localMatches=/[\p{L}\p{N}]/u.test(term)?copies.filter(entry=>!listed.has(entry.id)&&matchesModel(entry,term)):[]
 const noResults=!items.length&&!repositories.length&&!localMatches.length
 function issueFor(id:string){
   const copy=copies.find(entry=>entry.id===id)
   if(!copy)return ''
   return fileIssue(inventory,id)||(copy.kind==='recover'?'Da recuperare':!copy.model?'File locale':'')
 }
 const problem=chosen&&issueFor(chosen.id)
 const verification=useVerification(s,!problem&&(tab==='Consigliati'||tab==='Preferiti')?local:undefined,tab)
 const saved=local&&s.transfers.some(t=>t.id===local.id&&registeredFile(t))
 const transfer=s.transfers.find(t=>t.id===chosen?.id&&['running','checking','paused','queued'].includes(t.state))
 const installed=!!local&&!s.connection?.active&&!s.connection?.pending&&s.settings.model===local.id,hard=s.profile.mode==='advanced'
 const assignment=useAgentVisit()
 const trip=usePreparation()??assignment
 // The palette can target an installed file while another Hub tab is open.
 useEffect(()=>{
   if(target==='installed'||target?.startsWith('installed:')){
     setPreset(undefined);T('Installati');Q('')
   }
   if(target==='recommended'){
     setPreset(undefined);T('Consigliati');Q('')
   }
 },[page])
 function showInstalled(id:string){
   const target='installed:'+id
   followBasalt('hub',target)
   if(route.get().view==='hub'&&route.get().target===target){
     setPreset(undefined);T('Installati');Q('')
   }
 }
 function switchTab(next:string){
   if(next!=='Catalogo online')setPreset(undefined)
   T(next)
   Q('')
 }
 function searchOnline(repo?:string){
   const parts=repo?.split('/')
   setPreset({format:'',query:parts?.[1]||repo||query.trim(),author:parts?.[1]?parts[0]:''})
   switchTab('Catalogo online')
 }
 function selectItem(id:string,button:HTMLButtonElement){
   select(id)
   requestAnimationFrame(()=>{
     const panel=detail.current,list=panel?.previousElementSibling
     if(!panel||!list||!button.isConnected||panel.dataset.modelId!==id||
       panel.getBoundingClientRect().top<list.getBoundingClientRect().bottom)return
     if(document.activeElement!==button&&document.activeElement!==document.body)return
     panel.focus({preventScroll:true})
     if(document.activeElement===panel)panel.scrollIntoView({block:'start'})
   })
 }
 return <>
   <PageHead title="Model Hub">
     {!trip&&(hard?<Button onClick={()=>go('bench')}>{tr('Motori e GPU')}</Button>:
       <Button onClick={()=>go('connections','api')}>{tr('Collega API')}</Button>)}
     <Button onClick={pickModel}><Plus/>{tr('Importa GGUF')}</Button>
   </PageHead>
   <Tabs value={tab} items={['Installati','Consigliati','Catalogo online','Preferiti']} onChange={switchTab}/>
   {tab==='Catalogo online'?<CatalogSearch preset={preset} onInstalled={showInstalled}/>:
    tab==='Installati'?<ModelLibrary key={[s.profile.id,s.project,s.chat,target].join('/')} pick={pickModel}
      recommended={()=>switchTab('Consigliati')}/>:<div className="twocol hub model-browser">
     <section className="panel column">
       {!trip&&tab==='Consigliati'&&!copies.length&&<div className="inline spread wrap library-profile">
         <small>{tr(s.restored?'Copia ripristinata':s.personalProfile?'Profilo personale':'Profilo standard')} · {tr('Nessun modello installato')}</small>
         <div className="actions wrap">
           {!s.restored&&<Button className="plain small" onClick={()=>open('profiles')}>{tr('Cambia profilo')}</Button>}
           <Button className="small" onClick={()=>switchTab('Installati')}>{tr('I miei modelli')}</Button>
         </div>
       </div>}
       <SearchBox placeholder={tr('Cerca modelli…')} value={query} onChange={Q}/>
       <div className="list">
         {items.map(m=>{
           const info=s.models.find(x=>x.id===m.id)
           const issue=issueFor(m.id)
           const task=!info&&s.transfers.find(t=>t.id===m.id&&['running','checking','paused','queued'].includes(t.state))
           const picked=info&&!s.connection?.active&&!s.connection?.pending&&s.settings.model===m.id
           const Icon=issue?CircleAlert:picked?Check:info?HardDrive:Download
           return <div key={m.id} className={'modelitem '+(chosen?.id===m.id?'active':'')}>
             <Button className="plain grow" aria-pressed={chosen?.id===m.id} onClick={e=>selectItem(m.id,e.currentTarget)}>
               <Box size={19} aria-hidden/>
               <span className="model-name"><strong><bdi>{m.name}</bdi></strong>
                 <small>{'repo'in m?m.repo.split('/')[0]+' · GGUF · '+m.format:m.architecture+' · GGUF'} · {formatBytes(m.bytes)}</small>
               </span>
               <small className="library-current" data-model-state={issue?'check':picked?'selected':'file'}>
                 <Icon size={14} aria-hidden/>{issue?tr(issue):picked?tr('Selezionato'):info?
                   tr(info.source==='Importazione locale'?'File locale':'Scaricato sul PC'):task?statusLabel(task.state):tr('Da scaricare')}
               </small>
               <ChevronRight className="library-direction" size={17} aria-hidden/>
             </Button>
             <Button className="icon" label={tr('Preferito')} aria-pressed={!!s.favorites?.includes(m.id)} onClick={()=>favorite(m.id)}>
               <Star fill={s.favorites?.includes(m.id)?'currentColor':'none'}/>
             </Button>
           </div>
         })}
         {!!localMatches.length&&<div className="saved-repositories">
           <h3 aria-live="polite">{tr('Risultati in Installati')} · {localMatches.length}</h3>
           {localMatches.map(entry=><Button key={entry.id} className="plain wrapurl" data-installed-match={entry.id}
             label={tr('Vedi in Installati')+' · '+entry.name+' · '+entry.format} onClick={()=>showInstalled(entry.id)}>
             <HardDrive size={16} aria-hidden/><bdi>{entry.name} · {entry.format}</bdi><ArrowRight size={16} aria-hidden/>
           </Button>)}
         </div>}
         {!!repositories.length&&<div className="saved-repositories">
           <h3>{tr('Repository preferiti')}</h3>
           {repositories.map(repo=><Button key={repo} className="plain wrapurl" onClick={()=>searchOnline(repo)}>
             <Star size={16} fill="currentColor" aria-hidden/><bdi>{repo}</bdi><ArrowRight size={16} aria-hidden/>
           </Button>)}
         </div>}
         {noResults&&<Empty icon={Box}
           title={tr(term?'Nessun modello corrispondente':tab==='Preferiti'?'Nessun preferito':'Nessun modello consigliato')}
           action={!term&&tab==='Preferiti'?<Button onClick={()=>switchTab('Consigliati')}>{tr('Vedi i consigliati')}</Button>:
             <Button onClick={()=>searchOnline()}><Search size={16}/>{tr('Cerca nel catalogo online')}</Button>}/>}
       </div>
       {(tab==='Consigliati'&&!!items.length||!!localMatches.length&&!s.profile.offline)&&<Button className="small plain model-browse-online" onClick={()=>searchOnline()}>
         <Search size={16} aria-hidden/>{tr('Cerca nel catalogo online')} <ArrowRight size={16} aria-hidden/>
       </Button>}
     </section>
     {chosen&&<aside ref={detail} className="panel column detail" tabIndex={-1} data-model-id={chosen.id} aria-label={chosen.name}>
       <h2><bdi>{chosen.name}</bdi></h2>
       <small className="model-description">GGUF{data?' · '+data.format:''} · {formatBytes(chosen.bytes)}</small>
       {problem?<>
         <p role="status">{tr(problem)}</p>
         <Button primary data-review-file="" onClick={()=>showInstalled(chosen.id)}>{tr('Vedi in Installati')}</Button>
       </>:local?<>
         {!trip&&s.connection?.active&&<small>{tr('Scegliendo un GGUF scolleghi la chat da {name}.',{name:s.connection.engine})}</small>}
         <UseModel id={local.id} current={installed} detail/>
         {!trip&&<div className="model-unload">
           <MemoryButton kind="gguf" modelId={local.id}/>
           <small>{tr('Il file del modello resta sul disco.')}</small>
         </div>}
         <div className="actions wrap model-file-tools">
           {saved&&<ShowModelFile id={local.id}/>}{verification.button}
           {!trip&&<RemoveModelButton model={local}/>}
         </div>
       </>:transfer?<Button primary onClick={()=>go('downloads')}>{tr('Vedi download')} · {statusLabel(transfer.state)}</Button>:
         s.profile.offline?<Button onClick={()=>open('profile')}>{tr('Solo locale attivo · Profilo')}</Button>:
         <Button primary disabled={s.stopped||!data} onClick={()=>open('download',data)}><Download size={17}/>{tr('Scarica modello')}</Button>}
       <div className="rows">
         <Row label={tr('RAM stimata')}>{data?.ram?memoryLabel(data.ram):tr('Da misurare')}</Row>
         <Row label={tr('Compatibilità')}>{local?.tested?tr('Provata su questo PC'):data?.verified?tr('Testo · CPU verificato'):tr('Da provare')}</Row>
         <Row label={tr('Licenza')}>{data?.license||tr('Verifica alla fonte')}</Row>
       </div>
       <details key={chosen.id} className="model-tech">
         <summary>{tr('Integrità e revisione')}</summary>
         <Row label={tr('Origine')}>{local?.source==='Importazione locale'?tr('Importazione locale'):local?.source||data?.repo}</Row>
         {data&&<p className="mono">{data.file} · {data.revision}</p>}
         <p className="mono">SHA-256 · {chosen.id}</p>
       </details>
     </aside>}
   </div>}
 </>
}
export {Downloads} from './Downloads'
