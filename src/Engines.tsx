import {tr,regional} from './i18n'
import {useEffect,useState} from 'react'
import {ArrowRight,Check,ChartNoAxesCombined,Cpu,Download,Gpu,Import,RefreshCw,SlidersHorizontal,Square,Trash2} from 'lucide-react'
import {api,change,chunks,confirmAction,date,exportText,formatBytes,getModel,go,inProgress,kilo,notify,route,setSettings,statusLabel,telemetry,useStateData} from './client'
import {Button,Empty,PageHead,Row,Tabs} from './ui'
import {ConfigBar} from './controls'
import type {Benchmark,DeviceList,Job} from './types'
import {MemoryDetails,ServiceTests,trialCSV} from './BenchExtras'
import BenchHistory from './benchview'
import {benchmarkPanel} from './benchview/history'
import {Adapters} from './Connections'
import './engines.css'

const tabs=['Motori','Confronto','Moduli','Servizi locali','Misure servizi']
const memory=(bytes?:number)=>bytes===undefined?'—':(bytes/2**30).toLocaleString(regional(),{maximumFractionDigits:1})+' GiB'
const compact=(id:string)=>id==='CPU'?'CPU':id.replace(/(\d+)$/,' · $1')
const num=(n:number)=>n.toLocaleString(regional(),{maximumFractionDigits:1})
function Results({result}:{result:Benchmark}){
 const s=useStateData()
 const model=s.models.find(x=>x.id===result.model)
 const items=result.rows.slice().sort((x,y)=>(x.elapsed??Infinity)-(y.elapsed??Infinity))
 const max=Math.max(1,...items.map(x=>x.tps||0))
 return <article className="panel column">
 <div className="inline spread wrap"><h2>{result.best?tr('Più veloce')+' · '+compact(result.best):tr("Misure locali")}</h2><div className="actions wrap"><Button onClick={()=>exportText(trialCSV(result),'csv')}>CSV</Button><Button onClick={()=>exportText(JSON.stringify(result,null,2),'json')}><Download size={18}/>{tr("Esporta JSON")}</Button></div></div>
 <span className="muted">{model?.name||result.model.slice(0,12)} · {result.engine} · {tr('Contesto · {size}',{size:kilo(result.context)})} · {tr('Thread · {count}',{count:result.threads})} · {date(result.at)}</span>
 <div className="measuretable"><table><thead><tr><th>{tr("Dispositivo")}</th><th>{tr("Token/s")}</th><th>{tr("Primo token")}</th><th>{tr("64 token")}</th><th>{tr("Caricamento")}</th></tr></thead><tbody>
 {items.map(row=><tr key={row.id}><th>{row.id===result.best&&<Check size={17}/>} {row.id}</th>{row.error?<td colSpan={4}>{tr(row.error)}</td>:<><td><strong>{num(row.tps)}</strong><i style={{width:(row.tps/max*100)+'%'}}/></td><td>{num(row.ttft)} ms</td><td>{num(row.elapsed)} ms</td><td>{num(row.coldMs)} ms</td></>}</tr>)}
 </tbody></table></div>
 <small className="muted">{tr('Vince il tempo mediano più basso per {count} token dopo il riscaldamento. Il caricamento a freddo è indicato a parte.',{count:result.maxTokens})} {result.best?tr("Il risultato vale per questa configurazione."):tr("Per assegnare un vincitore servono due prove valide.")}</small>
 <MemoryDetails result={result}/>
 <details><summary>{tr("Metodo e richiesta di prova")}</summary><p>{tr('{samples} ripetizioni per dispositivo · temperatura 0 · seed {seed} · {used} token in totale.',{samples:result.samples,seed:result.seed,used:result.used})}</p><p>{result.prompt}</p></details>
 </article>
}

