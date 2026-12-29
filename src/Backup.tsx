import { labeledModels } from './model-library/labels'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Archive,ArrowLeft,ArrowRight,CheckCircle2,FileCheck2,FolderOpen,HardDrive,LockKeyhole,LockKeyholeOpen,RotateCcw,Square} from 'lucide-react'
import {api,date,fail,formatBytes,notify,useStateData} from './client'
import {Button,PageHead} from './ui'
import {tr,spaceName,localTitle,userLabel} from './i18n'
import type {State} from './types'
import './backup.css'

type Report={id?:string;active?:boolean;digest?:string;ticket?:string;sha256?:string;created:number;restored?:number;projects:Array<{id:string;name:string}>;chats:number;messages:number;notes:number;assets:number;objects:number;versions:number;bytes:number;models:number;weightBytes:number;weights:number;needed:number;free:number;conflicts?:string[]}
type ArchiveList={copies:Report[];free:number;restored?:boolean}
// The native restore checks that this margin remains free after extraction.
const restoreReserve=16*1024*1024

function ArchiveNotice(){
 return <div className="backup-notice">
  <LockKeyholeOpen size={17} aria-hidden/>
  <span>{tr('Il file ZIP non è cifrato. Controlla se nei testi o negli allegati ci sono dati personali o chiavi incollate.')}</span>
 </div>
}

function Coverage(){
 return <dl className="backup-coverage">
  <div><dt>{tr('Dati inclusi')}</dt><dd>{tr('Chat e relative bozze, allegati, versioni, documenti salvati e impostazioni dei progetti. Tutte le note, anche quelle escluse dalla memoria IA.')}</dd></div>
  <div><dt>{tr('Esclusi')}</dt><dd>{tr('Preferenze del profilo, chiavi delle connessioni, autorizzazioni, componenti, bozze di recupero di Studio e file audio e video originali.')}</dd></div>
  <div><dt>{tr('Modelli GGUF')}</dt><dd>{tr('Lo ZIP elenca tutti i GGUF del profilo e contiene solo i file selezionati.')}</dd></div>
 </dl>
}

function ArchiveDetails({data}:{data?:Report}){
 return <details className="backup-detail">
  <summary>{tr('Contenuti e limiti dello ZIP')}</summary>
  <dl className="backup-technical">
   <div><dt>{tr('Documenti')}</dt><dd>{tr('Canvas, flussi, agenti, piani di squadra, modelli di routine, confronti Arena, ricerche e progetti di Studio. Conserva a parte i file esterni.')}</dd></div>
   <div><dt><code>workspace.json</code></dt><dd>{tr('I dati dei progetti, inclusi versioni e allegati codificati, possono occupare fino a 128 MiB per ZIP. I file GGUF sono separati. Un progetto non si può dividere tra più ZIP.')}</dd></div>
   <div><dt>{tr('Al ripristino')}</dt><dd>{tr('La copia ha un profilo indipendente. Le estensioni restano disattivate. I lavori e le pianificazioni non ripartono.')}</dd></div>
   <div><dt>{tr('Progetti archiviati')}</dt><dd>{tr('Se tutti i progetti sono archiviati, EDEN riattiva il primo nella copia.')}</dd></div>
   {data&&<>
    <div><dt>{tr('Modelli GGUF elencati')}</dt><dd>{data.models}</dd></div>
    <div><dt>{tr('File GGUF inclusi')}</dt><dd>{data.weights} · {formatBytes(data.weightBytes)}</dd></div>
    {data.sha256&&<div><dt>SHA-256 · workspace.json</dt><dd><code>{data.sha256}</code></dd></div>}
    {data.ticket&&<div><dt>{tr('Anteprima')}</dt><dd>{tr('Vale per un solo tentativo di ripristino entro 30 minuti. Poi verifica di nuovo lo ZIP.')}</dd></div>}
   </>}
  </dl>
 </details>
}

function RestoreScope(){
 return <>
  <p>{tr('Il ripristino crea una copia offline. I progetti esistenti restano invariati.')}</p>
  <small>{tr('Per aggiungere la copia all’elenco di un altro profilo, ripristina lo ZIP dalla sua finestra.')}</small>
 </>
}

