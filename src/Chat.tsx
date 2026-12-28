import {Proposal,tool} from './assistant/Proposal'
import {userAction,receipt,acceptsTools,target as receiptTarget,type Receipt} from './assistant/logic'
import {refresh} from './client'
import { labeledModels } from './model-library/labels'
import { knownIssue, sameLibrary, useInventory } from './model-library/checks'
import { fileIssue } from './model-library/logic'
import { isVoiceTurn } from './liveview/jobs'
import { ChatAttachments, type VisionAction } from './desktop/vision/ChatVision'
import {tr,localTitle,regional} from './i18n'
import {memo,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Waypoints,PanelRightOpen,PanelRightClose,ArrowUp,Plus,AtSign,Slash,Square,Pencil,Copy,FileText,CalendarClock,History,MessagesSquare,AlertCircle,RotateCcw,ArrowRight,MessageSquare,UserRound,Notebook,Layers,LoaderCircle,X,MoreHorizontal,Save,Download,Star} from 'lucide-react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {MainActions,ConfigBar,ProjectRows} from './controls'
import {ModelSetup} from './ModelSetup'
import {useChatViewport} from './useChatViewport'
import {api,change,go,open,notify,getChat,getModel,useStateData,chunks,activeChat,action,attempt,current,route,fail,kilo,date,formatBytes,statusLabel,selectChat,writeDraft} from './client'
import {Button,Mark,Empty,Dialog,SearchBox,Help} from './ui'
import {ChatShelf} from './chat-layout/ChatShelf'
import {useDetails} from './chat-layout/useDetails'
import {queueDisplayChange} from './ViewControls'
import {MemoryButton} from './model-memory'
import {ChatDestination,checkTarget,chooseChatModel,regenerateLocal,reviewLocalSend} from './model-memory/chatChoice'
import {acceptChoice,confirmedFields,pendingSwitch,type Switch} from './model-memory/chatSession'
import {useManaged} from './managed/useManaged'
import {Maximize2,Minimize2,PanelLeftClose,PanelLeftOpen} from 'lucide-react'
import {searchCommands,runCommand,exportChat,serviceAction} from './registry'
import type {CommandItem} from './registry'
import type {Message,Ref,State} from './types'
import {beforeShortcut,triggerAt} from './triggers'
import {NocaCommand} from './noca/NocaCommand'
import {CommandHelp} from './noca/CommandHelp'
import {cardRoute,takeControl,type NocaControl} from './noca/command'
import {Blocks,Plug,Terminal,Package} from 'lucide-react'
import ChatTools from './ChatTools'
import ContextSummary from './chatcontext'
import {chatSettings,matchesPreview,settingsTarget} from './serviceLimits'
import {EditRequest,RecoveryDialog,useRecovery} from './chatrecovery'
import {recoverable,recoveryArgs,referenceName,sameRecovery,type Recovery} from './chatrecovery/logic'
import {commandRoute,draftShortcut,type Opening} from './launch/intent'
import {openDraft} from './launch/open'
import {draftIssue} from './routines/handoff'
import SendDraft from './routines/SendDraft'
import {useManagedMedia} from './managed/media'
import {RecallButton} from './recall'
import {appendQuote} from './recall/model'
import {ChatVoice} from './voice/ChatVoice'
import {ReadReply,type Reading} from './voice/ReadReply'
import {Volume2} from 'lucide-react'
import {appendDictation,type VoiceMode} from './voice/call'
export function RichText({text}:{text:string}){
 return <div className="markdown"><Markdown remarkPlugins={[remarkGfm]} components={{
  img:({alt})=><span className="muted">{alt||tr("Immagine esterna non caricata")}</span>,
  a:({children,href})=><button type="button" className="link" title={tr("Copia indirizzo, senza aprirlo")} onClick={()=>{if(href)void navigator.clipboard.writeText(href).then(()=>notify('Indirizzo copiato'))}}>{children}</button>,
  pre:({children})=><pre>{children}</pre>
 }}>{text}</Markdown></div>
}
function ResponseMetrics({meta:m}:{meta:Message['meta']}){
 const number=(n?:number)=>n?.toLocaleString(regional())??'—'
 const count=(n?:number)=>tr('{count} token',{count:number(n)})
 if(m.external){
  const show=()=>open('help',{
    title:tr('Risposta del servizio'),
    text:[m.backend,m.model,
     m.ttft!=null&&tr('Primo testo dopo {first} ms · Durata {total} ms.',{first:number(m.ttft),total:number(m.duration)}),
     tr('Token comunicati dal servizio · input {input} · output {output}',{input:number(m.prompt),output:number(m.output)}),
     (!!m.cacheRead||!!m.cacheWrite)&&tr('Token della cache · lettura {read} · scrittura {write}',{read:number(m.cacheRead),write:number(m.cacheWrite)}),
     m.partialUsage&&tr('La ricezione si è interrotta. Il conteggio finale potrebbe essere diverso.'),
     m.estimated?tr('Stima per il budget della chat · {count} token',{count:number(m.budgetTokens??m.total)}):tr('Consumo comunicato dal servizio.'),
     m.cloud&&tr('Costo API')+' · '+tr('Non disponibile')
    ].filter(Boolean).join(' · ')
  })
  return <Button className="plain small" hint={tr('Metriche della risposta del servizio')} onClick={show}>{[m.backend,m.estimated?tr('Stima'):'',count(m.budgetTokens??m.total)].filter(Boolean).join(' · ')}</Button>
 }
 if(m.total==null)return null
 const show=()=>open('help',{
  title:tr('Metriche locali'),
  text:(m.backend||tr('Locale'))+' · '+tr('Input {input} token · Output {output} token · Avvio motore {load} ms · Primo token dopo la richiesta {first} ms · Durata totale {duration} ms. I tempi dipendono dal modello e dal carico del PC.',{
    input:number(m.prompt),output:number(m.output),load:number(m.loadMs),first:number(m.ttft),duration:number(m.duration)
  })
 })
 return <Button className="plain small" hint={tr('Metriche di questa risposta')} onClick={show}>
  {m.backend?m.backend+' · ':''}{count(m.output)}{m.tps!=null?' · '+m.tps.toLocaleString(regional(),{minimumFractionDigits:1,maximumFractionDigits:1})+' '+tr('Token/s'):''}
 </Button>
}
const Bubble=memo(function Bubble({m,last,recover,read,grant,dismiss}:{grant?:Receipt;dismiss:()=>void;m:Message;last:boolean;recover?:()=>void;read?:(item:Reading)=>void}){
 const s=useStateData(),outputs=chunks.use()
 const [share,setShare]=useState(false)
 const job=s.jobs.find(j=>j.spec.message===m.id)
 if(m.role==='user')return <article className="bubble user"><div>{m.text}</div>{m.meta.refs?.map(a=><small key={a.id}><bdi>{referenceName(a.name)}</bdi></small>)}{recover&&<EditRequest open={recover}/>}</article>
 const generating=['queued','streaming'].includes(m.status)
 const output=(generating&&job&&outputs[job.id])||m.text
 return <article className="bubble assistant">
 <div className="author"><Mark size={23}/>EDEN Carbon{generating&&<span className="muted loading"><LoaderCircle size={16} className="spin"/>{m.status==='queued'&&!output?tr("Preparazione…"):tr("Generazione…")}</span>}</div>
  {generating?<div className="stream">{/^\s*EDEN(?::|$)/.test(output)?tr('Scelta dello strumento…'):output}<span className="cursor"/></div>:
   m.status==='done'&&tool(m.meta.edenTool)?<>
     <small>{tr('Proposta di EDEN')} · {tr(tool(m.meta.edenTool)!.name)}</small>
     {last&&grant&&<Proposal key={grant.id} message={m} grant={grant} dismiss={dismiss}/>}
   </>:output&&<RichText text={output}/>}
 {m.status!=='done'&&!generating&&<p className="callout"><AlertCircle size={18}/>{m.meta.reason?tr(m.meta.reason):statusLabel(m.status)}</p>}
 {m.meta.finish==='length'&&<small>{tr("Raggiunto il limite della risposta. Puoi aumentarlo da Limiti.")}</small>}
 {m.meta.skipped? <small>{tr('Messaggi precedenti esclusi dal contesto · {count}. Gli originali restano salvati.',{count:m.meta.skipped})}</small>:null}
 {!generating&&<div className="actions wrap answer-actions">
  {output&&!tool(m.meta.edenTool)&&<>{m.status==='done'&&<Button className="icon" data-read-reply="" label={tr('Leggi risposta')} disabled={!read||s.stopped||s.paused}
 onClick={e=>{
  // Use the rendered text, without Markdown markers, hidden link targets
  // or other messages. The first click only lists local voices.
  const text=e.currentTarget.closest('article')?.querySelector<HTMLElement>('.markdown')?.innerText.trim()
  if(text)read?.({message:m.id,source:output,text})
  else notify('Questa risposta non contiene testo da leggere.',true)
 }}><Volume2 size={17} aria-hidden/></Button>}
 <Button onClick={()=>open('saveNote',{text:output,title:getChat(s).title})}>{tr("Salva nota")}</Button>
 {m.status==='done'&&<Button className="answer-reuse" onClick={()=>setShare(true)}><ArrowRight size={16}/>{tr('Apri come bozza')}</Button>}
 {s.profile.mode==='advanced'&&<Button onClick={()=>open('delegate',{prompt:output,refs:s.messages[s.messages.indexOf(m)-1]?.meta.refs})}>{tr("Delega")}</Button>}
 <Button onClick={async()=>{await navigator.clipboard.writeText(output);notify('Risposta copiata')}}>{tr("Copia")}</Button></>}
 {last&&!s.connection?.active&&!m.meta.external&&!job?.spec.connection&&m.status!=='paused'&&<Button className="icon" label={tr("Rigenera risposta")} onClick={()=>regenerateLocal(s,m.id)}><RotateCcw size={18}/></Button>}
 {(s.profile.mode==='advanced'||m.meta.cloud)&&<ResponseMetrics meta={m.meta}/>}
 </div>}
 {share && m.status==='done' && output && <SendDraft key={m.id} project={s.project}
    text={output} choices={['automations','image','video','chat','note','coordinator','skills','plugins','mcp']} untrusted
    validateSource={()=>!!current()?.messages.some(row=>row.id===m.id && row.role===m.role && row.status==='done' && row.text===output)}
    close={()=>setShare(false)}/>}
 </article>
})
type Suggestion={id:string;name:string;icon:React.ElementType;category:string;command?:CommandItem;ref?:Ref;local?:boolean;run?:()=>unknown}
function refsOf(s:State):Suggestion[]{
 const link=s.connection?.active?s.connection:null
 const provider:Suggestion=link
  ?{id:'provider',name:'Provider · '+link.engine+' · '+link.model,icon:Plug,category:'Servizio',
    ref:{type:'provider',id:link.id,name:link.engine+' · '+link.model,model:link.model}}
  :{id:'provider',name:'Provider · '+tr('Connessioni'),icon:Plug,category:'Servizio',run:()=>go('connections')}
 return [
 provider,
 ...s.notes.filter(n=>!n.archived&&!n.excluded).map(n=>({id:n.id,name:n.title,icon:Notebook,category:'Nota',ref:{id:n.id,name:n.title,type:'note' as const}})),
 ...s.assets.filter(a=>a.kind==='text').map(a=>({id:a.id,name:a.name,icon:FileText,category:'File',ref:{id:a.id,name:a.name,type:'file' as const}})),
 ...s.chats.filter(c=>c.id!==s.chat).map(c=>({id:c.id,name:c.title,icon:MessagesSquare,category:'Chat',ref:{id:c.id,name:c.title,type:'chat' as const}})),
 ...labeledModels(s.models).map(m=>({id:m.id,name:m.name,icon:Layers,category:'Usa nella chat',local:true})),
 ...s.objects.filter(o=>['agent','flow'].includes(o.kind)).map(o=>({id:o.id,name:o.name,icon:UserRound,category:o.kind==='flow'?'Flusso':'Agente',run:()=>o.kind==='flow'?go('nodes',o.id):open('delegate',{agent:o.id})}))
 ]
}
// Deliberately window-local. Never persist chat text or grants as preferences.
const toolsOff=new Set<string>()
type ToolSettings={enabled:boolean;toggle:(v:boolean)=>void;onReceipt:(value?:Receipt)=>void;onEligible:(v:boolean)=>void}
function returnToMessage(el:HTMLTextAreaElement|null|undefined,page:ReturnType<typeof route.get>,s:State){
 if(!el)return
 requestAnimationFrame(()=>{
  const now=current()
  if(route.get()!==page||!el.isConnected||now?.profile.id!==s.profile.id||now.chat!==s.chat||now.project!==s.project||
     document.hidden||document.activeElement!==document.body||document.querySelector('dialog[open]'))return
  el.focus({preventScroll:true})
 })
}
export async function loadText(file:File){
 if(file.size>1_000_000)throw Error('Scegli un file di testo entro 1 MB')
 const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
 if(!text.trim()||text.includes('\0'))throw Error('Il file è vuoto o non contiene testo UTF-8')
 return text
}
export function Composer({recovery,closeRecovery,voiceStage,onVoice,assistant}:{assistant:ToolSettings;recovery?:Recovery;closeRecovery:()=>void;voiceStage:React.RefObject<HTMLDivElement|null>;onVoice:(active:boolean)=>void}){
 const s=useStateData(),chat=getChat(s)
 const [text,T]=useState(chat.draft),[refs,R]=useState<Ref[]>(chat.refs||[]),[trigger,setTrigger]=useState<ReturnType<typeof triggerAt>>(null),[index,I]=useState(0),[busy,B]=useState(false),[attachment,A]=useState(false)
 const input=useRef<HTMLTextAreaElement>(null),file=useRef<HTMLInputElement>(null),menu=useRef<HTMLDivElement>(null),sending=useRef(false),timer=useRef(0)
 const key=useRef({chat:s.chat,project:s.project})
 const reviewing=useRef(recovery),attaching=useRef(0)
 const voiceLock=useRef(false),composing=useRef(false)
 const [voiceLive,setVoiceLive]=useState(false),[adding,setAdding]=useState(false)
 useLayoutEffect(()=>{reviewing.current=recovery;return ()=>{reviewing.current=undefined}},[recovery])
 const latest=useRef({text,refs}),dirty=useRef(false),tail=useRef(Promise.resolve()),priorText=useRef('')
 const caret=useRef<{node:HTMLTextAreaElement;value:string;offset:number}|null>(null)
 const theRoute=route.use()
 const [guide,setGuide]=useState<typeof latest.current>()
 const guideFocus=useRef<{el:HTMLTextAreaElement;draft:typeof latest.current;page:typeof theRoute}|null>(null)
 // Restore focus with the dialog close. A later animation frame could undo
 // the user's next selection and append the new command to the old one.
 useEffect(()=>{
   const target=guideFocus.current
   guideFocus.current=null
   if(!target||guide||target.page!==route.get()||input.current!==target.el||
      !target.el.isConnected||latest.current!==target.draft||document.querySelector('dialog[open]'))return
   const el=target.el
   if(document.activeElement!==el&&document.activeElement!==document.body&&
      !document.activeElement?.hasAttribute('data-chat-noca-help'))return
   el.focus({preventScroll:true})
   el.setSelectionRange(el.value.length,el.value.length)
 },[guide])
 useLayoutEffect(()=>setGuide(undefined),[theRoute,s.profile.id,s.profile.locale,s.project,s.chat])
 const [card,setCard]=useState<{page:typeof theRoute;profile:string;control:NocaControl}>()
 useEffect(()=>{
   let live=true
   // Navigation and its one-use handoff complete in the same event. Wait
   // until the composer is mounted before claiming the in-memory request.
   queueMicrotask(()=>{
     if(!live||route.get()!==theRoute)return
     const control=theRoute.target===cardRoute?takeControl(theRoute,s):undefined
     setCard(control?{page:theRoute,profile:s.profile.id,control}:undefined)
   })
   return()=>{live=false}
 },[theRoute,s.profile.id,s.project,s.chat])
 const linked=s.connection?.active?s.connection:null
 const requestSettings=chatSettings(s),requestScope=settingsTarget(s).key
 const managed=!!linked?.managed&&!linked.cloud
 const suspended=managed&&(s.paused||s.stopped)
 const inventory=useInventory(s)
 const problem=!linked&&getModel(s)&&fileIssue(inventory,s.settings.model)
 const active=activeChat(s),model=linked||(!problem&&getModel(s))
 const resume=active?.status==='paused'&&!isVoiceTurn(active)
 const [tools,showTools]=useState(false)
 const [fileMenu,showFiles]=useState(false)
 const [transfer,reviewTransfer]=useState<{kind:Opening,text:string}>()
 const [plain,asText]=useState(false)
 const eligible=requestSettings.task==='Chat'&&!refs.length
 useLayoutEffect(()=>assistant.onEligible(eligible),[eligible,assistant.onEligible])
 const allow=assistant.enabled&&!plain&&eligible
 const mapped=allow?userAction(text):undefined
 const shortcut=draftShortcut(mapped??text)
 const service=serviceAction(mapped??text)
 const asTool=!!mapped&&!!(service||shortcut)
 // A local control already owns this turn's review area. Never stack a
 // second proposal over its confirmation or a plan the user is editing.
 const enableGuide=allow&&!mapped&&card?.page!==theRoute&&acceptsTools(text)&&requestSettings.context>=1024
 const guideArgs=enableGuide?{edenTools:true}:{}
 const emptyDraft=!voiceLive&&!text&&!refs.length&&!busy&&!active&&!service&&!card&&!trigger&&!attachment&&!recovery&&!tools&&!fileMenu
 const guideAllowed=!!service?.noca||emptyDraft
 const providerToken=/^\s*@provider(?=\s|$)\s*/iu.exec(text)
 const pin=refs.find(r=>r.type==='provider')
 const stalePin=!!pin&&(!linked||pin.id!==linked.id||pin.model!==linked.model)
 const files=refs.filter(r=>r.type!=='provider')
 const shortcutLabel=service?tr(service.command.name):providerToken?tr('Servizio'):shortcut?tr(shortcut.kind==='automations'?'Prepara il piano':shortcut.kind==='video'?'Genera video':'Genera immagine'):''
 const [withHistory,H]=useState(false)
 const [preview,setPreview]=useState<{text:string;digest:string;bytes:number;reserve?:number;connection:string;edenTools?:boolean}|null>(null)
 // Changing service also clears any decision to include earlier messages.
 // Invalidate a pending preview on edits, navigation or a session change,
 // even if the user later returns to exactly the same selection.
 const reviewEpoch=useRef(0)
 useLayoutEffect(()=>{H(false)},[linked?.id,s.chat,s.project])
 useLayoutEffect(()=>{
   setPreview(null)
   return ()=>{reviewEpoch.current++}
  },[assistant.enabled,plain,requestScope,managed,suspended,requestSettings.limit,requestSettings.context,requestSettings.temperature,requestSettings.budget,text,refs,withHistory])
 const items:Suggestion[]=trigger?(trigger.mode==='/'?searchCommands(s,'/'+trigger.search,s.profile.mode!=='advanced').map(c=>({id:c.id,name:tr(c.name),icon:c.icon,category:c.usage||tr(c.example||c.category),command:c})):refsOf(s).filter(r=>r.name.toLowerCase().includes(trigger.search.toLowerCase()))).slice(0,60):[]
 function persist(){
  window.clearTimeout(timer.current)
  // Keep goals, local controls and invalid command arguments out of drafts.
  if(!dirty.current||serviceAction(latest.current.text))return tail.current
  const draft={...key.current,...latest.current};dirty.current=false
  tail.current=writeDraft(draft).catch(e=>{dirty.current=true;fail(e)})
  return tail.current
 }
 function update(value:string,r:Ref[],pos=value.length,menuOpen=true){
  if(voiceLock.current)return
  // A local command skips autosave. Flush the last ordinary edit first,
  // including an explicit clear within the 200 ms debounce interval.
  if(plain)asText(false)
   if(dirty.current&&value.trimStart().startsWith('/')&&!latest.current.text.trimStart().startsWith('/'))void persist()
  priorText.current=beforeShortcut(latest.current.text,value,priorText.current)
  T(value);R(r);latest.current={text:value,refs:r};dirty.current=true
  window.clearTimeout(timer.current);timer.current=window.setTimeout(persist,200)
  I(0);setTrigger(menuOpen?triggerAt(value,pos):null)
 }
 function addRef(a:Ref){
  if(voiceLock.current)return
  const v=latest.current
  if(a.type==='provider'&&v.refs.some(x=>x.type==='provider'))return notify('Riferimento già presente')
  if(v.refs.some(x=>x.id===a.id)){notify('Riferimento già presente');return}
  if(v.refs.length>=12)return notify('Puoi aggiungere fino a 12 riferimenti',true)
  update(v.text,[...v.refs,a],0,false)
 }
 useEffect(()=>{
  const flush=()=>{void persist()}
  window.addEventListener('blur',flush);window.addEventListener('beforeunload',flush)
  return ()=>{flush();window.removeEventListener('blur',flush);window.removeEventListener('beforeunload',flush)}
 },[])
 useEffect(()=>{
  if(theRoute.target==='attach'){A(true);file.current?.click()}
  else if(theRoute.target==='refs'){insert('@')}
  else if(theRoute.target?.startsWith('note:')){
   const n=current().notes.find(n=>n.id===theRoute.target!.slice(5));if(n)addRef({type:'note',id:n.id,name:n.title})
  }
  input.current?.focus({preventScroll:true})
 },[theRoute])
 useLayoutEffect(()=>{const el=input.current;if(el){el.style.height='auto';el.style.height=Math.min(el.scrollHeight,160)+'px'}},[text])
 // Set the caret only as React commits this completion. A frame callback
 // can instead collapse the user's next selection just before they paste.
 useLayoutEffect(()=>{
   const next=caret.current
   if(!next)return
   caret.current=null
   const el=input.current
   if(!el||el!==next.node||el.value!==next.value||latest.current.text!==next.value)return
   if(document.activeElement!==el&&document.activeElement!==document.body)return
   el.focus({preventScroll:true})
   el.setSelectionRange(next.offset,next.offset)
 },[text,refs,trigger])
 useEffect(()=>{menu.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})},[index,trigger])
 function insert(mode:string){
  if(voiceLock.current)return
  const el=input.current!;el.focus();const start=el.selectionStart,end=el.selectionEnd
  const t=triggerAt(text,start),pos=t?.start??start
  const prefix=text.slice(0,pos)+(pos&&!/\s/.test(text[pos-1])?' ':'')+mode
  const value=prefix+text.slice(end)
  caret.current={node:el,value,offset:prefix.length}
  update(value,refs,prefix.length)
 }
 async function openVision(action:VisionAction){
  if(sending.current||voiceLock.current||attaching.current||service)return
  const owner=key.current,draft=latest.current
  sending.current=true;B(true)
  try{
   setTrigger(null)
   await persist()
   if(current().project!==owner.project||current().chat!==owner.chat||current().profile.id!==s.profile.id||
      route.get()!==theRoute||latest.current!==draft||dirty.current||!input.current?.isConnected)return
   showTools(false);showFiles(false)
   if(action==='setup')go('components','vision')
   else go('desktop',action==='ocr'?undefined:action)
  }finally{sending.current=false;B(false)}
 }
 async function transferDraft(offer:{kind:Opening,text:string}){
  if(sending.current||voiceLock.current)return
  const owner=key.current
  const draft=latest.current
  sending.current=true;B(true)
  try {
   setTrigger(null)
   await persist()
   if(current().project!==owner.project||current().chat!==owner.chat||route.get()!==theRoute||latest.current!==draft||dirty.current)return
   if(offer.text.trim()&&draftIssue(offer.kind,offer.text))reviewTransfer(offer)
   else openDraft(offer.kind,owner.project,offer.text)
  } finally {sending.current=false;B(false)}
 }
 function finishGuide(example?:string){
  setGuide(undefined)
  const el=input.current,now=current()
  if(!el||!guide||guide!==latest.current||!guideAllowed||sending.current||route.get()!==theRoute||
    now.profile.id!==s.profile.id||now.profile.locale!==s.profile.locale||now.project!==s.project||now.chat!==s.chat)return
  if(example!==undefined){
   // Reject anything that would fall through to a model or the draft store.
   const local=serviceAction(example)
   if(!local||local.extra||!(local.noca||['componenti','stop'].includes(local.command.id)))return
   update(example,guide.refs,example.length,false)
  }
  guideFocus.current={el,draft:latest.current,page:theRoute}
 }
 async function runService(selected?:CommandItem){
  if(!service||sending.current||voiceLock.current)return
  if(service.extra&&!(service.noca&&selected?.usage))return notify(service.issue!,true)
  const command=selected??service.command
  const owner=key.current
  const profile=s.profile.id
  if(route.get()!==theRoute||current().profile.id!==profile||current().chat!==owner.chat||current().project!==owner.project)return
  if(service.noca&&command.id==='noca-help'){
   setTrigger(null);setGuide(latest.current)
   return
  }
  sending.current=true;B(true)
  try{
   const before=latest.current
   const restore=!asTool&&(service.noca||command.example)?priorText.current:''
   assistant.onReceipt()
   update(restore,refs,restore.length,false)
   const draft=latest.current
   await persist()
   if(latest.current!==draft||current().profile.id!==profile||current().chat!==owner.chat||current().project!==owner.project||route.get()!==theRoute)return
   if(dirty.current){
    // Saving the cleared draft failed. Keep the original request in this
    // composer for retry, without navigating or issuing the action.
    const el=input.current
    if(asTool&&el?.isConnected&&!voiceLock.current){
     latest.current=before;T(before.text);R(before.refs)
     caret.current={node:el,value:before.text,offset:before.text.length}
    }
    return
   }
   await runCommand(command)
  }finally{sending.current=false;B(false)}
 }
 async function pick(x:Suggestion){
  if(!trigger||sending.current||voiceLock.current)return
  if(service?.noca&&x.command)return runService(x.command)
  if(service&&(service.extra||service.command.id===x.command?.id))return runService()
  const before=text.slice(0,trigger.start),after=text.slice(trigger.end)
  if(x.local){
   const draft=latest.current
   const same=()=>!voiceLock.current&&!sending.current&&latest.current===draft&&route.get()===theRoute&&
     sameLibrary(s,current())&&current().project===s.project&&current().chat===s.chat
   if(fileIssue(inventory,x.id)){
    await persist()
    if(!dirty.current&&same())go('hub','installed:'+x.id)
    return
   }
   return chooseChatModel(s,x.id,async()=>{
    if(!same())throw Error(tr('La selezione è cambiata. Scegli di nuovo il modello.'))
    await change('model.use',{id:x.id})
    // Cancel and failed selections must leave the entire input untouched.
    if(!same()||current().connection?.active||getModel(current())?.id!==x.id)return false
    const value=before+after
    if(input.current)caret.current={node:input.current,value,offset:trigger.start}
    update(value,refs,trigger.start,false)
    await persist()
   },true)
  }
  const kind=x.command&&commandRoute(x.command.id)
  if(kind&&!x.command?.disabled){
   const value=!before.trim()?after.replace(/^[ \t]+/,''):!after?before.replace(/[ \t]$/,''):before+after
   return transferDraft({kind,text:value})
  }
  const v=x.command?.example&&priorText.current?priorText.current:before+after
  if(input.current)caret.current={node:input.current,value:v,offset:trigger.start}
  update(v,refs,trigger.start,false)
  if(x.ref)addRef(x.ref)
  else if(x.command||x.run){
   const draft=latest.current
   await persist()
   if(dirty.current||latest.current!==draft||current().chat!==key.current.chat||current().project!==key.current.project||route.get()!==theRoute)return
   if(x.command?.id==='file')file.current?.click()
   else if(x.command)await runCommand(x.command)
   else await x.run?.()
  }
 }
 async function send(approved=false,confirmed?:Switch):Promise<void>{
  if(sending.current||voiceLock.current||attaching.current)return
  if(service)return runService()
  if(active)return
  if(providerToken){
   const provider=refsOf(s).find(it=>it.id==='provider')!
   if(!provider.ref){await persist();if(route.get()===theRoute)go('connections');return}
   if(stalePin)return notify('Il servizio è cambiato. Rimuovi il riferimento per sceglierne un altro.',true)
   update(text.slice(providerToken[0].length),refs,0,false)
   if(!pin)addRef(provider.ref)
   return
  }
  if(!approved&&shortcut)return transferDraft(shortcut)
  if(suspended)return notify('Riprendi la coda prima di inviare la richiesta a Basalt.',true)
  if(stalePin)return notify('Il servizio è cambiato. Rimuovi il riferimento per sceglierne un altro.',true)
  if(!model){
   await persist()
   if(!dirty.current&&route.get()===theRoute&&sameLibrary(s,current())&&
      current().chat===key.current.chat&&current().project===key.current.project&&
      !current().connection?.active&&current().settings.model===s.settings.model)
    go('hub',problem?'installed:'+s.settings.model:undefined)
   return
  }
  if(!text.trim()){input.current?.focus();return}
  if(!linked&&s.managedBusy){
   await persist()
   const now=current()
   if(route.get()===theRoute&&now.chat===s.chat&&now.project===s.project&&now.managedBusy&&!now.connection?.active)
    open('modelMemory')
   return
  }
  const pending=pendingSwitch(s)
  if(!linked&&pending&&pending!==confirmed){
   const draft=latest.current
   return reviewLocalSend(s,pending,false,async()=>{
    if(draft!==latest.current||voiceLock.current||sending.current||attaching.current)
     throw Error(tr('La selezione è cambiata. Scegli di nuovo il modello.'))
    await send(false,pending)
   })
  }
  const epoch=reviewEpoch.current
  sending.current=true;B(true)
  try{
   await persist()
   if(epoch!==reviewEpoch.current)return
   if(!linked){
    checkTarget(s)
    if(route.get()!==theRoute||pendingSwitch(current())!==confirmed||!getModel(current())||knownIssue(current(),s.settings.model))
     throw Error(tr('La selezione è cambiata. Scegli di nuovo il modello.'))
   }
   if(managed&&(current().paused||current().stopped||!current().connection?.managed||current().connection?.id!==linked?.id))return
   if(linked&&!matchesPreview(s,current()))throw Error('Servizio cambiato. Riapri la richiesta.')
   if(linked&&!approved){
     const result=await api<{text:string;digest:string;bytes:number;reserve?:number}>('connection.preview',{...key.current,text,refs,...guideArgs,connection:linked.id,history:(!!linked.cloud||managed)&&withHistory})
     if(epoch!==reviewEpoch.current||!matchesPreview(s,current()))return
     setPreview({...result,connection:linked.id})
     return
   }
   if(approved&&(!preview||preview.connection!==linked?.id))throw Error('Servizio cambiato. Riapri la richiesta.')
    // Once the native queue has accepted a message, a failed snapshot must
    // never turn a retry of the refresh into a second model submission.
    const queued=await api<{id:string;message:string}>('chat.send',{...key.current,text,refs,...guideArgs,...confirmedFields(confirmed,s.settings.model),...(approved?{consent:true,history:(!!linked?.cloud||managed)&&withHistory,digest:preview?.digest,connection:linked?.id}:{})})
    assistant.onReceipt(enableGuide&&(!approved||preview?.edenTools===true)&&
      receiptTarget(current())===receiptTarget(s)&&route.get()===theRoute?receipt(s,theRoute,queued,Date.now()):undefined)
    asText(false)
    setPreview(null)
    H(false);T('');R([]);latest.current={text:'',refs:[]};dirty.current=false;setTrigger(null)
    try {await refresh()} catch {
     try {await refresh()} catch {notify('Richiesta ricevuta. Riapri la chat per controllare la risposta.',true)}
    }
    if(confirmed&&current()?.project===s.project&&current().chat===s.chat&&current().profile.id===s.profile.id)acceptChoice(current(),confirmed,s.settings.model)
  }finally{sending.current=false;B(false);requestAnimationFrame(()=>input.current?.focus())}
 }
 function stop(){if(active)return action('job.action',{id:active.id,action:resume?'resume':'cancel'})}
 function keyDown(e:React.KeyboardEvent<HTMLTextAreaElement>){
  if(e.nativeEvent.isComposing||voiceLock.current)return
  if(e.key==='Enter'&&!e.shiftKey&&e.repeat){e.preventDefault();return}
  if(trigger){
   if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();I((index+(e.key==='ArrowDown'?1:-1)+items.length)%Math.max(1,items.length));return}
   if(['Enter','Tab'].includes(e.key)&&!e.shiftKey&&items[index]){e.preventDefault();void attempt(()=>pick(items[index]));return}
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setTrigger(null);return}
  }
  if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void attempt(()=>send())}
 }
 async function attach(f:File){
  if(voiceLock.current||sending.current)return
  const destination=key.current
  const valid=()=>!voiceLock.current&&!sending.current&&input.current?.isConnected&&
   route.get()===theRoute&&current().project===destination.project&&current().chat===destination.chat&&
   current().profile.id===s.profile.id
  attaching.current++;setAdding(true)
  try{
   const content=await loadText(f)
   if(!valid())return
   const a=await api<Ref>('asset.add',{...destination,name:f.name,text:content})
   if(!valid())return
   addRef(a);A(false);input.current?.focus();notify('File allegato al progetto')
  }finally{
   attaching.current--
   if(!attaching.current)setAdding(false)
  }
 }
 async function restore(){
  const item=recovery,el=input.current,before=latest.current
  if(!item||!el||sending.current||voiceLock.current||preview||tools||transfer||before.text.length||before.refs.length)return false
  function valid(){
   const live=current()
   return !!item && !!el && el.isConnected && input.current===el && !el.value.length &&
    reviewing.current===item && route.get()===theRoute && latest.current===before &&
    !attaching.current && !activeChat(live) && sameRecovery(item,recoverable(live))
  }
  if(!valid())return false
  sending.current=true;B(true)
  try {
   // Serialize against any edit the user made before opening the dialog.
   await persist()
   if(!valid()||dirty.current)return false
   await api('draft',recoveryArgs(item))
   if(!valid()||dirty.current)return false
   // The conditional write is complete. Calling update() here would issue a
   // second, unconditional draft write and reopen the command menu.
   const restored={text:item.text,refs:[]}
   latest.current=restored
   T(restored.text);R(restored.refs);I(0);setTrigger(null);H(false);A(false)
   closeRecovery()
   requestAnimationFrame(()=>{
    if(input.current!==el||!el.isConnected||route.get()!==theRoute||latest.current!==restored||
       current().project!==item.project||current().chat!==item.chat||document.querySelector('dialog[open]'))return
    el.focus({preventScroll:true})
    el.setSelectionRange(el.value.length,el.value.length)
    el.scrollTop=el.scrollHeight
    el.scrollIntoView({block:'nearest'})
   })
   return true
  }finally{sending.current=false;B(false)}
 }
 const media=useManagedMedia(s,voiceLive||busy||!!active||!!preview||!!transfer||tools||!!recovery||!!service,()=>setTrigger(null))
 const voiceBlocked=busy||fileMenu||adding||!!preview||!!transfer||tools||!!recovery||!!service||!!trigger||!!guide||
  !!card||!!media.dialog||attachment&&!refs.length
 async function prepareVoice(mode:VoiceMode){
  const before=latest.current,el=input.current
  if(!el||voiceBlocked||voiceLock.current||sending.current||composing.current||attaching.current||
   reviewing.current||serviceAction(before.text)||mode==='call'&&(before.text||before.refs.length))return
  // A stale autosave, attachment callback, or change in another view must
  // never redirect speech or overwrite a draft, even across a remount.
  const unchanged=()=>{
   const now=current()
   if(!el.isConnected||input.current!==el||el.value!==before.text||latest.current!==before||
    dirty.current||sending.current||attaching.current||composing.current||reviewing.current||
    route.get()!==theRoute||now.project!==s.project||now.chat!==s.chat||
    now.profile.id!==s.profile.id||now.profile.locale!==s.profile.locale)return false
   const saved=getChat(now)
   return !!saved&&saved.draft===before.text&&Array.isArray(saved.refs)&&saved.refs.length===before.refs.length&&saved.refs.every((r,i)=>{
    const was=before.refs[i]
    return was.id===r.id&&was.type===r.type&&was.model===r.model&&was.name===r.name
   })
  }
  await persist()
  if(!unchanged()||activeChat(current()))return
  return unchanged
 }
 function voiceChanged(live:boolean){
  voiceLock.current=live
  setVoiceLive(live);onVoice(live)
  if(live){H(false);setTrigger(null);caret.current=null}
 }
 function dictate(transcript:string){
  const el=input.current,draft=latest.current
  if(!el?.isConnected||!document.hasFocus()||document.hidden||voiceLock.current)return
  const next=appendDictation(draft.text,transcript)
  if(!next)return notify('La frase non entra nella bozza. Prova con un testo più breve.',true)
  if(serviceAction(next)||draftShortcut(next)||/^\s*(?:\/|@provider\b)/i.test(next))
   return notify('Per eseguire un comando, scrivilo nella chat.',true)
  caret.current={node:el,value:next,offset:next.length}
  update(next,draft.refs,next.length,false)
 }
 const recall=(!linked||managed)&&!stalePin&&(!!s.notes.length||managed)&&<RecallButton
   disabled={voiceLive||busy||!!active||!!preview||!!transfer||tools||!!recovery||!!service||!!shortcut||!!providerToken||!!trigger}
   initialQuery={service?'':text} identity={JSON.stringify([linked?.id,linked?.model,s.settings.model])}
   insert={entry=>{
     const now=current(),connection=now.connection?.active?now.connection:null
     if(now.paused||now.stopped||now.project!==s.project||now.chat!==s.chat||route.get()!==theRoute||
       voiceLock.current||sending.current||latest.current.text!==text||connection?.id!==linked?.id||connection?.model!==linked?.model||
       connection&&(!connection.managed||connection.cloud)||now.settings.model!==s.settings.model)
       throw Error('La nota o il progetto è cambiato. Ripeti la ricerca.')
     const next=appendQuote(text,entry)
     update(next,latest.current.refs,next.length,false)
     requestAnimationFrame(()=>input.current?.focus())
   }}/>
 const connectionTag=linked&&<Button className="plain small connection-tag" onClick={()=>go('connections',managed?'managed':undefined)}><span>{tr(linked.engine)} · {linked.model} · {linked.cloud?tr('Servizio online'):managed?tr('Gestito da EDEN'):tr('Solo questo messaggio e gli allegati')}</span><ArrowRight size={15}/></Button>
 return <>
 {media.dialog}
 {guide&&guide===latest.current&&guideAllowed&&<CommandHelp close={()=>finishGuide()} insert={finishGuide}/>}
 {recovery&&<RecoveryDialog key={recovery.message} item={recovery} occupied={!!text.length||!!refs.length}
  close={closeRecovery} submit={restore}/>}
 <div className="composearea" onDragOver={e=>{e.preventDefault();if(voiceLock.current)e.dataTransfer.dropEffect='none'}} onDrop={e=>{e.preventDefault();if(voiceLock.current)return;const f=e.dataTransfer.files[0];if(f)void attempt(()=>attach(f))}}>
 {emptyDraft&&<div className="chat-launchers">
   <Button className="plain small" data-coordinator aria-haspopup="dialog" onClick={()=>open('coordinator')}>
     <Waypoints size={16}/>{tr('Coordina')}
   </Button>
   <Button className="plain small" data-chat-noca-help aria-haspopup="dialog" onClick={()=>setGuide(latest.current)}>
     <Terminal size={16}/>{tr('Comandi NOCA')}
   </Button>
   <Button className="plain small" onClick={()=>go('components')}><Package size={16}/>{tr('Componenti')}</Button>
 </div>}
 {card&&card.page===theRoute&&card.profile===s.profile.id&&<NocaCommand action={card.control.action} goal={card.control.goal} close={()=>{
   setCard(undefined)
   returnToMessage(input.current,theRoute,s)
 }}/>}
 {transfer&&<SendDraft project={s.project} text={transfer.text} choices={[transfer.kind]} close={()=>reviewTransfer(undefined)}
   validateSource={()=>current().project===s.project&&current().chat===s.chat}/>}
 {fileMenu&&<ChatAttachments choose={openVision} file={()=>{showFiles(false);file.current?.click()}} close={()=>showFiles(false)}/>}
  {tools&&<ChatTools assistant={assistant} eligible={eligible} settingsOnly={!!service} project={s.project} chat={s.chat} input={text} vision={openVision}
    coordinate={value=>{
      if(sending.current||voiceLock.current||latest.current.text!==value)return
      showTools(false)
      open('coordinator',{goal:value})
    }}
    insert={value=>update(value,refs,value.length,false)} close={()=>{showTools(false);requestAnimationFrame(()=>input.current?.focus())}}/>}
 {trigger&&<div className="suggest" ref={menu}><small>{trigger.mode==='/'?tr("Digita per cercare comandi"):tr("Digita per cercare plugin e file")}</small>
 <div role="listbox" id="suggestions">{items.map((it,i)=><div className="suggestion" role="option" aria-selected={index===i} id={'suggest-'+i} key={it.id}>
 <Button className="plain grow" onMouseDown={e=>e.preventDefault()} onClick={()=>pick(it)}><it.icon size={19}/>{it.name}<small>{it.command?it.category:tr(it.category)}</small></Button>
 {it.command?.id==='noca-help'&&service?.noca?
  <Button className="question" label={tr('Aiuto · {topic}',{topic:it.name})} onClick={()=>pick(it)}>?</Button>:
  <Help topic={it.name} text={it.command?tr(it.command.help):it.local?
   tr('Scegli il modello GGUF del progetto. Se usi un servizio, conferma lo scollegamento prima di cambiare.'):
   it.id==='provider'?tr('Blocca il servizio e il modello per questa bozza. Conferma sempre l’invio in anteprima.'):tr('Allega questo elemento del progetto per la prossima richiesta.')}/>}</div>)}
 {!items.length&&<p className="muted">{tr("Nessun risultato. Prova con un altro nome.")}</p>}</div></div>}
 {attachment&&!refs.length&&<div className="chips"><Button onClick={()=>file.current?.click()}>{tr("Scegli un file di testo")}</Button><Button className="icon" label={tr("Chiudi allegato")} onClick={()=>A(false)}><X/></Button></div>}
 {!voiceLive&&refs.length>0&&<div className="chips">{refs.map(a=><Button key={a.id} onClick={()=>update(text,refs.filter(x=>x.id!==a.id),0,false)} hint={tr('Rimuovi {name}',{name:a.name})}>{a.type==='provider'?<Plug size={15}/>:<FileText size={15}/>}{a.name}<X size={15}/></Button>)}{files.length>0&&<Button className="plain" onClick={async()=>open('chatPreview',await api('references',{refs:files}))}>{tr("Anteprima")}</Button>}</div>}
 {stalePin&&<small role="alert">{tr('Il servizio è cambiato. Rimuovi il riferimento per sceglierne un altro.')}</small>}
 {!voiceLive&&!linked&&!service&&!card&&!shortcut&&!trigger&&!stalePin&&<ChatDestination problem={problem||undefined}/>}
 {service?.extra&&!(service.noca&&trigger&&items.length>0)&&<small role="alert">{tr(service.issue!)}</small>}
  {asTool&&<div className="inline spread wrap eden-suggestion" data-eden-local="">
   <span role="status">{tr('Azione locale · {name}',{name:shortcutLabel})}</span>
   <Button className="plain small" disabled={busy} onClick={()=>{asText(true);input.current?.focus()}}>{tr('Invia come testo')}</Button>
  </div>}
  {service?.noca&&!asTool&&!service.extra&&<small role="status">{tr('Comando locale. Il testo e gli allegati non vengono inviati al modello.')}</small>}
 {shortcut&&<small role="status">{tr('Si apre una bozza. Gli allegati restano nella chat.')}</small>}
 {!voiceLive&&(media.button||recall?<div className="managed-chat-row">{connectionTag}{recall}{media.button}</div>:connectionTag)}
 {!voiceLive&&(linked?.cloud||managed)&&!!s.messages.length&&<label className="check"><input type="checkbox" checked={withHistory} onChange={e=>H(e.target.checked)}/>{tr('Includi gli ultimi 8 messaggi completati')}</label>}
 {preview&&linked&&preview.connection===linked.id&&<Dialog title={tr('Invia a {service}?',{service:tr(linked.engine)})} wide onClose={()=>setPreview(null)} submit={()=>send(true)} footer={<><Button onClick={()=>setPreview(null)}>{tr("Annulla")}</Button><Button primary type="submit">{tr("Conferma invio")}</Button></>}>
 <p>{linked.cloud?linked.host:'127.0.0.1 · '+tr('Porta')+' '+linked.port} · {linked.model}</p>
 {linked.engine==='OpenRouter'&&<p>{tr('OpenRouter inoltra il testo a un fornitore del modello scelto. EDEN disattiva i tentativi su altri fornitori.')}</p>}
  {preview.edenTools&&<small>{tr('L’anteprima include la guida agli strumenti di EDEN.')}</small>}
  <pre className="connection-preview">{preview.text}</pre>
 {linked.cloud&&<small>{preview.reserve!=null&&tr('Stima per il budget della chat · {count} token',{count:preview.reserve.toLocaleString(regional())})+' · '}{tr('Costo API')} · {tr('Non disponibile')}</small>}
 <small>{formatBytes(preview.bytes)} {tr("di testo · Massimo")} {requestSettings.limit.toLocaleString(regional())} {tr('token di risposta')}{!linked.cloud&&' · '+tr('Temperatura')+' '+requestSettings.temperature.toLocaleString(regional())} · {managed?tr('Gestito da EDEN'):linked.authenticated?tr("Con chiave di accesso"):tr("Senza chiave")}</small>
 {linked.cloud?<p>{tr('Controlla testo e allegati in anteprima. I costi e la conservazione dei dati dipendono dal servizio.')} {tr('Interrompere la ricezione potrebbe non interrompere i costi.')}</p>:managed?<p data-managed="preview">{tr('Basalt riceverà su questo PC il testo mostrato e i parametri della richiesta. Se hai incluso messaggi precedenti, verificali qui sopra. Il calcolo può proseguire dopo l’interruzione.')}</p>:<p>{tr("Il servizio riceve il testo qui sopra con i parametri del modello e può inoltrarlo. La cronologia della chat resta esclusa. Interrompi chiude la ricezione, ma il server può proseguire il calcolo.")}</p>}</Dialog>}
 <div className="composer">
 <input hidden ref={file} disabled={voiceLive||busy} type="file" accept=".txt,.md,.csv,.tsv,.json,.js,.ts,.rs,.py,.html,.css,.xml,.log,.diff,.patch,.yaml,.toml,.lua,.luau,.cpp,.h,.sql" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void attempt(()=>attach(f))}}/>
 <div className="attachbuttons" inert={voiceLive}>
 <Button className="icon" data-chat-attach="open" aria-haspopup="dialog" disabled={busy||adding||!!service} label={tr("Allega file")} onClick={()=>{setTrigger(null);showFiles(true)}}><Plus size={19}/></Button>
 <Button className="icon" label={tr("Comandi")} onClick={()=>text.trim()?open('palette'):insert('/')}><Slash size={15}/></Button>
 <Button className="icon" label={tr("Riferimenti")} onClick={()=>insert('@')}><AtSign size={17}/></Button>
 <Button className="icon" data-chat-tool="open" aria-haspopup="dialog" disabled={busy||!!service&&!asTool} label={tr('Strumenti della chat')} onClick={()=>{setTrigger(null);showTools(true)}}><Blocks size={17}/></Button></div>
 <textarea aria-label={tr("Messaggio")} role="combobox" aria-controls={trigger?'suggestions':undefined} aria-expanded={!!trigger} aria-activedescendant={trigger&&items[index]?'suggest-'+index:undefined}
 onCompositionStart={()=>{composing.current=true}} onCompositionEnd={()=>{composing.current=false}}
 autoComplete="off" spellCheck={service?false:undefined} autoCorrect={service?'off':undefined}
 rows={1} placeholder={tr("Scrivi un messaggio…")} ref={input} value={text} readOnly={busy||voiceLive} onChange={e=>update(e.target.value,refs,e.target.selectionStart)} onClick={e=>setTrigger(triggerAt(text,e.currentTarget.selectionStart))} onKeyDown={keyDown}/>
 <ChatVoice stage={voiceStage} blocked={voiceBlocked} empty={!text&&!refs.length} prepare={prepareVoice}
  onActiveChange={voiceChanged} onDictate={dictate}/>
 {active&&!service?<Button primary disabled={voiceLive} onClick={stop}>{resume?tr("Riprendi"):tr("Interrompi")}<Square size={15}/></Button>:<Button primary onClick={()=>send()} disabled={voiceLive||adding||busy||!!service?.extra||(!service&&(s.stopped||suspended&&!shortcut||(!text.trim()&&!!model)))} hint={s.stopped&&!service?tr("Riabilita le richieste dalla barra in alto"):shortcutLabel||(model?tr("Invio per inviare"):tr("Scegli il modello prima di inviare"))}>{shortcutLabel||(linked?tr("Anteprima"):model?tr("Invia"):tr("Modello"))}<ArrowUp size={19}/></Button>}
 </div></div></>
}
function Thread(){
 const [reading,read]=useState<Reading>(),[voice,setVoice]=useState(false)
 const voiceStage=useRef<HTMLDivElement>(null)
 const s=useStateData(),history=useRef<HTMLDivElement>(null),bottomGap=useRef(0),outputs=chunks.use()
  const recovery=useRecovery(s)
  const [grant,offer]=useState<Receipt>()
  const [enabled,setEnabled]=useState(()=>!toolsOff.has(s.profile.id))
  const [eligible,setEligible]=useState(()=>chatSettings(s).task==='Chat'&&!getChat(s).refs?.length)
  const page=route.use()
  const destination=receiptTarget(s)
  useLayoutEffect(()=>{offer(undefined)},[page,s.profile.id,s.project,s.chat,voice,s.stopped,destination])
  function dismissProposal(){
    offer(undefined)
    returnToMessage(history.current?.parentElement?.querySelector<HTMLTextAreaElement>('.composer textarea'),page,s)
  }
  const assistant:ToolSettings={enabled,onReceipt:offer,onEligible:setEligible,toggle(v){
    if(v)toolsOff.delete(s.profile.id)
    else toolsOff.add(s.profile.id)
    offer(undefined);setEnabled(v)
  }}
 const populated=s.messages.length>0
 const needsModel=!s.connection?.active&&!getModel(s)
 useLayoutEffect(()=>{const box=history.current;if(box&&bottomGap.current<70)box.scrollTop=s.messages.length?box.scrollHeight:0},[s.messages,outputs])
 useLayoutEffect(()=>{
   const box=history.current
   if(!populated||!box)return
   let width=box.clientWidth,height=box.clientHeight
   const remember=()=>{
     // Chromium can clamp scrollTop and dispatch scroll before ResizeObserver
     // at a breakpoint. Only a scroll in the last measured layout is a read.
     if(box.clientWidth!==width||box.clientHeight!==height)return
     bottomGap.current=box.scrollHeight-box.scrollTop-height
   }
   const size=new ResizeObserver(()=>{
     width=box.clientWidth
     height=box.clientHeight
     if(bottomGap.current<=2)box.scrollTop=box.scrollHeight
     remember()
   })
   box.addEventListener('scroll',remember,{passive:true})
   size.observe(box)
   return()=>{size.disconnect();box.removeEventListener('scroll',remember)}
 },[populated])
 useLayoutEffect(()=>{
   // The live NOCA status can arrive after the reply. Keep its confirmation
   // together in view, unless the reader has scrolled up to older turns.
   const box=history.current
   const card=grant&&box?.querySelector<HTMLElement>('[data-eden-proposal]')
   if(!box||!card)return
   const follow=new ResizeObserver(()=>{
     if(bottomGap.current<=2&&card.clientHeight<box.clientHeight)box.scrollTop=box.scrollHeight
   })
   follow.observe(card)
   return()=>follow.disconnect()
 },[grant,s.messages])
 return <div className="thread">
 <div className="messages" ref={history}>
 <div ref={voiceStage} className="cv-stage" aria-hidden="true"/>
 {s.messages.map((m,i)=><Bubble key={m.id} grant={enabled&&!voice&&i===s.messages.length-1?grant:undefined} dismiss={dismissProposal} read={voice?undefined:read} m={m} last={i===s.messages.length-1} recover={m.id===recovery.user?recovery.open:undefined}/>)}
 {!s.messages.length?<Empty icon={Mark} title={tr(needsModel?'Scegli il modello per la chat':'Come posso aiutarti?')}
   action={needsModel?<ModelSetup place="chat"/>:undefined}>
   {s.connection?.active?tr('Controlla il testo prima di confermare l’invio al servizio collegato.'):needsModel?
     tr(s.restored?'Questa copia ripristinata usa soltanto il suo profilo.':'Cerca tra i modelli installati o verifica il profilo usato per il download.'):
     enabled&&eligible?tr('Chiedimi qualcosa o scrivi «Avvia NOCA». Ti chiederò conferma prima di avviarlo.'):tr('Scrivi un messaggio, allega un file o digita @ per usare una nota del progetto.')}
 </Empty>:needsModel&&!activeChat(s)&&<ModelSetup place="thread"/>}
 </div><ContextSummary/><Composer assistant={assistant} voiceStage={voiceStage} onVoice={setVoice} recovery={recovery.request} closeRecovery={recovery.close}/>
 {reading&&!voice&&<ReadReply key={reading.message} item={reading} clear={read}/>}</div>
}
export default function ChatView(){
 const s=useStateData(),chat=getChat(s)
 const active=activeChat(s)
 const voicePending=active?.spec.voiceCall===true&&active.status!=='paused'
 const voiceHint=voicePending?tr('Attendi la risposta vocale o termina la chiamata prima di modificare i parametri.'):undefined
 const manager=useManaged()
 const root=useRef<HTMLDivElement>(null)
 const [size,resize]=useState(innerWidth)
 const [wide,setWide]=useState(false),[shelf,setShelf]=useState<boolean>()
 const hard=s.profile.mode==='advanced'
 const details=!wide&&(hard?s.profile.chatDetails===true:s.profile.simpleChatDetails===true)
 const {panel,separator,stacked}=useDetails(root,s.profile,details&&size>900)
 const narrow=size<=900||details&&stacked
 useChatViewport(root,narrow)
 const canList=!wide&&size>=1080
 const defaultShelf=!details||size>=1520
 const showList=canList&&(shelf??defaultShelf)
 const save=(patch:Partial<import('./types').Profile>)=>queueDisplayChange(async()=>{
  const profile=current().profile
  if(profile.id===s.profile.id)await change('profile',{value:{...profile,...patch}})
 })
 useEffect(()=>{const onResize=()=>resize(innerWidth);onResize();window.addEventListener('resize',onResize);return()=>window.removeEventListener('resize',onResize)},[s.profile.zoom])
 useEffect(()=>{
  const key=(e:KeyboardEvent)=>{
   if(e.defaultPrevented||e.repeat||document.querySelector('dialog[open]'))return
   if(e.ctrlKey&&e.shiftKey&&!e.altKey&&e.code==='KeyF'){
    e.preventDefault();setWide(value=>!value)
   }
  }
  window.addEventListener('keydown',key)
  return ()=>window.removeEventListener('keydown',key)
 },[])
 const title=localTitle(chat.title)
 return <>
 <ChatShelf key={JSON.stringify([s.profile.id,s.project])} visible={showList}/>
 <div className="chat-heading" data-chat-expanded={wide||undefined}>
  <div className="pagehead">
   <div className="chat-ident">
    {canList&&<Button className="icon plain" data-chat-shelf-toggle="" aria-expanded={showList}
      aria-controls={showList?'chat-shelf':undefined} label={tr(showList?'Nascondi elenco chat':'Mostra elenco chat')}
      onClick={()=>setShelf(!showList===defaultShelf?undefined:!showList)}>{showList?<PanelLeftClose/>:<PanelLeftOpen/>}</Button>}
    <h1 title={title}>{title}</h1>
   </div>
   <div className="actions">
    <MemoryButton manager={manager}/>
    {!wide&&<>
     <Button className="api-choice small" onClick={()=>go('connections','api')}>{s.connection?.cloud?s.connection.engine:tr('Collega API')}</Button>
     <Button className="icon" label={details?tr('Nascondi dettagli'):tr('Mostra dettagli')} aria-expanded={details}
       onClick={()=>save(hard?{chatDetails:!details}:{simpleChatDetails:!details})}>
       {details?<PanelRightClose/>:<PanelRightOpen/>}
     </Button>
     {hard&&<Button className="icon" label={tr("Rinomina chat")} onClick={()=>open('renameChat')}><Pencil size={18}/></Button>}
     <Button className="icon" label={tr("Cronologia")} onClick={()=>open('history')}><History/></Button>
     <MainActions/>
    </>}
    <Button className="icon focus-toggle" data-chat-focus="" aria-pressed={wide} aria-keyshortcuts="Control+Shift+F"
      label={tr(wide?'Ripristina vista chat':'Espandi chat')} hint={tr(wide?'Ripristina vista chat':'Espandi chat')+' · Ctrl Shift F'}
      onClick={()=>setWide(!wide)}>{wide?<Minimize2/>:<Maximize2/>}</Button>
   </div>
  </div>
  <fieldset className="chat-options" hidden={wide} disabled={voicePending} title={voiceHint}
    aria-label={voiceHint??tr('Parametri del progetto')}>
   <ConfigBar controller={manager} expanded={!narrow&&hard}/>
  </fieldset>
 </div>
 <div ref={root} className={'twocol conversation'+(details?'':' chat-only')+(narrow?' chat-narrow':'')} style={{'--detail-size':panel+'%'} as React.CSSProperties}>
 <Thread key={JSON.stringify([s.profile.id,s.project,chat.id])}/>
 {details&&<>{!narrow&&<div className="resizebar" {...separator}/>}
 <aside className="panel column"><div className="inline spread wrap"><h2>{tr("Conversazione")}</h2>{hard?<Button className="small" hint={tr("Motori e GPU")} onClick={()=>go(s.connection?.active?'connections':'bench')}>{s.connection?.active?tr(s.connection.engine):s.settings.backend&&s.settings.backend!=='auto'?s.settings.backend:'Auto'} <ArrowRight size={16}/></Button>:<Button className="icon" label={tr('Rinomina chat')} onClick={()=>open('renameChat')}><Pencil size={18}/></Button>}</div><ProjectRows/>
 <div className="inline spread"><small>{tr("Utilizzo chat")}</small><Button className="icon" label={tr("Esporta chat")} onClick={exportChat}><Download size={18}/></Button></div>
 <progress aria-label={s.usageEstimated?tr('Token conteggiati nel budget, stime incluse'):tr("Token consumati nella chat")} value={s.usage} max={s.settings.budget}/><small>{s.usage.toLocaleString(regional())} {s.usageEstimated?tr('Token conteggiati nel budget, stime incluse'):tr("token consumati")}</small>
 <Button primary className="push" onClick={()=>open('chooseProject')}>{tr("Cambia spazio")}</Button></aside></>}
 </div></>
}
export function HistoryDialog(){
 const s=useStateData(),[q,Q]=useState('')
 const matches=s.chats.filter(c=>localTitle(c.title).toLowerCase().includes(q.toLowerCase()))
 return <Dialog title={tr("Cronologia")}><SearchBox placeholder={tr("Cerca per titolo")} autoFocus value={q} onChange={Q}/>
 <div className="list">{matches.map(c=><Button key={c.id} className={'listrow '+(c.id===s.chat?'selected':'')} onClick={()=>selectChat(c.id)}><MessagesSquare size={19}/><span className="grow">{localTitle(c.title)}</span><small>{date(c.modified)}</small></Button>)}{!matches.length&&<p>{tr("Nessun titolo corrispondente.")}</p>}</div>
 <Button onClick={()=>go('search')}>{tr("Cerca anche nei messaggi")} <ArrowRight/></Button></Dialog>
}
