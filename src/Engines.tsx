import {tr,regional} from './i18n'
import {useEffect,useState} from 'react'
import {ArrowRight,ArrowUpRight,Check,ChartNoAxesCombined,Cloud,Cpu,Download,Gpu,Import,RefreshCw,Server,SlidersHorizontal,Square,Trash2} from 'lucide-react'
import {api,change,chunks,confirmAction,current,date,exportText,formatBytes,getModel,go,inProgress,kilo,notify,open,route,setSettings,statusLabel,telemetry,useStateData} from './client'
import {changedTarget,settingsTarget,targetReady} from './serviceLimits'
import {Button,Empty,PageHead,Row} from './ui'
import {modelNames} from './model-library/labels'
import {useFreshReading} from './pressure/fresh'
import {ConfigBar} from './controls'
import type {Benchmark,DeviceList,Job} from './types'
import {catalogTransfer} from './catalog-advice'
import {cudaAvailability,packageProblem,type CudaInventory,type CudaProbe,type Inventory} from './package-state'
import {SetupAction} from './setup/SetupAction'
import {useSetup} from './setup/service'
import {MemoryDetails,ServiceTests,trialCSV} from './BenchExtras'
import BenchHistory from './benchview'
import {measuring,reviewedPanel,useBenchReview} from './benchview/review'
import type {ReviewedList} from './benchview/review'
import {Adapters} from './Connections'
import './engines.css'

function EngineNavigation({target}:{target:string}){
 const tab=(label:string)=><Button key={label} className={target===label?'selected small':'plain small'}
   aria-pressed={target===label} onClick={()=>go('bench',label)}>{tr(label)}</Button>
 return <div className="tabs engine-navigation" role="group" aria-label={tr('Motori e GPU')}>
   {tab('Motori')}
   <Button className="plain small" hint={tr('Librerie CUDA')} onClick={()=>go('components','cuda')}>
     {tr('Moduli')} <ArrowUpRight size={15} aria-hidden/>
   </Button>
   {target==='Servizi locali'&&tab('Servizi locali')}
   <div role="group" aria-label={tr('Prestazioni')}>
     <ChartNoAxesCombined size={16} aria-hidden/>{tab('Confronto')}{tab('Misure servizi')}
   </div>
 </div>
}

const memory=(bytes?:number)=>bytes===undefined?'—':(bytes/2**30).toLocaleString(regional(),{maximumFractionDigits:1})+' GiB'
const compact=(id:string)=>id==='CPU'?'CPU':id.replace(/(\d+)$/,' · $1')
const num=(n:number)=>n.toLocaleString(regional(),{maximumFractionDigits:1})
function Results({result}:{result:Benchmark}){
 const s=useStateData()
 const model=s.models.find(x=>x.id===result.model)
 const items=result.rows.slice().sort((x,y)=>(x.elapsed??Infinity)-(y.elapsed??Infinity))
 const max=Math.max(1,...items.map(x=>x.tps||0))
 const [first,second]=items.filter(row=>!row.error)
 const tied=!!second&&first.elapsed>0&&first.elapsed===second.elapsed
 return <article className="panel column">
 <div className="inline spread wrap"><h2>{result.best?tr('Più veloce')+' · '+compact(result.best):tr("Misure locali")}</h2><div className="actions wrap"><Button onClick={()=>exportText(trialCSV(result),'csv')}>CSV</Button><Button onClick={()=>exportText(JSON.stringify(result,null,2),'json')}><Download size={18}/>{tr("Esporta JSON")}</Button></div></div>
 <span className="muted">{model?.name||result.model.slice(0,12)} · {result.engine} · {tr('Contesto · {size}',{size:kilo(result.context)})} · {tr('Thread · {count}',{count:result.threads})} · {date(result.at)}</span>
 <div className="measuretable"><table><thead><tr><th>{tr("Dispositivo")}</th><th>{tr("Token/s")}</th><th>{tr("Primo token")}</th><th>{tr("64 token")}</th><th>{tr("Caricamento")}</th></tr></thead><tbody>
 {items.map(row=><tr key={row.id}><th>{row.id===result.best&&<Check size={17}/>} {row.id}</th>{row.error?<td colSpan={4}>{tr(row.error)}</td>:<><td><strong>{num(row.tps)}</strong><i style={{width:(row.tps/max*100)+'%'}}/></td><td>{num(row.ttft)} ms</td><td>{num(row.elapsed)} ms</td><td>{num(row.coldMs)} ms</td></>}</tr>)}
 </tbody></table></div>
 <small className="muted">{tr('Vince il tempo mediano più basso per {count} token dopo il riscaldamento. Il caricamento a freddo è indicato a parte.',{count:result.maxTokens})} {result.best?tr("Il risultato vale per questa configurazione."):tied?tr("Stesso tempo mediano per i dispositivi più veloci. Nessun vincitore."):tr("Per assegnare un vincitore servono due prove valide.")}</small>
 <MemoryDetails result={result}/>
 <details><summary>{tr("Metodo e richiesta di prova")}</summary><p>{tr('{samples} ripetizioni per dispositivo · temperatura 0 · seed {seed} · {used} token in totale.',{samples:result.samples,seed:result.seed,used:result.used})}</p><p>{result.prompt}</p></details>
 </article>
}

