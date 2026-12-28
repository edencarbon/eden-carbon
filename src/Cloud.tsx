import {useEffect,useRef,useState} from 'react'
import {ArrowRight,Check,LockKeyhole,Cloud,ShieldCheck,Unplug} from 'lucide-react'
import {api,change,go,refresh,useStateData,open,inProgress,current,route} from './client'
import {Button,Select,Row} from './ui'
import {tr} from './i18n'
import {CredentialActions,useCredentials} from './cloud/Credentials'
import {chatSettings} from './serviceLimits'
const providers=[
 {engine:'Anthropic',title:'Anthropic · Claude',host:'api.anthropic.com',list:'/v1/models',path:'/v1/messages'},
 {engine:'OpenAI',title:'OpenAI',host:'api.openai.com',list:'/v1/models',path:'/v1/responses'},
 {engine:'Gemini',title:'Google Gemini',host:'generativelanguage.googleapis.com',list:'/v1beta/models',path:'/v1beta/models/{model}:streamGenerateContent'},
 {engine:'OpenRouter',title:'OpenRouter',host:'openrouter.ai',list:'/api/v1/models/user',path:'/api/v1/chat/completions'},
 {engine:'Azure OpenAI',title:'Azure OpenAI',host:'*.openai.azure.com',list:'/openai/v1/models',path:'/openai/v1/responses'}
]
export default function CloudSetup(){
 const s=useStateData(),info=s.connection
 const [choice,choose]=useState(info?.engine||'Anthropic'),[model,M]=useState(''),[agreed,agree]=useState(false),[busy,B]=useState(false),[error,E]=useState('')
 const input=useRef<HTMLInputElement>(null),cancelled=useRef(false)
 const provider=providers.find(p=>p.engine===(info?.engine||choice))||providers[0]
 const azure=provider.engine==='Azure OpenAI'
 const [resource,setResource]=useState(info?.resource||'')
 const [deployment,setDeployment]=useState(azure?info?.model||'':'')
 const [reuse,setReuse]=useState(false),[stored,markStored]=useState(false)
 const name=(info?.resource||resource).trim().toLowerCase()
 const okResource=!azure||(!name.startsWith('xn--')&&/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(name))
 const okDeployment=!azure||/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(deployment.trim())
 const scope={project:s.project,engine:provider.engine,...(azure?{resource:name}:{})}
 const destination=azure&&okResource?name+'.openai.azure.com':provider.host
 const vault=useCredentials(scope,okResource&&(!info||!!info.cloud))
 const useSaved=reuse&&vault.saved===true
 const [filter,search]=useState('')
 const list=info?.models||[]
 const query=filter.trim().toLowerCase().split(/\s+/).filter(Boolean)
 const visible=query.length?list.filter(id=>query.every(q=>id.toLowerCase().includes(q))):list
 const target=(model&&list.includes(model)?model:'')||info?.model||list[0]||''
 // Filtering a catalog must never activate a different model implicitly.
 const selected=visible.includes(target)?target:''
 const same=!!info?.active&&selected===info.model
 const inFlight=!!info&&s.jobs.some(j=>j.spec.connection===info.id&&inProgress(j))
 const blocked=s.profile.offline||s.paused||s.stopped
 useEffect(()=>{M('');search('');agree(false)},[info?.id,blocked])
 function reset(){
  if(input.current)input.current.value=''
  M('');agree(false);setReuse(false);markStored(false);E('')
 }
 function changeProvider(engine:string){reset();choose(engine)}
 async function connect(){
  const key=useSaved?undefined:input.current?.value.trim()
  if(!agreed||blocked||busy||!okResource||!okDeployment)return
  if(!useSaved&&!key){E('Incolla la chiave qui');input.current?.focus();return}
  if(input.current)input.current.value=''
  B(true);E('');cancelled.current=false
  try{
   const session=await api<{id:string}>('connection.models',{...scope,...(azure?{deployment:deployment.trim()}:{}),
     ...(useSaved?{useSaved:true}:{key}),consent:true,authorized:true})
   // A disconnect may have arrived before the catalogue request registered.
   if(cancelled.current)await api('connection.disable',{project:s.project,id:session.id})
   else markStored(useSaved)
  }
  catch(e){if(!cancelled.current)E(String(e))}
  finally{try{await refresh()}finally{B(false)}}
 }
 async function use(){
  if(!info||!selected||blocked||(!same&&inFlight))return
  if(!same)await change('connection.use',{project:s.project,id:info.id,model:selected,consent:true})
  if(current().project===s.project&&route.get().view==='connections')go('chat')
 }
 const disable=async()=>{cancelled.current=true;reset();await change('connection.disable',{project:s.project,id:info?.id})}
 return <div className="twocol enginesplit cloudsetup">
 <section className="panel column">
 <div className="inline spread wrap"><h2>{tr('Con una chiave API')}</h2><small className="inline"><LockKeyhole size={17}/>{tr(vault.saved?'Chiave disponibile in Windows':'Solo per questa sessione')}</small></div>
 {info&&!info.cloud?<p>{tr('Scollega il servizio corrente prima di continuare')}</p>:<>
 <div className="adaptergrid">{(info||busy?[provider]:providers).map(p=><Button className="devicechoice" key={p.engine} data-cloud-provider={p.engine} primary={provider===p} disabled={!!info||busy} aria-pressed={p===provider} onClick={()=>changeProvider(p.engine)}><Cloud size={21}/><span className="grow">{p.title}<small>{p===provider?destination:p.host}</small></span>{p===provider&&<Check size={18}/>}</Button>)}</div>
 {azure&&!info&&!busy&&<div className="azure-endpoint">
  <label>{tr('Nome risorsa Azure')}<input data-azure="resource" autoComplete="off" spellCheck={false} maxLength={63} placeholder="my-resource" value={resource}
    aria-invalid={!!resource&&!okResource} onChange={e=>{reset();setResource(e.target.value)}}/></label>
  {!blocked&&<label>{tr('Nome del deployment')}<input data-azure="deployment" autoComplete="off" spellCheck={false} maxLength={64} placeholder="chat-prod" value={deployment}
    aria-invalid={!!deployment&&!okDeployment} onChange={e=>{agree(false);E('');setDeployment(e.target.value)}}/></label>}
  {resource&&!okResource&&<small role="alert">{tr('Nome risorsa Azure non valido. Usa solo il nome prima di .openai.azure.com.')}</small>}
  {deployment&&!okDeployment&&<small role="alert">{tr('Nome del deployment Azure non valido.')}</small>}
 </div>}
 {blocked?<div className="column"><p>{tr('Le connessioni sono sospese.')}</p><Button onClick={()=>open('profile')}>{tr('Profilo locale')}</Button></div>:!info&&!busy?<div className="column">
 {vault.saved&&<label className="check"><input type="checkbox" data-vault="reuse" checked={useSaved} onChange={e=>{reset();setReuse(e.target.checked)}}/>{tr('Usa la chiave salvata per questo progetto')}</label>}
 {!useSaved&&<><label>{tr('Chiave API')}<input type="password" autoComplete="off" spellCheck={false} ref={input} placeholder={tr('Incolla la chiave qui')} maxLength={4096}/></label>
 <small>{tr('La chiave resta in memoria fino alla disconnessione o alla chiusura. EDEN non la salva nei progetti.')}</small></>}
 <label className="check"><input type="checkbox" checked={agreed} onChange={e=>agree(e.target.checked)}/>{tr('Sono autorizzato a usare questa API e accetto i termini del fornitore.')}</label>
 {provider.engine==='Anthropic'&&<small>{tr('Per API Anthropic autorizzate alle condizioni commerciali. Non accede agli account Claude.ai.')}</small>}
 <p>{tr('Questa operazione invia la chiave al fornitore per elencare i modelli. Nessun messaggio viene inviato.')}</p>
 <Button primary disabled={!agreed||!okResource||!okDeployment} onClick={connect}>{tr(azure?'Verifica accesso':'Carica modelli')}<ArrowRight size={17}/></Button>
 </div>:busy||info?.pending?<p role="status">{tr('Lettura del catalogo…')}</p>:<>
 <div className="inline wrap"><ShieldCheck size={19}/><strong>{tr('Catalogo ricevuto')}</strong><small>{info?.models?.length} · {info?.latency} ms</small></div>
 {list.length>10&&<label>{tr('Cerca nel catalogo API')}<input type="search" autoComplete="off" spellCheck={false} value={filter} onChange={e=>search(e.target.value)}/></label>}
 <label>{tr('Modello')}<Select label={tr('Modello API')} disabled={!visible.length}
  items={selected?visible:[['',tr(visible.length?'Scegli un modello':'Nessun risultato')],...visible]} value={selected} onChange={M}/></label>
 <small>{tr('Il fornitore confermerà la compatibilità con la chat alla prima richiesta. Potrebbero esserci costi.')}</small>
 {inFlight&&!same&&<small role="status">{tr('Completa o interrompi le richieste del servizio prima di cambiare modello')}</small>}
 <Button primary disabled={!selected||(!same&&inFlight)} onClick={use}>{same?tr('Apri chat'):tr('Usa nella chat')}<ArrowRight size={17}/></Button>
 </>}
 {error&&<div role="alert" className="callout">{tr(error)}</div>}
 {!busy&&!info?.pending&&<CredentialActions key={vault.tag+':'+(info?.id||'')} credentials={vault} host={destination}
  session={info?.id} showSave={!!info&&!stored&&!blocked}
  onChange={saved=>{reset();markStored(saved)}}/>}
 </>}
 {(info||busy)&&<Button onClick={disable}><Unplug size={18}/>{tr('Scollega servizio')}</Button>}
 </section>
 <aside className="panel column"><h2>{tr('Prima di inviare')}</h2>
 <p>{tr('Stai parlando con un sistema di IA. Può commettere errori. Non condividere segreti o dati personali.')}</p>
 <div className="rows"><Row label={tr('Servizio')}>{provider.engine}</Row><Row label={tr('Destinazione')}>{destination}</Row>
 <Row label={tr('Elenco modelli')}>GET {provider.list}</Row><Row label={tr('Chat')}>POST {provider.path.replace('{model}',selected||'{'+tr('Modello')+'}')}</Row><Row label={tr('Risposta massima')} onClick={same&&info?.cloud?()=>open('settings'):undefined}>{same&&info?.cloud?chatSettings(s).limit:s.settings.limit} token</Row></div>
 {provider.engine==='OpenRouter'&&<p>{tr('OpenRouter inoltra il testo a un fornitore del modello scelto. EDEN disattiva i tentativi su altri fornitori.')}</p>}
 {azure&&<p>{tr('Il controllo verifica l’accesso al catalogo Azure. Il deployment inserito viene provato solo al primo invio confermato.')}</p>}
 <p className="muted">{tr('Controlla testo e allegati in anteprima. I costi e la conservazione dei dati dipendono dal servizio.')}</p>
 {(!info?.active||same)&&!busy&&!info?.pending&&<Button onClick={()=>go('settings','chat')}>{tr('Chat e risposte')}</Button>}
 </aside></div>
}
