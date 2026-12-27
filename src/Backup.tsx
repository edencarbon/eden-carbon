import { labeledModels } from './model-library/labels'
import {useEffect,useState} from 'react'
import {Archive,ArrowRight,CheckCircle2,Database,FileCheck2,FolderOpen,HardDrive,LockKeyhole,RotateCcw,Square} from 'lucide-react'
import {api,date,fail,formatBytes,notify,useStateData} from './client'
import {Button,PageHead,Row} from './ui'
import {tr,spaceName,localTitle} from './i18n'
import type {State} from './types'
import './backup.css'

type Report={id?:string;active?:boolean;digest?:string;ticket?:string;sha256?:string;created:number;restored?:number;projects:Array<{id:string;name:string}>;chats:number;messages:number;notes:number;assets:number;objects:number;versions:number;bytes:number;models:number;weightBytes:number;weights:number;needed:number;free:number;conflicts?:string[]}
type ArchiveList={copies:Report[];free:number;restored?:boolean}
function Stats({data}:{data:Report}){
 return <div className="backup-meta">
   {[[tr('Progetti'),data.projects.length],[tr('Chat'),data.chats],[tr('Messaggi'),data.messages],[tr('Note'),data.notes],[tr('Allegati'),data.assets],[tr('Versioni'),data.versions],[tr('Documenti'),data.objects],[tr('Pesi inclusi'),data.weights]].map(([k,v])=><div key={k}><small>{k}</small><b>{v}</b></div>)}
 </div>
}
function BackupBody({s}:{s:State}){
 const [assets,setAssets]=useState<string[]>([]),[projects,select]=useState([s.project])
 const [saved,refresh]=useState<ArchiveList>()
 const [plan,show]=useState<Report>(),[result,report]=useState<Report>(),[preview,display]=useState<Report>()
 const [working,busy]=useState(''),[error,issue]=useState('')
 const update=async()=>refresh(await api<ArchiveList>('backup.list'))
 useEffect(()=>{void update().catch(fail)},[])
 const clear=()=>{show(undefined);report(undefined);issue('')}
 async function perform(label:string,fn:()=>Promise<void>){
   if(working)return
   busy(label);issue('')
   try{await fn()}catch(err){issue(tr(err instanceof Error?err.message:String(err)))}finally{busy('')}
 }
 const toggle=(values:string[],v:string)=>values.includes(v)?values.filter(id=>id!==v):[...values,v]
 const args={projects,weights:assets}
 function inspect(){return perform('Verifica in corso…',async()=>{
   display(undefined);clear()
   const data=await api<Report|null>('backup.check')
   if(data)display(data)
 })}
 function review(){return perform('Calcolo dello spazio…',async()=>{
   clear();display(undefined)
   show(await api<Report>('backup.plan',args))
 })}
 function save(){return perform('Scrittura e verifica…',async()=>{
   const r=await api<Report|null>('backup.save',{...args,digest:plan?.digest,consent:true})
   if(r){clear();report(r);await update()}
 })}
 function restore(){return perform('Ripristino in corso…',async()=>{
   const ticket=preview?.ticket
   display(undefined)
   const r=await api<Report>('backup.restore',{ticket,consent:true})
   await update();report(r)
 })}
 const running=!!working
 const size=assets.reduce((n,id)=>n+(s.models.find(m=>m.id===id)?.bytes||0),0)
 const open=(id:string)=>perform('Apertura…',async()=>{await api('backup.open',{id});notify(tr('Copia aperta in una finestra separata'))})
 return <>
  <PageHead title="Backup">
   <Button onClick={inspect} disabled={running}><FolderOpen/>{tr('Verifica un backup')}</Button>
  </PageHead>
  {running&&<div className="panel inline spread backup-progress" role="status"><span>{tr(working)}</span><Button onClick={()=>api('backup.cancel')}><Square/>{tr('Interrompi')}</Button></div>}
  {error&&<div role="alert" className="callout backup-progress">{error}</div>}
  {result&&<div className="panel backup-result">
    <div><h3><CheckCircle2/>{tr(result.id?'Copia ripristinata':'Backup salvato e verificato')} · {formatBytes(result.bytes)}</h3>
    <small>SHA-256 · workspace.json · {result.sha256}</small></div>
    {result.id&&<Button primary onClick={()=>open(result.id!)} disabled={running}>{tr('Apri copia')}<ArrowRight/></Button>}
  </div>}
  {preview&&<section className="panel column backup-preview">
    <div className="inline spread"><h2><FileCheck2/>{tr('Backup verificato')}</h2><small>{date(preview.created)} · {formatBytes(preview.bytes)}</small></div>
    <Stats data={preview}/>
    <div className="backup-result"><div>
     <b>{tr('Progetti con lo stesso nome o ID')} · {preview.conflicts?.length||0}</b>
     <p>{preview.projects.map(p=>localTitle(p.name)).join(' · ')}</p>
     <small>{tr('Il ripristino crea una copia offline. I progetti esistenti restano invariati.')}</small></div>
     <div><b>{formatBytes(preview.needed)}</b><small>{tr('Spazio stimato per il ripristino')}</small></div>
    </div>
    <div className="inline spread"><Button disabled={running} onClick={()=>display(undefined)}>{tr('Annulla')}</Button>
     <Button primary disabled={running||preview.needed+16777216>preview.free} onClick={restore}><RotateCcw/>{tr('Ripristina come copia')}</Button></div>
    {preview.needed+16777216>preview.free&&<small role="alert">{tr('Spazio insufficiente per la copia')}</small>}
  </section>}
  <div className="backup-grid">
   <section className="panel column">
    <div className="inline spread"><h2><Archive/>{tr('Crea backup')}</h2><small>{projects.length} / {s.projects.length}</small></div>
    <div className="inline spread"><b>{tr('Progetti')}</b><Button disabled={running} className="small plain" onClick={()=>{clear();select(projects.length===s.projects.length?[s.project]:s.projects.map(p=>p.id))}}>{tr(projects.length===s.projects.length?'Solo progetto attivo':'Seleziona tutti')}</Button></div>
    <div className="backup-projects">{[...s.projects].sort((a,b)=>Number(b.id===s.project)-Number(a.id===s.project)).map(p=>{
     const sp=s.spaces.find(x=>x.id===p.space)
     return <label className="backup-item" key={p.id}><input disabled={running} type="checkbox" checked={projects.includes(p.id)} onChange={()=>{clear();select(toggle(projects,p.id))}}/>
      <span>{spaceName(sp?.name||'')} · {localTitle(p.name)}{p.archived?' · '+tr('Archiviato'):''}</span>
      {sp?.private?<LockKeyhole aria-label={tr('Privato')}/>:null}</label>
    })}</div>
    <small>{tr('Include chat, note, allegati, versioni, confronti, flussi, agenti e impostazioni dei progetti selezionati.')}</small>
    <details className="backup-weights">
     <summary><span>{tr('Includi file dei modelli')}</span><small>{assets.length} · {formatBytes(size)}</small></summary>
     <p>{tr('Il manifest elenca i modelli installati. Seleziona solo i pesi che hai il diritto di copiare.')}</p>
     {labeledModels(s.models).map(m=><label className="backup-item" key={m.id}><input type="checkbox" disabled={running} checked={assets.includes(m.id)} onChange={()=>{clear();setAssets(toggle(assets,m.id))}}/><span>{m.name}</span><small>{formatBytes(m.bytes)}</small></label>)}
     {!s.models.length&&<small>{tr('Nessun modello installato')}</small>}
    </details>
    <small>{tr('Il file ZIP non è cifrato. Le chiavi delle connessioni sono escluse. Controlla i dati personali presenti nei testi.')}</small>
    <Button primary={!plan} onClick={review} disabled={!projects.length||running}><Database/>{tr('Calcola dimensioni')}</Button>
   </section>
   <div className="column">
    {plan&&<section className="panel column">
     <div className="inline spread"><h2>{tr('Riepilogo')}</h2><b>≈ {formatBytes(plan.bytes)}</b></div>
     <Stats data={plan}/>
     <Button primary disabled={running} onClick={save}>{tr('Salva backup ZIP')}<ArrowRight/></Button>
    </section>}
    <section className="panel column">
     <h2><HardDrive/>{tr('Copie ripristinate')}</h2>
     <Row label={tr('Spazio disponibile')}>{formatBytes(saved?.free)}</Row>
     {!saved?.copies.length?<p className="muted">{tr('Scegli un archivio ZIP per verificarlo e aprirne una copia separata.')}</p>:saved.copies.map(r=><div className="backup-copy" key={r.id}>
       <div><b>{date(r.restored||r.created)}</b><small>{r.projects.length} {tr('Progetti')} · {r.notes} {tr('Note')}</small></div>
       {r.active?<small>{tr('Aperta')}</small>:<Button disabled={running} onClick={()=>open(r.id!)}>{tr('Apri copia')}</Button>}
     </div>)}
    </section>
    <small>{tr('La verifica rileva file danneggiati. Apri soltanto backup di provenienza attendibile.')}</small>
   </div>
  </div>
 </>
}
export default function Backup(){
 const s=useStateData()
 return <BackupBody s={s} key={s.project}/>
}