function Comparison({data,job}:{data:ReviewedList;job?:Job}){
 const s=useStateData(),model=getModel(s),[skip,exclude]=useState<string[]>([]),live=chunks.use()
 const service=s.connection?.active?s.connection:null
 const ids=data.items.filter(x=>!skip.includes(x.id)).map(x=>x.id)
 const working=job&&inProgress(job)
 const threads=telemetry.use().at(-1)?.threadProfiles?.[s.profile.energy]
 const {result,ready}=reviewedPanel(s,data,job?.result?.benchmark,threads), review=useBenchReview(data)
 const canStart=ready&&!!model&&ids.length>0&&ids.length<=12&&!measuring(s)&&!s.stopped&&!s.paused&&s.settings.limit>=64
 function start(){
  if(!canStart)return
  const verify=review()
  confirmAction(tr("Avvia il confronto?"),tr('Proverò {devices} in sequenza sul file {model}. Ogni prova usa una richiesta fissa, un riscaldamento da 8 token e tre risposte da 64 token. Libererò la memoria del modello tra le prove. Il PC potrebbe scaldarsi e il consumo verrà conteggiato nel progetto. Con Automatico userò il vincitore delle prove valide.',{devices:ids.join(', '),model:model?.name||''}),tr("Avvia confronto"),()=>{
   verify()
   return change('benchmark.start',{project:s.project,chat:s.chat,devices:ids,consent:true,
     review:{model:s.settings.model,context:s.settings.context,limit:s.settings.limit,budget:s.settings.budget}},'Confronto aggiunto alla coda')
  })
 }
 return <div className="twocol enginesplit">
 <section className="column">
 {result?<Results result={result}/>:<article className="panel column"><h2>{tr("Confronto sul tuo PC")}</h2><p>{tr("Misura il tempo di risposta a parità di modello, contesto e richiesta. I tempi dipendono anche dal carico del sistema. Per un confronto più preciso chiudi i programmi pesanti.")}</p><div className="rows"><Row label={tr("Riscaldamento")}>{tr("8 token")}</Row><Row label={tr("Misure per dispositivo")}>{tr("3 × 64 token")}</Row><Row label={tr("Temperatura e seed")}>0 · 42</Row></div></article>}
 {job&&<article className="panel column"><div className="inline spread wrap"><h2>{statusLabel(job.status)}</h2>{working&&<Button onClick={()=>change('job.action',{id:job.id,action:'cancel'})}><Square size={16}/>{tr('Interrompi')}</Button>}</div>
 {working&&<div role="status">{live[job.id]?.trim().split('\n').at(-1)||tr("In attesa del motore")}</div>}
 {job.result?.error&&<p>{tr(job.result.error)}</p>}<Button className="plain" onClick={()=>go('agents',job.id)}>{tr("Vedi attività")} <ArrowRight size={17}/></Button></article>}
 </section>
 <aside className="panel column"><h2>{tr("Dispositivi")}</h2>
 {service?<><div id="bench-gguf" style={{minWidth:0,overflowWrap:'anywhere'}}>
   <strong><bdi>{model?.name||tr('Seleziona un GGUF per la prova')}</bdi></strong>
   <div><small>{tr('Contesto GGUF')} · {kilo(s.settings.context)} · {tr('Limite risposta')} · {tr('{count} token',{count:num(s.settings.limit)})}</small></div>
   {!service.requestLimits&&<small className="muted">{tr('La chat parte da questi limiti. Puoi personalizzarli in Chat.')}</small>}
 </div>
 <Button className="small" aria-describedby="bench-gguf" disabled={service.pending||!service.id}
   onClick={()=>open('settings',settingsTarget(s,true))}><SlidersHorizontal size={16} aria-hidden/>{tr('Parametri GGUF')}</Button></>
 :<p className="muted">{model?.name||tr("Seleziona un GGUF per la prova")} · {tr('Contesto · {size}',{size:kilo(s.settings.context)})}</p>}
 {data.items.map(d=><label className="devicecheck" key={d.id}><input type="checkbox" checked={!skip.includes(d.id)} disabled={working} onChange={()=>exclude(ids.includes(d.id)?[...skip,d.id]:skip.filter(i=>i!==d.id))}/><span><strong>{d.id}</strong><small>{d.id==='CPU'&&d.name==='Processore'?tr(d.name):d.name}</small></span></label>)}
 {data.items.length<2&&<p>{tr("Al momento puoi misurare soltanto la CPU. Verifica moduli e driver per aggiungere una GPU.")}</p>}
 {model?<Button primary disabled={!canStart} onClick={start}><ChartNoAxesCombined size={19}/>{working?tr("Prova in corso"):tr("Misura prestazioni")}</Button>:<Button primary onClick={()=>go('hub')}>{tr("Scegli modello")}</Button>}
 {s.settings.limit<64&&<small>{tr("Imposta almeno 64 token di risposta")}</small>}
 {(s.stopped||s.paused)&&<small>{tr("Riprendi la coda per avviare il confronto.")}</small>}</aside>
 </div>
}

