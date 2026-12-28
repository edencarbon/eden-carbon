import {tr,regional} from './i18n'
import {UseModel,useModelChoice,usePreparation} from './continuity'
import {continuity} from './continuity/session'
import {agentVisit,useAgentVisit} from './agents-guide/modelVisit'
import {useEffect,useRef,useState} from 'react'
import {Box,Plus,Download,Star,FolderOpen,FilePlus2} from 'lucide-react'
import {api,change,open,go,getModel,route,snapshot,formatBytes,notify,importProgress,close,telemetry,useStateData,favorite,modal,refresh} from './client'
import {MemoryButton} from './model-memory'
import {RemoveModelButton} from './model-memory/RemoveModel'
import {Button,Dialog,PageHead,Row,Tabs,Empty,SearchBox} from './ui'
import CatalogSearch,{CatalogMemory,destination,memoryLabel} from './Catalog'
import ModelLibrary from './model-library'
import {useVerification} from './model-library/useVerification'
import {resolvedFiles,useInventory} from './model-library/checks'
import {fileIssue,library} from './model-library/logic'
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
 return <Button data-guide="gguf-file" onClick={()=>api('download.folder',{id})}><FolderOpen size={17}/>{tr('Mostra file')}</Button>
}
export default function Hub(){
 const page=route.use(),target=page.target
 const [preset,clearPreset]=useState(()=>catalogPreset(target))
 const s=useStateData()
 const [tab,T]=useState<string>(()=>preset?'Catalogo online':target==='recommended'?'Consigliati':target==='installed'||target?.startsWith('installed:')||
   library(s).length||!target&&s.personalCount&&!s.personalProfile&&!s.restored?'Installati':'Consigliati')
 const [query,Q]=useState(''),[selection,select]=useState(getModel(s)?.id||s.catalog[0]?.id||'')
 const all=[...s.catalog,...s.models.filter(m=>!s.catalog.some(c=>c.id===m.id))]
 const items=all.filter(x=>(tab==='Consigliati'?'repo'in x:s.favorites?.includes(x.id))&&(x.name+('repo'in x?x.repo+' '+x.license+' '+x.format:x.architecture)).toLowerCase().includes(query.toLowerCase()))
 const chosen=items.find(m=>m.id===selection)||items[0]
 const data=s.catalog.find(c=>c.id===chosen?.id)||s.transfers.find(t=>t.id===chosen?.id)?.meta
 const local=s.models.find(c=>c.id===chosen?.id)
 const inventory=useInventory(s)
 const problem=local && fileIssue(inventory,local.id)
 const verification=useVerification(s,!problem&&(tab==='Consigliati'||tab==='Preferiti')?local:undefined,tab)
 const saved=local&&s.transfers.some(t=>t.id===local.id&&registeredFile(t))
 const transfer=s.transfers.find(t=>t.id===chosen?.id&&['running','checking','paused','queued'].includes(t.state))
 const installed=!s.connection?.active&&getModel(s)?.id===local?.id,hard=s.profile.mode==='advanced'
 const assignment=useAgentVisit()
 const trip=usePreparation()??assignment
 // The palette can target an installed file while another Hub tab is open.
 useEffect(()=>{
   if(target==='installed'||target?.startsWith('installed:')){
     clearPreset(undefined);T('Installati');Q('')
   }
   if(target==='recommended'){
     clearPreset(undefined);T('Consigliati');Q('')
   }
 },[page])
 function showInstalled(id:string){
   const target='installed:'+id
   followBasalt('hub',target)
   if(route.get().view==='hub'&&route.get().target===target){
     clearPreset(undefined);T('Installati');Q('')
   }
 }
 return <><PageHead title="Model Hub">{trip?null:hard?<Button onClick={()=>go('bench')}>{tr("Motori e GPU")}</Button>:<Button onClick={()=>go('connections','api')}>{tr('Collega API')}</Button>}<Button onClick={pickModel}><Plus/>{tr("Importa GGUF")}</Button></PageHead>
 {!trip && tab==='Consigliati' && !library(s).length && <div className="inline spread wrap library-profile">
   <span>{tr(s.restored?'Copia ripristinata':s.personalProfile?'Profilo personale':'Profilo standard')} · {tr('Nessun modello installato')}</span>
   <div className="actions wrap">
     {!s.restored&&<Button className="plain small" onClick={()=>open('profiles')}>{tr('Cambia profilo')}</Button>}
     <Button className="small" onClick={()=>{T('Installati');Q('')}}>{tr('I miei modelli')}</Button>
   </div>
 </div>}
 {!trip&&!hard&&tab==='Consigliati'&&<p className="easy-guidance">{tr('Scegli un modello, controlla lo spazio necessario e conferma il download. Quando è pronto puoi aprire la chat.')}</p>}
 <Tabs value={tab} items={['Installati','Consigliati','Catalogo online','Preferiti']} onChange={t=>{if(t!=='Catalogo online')clearPreset(undefined);T(t);Q('')}}/>
 {tab==='Catalogo online'?<CatalogSearch preset={preset} onInstalled={showInstalled}/>:tab==='Installati'?<ModelLibrary key={[s.profile.id,s.project,s.chat,target].join('/')} pick={pickModel} recommended={()=>{T('Consigliati');Q('')}}/>:<div className="twocol hub"><section className="panel column">
 <SearchBox placeholder={tr("Cerca modelli…")} value={query} onChange={Q}/>
 <div className="list">{items.map(m=>{
 const info=s.models.find(x=>x.id===m.id)
 const issue=info && fileIssue(inventory,m.id)
 return <div key={m.id} className={'modelitem '+(chosen?.id===m.id?'active':'')}>
 <Button className="plain grow" aria-pressed={chosen?.id===m.id} onClick={()=>select(m.id)}><Box size={29}/><span><strong>{m.name}</strong><small>{'repo'in m?m.repo.split('/')[0]+' · GGUF · '+m.format:m.architecture+' · GGUF'} · {formatBytes(m.bytes)}{issue?' · '+tr(issue):info?tr("· Installato"):''}</small></span></Button>
 <Button className="icon" label={tr("Preferito")} aria-pressed={!!s.favorites?.includes(m.id)} onClick={()=>favorite(m.id)}><Star fill={s.favorites?.includes(m.id)?'currentColor':'none'}/></Button></div>})}
 {!items.length&&<Empty icon={Box} title={query?tr("Nessun modello corrispondente"):tr("Nessun preferito")} action={<Button onClick={()=>{T('Consigliati');Q('')}}>{tr("Vedi i consigliati")}</Button>}/>}</div>
 <div className="muted push">{tr("I modelli restano sul tuo PC.")}</div>
 </section>
 {chosen?<aside className="panel column detail">
 <h2>{chosen.name}</h2><div className="rows">
 <Row label={tr("Origine")}>{local?.source==='Importazione locale'?tr('Importazione locale'):local?.source||data?.repo.split('/')[0]}</Row>
 {hard&&<Row label={tr('Formato')}>GGUF{data?' · '+data.format:''}</Row>}
 <Row label={tr("Licenza")}>{data?.license||tr("Verifica alla fonte")}</Row>
 <Row label={tr("Dimensione")}>{formatBytes(chosen.bytes)}</Row>
 <Row label={tr("RAM stimata")}>{data?.ram?memoryLabel(data.ram):tr("Da misurare")}</Row>
 <Row label={tr("Compatibilità")}>{local?.tested?tr("Provata su questo PC"):data?.verified?tr("Testo · CPU verificato"):tr("Da provare")}</Row>
 </div>{hard&&data&&<div className="mono muted">{data.file}</div>}
 <details><summary>{tr('Integrità e revisione')}</summary><p className="mono">SHA-256 · {chosen.id}</p>{data&&<p className="mono">{data.repo} · {data.revision}</p>}</details>
 {local&&problem?<><p role="status">{tr(problem)}</p>
   <Button primary data-review-file="" onClick={()=>showInstalled(local.id)}>{tr('Vedi in Installati')}</Button>
 </>:local?<><div className="actions wrap">{saved&&<ShowModelFile id={local.id}/>}{verification.button}
 {!trip&&<><MemoryButton kind="gguf" modelId={local.id}/><RemoveModelButton model={local}/></>}</div>
 <UseModel id={local.id} current={installed} detail/></>:transfer?<Button primary className="push" onClick={()=>go('downloads')}>{tr("Vedi download")}</Button>:s.profile.offline?<Button className="push" onClick={()=>open('profile')}>{tr("Solo locale attivo · Profilo")}</Button>:<Button primary className="push" onClick={()=>open('download',data)}><Download/>{tr("Scarica modello")}</Button>}
 </aside>:<aside className="panel column detail"><h2>{tr("File locali")}</h2><p className="muted">{tr("Puoi importare un singolo GGUF compatibile. Le voci esterne non verificate non vengono eseguite.")}</p><Button className="push" onClick={pickModel}><FilePlus2/> {tr("Importa GGUF")}</Button></aside>}</div>}</>
}
export {Downloads} from './Downloads'
