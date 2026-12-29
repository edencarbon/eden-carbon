import CloudSetup from './Cloud'
import {ManagedPanel} from './managed'
import {managedTarget} from './model-library/logic'
import ConnectionGuide,{CurrentService} from './connection-guide'
import {useManaged} from './managed/useManaged'
import Activity from './cloud/Activity'
import {tr} from './i18n'
import {useEffect,useId,useState,useRef} from 'react'
import {ArrowLeft,ArrowRight,Check,Cloud,Cpu,LockKeyhole,Plug,Server,Unplug} from 'lucide-react'
import {api,change,current,go,notify,open,refresh,route,telemetry,useStateData} from './client'
import {Button,Dialog,PageHead,Row} from './ui'
import {EngineGuide,ServiceSwitch} from './engineguide/Guide'
import {engineName,gpuHint} from './engineguide/logic'
import './engines.css'
import './connections-hud.css'

const adapters=[
 {name:'Basalt',port:8080,note:'Pacchetti per Blackwell',url:'github.com/jesdga95/basalt'},
 {name:'Strata',port:8080,note:'Profili GPU specializzati',url:'github.com/Niko1221/Strata'},
 {name:'Ollama',port:11434,note:'Modelli gestiti da Ollama',detail:'Usa il nome completo del modello locale con il relativo tag. Evita modelli cloud se vuoi mantenere i dati sul computer.',url:'docs.ollama.com/api/openai-compatibility'},
 {name:'LM Studio',port:1234,note:'Server di LM Studio',detail:'Abilita il server locale in Developer, carica un modello e copia qui il suo identificatore.',url:'lmstudio.ai/docs/developer/openai-compat'},
 {name:'vLLM',port:8000,note:'Server di inferenza',detail:'Usa il nome pubblicato dal server vLLM già raggiungibile su questo computer.',url:'docs.vllm.ai'},
 {name:'Compatibile',port:8080,note:'API Chat Completions',detail:'Usa un programma di fiducia con interfaccia Chat Completions e risposte testuali JSON o in streaming.',url:''}
]
export function Adapters(){
 const s=useStateData(),target=route.use().target,requested=engineName(target),info=s.connection
 if(info?.managed&&!info.cloud)return <CurrentService destination="local"/>
 if(requested&&info&&info.engine!==requested)return <ServiceSwitch info={info} requested={requested}/>
 if(info?.cloud)return <CurrentService destination="local"/>
 // The destination and the session own this form, including its optional key.
 return <AdapterForm key={JSON.stringify([s.project,target,info?.tested?info.id:null])} target={target}/>
}
function AdapterForm({target}:{target?:string}){
 const s=useStateData(),info=s.connection,sys=telemetry.use().at(-1)
 const [choice,choose]=useState(adapters.find(d=>d.name===(info?.engine||target))||adapters.find(d=>d.name==='Compatibile')!)
 const [port,P]=useState(String(info?.port||choice.port)),[model,M]=useState(info?.model||''),secret=useRef<HTMLInputElement>(null)
 const [confirm,C]=useState(false),[busy,B]=useState(false),[error,E]=useState('')
 const active=info?.active
 const disabled=busy||!!info
 const portHint=useId(),portNumber=Number(port)
 const validPort=Number.isInteger(portNumber)&&portNumber>=1024&&portNumber<=65535
 const url='http://127.0.0.1:'+portNumber+'/v1/chat/completions'
 const blocked=s.profile.offline||s.paused||s.stopped
 const selected=adapters.find(d=>d.name===info?.engine)||choice
 const engine=engineName(selected.name),gpus=sys?.adapters||[]
 useEffect(()=>{if(blocked||info)C(false)},[blocked,info?.id])

 async function test(){
   if(busy||blocked||info||current().project!==s.project||current().connection)return
   const payload={project:s.project,engine:choice.name,model:model.trim(),port:Number(port),key:secret.current?.value||'',consent:true}
   if(secret.current)secret.current.value=''
   C(false);B(true);E('')
   try{await api('connection.test',payload);notify('Risposta testuale ricevuta')}
   catch(e){E(String(e))}
   finally{try{await refresh()}finally{B(false)}}
 }
 return <div className="enginesplit engine-adapters">
 <article className="panel column">
 <div className="inline spread wrap">
   <h2>{active?tr("Servizio attivo"):info?.tested?tr("Prova riuscita"):tr("Server manuale")}</h2>
   <small className="muted">{tr("Solo chat · Questa sessione")}</small>
 </div>
 {!info?.tested&&<div className="adaptergrid" role="group" aria-label={tr("Servizi sul PC")}>{adapters.map(d=>{
   const name=engineName(d.name),match=name&&gpuHint(name,gpus)
   return <Button key={d.name} data-adapter={d.name} className="devicechoice" hint={tr(d.note)}
     aria-pressed={selected===d} disabled={disabled&&selected!==d} onClick={()=>{
       if(disabled||selected===d)return
       if(route.get().view==='connections')return go('connections',d.name)
       choose(d);P(String(d.port));M('');E('');if(secret.current)secret.current.value=''
     }}>
     {selected===d&&<Check size={15} aria-hidden/>}
     <span>{tr(d.name)}{match&&selected===d&&<small data-guide="candidate">{tr('Da verificare · {gpu}',{gpu:match.name})}</small>}</span>
   </Button>
 })}</div>}
 {info&&!info.pending?<><div className="rows"><Row label={tr("Servizio")}>{tr(info.engine)}</Row><Row label={tr("Modello")}>{info.model}</Row><Row label={tr("Destinazione")}>127.0.0.1 · {info.port}</Row><Row label={tr("Richiesta di prova")}>{info.latency} ms</Row><Row label={tr("Autenticazione")}>{info.authenticated?tr("Chiave in memoria"):tr("Senza chiave")}</Row></div>
 <p>{tr("Ogni messaggio richiede una conferma. EDEN invia solo il testo mostrato in anteprima e i parametri della richiesta. La cronologia precedente e le istruzioni personali restano nel progetto.")}</p>
 <div className="inline wrap">
 {active?<Button primary onClick={()=>go('chat')}>{tr("Apri chat")} <ArrowRight size={17}/></Button>:<Button primary disabled={blocked} onClick={()=>change('connection.use',{id:info.id,consent:true},'Servizio scelto per la chat del progetto')}>{tr("Usa nella chat")}</Button>}
 {active&&<Button onClick={()=>go('bench','Misure servizi')}>{tr("Misura questo servizio")} <ArrowRight size={17}/></Button>}
 </div>
 </>:<>
 {s.profile.offline&&<div className="callout"><LockKeyhole size={18}/>{tr("Solo locale blocca gli altri programmi.")}<Button onClick={()=>open('profile')}>{tr("Profilo")}</Button></div>}
 {(s.stopped||s.paused)&&<p>{tr("Riprendi la coda prima di provare il servizio.")}</p>}
 {engine==='Basalt' && !info && !busy &&
   <Button className="plain small" onClick={()=>go('connections','managed')}>
     <Cpu size={16} aria-hidden/>{tr('Basalt per agenti e NOCA')}<ArrowRight size={15} aria-hidden/>
   </Button>}
 <div className="connection-fields">
 <label>{tr("Porta")}<input type="number" min={1024} max={65535} value={port} readOnly={disabled} aria-invalid={!validPort} aria-describedby={validPort?undefined:portHint} onChange={e=>P(e.target.value)}/></label>
 <label>{tr("Identificatore del modello")}<input autoComplete="off" maxLength={180} value={model} placeholder={tr("Nome configurato nel server")} readOnly={disabled} onChange={e=>M(e.target.value)}/></label>
 <label>{tr("Chiave facoltativa")}<input type="password" autoComplete="off" maxLength={4096} ref={secret} placeholder={tr("Solo per questa sessione")} readOnly={disabled}/></label>
 </div>
 {validPort?<small className="muted wrapurl">{url}</small>:<small id={portHint} role="status">{tr('Scegli una porta tra 1024 e 65535')}</small>}
 <p className="muted">{tr("Il server deve essere già avviato. Usa un programma di fiducia. Potrebbe conservare le richieste o inoltrarle a Internet.")}</p>
 {error&&<div className="callout" role="alert">{tr(error)}</div>}
 <Button primary disabled={disabled||blocked||!model.trim()||!validPort} onClick={()=>C(true)}><Plug size={18}/>{busy||info?.pending?tr("Attendo il servizio…"):tr("Prova collegamento")}</Button>
 </>}
 {(info||busy)&&<Button onClick={()=>change('connection.disable',{project:s.project,id:info?.id},'Servizio scollegato')}><Unplug size={18}/>{busy||info?.pending?tr("Interrompi prova"):tr("Scollega servizio")}</Button>}
 <details className="connection-help">
 <summary>{tr('Configurare {service} sul PC',{service:tr(selected.name)})}</summary>
 {engine?info?.tested
   ?<p>{tr('Verifica in {engine} quale modello e quale GPU sono in uso. La connessione non è associata a un file scaricato con EDEN.',{engine})}</p>
   :<EngineGuide engine={engine} adapters={gpus}/>
   :<div className="column"><h3>{tr('{engine} sul tuo computer',{engine:tr(selected.name)})}</h3>
   <p>{tr('La scelta della GPU e l’eventuale uso della CPU dipendono dal server. EDEN verifica la risposta di testo.')}</p>
   {selected.detail&&<p>{tr(selected.detail)}</p>}</div>}
 <p className="muted">{tr("Un esito positivo conferma soltanto la risposta del servizio. Per confrontare CPU e GPU sullo stesso GGUF usa la scheda Confronto.")}</p>
 {selected.url&&<Button className="plain wrapurl" onClick={async()=>{await navigator.clipboard.writeText('https://'+selected.url);notify('Indirizzo della guida copiato')}}>{tr('Copia guida')} · {selected.url}</Button>}
 </details>
 </article>
 {confirm&&!blocked&&!info&&<Dialog title={tr('Verifica {service}',{service:tr(choice.name)})} onClose={()=>C(false)} submit={test} footer={<><Button onClick={()=>C(false)}>{tr("Annulla")}</Button><Button primary type="submit">{tr("Invia prova")}</Button></>}>
 <p>{tr("Invierò al server indicato il nome del modello, i parametri e questa richiesta di massimo 24 token.")}</p><pre>Reply with the single word OK.</pre>
 <p className="wrapurl">{url}</p><p>{model}{secret.current?.value?' · '+tr('Con chiave di accesso'):''}</p>
 <small>{tr("Il servizio può applicare costi o inoltrare il testo. Prosegui solo se riconosci il programma in ascolto.")}</small></Dialog>}
 </div>
}
export default function Connections(){
 const s=useStateData(),{target}=route.use()
 const activity=target==='activity',cloud=target==='api'||!target&&!!s.connection?.cloud
 const manager=useManaged()
 const requested=managedTarget(target)
 const managed=target==='managed'||!!requested||!target&&!!s.connection?.managed&&!cloud
 const guide=target==='choose'||!target&&!s.connection
 const manual=!cloud&&!activity&&!managed
 return <>
   <PageHead title={tr("Connessioni")}>
     <Button className="plain small" data-cloud-tab="activity" aria-pressed={guide?undefined:activity}
       onClick={()=>go('connections','activity')}>{tr('Utilizzo API')}</Button>
     <Button className="plain small" onClick={()=>go('bench')}>{tr('Motori e GPU')} <ArrowRight size={15} aria-hidden/></Button>
   </PageHead>
   {guide?<ConnectionGuide manager={manager}/>:<>
     <div className="connection-routes" role="group" aria-label={tr('Scegli un servizio')}>
       <Button className="plain small" data-connection-back="" onClick={()=>go('connections','choose')}>
         <ArrowLeft size={16} aria-hidden/>{tr('Scegli un servizio')}
       </Button>
       <Button data-managed={manager.status?'tab':undefined} aria-pressed={managed} className="plain small"
         onClick={()=>{if(!managed)go('connections','managed')}}><Cpu size={16} aria-hidden/>{tr('Basalt sul PC')}</Button>
       <Button aria-pressed={manual} className="plain small" onClick={()=>{if(!manual)go('connections','local')}}>
         <Server size={16} aria-hidden/>{tr('Server manuale')}
       </Button>
       <Button aria-pressed={cloud} className="plain small" onClick={()=>{if(!cloud)go('connections','api')}}>
         <Cloud size={16} aria-hidden/>{tr('API cloud')}
       </Button>
     </div>
     {managed?<ManagedPanel owner={manager} initialId={requested}/>:
       activity?<Activity key={s.project}/>:
       cloud&&s.connection&&!s.connection.cloud?<CurrentService destination="api"/>:
       cloud?<CloudSetup key={s.project}/>:<Adapters key={s.project}/>}
   </>}
 </>
}