function Modules({data,reload,inventory}:{data:CudaInventory;reload:()=>Promise<void>;inventory?:Inventory}){
 const s=useStateData()
 const [filesOpen,showFiles]=useState(false)
 const [probe,report]=useState<CudaProbe>(),[detecting,wait]=useState(false),[failed,warn]=useState(false)
 const setup=useSetup()
 const busy=!!(setup&&!setup.finished||inventory?.stage||detecting)
 const complete=data.cuda&&!data.cudaIncomplete
 const result=cudaAvailability(complete,probe)
 async function detect(){
   if(busy||s.stopped||s.paused)return
   wait(true);warn(false);report(undefined)
   try{
    const scan=await api<DeviceList>('engine.devices')
    await reload()
    report({cuda:scan.cuda,items:scan.items,issues:scan.issues})
   }catch{warn(true)}
   finally{wait(false)}
 }
 const archives=data.packages.map(x=>{
   const t=catalogTransfer(x,s.transfers)
   return {x,t,problem:packageProblem(x,t,data.packageIssues)}
 })
 const total=data.packages.reduce((n,x)=>n+x.bytes,0)
 function remove(){
  const target=settingsTarget(s,true),backend=s.settings.backend
  const unchanged=()=>targetReady(current(),target)&&current().settings.backend===backend
  return confirmAction(tr("Rimuovere CUDA?"),tr("Verranno rimosse solo le librerie verificate di EDEN. Gli archivi originali rimarranno intatti. Per i progetti che usano CUDA scegli un altro dispositivo."),tr("Rimuovi"),async()=>{
   if(!unchanged())throw Error(changedTarget)
   await change('cuda.remove',{consent:true})
   try {
    if(backend?.startsWith('CUDA')&&unchanged())await setSettings({backend:'auto'},target)
   } finally {await reload()}
  })
 }
 function add(){
  confirmAction(tr("Attiva CUDA 13.5"),tr("Conferma di aver letto le licenze indicate. Servono entrambi gli archivi x64 di llama.cpp b13665 e circa 800 MB per le librerie. EDEN verifica gli hash e installa le librerie nella sua cartella dati. I driver restano invariati."),tr("Seleziona i due ZIP"),async()=>{
   if(await change<boolean>('cuda.import',{consent:true})){notify('Modulo CUDA installato');await reload()}
  })
 }
 return <div className="twocol enginesplit" data-group="cuda">
 <article className="panel column"><div className="inline spread wrap"><h2>CUDA 13.5 · NVIDIA</h2>
  <Button className="small" data-cuda-rescan="" onClick={detect} disabled={busy||s.stopped||s.paused}><RefreshCw size={17}/>{tr('Rileva')}</Button>
 </div>
 <p role={data.cudaIncomplete?'status':undefined}>{tr(data.cudaIncomplete?
   'Le librerie CUDA sono incomplete. Rimuovi il modulo e reinstallalo. EDEN conserva gli archivi scaricati.':
   data.cuda?'Premi Rileva per verificare quali GPU può usare llama.cpp. Il monitoraggio periodico resta invariato.':
   'EDEN verifica entrambi gli ZIP di llama.cpp e prova la GPU prima di installare le librerie. I driver restano invariati.')}</p>
 <small>GitHub · ggml-org/llama.cpp · b13665 · {tr('Due archivi CUDA')} · {formatBytes(total)}</small>
 {!data.cuda&&<small>{tr('Controlla le licenze in Dettagli prima di procedere.')}</small>}
 <div className="actions wrap">{data.cuda?<Button disabled={busy} onClick={remove}><Trash2 size={17}/>{tr("Rimuovi CUDA")}</Button>:<>
  {inventory&&<SetupAction code="cuda" inventory={inventory} cuda={data} disabled={busy}/>}
  <Button disabled={busy||s.stopped||s.paused} onClick={add}><Import size={18}/>{tr("Importa due ZIP")}</Button>
 </>}</div>
 <details className="setup-subsection cuda-files" open={filesOpen||archives.some(a=>a.problem==='blocked')}
   onToggle={event=>showFiles(event.currentTarget.open)}>
 <summary>{tr('Dettagli')} · SHA-256</summary>
 {archives.map(({x,t,problem})=>{
 return <div className="packagebox" key={x.id}><strong>{x.name} · {formatBytes(x.bytes)}</strong><span>{x.file}</span><small>{x.license} · {x.url}</small>
 <details><summary>SHA-256</summary><code>{x.id}</code></details>
 {!data.cuda&&(problem==='blocked'?<details><summary>{tr('File da controllare')}</summary>
    <p>{tr('Controlla la copia locale e premi Rileva. EDEN non la sovrascrive.')}</p>
    <code>Componenti/Pacchetti/{x.id}.zip</code>
   </details>
   :!problem&&t?.state==='done'?<Button onClick={()=>api('download.folder',{id:x.id})}>{tr('Mostra file')}</Button>
   :!problem&&t?<Button onClick={()=>go('downloads')}>{tr('Download')} · {statusLabel(t.state)}</Button>
   :<>{problem==='missing'&&<small role="status">{tr('File mancante')}</small>}
    <Button disabled={busy||s.profile.offline||s.stopped||s.paused} onClick={()=>confirmAction(tr("Scaricare il pacchetto?"),tr('{file} · {size} da GitHub. {license}. GitHub riceverà il tuo indirizzo IP.',{file:x.file,size:formatBytes(x.bytes),license:x.license}),tr("Scarica"),async()=>{await change('download.start',{id:x.id,consent:true});notify('Aggiunto a Download')})}><Download size={17}/>{tr(problem?'Scarica di nuovo':'Scarica')} {formatBytes(x.bytes)}</Button>
   </>)}</div>})}
 </details>
 {s.profile.offline&&!data.cuda&&<small>{tr("Modalità offline attiva. Puoi importare i due archivi dal PC.")}</small>}</article>
 <aside className="panel column"><h2>{tr("Componenti di calcolo")}</h2><div className="rows">
 <Row label="CPU">{tr("Inclusa")}</Row><Row label="Vulkan">{tr("Incluso")}</Row>
 <Row label={tr('Librerie CUDA')}><span data-cuda-libraries={String(complete)}>{tr(data.cudaIncomplete?'Da ripristinare':data.cuda?'Installate':'Da installare')}</span></Row>
 <Row label={tr('GPU CUDA')}><span role="status" data-cuda-status={detecting?'checking':failed?'error':result.state}>
  {detecting?tr('Verifica in corso'):failed?tr('Rilevamento interrotto'):
   result.state==='ready'?result.devices.map(d=>d.name).join(' · '):
   tr(result.state==='absent'?'Richiede le librerie':result.state==='untested'?'Da verificare':'Non disponibile')}
 </span></Row>
 <Row label={tr("Due archivi CUDA")}>{formatBytes(total)}</Row></div>
 {result.state==='unavailable'&&<small role="alert">{result.issue?
   result.issue.split(' · ').map(part=>tr(part)).join(' · '):tr('nessun dispositivo disponibile con questo driver')}</small>}
 <p className="muted">{tr("Un modulo installato richiede un driver compatibile. Nella scheda Motori puoi selezionare i dispositivi rilevati da llama.cpp.")}</p>
 <Button onClick={()=>go('bench')}>{tr("Motori e GPU")} <ArrowRight size={17}/></Button><Button onClick={()=>go('system')}>{tr("Gestisci memoria")}</Button>
 </aside></div>
}
export function CudaComponents({inventory,reload}:{inventory:Inventory;reload:()=>Promise<void>}){
 const s=useStateData(),data=inventory.cuda
 // The catalog is passive. Never reuse a previous manual result after
 // switching profiles, changing the installed libraries or stopping work.
 const key=JSON.stringify([s.profile.id,s.project,s.chat,s.profile.gpuMonitor,s.paused,s.stopped,data?.cuda,data?.cudaIncomplete])
 return data?<Modules key={key} data={data} reload={reload} inventory={inventory}/>:
  <p role="alert">{tr('Stato non disponibile')} <Button onClick={reload}>{tr('Riprova')}</Button></p>
}
function DeviceRequirements({data,missing}:{data:ReviewedList;missing:boolean}){
 const s=useStateData()
 const managed=!!(s.managedInstalled||s.managedBusy||s.connection?.managed)
 const detectedCuda=data.items.filter(d=>d.kind==='CUDA')
 const nvidia=data.adapters.some(gpu=>/nvidia/i.test(gpu.vendor+' '+gpu.name))
 return <aside className="panel column engine-requirements">
   <h2>{tr('GPU e requisiti')}</h2>
   {data.adapters.length?data.adapters.map((gpu,i)=><div className="detectedgpu" key={i}>
     <Gpu size={20} aria-hidden/>
     <div><strong><bdi>{gpu.name}</bdi></strong>
       <small>{[tr('{memory} dedicati',{memory:memory(gpu.dedicated)}),
         gpu.compute&&'Compute '+gpu.compute,gpu.driver&&'Driver '+gpu.driver].filter(Boolean).join(' · ')}</small>
     </div>
   </div>):<p className="muted">{tr('Dati delle schede video non disponibili.')}</p>}
   {(data.cuda||nvidia)&&<div className="rows">
     <Row label={tr('Librerie CUDA')}>{tr(data.cudaIncomplete?'Da ripristinare':data.cuda?'Installate':'Da installare')}</Row>
     {data.cuda&&<Row label={tr('GPU CUDA')}>{detectedCuda.map(d=>d.id).join(', ')||tr('Non disponibile')}</Row>}
   </div>}
   <small>{tr('Per usare una GPU serve un driver compatibile. Puoi scegliere i dispositivi rilevati da llama.cpp.')}</small>
   {!!data.issues.length&&<details className="engine-detection" open={missing||undefined}>
     <summary>{tr('Dettagli del rilevamento')} · {data.issues.length}</summary>
     {data.issues.map(x=><p key={x}>{x.split(' · ').map(part=>tr(part)).join(' · ')}</p>)}
   </details>}
   {(data.cudaIncomplete||(!data.cuda&&nvidia))&&<Button className="small" onClick={()=>go('components','cuda')}>
     {data.cudaIncomplete?tr('Componenti')+' · CUDA':tr('Aggiungi CUDA')} <ArrowRight size={15} aria-hidden/>
   </Button>}
   <div className="engine-services" role="group" aria-label={tr('Altri motori')}>
     <h3>{tr('Altri motori')}</h3>
     <Button className="plain" onClick={()=>managed?go('connections','managed'):go('components','basalt')}>
       <Cpu size={17} aria-hidden/><span>{tr(managed?'Basalt sul PC':'Installa Basalt')}<small>{tr('Gestito da EDEN')}</small></span><ArrowRight size={15} aria-hidden/>
     </Button>
     <Button className="plain" onClick={()=>go('connections','local')}>
       <Server size={17} aria-hidden/><span>{tr('Server manuale')}<small>Strata, Ollama, LM Studio</small></span><ArrowRight size={15} aria-hidden/>
     </Button>
     <Button className="plain" onClick={()=>go('connections','api')}>
       <Cloud size={17} aria-hidden/><span>{tr('API cloud')}<small>{tr('Chiavi API')}</small></span><ArrowRight size={15} aria-hidden/>
     </Button>
   </div>
 </aside>
}

