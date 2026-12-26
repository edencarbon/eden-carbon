import {tr,regional} from './i18n'
import {UseModel,useModelChoice,usePreparation} from './continuity'
import {continuity} from './continuity/session'
import {useState} from 'react'
import {TrafficChart} from './TrafficChart'
import {ArrowUp,ArrowDown,SlidersHorizontal,Box,Plus,Download,Star,ShieldCheck,ArrowRight,FolderOpen,Pause,Play,X,Check,Trash2,RotateCcw,FilePlus2,HardDrive,Search} from 'lucide-react'
import {api,change,open,go,getModel,route,snapshot,formatBytes,notify,importProgress,measure,confirmAction,close,telemetry,useStateData,favorite,date,statusLabel} from './client'
import {Button,Dialog,Help,PageHead,Row,Tabs,Empty,SearchBox,Select} from './ui'
import CatalogSearch,{CatalogMemory,destination,memoryLabel,PackageActions} from './Catalog'
import {ConfigBar} from './controls'
import {catalogPreset} from './engineguide/logic'
import type {Catalog,Model,Transfer,DownloadSettings} from './types'
export type Candidate={ticket:string;name:string;bytes:number;arch:string;context:number}
export async function pickModel(){
 const page=route.get(), project=snapshot.get()?.project, trip=continuity.current()
 const picked=await api<Candidate|null>('model.pick')
 if(picked && route.get()===page && snapshot.get()?.project===project && continuity.current()===trip){
  importProgress.set(0);open('import',picked)
 }
}
export function ImportDialog({item}:{item:Candidate}){
 const value=importProgress.use(), {choose,routine}=useModelChoice()
 return <Dialog title={tr("Importa GGUF")} submit={async()=>{
 const model=await change<Model>('model.import',{ticket:item.ticket,consent:true})
 await choose(model.id)
 notify('Modello importato e selezionato')
 }} footer={<><Button onClick={close}>{tr("Annulla")}</Button><Button primary type="submit">{routine?tr('Importa per il piano'):tr("Importa e usa")}</Button></>}>
 <h3>{item.name}</h3>
 <div className="rows"><Row label={tr("Sorgente")}>{tr("File locale")}</Row><Row label={tr("Spazio per la copia")}>{formatBytes(item.bytes)}</Row><Row label={tr("Architettura")}>{item.arch}</Row><Row label={tr("Contesto dichiarato")}>{item.context.toLocaleString(regional())}</Row></div>
 <p>{tr("Usa solo modelli di provenienza attendibile. EDEN Carbon controlla l’intestazione e calcola l’hash della copia, senza alterare l’originale. Compatibilità e qualità vanno provate alla prima risposta.")}</p>
 {value>0&&<progress value={value} max={1}/>}</Dialog>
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
 const target=route.use().target
 const [preset,clearPreset]=useState(()=>catalogPreset(target))
 const s=useStateData(),[tab,T]=useState<string>(preset?'Catalogo online':'Consigliati'),[query,Q]=useState(''),[selection,select]=useState(getModel(s)?.id||s.catalog[0]?.id||''),[checked,setChecked]=useState('')
 const all=[...s.catalog,...s.models.filter(m=>!s.catalog.some(c=>c.id===m.id))]
 const items=all.filter(x=>(tab==='Consigliati'?'repo'in x:tab==='Installati'?s.models.some(m=>m.id===x.id):s.favorites?.includes(x.id))&&(x.name+('repo'in x?x.repo+' '+x.license+' '+x.format:x.architecture)).toLowerCase().includes(query.toLowerCase()))
 const chosen=items.find(m=>m.id===selection)||items[0]
 const data=s.catalog.find(c=>c.id===chosen?.id)||s.transfers.find(t=>t.id===chosen?.id)?.meta
 const local=s.models.find(c=>c.id===chosen?.id)
 const saved=local&&s.transfers.some(t=>t.id===local.id&&registeredFile(t))
 const transfer=s.transfers.find(t=>t.id===chosen?.id&&['running','checking','paused','queued'].includes(t.state))
 const installed=getModel(s)?.id===local?.id,hard=s.profile.mode==='advanced'
 const trip=usePreparation()
 return <><PageHead title="Model Hub">{trip?null:hard?<Button onClick={()=>go('bench')}>{tr("Motori e GPU")}</Button>:<Button onClick={()=>go('connections','api')}>{tr('Collega API')}</Button>}<Button onClick={pickModel}><Plus/>{tr("Importa GGUF")}</Button></PageHead>{!trip&&<ConfigBar/>}
 {!trip&&!hard&&tab==='Consigliati'&&<p className="easy-guidance">{tr('Scegli un modello, controlla lo spazio necessario e conferma il download. Quando è pronto puoi aprire la chat.')}</p>}
 <Tabs value={tab} items={hard||tab==='Pacchetti'?['Consigliati','Catalogo online','Installati','Pacchetti','Preferiti']:['Consigliati','Installati','Catalogo online','Preferiti']} onChange={t=>{if(t!=='Catalogo online')clearPreset(undefined);T(t);Q('')}}/>
 {tab==='Catalogo online'?<CatalogSearch preset={preset}/>:tab==='Pacchetti'?<PackageLibrary/>:<div className="twocol hub"><section className="panel column">
 <SearchBox placeholder={tr("Cerca modelli…")} value={query} onChange={Q}/>
 <div className="list">{items.map(m=>{
 const info=s.models.find(x=>x.id===m.id)
 return <div key={m.id} className={'modelitem '+(chosen?.id===m.id?'active':'')}>
 <Button className="plain grow" aria-pressed={chosen?.id===m.id} onClick={()=>select(m.id)}><Box size={29}/><span><strong>{m.name}</strong><small>{'repo'in m?m.repo.split('/')[0]+' · GGUF · '+m.format:m.architecture+' · GGUF'} · {formatBytes(m.bytes)}{info?tr("· Installato"):''}</small></span></Button>
 <Button className="icon" label={tr("Preferito")} aria-pressed={!!s.favorites?.includes(m.id)} onClick={()=>favorite(m.id)}><Star fill={s.favorites?.includes(m.id)?'currentColor':'none'}/></Button></div>})}
 {!items.length&&<Empty icon={Box} title={query?tr("Nessun modello corrispondente"):tab==='Installati'?tr("Nessun modello installato"):tr("Nessun preferito")} action={<Button onClick={()=>{T('Consigliati');Q('')}}>{tr("Vedi i consigliati")}</Button>}/>}</div>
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
 {local?<><div className="actions wrap">{saved&&<ShowModelFile id={local.id}/>}<Button onClick={async()=>{await api('model.verify',{id:local.id});setChecked(local.id);notify('Integrità confermata')}}><ShieldCheck size={17}/>{checked===local.id?tr("Verificato"):tr("Verifica file")}</Button>
 <Button className="icon" label={tr("Rimuovi copia gestita")} onClick={()=>confirmAction(tr("Rimuovi modello"),tr('Elimina la sola copia gestita di {name}. Le chat restano disponibili.',{name:local.name}),tr("Rimuovi"),()=>change('model.remove',{id:local.id,consent:true},'Modello rimosso'))}><Trash2/></Button></div>
 <UseModel id={local.id} current={installed} detail/></>:transfer?<Button primary className="push" onClick={()=>go('downloads')}>{tr("Vedi download")}</Button>:s.profile.offline?<Button className="push" onClick={()=>open('profile')}>{tr("Solo locale attivo · Profilo")}</Button>:<Button primary className="push" onClick={()=>open('download',data)}><Download/>{tr("Scarica modello")}</Button>}
 </aside>:<aside className="panel column detail"><h2>{tr("File locali")}</h2><p className="muted">{tr("Puoi importare un singolo GGUF compatibile. Le voci esterne non verificate non vengono eseguite.")}</p><Button className="push" onClick={pickModel}><FilePlus2/> {tr("Importa GGUF")}</Button></aside>}</div>}</>
}
function PackageLibrary(){
 const s=useStateData(),[q,Q]=useState('')
 const packs=s.transfers.filter(t=>t.meta.external&&t.state==='done'&&(t.meta.file+' '+t.meta.repo+' '+t.meta.container).toLowerCase().includes(q.toLowerCase()))
 return <article className="panel column"><div className="inline spread wrap"><h2>{tr("Pacchetti per altri motori")}</h2><Button onClick={()=>go('connections')}>{tr("Connessioni")} <ArrowRight size={17}/></Button></div>
 <SearchBox value={q} onChange={Q} placeholder={tr("Cerca pacchetti scaricati")}/>
 {packs.map(t=><TransferRow item={t} key={t.id}/>)}{!packs.length&&<Empty icon={HardDrive} title={tr("Nessun pacchetto trovato")}>{tr("Cerca online un file Basalt, Strata o un altro formato e scaricalo. I GGUF per la chat sono in Installati.")}</Empty>}</article>
}
function TransferRow({item:t}:{item:Transfer}){
 const s=useStateData(),queue=s.downloads.waiting,position=queue.indexOf(t.id)
 const move=(up:boolean)=>change('download.move',{id:t.id,up})
 const native=registeredFile(t)&&s.models.some(m=>m.id===t.id)
 const portable=t.meta.component==='comfypack'
 const managed=portable||t.meta.weightkit===true
 const checking=managed&&t.reason==='Verifica integrità'&&['queued','checking'].includes(t.state)
 const active=['queued','running'].includes(t.state)||(managed&&t.state==='checking')
 const resume=['paused','error'].includes(t.state)||(!portable&&!t.meta.weightkit&&t.state==='cancelled')
 const progress=t.size?t.done/t.size:0,eta=t.speed&&active?Math.ceil((t.size-t.done)/t.speed):0
 return <article className="transfer"><div className="inline"><Box/><span className="grow"><h3>{t.meta.name}</h3><small>{t.meta.component?tr("Componente"):t.meta.container||'GGUF'} · {t.meta.repo} · {t.meta.revision.slice(0,8)} · {statusLabel(t.state)} {t.reason&&'· '+tr(t.reason)}</small></span>
 {position>=0&&<div className="inline"><span>#{position+1}</span><Button className="icon" label={tr("Anticipa download")} disabled={position===0} onClick={()=>move(true)}><ArrowUp size={17}/></Button><Button className="icon" label={tr("Posticipa download")} disabled={position===queue.length-1} onClick={()=>move(false)}><ArrowDown size={17}/></Button></div>}
 {active&&<Button label={tr("Pausa")} className="icon" onClick={()=>change('download.pause',{id:t.id})}><Pause/></Button>}
 {resume&&managed&&<Button disabled={s.stopped||s.paused} hint={tr('Controlla il file sul PC e recupera un trasferimento completo senza scaricarlo di nuovo.')} onClick={()=>change('download.recheck',{id:t.id,consent:true})}><ShieldCheck/>{tr('Verifica copia locale')}</Button>}
 {resume&&<Button disabled={s.profile.offline||s.stopped||(managed&&s.paused)} onClick={()=>change('download.resume',{id:t.id,consent:true})}><Play/>{t.state==='paused'?tr("Riprendi"):tr("Riprova")}</Button>}
 {!checking&&(active||t.state==='paused'||t.state==='error')&&<Button label={tr("Annulla download")} className="icon" onClick={()=>confirmAction(tr("Annulla download"),tr("Verrà eliminata solo la copia parziale."),tr("Annulla download"),()=>change('download.cancel',{id:t.id}))}><X/></Button>}
 {t.state==='done'&&t.meta.component==='cuda'&&<Button primary onClick={()=>go('bench','Moduli')}>{tr("Apri moduli")}</Button>}
 {t.state==='done'&&t.meta.component==='package'&&<Button primary onClick={()=>go(['ubuntu','cosign','noca'].includes(t.meta.code||'')?'noca':'components',t.meta.code)}>{tr('Apri componenti')}</Button>}
 {(t.state==='done'||t.state==='cancelled')&&portable&&<Button onClick={()=>go('components','comfypack:'+t.id)}>{tr('Apri componenti')}</Button>}
 {t.state==='done'&&(t.meta.external||t.meta.component==='package'||portable)&&<PackageActions t={t}/>}
 {native&&<div className="actions wrap package-actions"><ShowModelFile id={t.id}/><UseModel id={t.id}/></div>}</div>
 <progress aria-label={t.meta.name} max={1} value={progress}/><div className="inline spread muted"><span>{formatBytes(t.done)} / {formatBytes(t.size)} · {progress.toLocaleString(regional(),{style:'percent',minimumFractionDigits:1,maximumFractionDigits:1})}</span><span>{eta?tr('{seconds} s rimanenti',{seconds:eta.toLocaleString(regional())}):date(t.updated)}</span></div></article>
}
const defaultLimits:DownloadSettings={parallel:1,mbps:0,binary:false,defer:false}
function TransferDialog({done}:{done:()=>void}){
 const s=useStateData(),[v,V]=useState<DownloadSettings>(s.downloads.settings||defaultLimits)
 return <Dialog title={tr("Impostazioni download")} onClose={done} submit={async()=>{
 await change('preferences',{key:'downloadSettings',value:v},'Limiti salvati');done()
 }} footer={<><Button onClick={()=>V(defaultLimits)}>{tr("Ripristina valori")}</Button><Button primary type="submit">{tr("Salva limiti")}</Button></>}>
 <div className="formgrid"><label>{tr("Download simultanei")}<Select label={tr("Download simultanei")} value={String(v.parallel)} items={['1','2','3','4']} onChange={n=>V({...v,parallel:+n})}/></label>
 <label>{tr("Unità velocità")}<Select label={tr("Unità velocità")} value={v.binary?'MiB/s':'MB/s'} items={['MB/s','MiB/s']} onChange={n=>V({...v,binary:n==='MiB/s'})}/></label></div>
 <label>{tr("Limite totale in")} {v.binary?'MiB/s':'MB/s'}<input type="number" min={0} step={1} max={10000} required value={v.mbps} onChange={e=>V({...v,mbps:+e.target.value})}/></label>
 <small>{tr("Usa 0 per scaricare senza limite. La banda è ripartita tra i trasferimenti attivi. Riducendo il numero di download, quelli già partiti possono completarsi.")}</small>
 <label className="check"><input type="checkbox" checked={v.defer} onChange={e=>V({...v,defer:e.target.checked})}/>{tr("Sospendi i download durante la generazione")}</label>
 <p className="muted">{tr("Dopo un riavvio le copie parziali rimangono in pausa. Scegli Riprendi per riattivarle.")}</p></Dialog>
}
function TransferGraph({range}:{range:string}){
 const sys=telemetry.use().at(-1),s=useStateData()
 const limits=s.downloads.settings||defaultLimits
 const current=s.transfers.reduce((n,t)=>n+(t.state==='running'?t.speed||0:0),0)
 return <TrafficChart key={range} range={range} binary={limits.binary} current={current} free={sys?.diskFree} formatBytes={formatBytes}/>
}
export function Downloads(){
 const trip=usePreparation()
 const s=useStateData(),[range,R]=useState('5 min'),[tab,T]=useState('Tutti'),[category,C]=useState('Tutti i tipi'),[edit,E]=useState(false)
 const priority=(t:Transfer)=>t.state==='running'||t.state==='checking'?-1:t.state==='queued'?Math.max(0,s.downloads.waiting.indexOf(t.id)):999
 const filtered=s.transfers.filter(t=>(tab==='Tutti'||(tab==='Completati'?t.state==='done':tab==='Errori'?t.state==='error':!['done','cancelled','error','removed'].includes(t.state)))&&(category==='Tutti i tipi'||category===(t.meta.component?'Componenti':t.meta.external?'Pacchetti':'GGUF'))).sort((a,b)=>priority(a)-priority(b))
 return <><PageHead title={tr("Download")}><Button onClick={()=>E(true)}><SlidersHorizontal size={17}/>{tr("Limiti")}</Button><Button data-guide="original-folder" onClick={()=>api('open.folder',{area:'models'})}><FolderOpen size={18}/>{tr("Apri cartella originale")}</Button>{(!trip||trip.kind==='routine')&&<Button primary onClick={()=>go('hub')}>Model Hub<ArrowRight size={17}/></Button>}</PageHead>{!trip&&<ConfigBar/>}
 {s.profile.mode==='advanced'&&<div className="panel column"><div className="inline spread wrap"><h2>{tr('Velocità di rete')}<Help topic={tr("Download")} text={tr('Le barre indicano i dati ricevuti e la linea le scritture confermate. La velocità è in tempo reale. Il grafico aggiunge solo intervalli completi e mantiene una scala non lineare stabile anche durante i picchi.')}/></h2><Tabs items={['1 min','5 min','15 min']} value={range} onChange={R}/></div>
 <TransferGraph range={range}/></div>}
 <section className="panel column"><div className="inline spread wrap"><Tabs items={['Tutti','In corso','Completati','Errori']} value={tab} onChange={T}/><Select label={tr("Categoria download")} items={['Tutti i tipi','GGUF','Pacchetti','Componenti'].map(v=>[v,tr(v)])} value={category} onChange={C}/></div>
 {(s.stopped||s.profile.offline)&&<small>{tr("Trasferimenti sospesi. Verifica Solo locale nel Profilo o riattiva le richieste dalla barra.")}</small>}
 {filtered.map(t=><TransferRow item={t} key={t.id}/>)}{!filtered.length&&<Empty icon={Download} title={tr("Nessun download in questa vista")}>{tr("I file confermati nel Model Hub compaiono qui.")}</Empty>}</section>
 {edit&&<TransferDialog done={()=>E(false)}/>}</>
}