function CopyProjects({projects}:{projects:Report['projects']}){
 const [first,...others]=projects
 if(!first)return null
 const name=<bdi>{localTitle(first.name)}</bdi>
 return others.length?<details>
  <summary>{name} · +{others.length}</summary>
  {others.map(project=><small key={project.id}><bdi>{localTitle(project.name)}</bdi></small>)}
 </details>:<small>{name}</small>
}

function Stats({data}:{data:Report}){
 const counts=[
  ['Progetti',data.projects.length],['Chat',data.chats],['Messaggi',data.messages],['Note',data.notes],
  ['Allegati',data.assets],['Versioni',data.versions],['Documenti',data.objects],['File GGUF inclusi',data.weights],
 ] as const
 return <>
  <dl className="backup-meta">
   {counts.map(([label,count])=><div key={label}><dt>{tr(label)}</dt><dd>{count}</dd></div>)}
  </dl>
  <div className="backup-names">
   <b>{tr('Progetti nel backup')}</b>
   <p>{data.projects.map(p=>localTitle(p.name)).join(' · ')}</p>
   {data.conflicts&&<div className="backup-matches">
    <b>{tr('Progetti con lo stesso nome o ID')} · {data.conflicts.length}</b>
    {!!data.conflicts.length&&<p>{data.conflicts.map(localTitle).join(' · ')}</p>}
   </div>}
  </div>
  {data.models>data.weights&&<small>{tr('GGUF elencati senza file')} · {data.models-data.weights}. {tr('Per usarli nella copia, apri Model Hub e scegli Importa GGUF.')}</small>}
  <ArchiveDetails data={data}/>
 </>
}
function BackupBody({s}:{s:State}){
 const [assets,setAssets]=useState<string[]>([]),[projects,select]=useState([s.project])
 const [saved,refresh]=useState<ArchiveList>()
 const [plan,show]=useState<Report>(),[result,report]=useState<Report>(),[preview,display]=useState<Report>()
 const [working,busy]=useState(''),[error,issue]=useState('')
 const update=async()=>refresh(await api<ArchiveList>('backup.list'))
 useEffect(()=>{void update().catch(fail)},[])
 const clear=()=>{show(undefined);report(undefined);issue('')}
 const restart=()=>{clear();setAssets([]);select([s.project])}
 async function perform(label:string,fn:()=>Promise<void>){
   if(working)return
   busy(label);issue('')
   try{await fn()}catch(err){issue(tr(err instanceof Error?err.message:String(err)))}finally{busy('')}
 }
 const toggle=(values:string[],v:string)=>values.includes(v)?values.filter(id=>id!==v):[...values,v]
 const args={projects,weights:assets}
 function inspect(){return perform('Verifica in corso…',async()=>{
   display(undefined)
   const data=await api<Report|null>('backup.check')
   if(data){clear();display(data)}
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
   // Keep the preview in place while restoring. The ticket is single use.
   const r=await api<Report>('backup.restore',{ticket,consent:true}).finally(()=>display(undefined))
   report(r);await update()
 })}
 const running=!!working
 const size=assets.reduce((n,id)=>n+(s.models.find(m=>m.id===id)?.bytes||0),0)
 const open=(id:string)=>perform('Apertura…',async()=>{await api('backup.open',{id});notify(tr('Copia aperta in una finestra separata'))})
 const required=preview?preview.needed+restoreReserve:0
 const phase=preview?'preview':plan?'plan':result?'result':'create'
 const main=useRef<HTMLElement>(null)
 const feedback=useRef<HTMLDivElement>(null)
 const lastPhase=useRef(phase)
 useLayoutEffect(()=>{
   if(running)return
   if(error)feedback.current?.focus()
   else if(lastPhase.current!==phase)main.current?.querySelector('h2')?.focus()
   lastPhase.current=phase
 },[phase,running,error])
 return <>
  <PageHead title={tr('Backup e ripristino')}/>
  <div className="backup-page">
  <small>{tr('Profilo attivo')} · {tr(s.restored?'Copia ripristinata':s.personalProfile?'Profilo personale':'Profilo standard')} · <bdi>{userLabel(s.profile.name)}</bdi></small>
  {running&&<div className="backup-progress" role="status"><span>{tr(working)}</span><Button className="small" onClick={()=>api('backup.cancel')}><Square size={14} aria-hidden/>{tr('Interrompi')}</Button></div>}
  {error&&<div role="alert" tabIndex={-1} ref={feedback} className="callout backup-progress">{error}</div>}
  <div className="backup-grid" data-phase={phase}>
   <section className="backup-main" ref={main} aria-busy={running}>
   {preview?<div className="backup-preview backup-stack">
    <div className="backup-heading">
     <h2 tabIndex={-1}><FileCheck2 aria-hidden/>{tr('Integrità dello ZIP verificata')}</h2>
     <small>{date(preview.created)} · {formatBytes(preview.bytes)}</small>
    </div>
    <RestoreScope/>
    <Stats data={preview}/>
    <dl className="backup-disk">
     <div><dt>{tr('Spazio necessario')}</dt><dd>{formatBytes(required)}</dd></div>
     <div><dt>{tr('Spazio disponibile')}</dt><dd>{formatBytes(preview.free)}</dd></div>
    </dl>
    {required>preview.free&&<p role="alert">{tr('Spazio insufficiente per la copia')}</p>}
    <small>{tr('EDEN controllerà i dati dei progetti durante il ripristino. Procedi solo se conosci la provenienza dello ZIP.')}</small>
    <div className="backup-actions">
     <Button className="plain" disabled={running} onClick={()=>display(undefined)}>{tr('Annulla')}</Button>
     <Button primary disabled={running||!preview.ticket||required>preview.free} onClick={restore}><RotateCcw size={16} aria-hidden/>{tr('Ripristina come copia')}</Button>
    </div>
   </div>:result?<div className="backup-result backup-stack">
    <div className="backup-heading">
     <h2 tabIndex={-1}><CheckCircle2 aria-hidden/>{tr(result.id?'Copia ripristinata':'Backup salvato e verificato')}</h2>
     <small>{date(result.restored||result.created)} · {formatBytes(result.bytes)}</small>
    </div>
    <p>{tr(result.id?'La copia si apre in una finestra separata. Le modifiche restano nella copia.':'Il file ZIP è nella cartella che hai scelto. Conservalo in un luogo sicuro.')}</p>
    <Stats data={result}/>
    <div className="backup-actions">
     <Button disabled={running} onClick={restart}><ArrowLeft size={16} aria-hidden/>{tr(result.id?'Crea backup':'Crea un altro backup')}</Button>
     {result.id&&<Button primary onClick={()=>open(result.id!)} disabled={running}>{tr('Apri copia')}<ArrowRight size={16} aria-hidden/></Button>}
    </div>
   </div>:plan?<div className="backup-plan backup-stack">
    <div className="backup-heading"><h2 tabIndex={-1}><Archive aria-hidden/>{tr('Riepilogo')}</h2><b>ZIP · ≈ {formatBytes(plan.bytes)}</b></div>
    <p>{tr('Controlla il contenuto. Al prossimo passaggio scegli dove salvare il file ZIP.')}</p>
    <Stats data={plan}/>
    {!!assets.length&&<div className="backup-names">
     <b>{tr('File GGUF inclusi')} · {formatBytes(plan.weightBytes)}</b>
     <p>{labeledModels(s.models).filter(m=>assets.includes(m.id)).map(m=>m.name).join(' · ')}</p>
    </div>}
    <Coverage/>
    <ArchiveNotice/>
    <div className="backup-actions">
     <Button className="plain" disabled={running} onClick={clear}><ArrowLeft size={16} aria-hidden/>{tr('Modifica selezione')}</Button>
     <Button primary disabled={running||!plan.digest} onClick={save}>{tr('Salva backup ZIP')}<ArrowRight size={16} aria-hidden/></Button>
    </div>
   </div>:<div className="backup-stack">
    <h2 tabIndex={-1}><Archive aria-hidden/>{tr('Crea backup')}</h2>
    <p>{tr('Scegli i progetti da salvare. Per i progetti di un altro profilo, apri Backup nella sua finestra.')}</p>
    <div>
    <div className="backup-heading">
     <b aria-live="polite">{tr('Progetti')} · {projects.length} / {s.projects.length}</b>
     {s.projects.length>1&&<Button disabled={running} className="small plain" onClick={()=>{clear();select(projects.length===s.projects.length?[s.project]:s.projects.map(p=>p.id))}}>{tr(projects.length===s.projects.length?'Solo progetto attivo':'Seleziona tutti')}</Button>}
    </div>
    <div className="backup-projects" role="group" aria-label={tr('Progetti')}>{[...s.projects].sort((a,b)=>Number(b.id===s.project)-Number(a.id===s.project)).map(p=>{
     const sp=s.spaces.find(x=>x.id===p.space)
     return <label className="backup-item" key={p.id}><input disabled={running} type="checkbox" checked={projects.includes(p.id)} onChange={()=>{clear();select(toggle(projects,p.id))}}/>
      <span><bdi>{localTitle(p.name)}</bdi> <small>{spaceName(sp?.name||'')}{p.archived?' · '+tr('Archiviato'):''}</small></span>
      {p.id===s.project&&<small>{tr('Progetto attivo')}</small>}
      {sp?.private?<LockKeyhole size={15} aria-label={tr('Privato')}/>:null}</label>
    })}</div>
    </div>
    <Coverage/>
    <details className="backup-weights backup-detail">
     <summary>{tr('Includi file dei modelli')} <small>{assets.length} · {formatBytes(size)}</small></summary>
     <p>{tr('Seleziona solo i file che hai il diritto di copiare.')}</p>
     {labeledModels(s.models).map(m=><label className="backup-item" key={m.id}><input type="checkbox" disabled={running} checked={assets.includes(m.id)} onChange={()=>{clear();setAssets(toggle(assets,m.id))}}/><span>{m.name}</span><small>{formatBytes(m.bytes)}</small></label>)}
     {!s.models.length&&<small>{tr('Nessun modello installato')}</small>}
    </details>
    <ArchiveDetails/>
    <ArchiveNotice/>
    <div className="backup-actions">
     {!projects.length&&<small role="status">{tr('Seleziona almeno un progetto')}</small>}
     <Button primary onClick={review} disabled={!projects.length||running}>{tr('Calcola dimensioni')}<ArrowRight size={16} aria-hidden/></Button>
    </div>
   </div>}
   </section>
    {!preview&&<section className="backup-restore backup-stack">
     <h2><RotateCcw aria-hidden/>{tr('Ripristina da ZIP')}</h2>
     <RestoreScope/>
     <Button disabled={running} onClick={inspect}><FolderOpen size={16} aria-hidden/>{tr('Verifica un backup')}</Button>
     <small>{tr('La verifica rileva file danneggiati. Apri soltanto backup di provenienza attendibile.')}</small>
    </section>}
    <section className="backup-copies backup-stack">
     <h2><HardDrive aria-hidden/>{tr('Copie ripristinate')}</h2>
     <small>{tr('Spazio disponibile')} · {formatBytes(saved?.free)}</small>
     {saved&&!saved.copies.length?<p>{tr('Qui troverai le copie offline create da un file ZIP.')}</p>:saved?.copies.map(r=><div className="backup-copy" key={r.id}>
       <div><b>{date(r.restored||r.created)}</b><CopyProjects projects={r.projects}/><small>{r.projects.length} {tr('Progetti')} · {r.notes} {tr('Note')}</small></div>
       {r.active?<small>{tr('Aperta')}</small>:r.id===result?.id?<small>{tr('Copia ripristinata')}</small>:<Button className="small" disabled={running} onClick={()=>open(r.id!)}>{tr('Apri copia')}</Button>}
     </div>)}
    </section>
  </div>
  </div>
 </>
}
export default function Backup(){
 const s=useStateData()
 return <BackupBody s={s} key={s.project}/>
}
