import ComfyPack from './studio/comfypack'
import {usePreparation} from './continuity'
import {useCallback,useEffect,useState} from 'react'
import {ArrowRight,Check,Copy,Download,FolderOpen,LoaderCircle,PackageCheck,RefreshCw,ShieldCheck,Square,Trash2} from 'lucide-react'
import {api,change,confirmAction,fail,formatBytes,go,notify,open,refresh,route,telemetry,useStateData} from './client'
import {Button,Dialog,PageHead,Tabs} from './ui'
import {Requirements} from './Home'
import {tr} from './i18n'
import type {Catalog} from './types'
import {HardwareHint} from './engineguide/Guide'
import {engineForPackage} from './engineguide/logic'
import './packages.css'
interface Pin extends Catalog {code:string;source:string;url:string}
interface Inventory {items:Pin[];groups:Record<string,string[]>;stage:string;installed:Record<string,{result:string;at:number}>}
const runtime=['python','torch-cpu','torch-cu130','ffmpeg']
const category={
 'Ambienti':['python','torch-cpu','torch-cu130','ffmpeg','whisper'],
 'Motori':['basalt','strata'],
}
const descriptions:Record<string,string>={
 python:'Interprete separato per EDEN. PyTorch include già Python.',
 'torch-cpu':'Per calcoli su CPU. Include Python e tutte le librerie richieste.',
 'torch-cu130':'Per GPU NVIDIA compatibili con CUDA 13.0. Include Python e librerie. Il driver rimane separato.',
 whisper:'Dettatura locale con Whisper Tiny multilingue. Usa la CPU, senza inviare audio in rete.',
 ffmpeg:'Strumenti per leggere e convertire audio e video.',
 basalt:'Pacchetto Windows per GPU NVIDIA Blackwell. Verifica prima la compatibilità del modello.',
 strata:'Installer Windows per motori e modelli Strata.',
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
export function PackageGroup({status,code,compact=false}:{status:InventoryState;code:string;compact?:boolean}){
 const s=useStateData(),{inv,load}=status
 const [review,set]=useState(false),[busy,start]=useState(false)
 const sys=telemetry.use().at(-1)
 if(!inv)return <LoaderCircle className="spin"/>
 const items=inv.groups[code].map(id=>inv.items.find(x=>x.code===id)!)
 const pin=items.find(x=>x.code===code)!
 const engine=engineForPackage(code)
 const record=inv.installed[code]
 const transfers=items.map(x=>s.transfers.find(t=>t.id===x.id))
 const missing=items.filter((_,i)=>transfers[i]?.state!=='done')
 const running=transfers.some(t=>t&&['queued','running','checking'].includes(t.state))
 const done=items.reduce((sum,p,i)=>sum+Math.min(p.bytes,transfers[i]?.done||0),0)
 const size=items.reduce((sum,p)=>sum+p.bytes,0)
 const title=code==='noca'?tr('Pacchetti NOCA'):pin.name
 const locked=!!inv.stage||busy||s.stopped
 const network=running||locked||s.profile.offline||(sys?.diskFree!=null&&sys.diskFree<size-done)
 async function download(){
   if(network||!missing.length)return
   for(const p of missing)await api('download.start',{id:p.id,consent:true})
   await refresh();set(false);notify('Download in coda')
 }
 async function run(method:string){
   start(true)
   try{
    const reply=await change('component.'+method,{code,consent:true})
    if(method==='import'&&reply===null)return
    if(method==='verify')notify(String(reply))
    else notify(method==='remove'?'Componente rimosso':method==='install'?'Componente verificato':'Pacchetti importati')
   }finally{start(false);await load()}
 }
 return <article className={compact?'pkg-inline':'pkg panel column'} data-group={code}>
 <div className="inline spread wrap"><h3>{title}</h3><span className="pkg-size">{record?<><Check size={17}/>{tr('Installato')}</>:!missing.length?<><ShieldCheck size={17}/>{tr('File verificati')}</>:formatBytes(size)}</span></div>
 {!compact&&<p className="muted">{tr(descriptions[code]||'Pacchetto ufficiale per la GPU indicata. Estrai e avvia separatamente.')}</p>}
 {engine&&!compact&&<HardwareHint engine={engine} adapters={sys?.adapters||[]}/>}
 {record&&<small>{record.result}</small>}
 {!!done&&!record&&!!missing.length&&<div><progress value={done} max={size}/><small>{formatBytes(done)} / {formatBytes(size)}</small></div>}
 <div className="pkg-actions inline wrap">
 {record?<><Button primary disabled={locked} onClick={()=>run('verify')}><ShieldCheck size={17}/>{tr('Verifica')}</Button><Button label={tr('Apri cartella')} onClick={()=>api('component.folder',{code,consent:true})}><FolderOpen size={18}/></Button><Button label={tr('Rimuovi componente')} disabled={locked} onClick={()=>confirmAction(tr('Rimuovi componente'),title+' · '+tr('I pacchetti scaricati rimangono disponibili.'),tr('Rimuovi'),()=>run('remove'))}><Trash2 size={17}/></Button></>
 :running?<Button onClick={()=>go('downloads')}>{tr('Vedi download')}<ArrowRight size={17}/></Button>
 :!missing.length?runtime.includes(code)?<Button primary disabled={locked} onClick={()=>confirmAction(title,tr('EDEN estrae i pacchetti in una cartella privata ed esegue un test prima di attivarli. Il sistema resta invariato.'),tr('Installa e verifica'),()=>{void run('install').catch(fail)})}><PackageCheck size={17}/>{tr('Installa e verifica')}</Button>
 :code==='whisper'?<Button primary onClick={()=>go('voice')}>{tr('Voce locale')}<ArrowRight size={17}/></Button>
 :code==='noca'?<span className="muted">{tr('Pronto per la configurazione')}</span>
 :<Button primary onClick={()=>api('download.folder',{id:pin.id})}><FolderOpen size={17}/>{tr('Mostra file')}</Button>
 :<><Button primary disabled={network} onClick={()=>set(true)}><Download size={17}/>{tr('Scarica')} · {formatBytes(size-done)}</Button><Button disabled={locked} onClick={()=>run('import')}><FolderOpen size={17}/>{tr('Importa cartella')}</Button></>}
 {engine&&<Button data-connect-engine={engine} onClick={()=>go('connections',engine)}>{tr('Configura {engine}',{engine})}</Button>}
 <Button className="plain" onClick={()=>set(true)}>{tr('Dettagli')}</Button>
 </div>
 {review&&<Dialog title={title} wide onClose={()=>set(false)} submit={missing.length?download:undefined} footer={<><Button onClick={()=>set(false)}>{tr('Chiudi')}</Button>{!!missing.length&&<Button disabled={network} type="submit" primary>{tr('Scarica')} · {formatBytes(size-done)}</Button>}</>}>
 <p>{tr('Controlla origine, versione e licenza. EDEN verifica ogni file prima di renderlo disponibile. Il download non esegue programmi.')}</p>
 <div className="pkg-list">{items.map((p,i)=><details key={p.code}><summary><span>{p.name} · {p.revision}</span><small>{transfers[i]?.state==='done'?'✓ ':''}{formatBytes(p.bytes)}</small></summary><p>{p.file}</p><small>{p.license} · {p.repo}</small><code>{p.source}</code><code>SHA-256 · {p.id}</code><Button onClick={async()=>{await navigator.clipboard.writeText(p.url);notify('Link copiato')}}><Copy size={16}/>{tr('Copia link licenza')}</Button></details>)}</div>
 <small>{items.length} {tr('file')} · {formatBytes(size)} · {tr('Spazio libero')} {formatBytes(sys?.diskFree)}</small>
 {sys?.diskFree!=null&&sys.diskFree<size-done&&<div role="alert">{tr('Spazio insufficiente')}</div>}
 </Dialog>}</article>
}
export default function Packages(){
 const status=useInventory(),target=route.use().target
 const trip=usePreparation()
 const port=trip && trip.kind!=='routine' ? trip.port : undefined
 const tabs=[...Object.keys(category),'Necessari']
 const [tab,pick]=useState(Object.entries(category).find(([,v])=>v.includes(target||''))?.[0]||'Ambienti')
 const group=category[tab as keyof typeof category]||[]
 const sections=engineForPackage(target)&&target&&group.includes(target)?[target,...group.filter(code=>code!==target)]:group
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