function Devices({data,reload}:{data:ReviewedList;reload?:()=>void}){
 const s=useStateData(),choice=s.settings.backend||'auto',connection=s.connection
 const model=getModel(s),sys=telemetry.use().at(-1),names=modelNames(s.models)
 const name=model&&names.get(model.id)
 const {winner,ready,automatic}=reviewedPanel(s,data,undefined,sys?.threadProfiles?.[s.profile.energy])
 const review=useBenchReview(data), [saving,setSaving]=useState(false)
 const unavailable=!!data.advice&&!winner
 const occupied=!!connection&&s.jobs.some(j=>j.spec?.connection===connection.id&&inProgress(j))
 const blocked=saving||!ready||s.paused||s.stopped||occupied||measuring(s)
   ||!!connection&&(!connection.id||connection.pending||!connection.tested||!model||model.context<s.settings.context)
 const items=[{id:'auto',kind:'Auto',name:!automatic?tr('Non disponibile'):winner?tr('Usa il più veloce misurato')+' · '+compact(winner):tr('CPU fino al primo confronto'),free:undefined,total:undefined},...data.items]
 function choose(id:string) {
  const offer=data.selection
  if(!offer||blocked||(id==='auto'&&!automatic)||!items.some(item=>item.id===id))return
  const verify=review()
  const save=async()=>{
   verify()
   setSaving(true)
   try{
    await change('engine.select',{project:s.project,chat:s.chat,ticket:offer.ticket,backend:id,
      connection:connection?.id??null,active:!!connection?.active,disconnect:!!connection,consent:true},
      'Scelta salvata per le prossime richieste del progetto')
    // A changed backend already invalidates the probe key in Engines.
    if(id===choice)reload?.()
   }finally{setSaving(false)}
  }
  if(!connection)return save()
  const device=id==='auto'?tr("Automatico")+' · '+offer.automatic:compact(id)
  confirmAction(tr('Scollegare {service} e passare al GGUF?',{service:tr(connection.engine)}),
    tr('Terminerai la sessione di {service} con {model} in questo progetto. Il GGUF {file} userà {device} alla prossima richiesta. Le chiavi salvate restano invariate. Ora non verrà avviato alcun modello.',
      {service:tr(connection.engine),model:connection.model,file:name||model?.name||'',device}),tr('Scollega e continua'),save)
 }
 const missing=!data.items.some(d=>d.id===data.effective)
 const fresh=useFreshReading(sys?.at)
 const loaded=fresh?sys?.engine:undefined
 const currentGGUF=loaded&&names.get(loaded.model)
 const recommendation=winner?data.advice?.rows.find(row=>row.id===winner):undefined
 const localSettings=()=>open('settings',settingsTarget(s,true))
 return <div className="twocol enginesplit engine-picker">
 <section className="panel column engine-select">
   <div className="inline spread wrap"><h2>{tr('Motore per i GGUF')}</h2><small>llama.cpp · b13665</small></div>
   <div className="engine-file">
     <div><strong><bdi>{name||tr('Modello locale')}</bdi></strong>
       <small>{tr('Contesto GGUF')} · {kilo(s.settings.context)}</small>
     </div>
     <Button className="small" disabled={!!connection?.pending||!!connection?.active&&!connection.id}
       onClick={()=>s.models.length?localSettings():go('hub')}>
       {s.models.length?<><SlidersHorizontal size={16} aria-hidden/>{tr(model?'Parametri GGUF':'Scegli un GGUF')}</>:<>{tr('Apri Model Hub')}<ArrowRight size={16} aria-hidden/></>}
     </Button>
   </div>
   {connection&&<div className="engine-session">
     <span>{connection.active?tr('La chat usa {engine}. Scegli un dispositivo qui per tornare al GGUF locale.',{
       engine:tr(connection.engine)+(connection.managed?' · '+tr('Gestito da EDEN'):connection.engine==='Basalt'?' · '+tr('Server manuale'):''),
     }):tr(connection.pending?'Attendo il servizio…':connection.tested?'Prova riuscita':'Da verificare')+' · '+tr(connection.engine)}</span>
     <Button className="small plain" onClick={()=>go('connections')}>{tr('Gestisci connessione')}<ArrowRight size={15} aria-hidden/></Button>
   </div>}
   {connection&&!model&&<p role="status">{tr('Scegli un GGUF prima di scollegare il servizio.')}</p>}
   {connection&&model&&model.context<s.settings.context&&<p role="status">{tr('Riduci il contesto GGUF prima di cambiare dispositivo.')}</p>}
   {occupied&&<p role="status">{tr('Completa o interrompi le richieste del servizio prima di cambiare modello')}</p>}
   {(s.stopped||s.paused)&&<p role="status">{tr('Riprendi la coda per cambiare dispositivo.')}</p>}
   {measuring(s)&&<p role="status">{tr('Attendi la fine del confronto prima di cambiare dispositivo.')}</p>}
   {!ready&&<p role="status">{tr('La configurazione è cambiata. Rileva di nuovo i dispositivi.')}</p>}
   <div className="devicechoices" role="group" aria-label={tr('Dispositivi')}>
     {items.map(d=>{
       const Icon=d.id==='auto'?SlidersHorizontal:d.id==='CPU'?Cpu:Gpu
       const selected=!connection?.active&&choice===d.id
       return <Button key={d.id} data-device={d.id} data-recommendation={winner===d.id}
         disabled={blocked||d.id==='auto'&&!automatic} aria-pressed={selected} className="devicechoice"
         onClick={()=>choose(d.id)}>
         <Icon size={20} aria-hidden/>
         <span className="grow">
           <strong>{d.id==='auto'?tr('Automatico'):compact(d.id)}{winner===d.id&&' · '+tr('Consigliato')}</strong>
           <small>{d.id==='CPU'&&d.name==='Processore'?tr(d.name):d.name}</small>
         </span>
         {d.free!=null&&d.total!=null&&<span className="engine-capacity">{tr('{free} liberi su {total}',{free:memory(d.free),total:memory(d.total)})}</span>}
         {selected&&<Check size={18} aria-hidden/>}
       </Button>
     })}
   </div>
   {missing&&<p role="alert">{tr('Il dispositivo selezionato non è disponibile. Scegline un altro prima di inviare.')}</p>}
   <dl className="engine-status">
     <div><dt>{tr('Prossima richiesta GGUF')}</dt><dd>{missing?tr('Non disponibile'):compact(data.effective)}</dd></div>
     <div><dt>{tr('GGUF in memoria')}</dt><dd>{!fresh?tr('Da verificare'):loaded?compact(loaded.backend):tr('Nessuno')}
       {loaded?.model&&loaded.model!==model?.id&&<small><bdi>{currentGGUF||'GGUF · #'+loaded.model.slice(0,8)}</bdi></small>}
     </dd></div>
   </dl>
   {unavailable&&<p role="status">{tr('Il vincitore dell’ultimo confronto non è disponibile per questa configurazione. Scegli un dispositivo o ripeti il confronto.')}</p>}
   {winner&&recommendation&&<div className="engine-recommendation">
     <div>
       <strong>{tr('Consigliato')} · {compact(winner)}</strong>
       <small>{tr('Tempo mediano')} · {num(recommendation.elapsed)} ms · {num(recommendation.tps)} {tr('Token/s')}</small>
       <small>{tr('Questo dispositivo ha completato 64 token nel minor tempo mediano sul modello e con il contesto selezionati.')}</small>
     </div>
     <Button className="plain small" onClick={()=>go('bench','Confronto')}>{tr('Vedi confronto')} <ArrowRight size={15} aria-hidden/></Button>
   </div>}
 </section>
 <DeviceRequirements data={data} missing={missing}/>
 </div>
}
export default function Engines(){
 const s=useStateData(),target=route.use().target||'Motori',job=s.jobs.find(j=>j.kind==='benchmark')
 const [loaded,setLoaded]=useState<{key:string;value:ReviewedList}>(),[error,setError]=useState(''),[nonce,setNonce]=useState(0),[busy,setBusy]=useState(false)
 const key=JSON.stringify([s.project,s.settings.model,s.settings.backend,s.settings.context,s.profile.energy,nonce,job?.result?.benchmark?.at])
 const data=loaded?.key===key?loaded.value:undefined
 const reload=()=>setNonce(n=>n+1)
 useEffect(()=>{
  let stale=false
  setBusy(true);setError('')
  api<ReviewedList>('engine.devices',{forSelection:true}).then(d=>{if(!stale)setLoaded({key,value:d})}).catch(e=>{if(!stale)setError(String(e))}).finally(()=>{if(!stale)setBusy(false)})
  return ()=>{stale=true}
 },[key])
 return <><PageHead title={tr("Motori e GPU")}>
   <Button className="plain small" onClick={reload} disabled={busy}>
     <RefreshCw size={16} aria-hidden className={busy?'spin':''}/>{tr("Rileva")}
   </Button>
   <Button className="small" onClick={()=>go('chat')}>{tr("Apri chat")} <ArrowRight size={16} aria-hidden/></Button>
 </PageHead>
 <EngineNavigation target={target}/>
 {target==='Confronto'&&!s.connection?.active&&<ConfigBar/>}
 {error?<Empty icon={Cpu} title={tr("Rilevamento interrotto")} action={<Button onClick={reload}>{tr("Riprova")}</Button>}>{tr(error)}</Empty>:!data?<p role="status">{tr("Rilevamento dei dispositivi locali…")}</p>:target==='Confronto'?<><Comparison data={data} job={job}/><BenchHistory data={data} key={[s.project,s.settings.model,s.settings.context,s.profile.energy].join('/')}/></>:target==='Misure servizi'?<ServiceTests data={data} key={JSON.stringify([s.project,s.connection?.id])}/>:target==='Servizi locali'?<Adapters key={s.project}/>:<Devices data={data} reload={reload}/>}</>
}
