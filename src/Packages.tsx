import ComfyPack from './studio/comfypack'
import {usePreparation} from './continuity'
import {useCallback,useEffect,useState} from 'react'
import {ArrowRight,Check,Copy,Download,FolderOpen,LoaderCircle,PackageCheck,RefreshCw,ShieldCheck,Square,Trash2} from 'lucide-react'
import {api,change,confirmAction,fail,formatBytes,go,notify,open,refresh,route,telemetry,useStateData} from './client'
import {Button,Dialog,PageHead,Tabs} from './ui'
import {Requirements} from './Home'
import {tr} from './i18n'
import {packageState,type Inventory} from './package-state'
import {HardwareHint} from './engineguide/Guide'
import {engineForPackage} from './engineguide/logic'
import './packages.css'
const runtime=['python','torch-cpu','torch-cu130','ffmpeg']
const category={
 'Ambienti':['python','torch-cpu','torch-cu130','ffmpeg','whisper','recall-e5'],
 'Motori':['basalt','strata'],
}
const descriptions:Record<string,string>={
 python:'Interprete separato per EDEN. PyTorch include già Python.',
 'torch-cpu':'Per calcoli su CPU. Include Python e tutte le librerie richieste.',
 'torch-cu130':'Per GPU NVIDIA compatibili con CUDA 13.0. Include Python e librerie. Il driver rimane separato.',
 whisper:'Dettatura locale con Whisper Tiny multilingue. Usa la CPU, senza inviare audio in rete.',
 'recall-e5':'Memoria multilingue su CPU. Crea un indice dalle note del progetto in Chat o Squadra parallela.',
 ffmpeg:'Strumenti per leggere e convertire audio e video.',
 basalt:'Pacchetto Windows per GPU NVIDIA Blackwell. Verifica prima la compatibilità del modello.',
 noca:'Ubuntu, NVIDIA NOCA e Cosign per una distribuzione WSL2 riservata a EDEN.'
}
export function useInventory(){
 const [inv,set]=useState<Inventory>()
 const load=useCallback(async()=>set(await api<Inventory>('component.status')),[])
 useEffect(()=>{load().catch(fail);const t=window.setInterval(()=>load().catch(()=>{}),inv?.stage?700:3500);return ()=>clearInterval(t)},[load,!!inv?.stage])
 return {inv,load}
}
type InventoryState=ReturnType<typeof useInventory>
export function InstallBar({status}:{status:InventoryState}){
 const s=useStateData(),stage=status.inv?.stage
 return <>{stage&&<div className="inline callout wrap" role="status"><LoaderCircle className="spin"/><span className="grow">{tr('Operazione in corso')} · {stage}</span><Button onClick={()=>api('component.stop')}><Square size={16}/>{tr('Interrompi')}</Button></div>}
 {(s.profile.offline||s.stopped)&&<div className="callout inline wrap"><span className="grow">{tr(s.profile.offline?'Solo locale attivo. Importa una cartella o abilita la rete dal profilo.':'Arresto globale attivo')}</span>{s.profile.offline&&<Button onClick={()=>open('profile')}>{tr('Profilo')}</Button>}</div>}</>
}
async function revealStrata(id:string){
 try{await api('download.folder',{id})}
 catch(error){
   // The shared file hasher reports interruption as an import cancellation.
   const message=error instanceof Error?error.message:String(error)
   notify(message==='Importazione interrotta'?'Verifica annullata.':message,true)
 }
}
function StrataConnection(){
 const {connection:c}=useStateData()
 // The installer can be missing on a PC with a working external server.
 // Only a successful test for this project may identify a live session.
 const tested=c?.engine==='Strata'&&!c.cloud&&!c.pending&&c.tested>0
 return <section className="pkg-inline" data-strata-step="server"
   style={{borderTop:'1px solid var(--line)',paddingTop:'1rem',overflowWrap:'anywhere'}}>
   <div className="inline spread wrap">
     <strong>2 · {tr('Server locale Strata')}</strong>
     {tested&&<small data-strata-status="">{tr(c.active?'Chat collegata':'Prova riuscita')}</small>}
   </div>
   {tested?<small><bdi>{c.model}</bdi> · 127.0.0.1:{c.port}</small>:
     <small>{tr('Apri Strata, carica un modello e avvia il server. Per collegarlo a EDEN servono la porta e l’ID del modello.')}</small>}
   <div className="inline wrap">
     <Button data-connect-engine="Strata" onClick={()=>go('connections','Strata')}>
       {tested?tr('Gestisci connessione'):tr('Collega {service}',{service:'Strata'})} <ArrowRight size={17}/>
     </Button>
   </div>
 </section>
}
export function PackageGroup({status,code,compact=false}:{status:InventoryState;code:string;compact?:boolean}){
 const s=useStateData(),{inv,load}=status
 const [review,set]=useState<string|null>(null),[busy,start]=useState(false)
 const sys=telemetry.use().at(-1)
 if(!inv)return <LoaderCircle className="spin"/>
 const group=packageState(inv,code,s.transfers)
 const pin=inv.items.find(x=>x.code===code)
 if(!group||!pin)return null
 const engine=engineForPackage(code)
 const strata=code==='strata'
 const record=strata?undefined:inv.installed[code]
 const {files,missing,running,blocked,retry,done,size}=group
 const selection=missing.map(p=>p.id).join(',')
 const changed=review!==null&&review!==selection
 const inspect=()=>set(selection)
 const title=code==='noca'?tr('Pacchetti NOCA'):pin.name
 const locked=!!inv.stage||busy||s.stopped
 const network=blocked||running||locked||s.profile.offline||(sys?.diskFree!=null&&sys.diskFree<size-done)
 const action=tr(retry?'Scarica di nuovo':'Scarica')+' · '+formatBytes(size-done)
 const warning=blocked?tr('Controlla i file indicati nei dettagli. EDEN non sovrascrive i file diversi o non accessibili.')
   :retry?tr('Mancano file già scaricati. Scarica solo quelli mancanti oppure importa la cartella.'):''
 async function download(){
   if(network||review!==selection||!missing.length)return
   for(const p of missing)await api('download.start',{id:p.id,consent:true})
   await refresh();set(null);notify('Download in coda')
 }
 async function run(method:string){
   start(true)
   try{
    const reply=await change('component.'+method,{code,consent:true})
    if(method==='import'&&reply===null)return
    if(method==='verify')notify(String(reply))
    else if(method==='import'&&Array.isArray(reply)&&reply.length<files.length)notify('Importazione parziale. Mancano ancora alcuni file.')
    else notify(method==='remove'?'Componente rimosso':method==='install'?'Componente verificato':'Pacchetti importati')
   }finally{start(false);await load()}
 }
 return <article className={compact?'pkg-inline':'pkg panel column'} data-group={code}>
 <div className="inline spread wrap"><h3>{title}</h3><span className="pkg-size">
   {record?<><Check size={17}/>{tr('Installato')}</>:missing.length?formatBytes(size):
     strata?<><Download size={17}/>{tr('Installer scaricato')}</>:<><ShieldCheck size={17}/>{tr('File verificati')}</>}
 </span></div>
 {!compact&&!strata&&<p className="muted">{tr(descriptions[code]||'Pacchetto ufficiale per la GPU indicata. Estrai e avvia separatamente.')}</p>}
 {engine&&!compact&&<HardwareHint engine={engine} adapters={sys?.adapters||[]}/>}
 {strata&&<section className="pkg-inline" data-strata-step="installer">
   <strong>1 · {tr('Installazione in Windows')}</strong>
   {missing.length===0&&<code dir="ltr" style={{overflowWrap:'anywhere'}}>{pin.file}</code>}
   <small>{tr(missing.length===0?
     'EDEN verifica l’EXE e lo mostra in Esplora file. Per installare Strata, apri il file in Windows.':
     'Il download salva l’EXE. Per installare Strata, aprilo in Windows.')}</small>
   <small>{tr('Hai già installato Strata? Vai al passaggio 2.')}</small>
 </section>}
 {record&&<small>{record.result}</small>}
 {!record&&warning&&<p role="status" className="callout">{warning}</p>}
 {!!done&&!record&&!!missing.length&&<div><progress value={done} max={size}/><small>{formatBytes(done)} / {formatBytes(size)}</small></div>}
 <div className="pkg-actions inline wrap">
 {record?<><Button primary disabled={locked} onClick={()=>run('verify')}><ShieldCheck size={17}/>{tr('Verifica')}</Button><Button label={tr('Apri cartella')} onClick={()=>api('component.folder',{code,consent:true})}><FolderOpen size={18}/></Button><Button label={tr('Rimuovi componente')} disabled={locked} onClick={()=>confirmAction(tr('Rimuovi componente'),title+' · '+tr('I pacchetti scaricati rimangono disponibili.'),tr('Rimuovi'),()=>run('remove'))}><Trash2 size={17}/></Button></>
 :running?<Button onClick={()=>go('downloads')}>{tr('Vedi download')}<ArrowRight size={17}/></Button>
 :blocked?<Button disabled={locked} onClick={load}><RefreshCw size={17}/>{tr('Aggiorna')}</Button>
 :!missing.length?runtime.includes(code)?<Button primary disabled={locked} onClick={()=>confirmAction(title,tr('EDEN estrae i pacchetti in una cartella privata ed esegue un test prima di attivarli. Il sistema resta invariato.'),tr('Installa e verifica'),()=>{void run('install').catch(fail)})}><PackageCheck size={17}/>{tr('Installa e verifica')}</Button>
 :code==='whisper'?<Button primary onClick={()=>go('voice')}>{tr('Voce locale')}<ArrowRight size={17}/></Button>
 :code==='noca'?<span className="muted">{tr('Pronto per la configurazione')}</span>
 :strata?<Button primary data-strata-reveal="" disabled={locked||s.paused} onClick={()=>revealStrata(pin.id)}>
   <FolderOpen size={17}/>{tr('Verifica e mostra installer')}
 </Button>
 :<Button primary onClick={()=>api('download.folder',{id:pin.id})}><FolderOpen size={17}/>{tr('Mostra file')}</Button>
 :<><Button primary disabled={network} onClick={inspect}><Download size={17}/>{action}</Button><Button disabled={locked} onClick={()=>run('import')}><FolderOpen size={17}/>{tr('Importa cartella')}</Button></>}
 {engine&&!strata&&<Button data-connect-engine={engine} onClick={()=>go('connections',engine)}>{tr('Configura {engine}',{engine})}</Button>}
 <Button className="plain" onClick={inspect}>{tr('Dettagli')}</Button>
 </div>
 {strata&&<StrataConnection/>}
 {review!==null&&<Dialog title={title} wide onClose={()=>set(null)} submit={missing.length?download:undefined} footer={<>
 <Button onClick={()=>set(null)}>{tr('Chiudi')}</Button>
 {changed?<Button onClick={inspect}>{tr('Aggiorna')}</Button>:!!missing.length&&!blocked&&<Button disabled={network} type="submit" primary>{action}</Button>}
 </>}>
 <p>{tr('Controlla origine, versione e licenza. EDEN verifica ogni file prima di renderlo disponibile. Il download non esegue programmi.')}</p>
 {changed&&<p role="alert">{tr('I file da scaricare sono cambiati. Aggiorna la selezione prima di confermare.')}</p>}
 {warning&&<p role="status">{warning}</p>}
 <div className="pkg-list">{files.map(({pin:p,ready,problem})=><details key={p.code} data-package-issue={problem}>
 <summary><span>{p.name} · {p.revision}</span><small>{ready?'✓ ':problem?tr(problem==='missing'?'File mancante':'File da controllare')+' · ':''}{formatBytes(p.bytes)}</small></summary>
 <p>{p.file}</p>{problem&&<code>Componenti/Pacchetti/{p.code}/{p.file}</code>}
 <small>{p.license} · {p.repo}</small><code>{p.source}</code><code>SHA-256 · {p.id}</code>
 <Button onClick={async()=>{await navigator.clipboard.writeText(p.url);notify('Link copiato')}}><Copy size={16}/>{tr('Copia link alla pagina')}</Button>
 </details>)}</div>
 <small>{files.length} {tr('file')} · {formatBytes(size)} · {tr('Spazio libero')} {formatBytes(sys?.diskFree)}</small>
 {sys?.diskFree!=null&&sys.diskFree<size-done&&<div role="alert">{tr('Spazio insufficiente')}</div>}
 </Dialog>}</article>
}
export default function Packages(){
 const status=useInventory(),requested=route.use().target
 const target=requested==='whisper-tiny'?'whisper':requested
 const trip=usePreparation()
 const port=trip && trip.kind!=='routine' ? trip.port : undefined
 const tabs=[...Object.keys(category),'Necessari']
 const destination=Object.entries(category).find(([,v])=>v.includes(target||''))?.[0]
 const [tab,pick]=useState(destination||'Ambienti')
 useEffect(()=>{if(destination)pick(destination)},[destination,target])
 const group=category[tab as keyof typeof category]||[]
 const sections=target&&group.includes(target)?[target,...group.filter(code=>code!==target)]:group
 return <><PageHead title={tr('Componenti')}><Button onClick={()=>go('downloads')}><Download size={18}/>{tr('Download')}</Button><Button className="icon" label={tr('Aggiorna')} onClick={status.load}><RefreshCw size={17}/></Button></PageHead>
 <div className="pkg-shortcuts">
 <Button onClick={()=>go('bench','Moduli')}><span><strong>CUDA · llama.cpp</strong><small>{tr('Aggiungi il supporto NVIDIA alla chat locale.')}</small></span><ArrowRight/></Button>
 <Button onClick={()=>go('noca')}><span><strong>NVIDIA NOCA</strong><small>{tr('Configura Ubuntu, Docker e OpenShell in un ambiente WSL2 dedicato.')}</small></span><ArrowRight/></Button>
 <ComfyPack shortcut port={port} selected={target?.startsWith('comfypack:') ? target.slice(10) : undefined}/>
 </div>
 <Tabs items={tabs} value={tab} onChange={pick}/><InstallBar status={status}/>
 {tab==='Necessari'?<Requirements/>:<><p className="muted">{tr(tab==='Ambienti'?'Per la chat GGUF bastano i componenti inclusi. Scegli solo gli strumenti che vuoi usare.':'Scarica e verifica i pacchetti qui. Completa l’installazione con il programma del produttore.')}</p>
 <div className="pkg-grid">{sections.map(code=><PackageGroup key={code} status={status} code={code}/>)}</div></>}
 </>
}