function Comparison({data,job}:{data:DeviceList;job?:Job}){
 const s=useStateData(),model=getModel(s),[skip,exclude]=useState<string[]>([]),live=chunks.use()
 const ids=data.items.filter(x=>!skip.includes(x.id)).map(x=>x.id)
 const working=job&&inProgress(job)
 const threads=telemetry.use().at(-1)?.threadProfiles?.[s.profile.energy]
 const {result}=benchmarkPanel(s.settings,data,job?.result?.benchmark,threads)
 function start(){
  confirmAction(tr("Avvia il confronto?"),tr('Proverò {devices} in sequenza sul file {model}. Ogni prova usa una richiesta fissa, un riscaldamento da 8 token e tre risposte da 64 token. Libererò la memoria del modello tra le prove. Il PC potrebbe scaldarsi e il consumo verrà conteggiato nel progetto. Con Automatico userò il vincitore delle prove valide.',{devices:ids.join(', '),model:model?.name||''}),tr("Avvia confronto"),()=>change('benchmark.start',{devices:ids,consent:true},'Confronto aggiunto alla coda'))
 }
 return <div className="twocol enginesplit">
 <section className="column">
 {result?<Results result={result}/>:<article className="panel column"><h2>{tr("Confronto sul tuo PC")}</h2><p>{tr("Misura il tempo di risposta a parità di modello, contesto e richiesta. I tempi dipendono anche dal carico del sistema. Per un confronto più preciso chiudi i programmi pesanti.")}</p><div className="rows"><Row label={tr("Riscaldamento")}>{tr("8 token")}</Row><Row label={tr("Misure per dispositivo")}>{tr("3 × 64 token")}</Row><Row label={tr("Temperatura e seed")}>0 · 42</Row></div></article>}
 {job&&<article className="panel column"><div className="inline spread wrap"><h2>{statusLabel(job.status)}</h2>{working&&<Button onClick={()=>change('job.action',{id:job.id,action:'cancel'})}><Square size={16}/>{tr('Interrompi')}</Button>}</div>
 {working&&<div role="status">{live[job.id]?.trim().split('\n').at(-1)||tr("In attesa del motore")}</div>}
 {job.result?.error&&<p>{tr(job.result.error)}</p>}<Button className="plain" onClick={()=>go('agents',job.id)}>{tr("Vedi attività")} <ArrowRight size={17}/></Button></article>}
 </section>
 <aside className="panel column"><h2>{tr("Dispositivi")}</h2><p className="muted">{model?.name||tr("Seleziona un GGUF per la prova")} · {tr('Contesto · {size}',{size:kilo(s.settings.context)})}</p>
 {data.items.map(d=><label className="devicecheck" key={d.id}><input type="checkbox" checked={!skip.includes(d.id)} disabled={working} onChange={()=>exclude(ids.includes(d.id)?[...skip,d.id]:skip.filter(i=>i!==d.id))}/><span><strong>{d.id}</strong><small>{d.id==='CPU'&&d.name==='Processore'?tr(d.name):d.name}</small></span></label>)}
 {data.items.length<2&&<p>{tr("Al momento puoi misurare soltanto la CPU. Verifica moduli e driver per aggiungere una GPU.")}</p>}
 {model?<Button primary disabled={!ids.length||working||s.stopped||s.paused} onClick={start}><ChartNoAxesCombined size={19}/>{working?tr("Prova in corso"):tr("Misura prestazioni")}</Button>:<Button primary onClick={()=>go('hub')}>{tr("Scegli modello")}</Button>}
 {(s.stopped||s.paused)&&<small>{tr("Riprendi la coda per avviare il confronto.")}</small>}</aside>
 </div>
}

function Modules({data,reload}:{data:DeviceList;reload:()=>void}){
 const s=useStateData()
 const ready=data.packages.every(x=>s.transfers.some(t=>t.id===x.id&&t.state==='done'))
 const total=data.packages.reduce((n,x)=>n+x.bytes,0)
 const remove=()=>confirmAction(tr("Rimuovere CUDA?"),tr("Verranno rimosse solo le librerie verificate di EDEN. Gli archivi originali rimarranno intatti. Per i progetti che usano CUDA scegli un altro dispositivo."),tr("Rimuovi"),async()=>{await change('cuda.remove',{consent:true});if(s.settings.backend?.startsWith('CUDA'))await setSettings({backend:'auto'});reload()})
 function add(local:boolean){
  confirmAction(tr("Attiva CUDA 13.5"),tr("Conferma di aver letto le licenze indicate. Servono entrambi gli archivi x64 di llama.cpp b13665 e circa 800 MB per le librerie. EDEN verifica gli hash e installa le librerie nella sua cartella dati. I driver restano invariati."),local?tr("Seleziona i due ZIP"):tr("Verifica e installa"),async()=>{
   if(await change<boolean>(local?'cuda.import':'cuda.install',{consent:true})){notify('Modulo CUDA installato');reload()}
  })
 }
 return <div className="twocol enginesplit">
 <article className="panel column"><h2>CUDA 13.5 · NVIDIA</h2><p>{tr("Modulo facoltativo per llama.cpp. Puoi usare gli archivi già scaricati oppure aggiungerli al centro Download. Entrambi provengono da ggml-org/llama.cpp, versione b13665.")}</p>
 {data.packages.map(x=>{
 const t=s.transfers.find(t=>t.id===x.id)
 return <div className="packagebox" key={x.id}><strong>{x.name} · {formatBytes(x.bytes)}</strong><span>{x.file}</span><small>{x.license} · {x.url}</small><details><summary>SHA-256</summary><code>{x.id}</code></details>
 {!data.cuda&&(t&&t.state!=='cancelled'?<Button onClick={()=>go('downloads')}>{tr('Download')} · {statusLabel(t.state)}</Button>:<Button disabled={s.profile.offline} onClick={()=>confirmAction(tr("Scaricare il pacchetto?"),tr('{file} · {size} da GitHub. {license}. GitHub riceverà il tuo indirizzo IP.',{file:x.file,size:formatBytes(x.bytes),license:x.license}),tr("Scarica"),async()=>{await change('download.start',{id:x.id,consent:true});notify('Aggiunto a Download')})}><Download size={17}/>{tr("Scarica")} {formatBytes(x.bytes)}</Button>)}</div>})}
 {s.profile.offline&&!data.cuda&&<small>{tr("Modalità offline attiva. Puoi importare i due archivi dal PC.")}</small>}
 <div className="actions wrap">{data.cuda?<Button onClick={remove}><Trash2 size={17}/>{tr("Rimuovi CUDA")}</Button>:<><Button primary onClick={()=>add(true)}><Import size={18}/>{tr("Importa due ZIP")}</Button>{ready&&<Button onClick={()=>add(false)}>{tr("Installa dai download")}</Button>}</>}</div></article>
 <aside className="panel column"><h2>{tr("Componenti di calcolo")}</h2><div className="rows"><Row label="CPU">{tr("Inclusa")}</Row><Row label="Vulkan">{tr("Incluso")}</Row><Row label="CUDA">{data.cuda?tr("Installato"):tr("Opzionale")}</Row><Row label={tr("Due archivi CUDA")}>{formatBytes(total)}</Row></div>
 <p className="muted">{tr("Un modulo installato richiede un driver compatibile. Nella scheda Motori puoi selezionare i dispositivi rilevati da llama.cpp.")}</p>
 <Button onClick={()=>go('downloads')}>{tr("Centro Download")} <ArrowRight size={17}/></Button><Button onClick={()=>go('system')}>{tr("Gestisci memoria")}</Button>
 </aside></div>
}
function Devices({data}:{data:DeviceList}){
 const s=useStateData(),choice=s.settings.backend||'auto'
 const model=getModel(s),sys=telemetry.use().at(-1)
 const {winner}=benchmarkPanel(s.settings,data,undefined,sys?.threadProfiles?.[s.profile.energy])
 const unavailable=!!data.advice?.best&&!winner
 const items=[{id:'auto',kind:'Auto',name:unavailable?tr('Non disponibile'):winner?tr('Usa il più veloce misurato'):tr('CPU fino al primo confronto'),free:undefined,total:undefined},...data.items]
 const choose=async(id:string)=>{if(s.connection)await change('connection.disable');await setSettings({backend:id});notify('Scelta salvata per le prossime richieste del progetto')}
 const missing=!items.some(d=>d.id===data.effective)
 return <div className="twocol enginesplit"><section className="panel column">
 <div className="inline spread wrap"><h2>{tr("Motore per i GGUF")}</h2><span className="muted">llama.cpp · b13665</span></div>
 {s.connection?.active&&<p className="callout">{tr('La chat usa {engine}. Scegli un dispositivo qui per tornare al GGUF locale.',{engine:tr(s.connection.engine)})}</p>}
 <div className="devicechoices">{items.map(d=>{
 const Icon=d.id==='auto'?SlidersHorizontal:d.id==='CPU'?Cpu:Gpu
 return <Button key={d.id} disabled={d.id==='auto'&&unavailable} aria-pressed={choice===d.id} primary={choice===d.id} className="devicechoice" onClick={()=>choose(d.id)}>
 <Icon size={25}/><span className="grow"><strong>{d.id==='auto'?tr("Automatico"):compact(d.id)}{winner===d.id&&' · '+tr('Consigliato')}</strong>
 <small>{d.id==='CPU'&&d.name==='Processore'?tr(d.name):d.name}{d.free!=null?' · '+tr('{free} liberi su {total}',{free:memory(d.free),total:memory(d.total)}):''}</small></span>{choice===d.id&&<Check size={21}/>}</Button>})}</div>
 {missing&&<p role="alert">{tr("Il dispositivo selezionato non è disponibile. Scegline un altro prima di inviare.")}</p>}
 {data.issues.map(x=><p className="muted" key={x}>{x.split(' · ').map(part=>tr(part)).join(' · ')}</p>)}
 <div className="rows"><Row label={tr("Prossima richiesta GGUF")}>{missing?tr("Non disponibile"):data.effective}</Row><Row label={tr("Caricato in memoria")}>{sys?.engine?.backend||tr("Nessuno")}</Row></div>
 <div className="actions wrap"><Button onClick={()=>go('bench','Moduli')}>{tr("Gestisci moduli")}</Button><Button onClick={()=>go('bench','Servizi locali')}>{tr("Basalt, Strata e altri")} <ArrowRight size={16}/></Button></div>
 </section>
 <aside className="panel column"><h2>{winner?tr('Consigliato')+' · '+winner:tr("Quale conviene?")}</h2>
 <p>{unavailable?tr('Il vincitore dell’ultimo confronto non è disponibile per questa configurazione. Scegli un dispositivo o ripeti il confronto.'):winner?tr("Questo dispositivo ha completato 64 token nel minor tempo mediano sul modello e con il contesto selezionati."):tr("Prova i dispositivi sullo stesso modello per misurare il più veloce. Finché manca un confronto valido, Automatico usa la CPU.")}</p>
 <div className="rows"><Row label={tr("Modello")} onClick={()=>go('hub')}>{model?.name||tr("Scegli un GGUF")}</Row>
 {data.advice?.rows.filter(x=>x.id===winner).map(row=><Row key={row.id} label={tr("Tempo mediano")}>{num(row.elapsed)} ms · {num(row.tps)} {tr('Token/s')}</Row>)}</div>
 {data.adapters.map((d,i)=><div className="detectedgpu" key={i}><Gpu size={24}/><div><strong>{d.name}</strong><small>{tr('{memory} dedicati',{memory:memory(d.dedicated)})}{d.compute?' · Compute '+d.compute:''}{d.driver?' · Driver '+d.driver:''}</small></div></div>)}
 {!data.cuda&&data.adapters.some(x=>/nvidia/i.test(x.name))&&<Button onClick={()=>go('bench','Moduli')}>{tr("Aggiungi CUDA")}</Button>}
 <Button primary className="push" onClick={()=>go('bench','Confronto')}><ChartNoAxesCombined size={19}/>{winner?tr("Vedi confronto"):tr("Confronta sul tuo PC")}</Button>
 </aside></div>
}
export default function Engines(){
 const s=useStateData(),target=route.use().target||tabs[0],job=s.jobs.find(j=>j.kind==='benchmark')
 const key=JSON.stringify([s.project,s.settings.model,s.settings.backend,s.settings.context,s.profile.energy])
 const [loaded,setLoaded]=useState<{key:string;value:DeviceList}>(),[error,setError]=useState(''),[nonce,setNonce]=useState(0),[busy,setBusy]=useState(false)
 const data=loaded?.key===key?loaded.value:undefined
 const reload=()=>setNonce(n=>n+1)
 useEffect(()=>{
  let stale=false
  setBusy(true);setError('')
  api<DeviceList>('engine.devices').then(d=>{if(!stale)setLoaded({key,value:d})}).catch(e=>{if(!stale)setError(String(e))}).finally(()=>{if(!stale)setBusy(false)})
  return ()=>{stale=true}
 },[key,nonce,job?.result?.benchmark?.at])
 return <><PageHead title={tr("Motori e GPU")}><Button onClick={reload} disabled={busy}><RefreshCw size={17} className={busy?'spin':''}/>{tr("Rileva")}</Button><Button primary onClick={()=>go('chat')}>{tr("Apri chat")} <ArrowRight size={18}/></Button></PageHead>
 <ConfigBar/><Tabs items={tabs} value={target} onChange={v=>go('bench',v)}/>
 {error?<Empty icon={Cpu} title={tr("Rilevamento interrotto")} action={<Button onClick={reload}>{tr("Riprova")}</Button>}>{tr(error)}</Empty>:!data?<p role="status">{tr("Rilevamento dei dispositivi locali…")}</p>:target==='Confronto'?<><Comparison data={data} job={job}/><BenchHistory data={data} key={[s.project,s.settings.model,s.settings.context,s.profile.energy].join('/')}/></>:target==='Moduli'?<Modules data={data} reload={reload}/>:target==='Misure servizi'?<ServiceTests data={data} key={s.project}/>:target==='Servizi locali'?<Adapters key={s.project}/>:<Devices data={data}/>}</>
}
