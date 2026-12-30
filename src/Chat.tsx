import {DeleteChat} from './chat-layout/DeleteChat'
import {draftOverflow} from './chat-layout/draftBuffer'
import {replyUsageDetails} from './chat-layout/ReplyUsageDetails'
import {Proposal,tool} from './assistant/Proposal'
import {WindowsChat} from './assistant/WindowsChat'
import {windowsIntent,type WindowsIntent} from './assistant/windows'
import {userAction,receipt,acceptsTools,target as receiptTarget,type Receipt} from './assistant/logic'
import {refresh} from './client'
import { labeledModels } from './model-library/labels'
import { knownIssue, sameLibrary, useInventory } from './model-library/checks'
import { fileIssue } from './model-library/logic'
import { isVoiceTurn } from './liveview/jobs'
import { ChatAttachments, type VisionAction } from './desktop/vision/ChatVision'
import {tr,localTitle,regional} from './i18n'
import {ConversationPreview,type ServicePreview} from './chatcontext/ConversationPreview'
import {Fragment,memo,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react'
import {Waypoints,PanelRightOpen,PanelRightClose,ArrowUp,Plus,AtSign,Slash,Square,Pencil,Copy,FileText,CalendarClock,History,MessagesSquare,AlertCircle,RotateCcw,ArrowRight,MessageSquare,UserRound,Notebook,Layers,LoaderCircle,X,MoreHorizontal,Save,Download,Star} from 'lucide-react'
import {RichText,replyText,CopyText} from './chat-layout/RichText'
import {loadText} from './chat-layout/loadText'
import {ConfigBar,FocusModelPicker,ProjectRows,effortTitle,effortName} from './controls'
import {ModelSetup} from './ModelSetup'
import {useChatViewport} from './useChatViewport'
import {api,change,go,open,notify,getChat,getModel,useStateData,chunks,activeChat,action,attempt,current,route,stopping,fail,kilo,date,formatBytes,statusLabel,newChat,writeDraft} from './client'
import {Button,Mark,Empty,Dialog,Help} from './ui'
import {ChatShelf} from './chat-layout/ChatShelf'
import {ChatFind,type LiveMatch} from './chat-layout/ChatFind'
import {ReplyClock,ThoughtTime} from './chat-layout/ReplyClock'
import {projectPassage,reveal} from './chat-layout/findRanges'
import {messageQuery,searchAgain} from './library/historySearch'
import {chatCaption,chatPositions} from './chat-layout/chatTitles'
import {readingPosition} from './chat-layout/readingPosition'
import {useEarlierMessages} from './chat-layout/useEarlierMessages'
import {useDetails} from './chat-layout/useDetails'
import {usePanelPreference} from './hud/panelPreferences'
import {queueDisplayChange} from './ViewControls'
import {MemoryButton} from './model-memory'
import {ChatDestination,checkTarget,chooseChatModel,regenerateLocal,reviewLocalSend} from './model-memory/chatChoice'
import {acceptChoice,confirmedFields,pendingSwitch,type Switch} from './model-memory/chatSession'
import {useManaged,type Managed} from './managed/useManaged'
import {managedSession} from './agents-guide/routing'
import {parameterTarget} from './model-library/parameterTarget'
import {Maximize2,Minimize2,PanelLeftClose,PanelLeftOpen,SquarePen,Folder,BrainCircuit,ArrowDown,ArrowLeft,Search,Box,UnfoldVertical} from 'lucide-react'
import {searchCommands,runCommand,exportChat,serviceAction} from './registry'
import type {CommandItem} from './registry'
import type {Message,Ref,State} from './types'
import {beforeShortcut,triggerAt,referenceShortcut} from './triggers'
import {NocaCommand} from './noca/NocaCommand'
import {CommandHelp} from './noca/CommandHelp'
import {cardRoute,takeControl,type NocaControl} from './noca/command'
import {Blocks,Plug,Terminal,Package,Monitor,ChevronDown} from 'lucide-react'
import ChatTools from './ChatTools'
import ContextSummary from './chatcontext'
import {chatSettings,matchesPreview,reasoningChoices,settingsTarget} from './serviceLimits'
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
function ResponseMetrics({meta:m}:{meta:Message['meta']}){
 const number=(n?:number)=>n?.toLocaleString(regional())??'—'
 const count=(n?:number)=>tr('{count} token',{count:number(n)})
 if(m.external){
  const show=()=>open('help',{
    title:tr('Risposta del servizio'),
    text:replyUsageDetails(m)??[m.backend,m.model,
     m.ttft!=null&&tr('Primo testo dopo {first} ms · Durata {total} ms.',{first:number(m.ttft),total:number(m.duration)}),
     tr('Token comunicati dal servizio · input {input} · output {output}',{input:number(m.prompt),output:number(m.output)}),
     (!!m.cacheRead||!!m.cacheWrite)&&tr('Token della cache · lettura {read} · scrittura {write}',{read:number(m.cacheRead),write:number(m.cacheWrite)}),
     m.partialUsage&&tr('La ricezione si è interrotta. Il conteggio finale potrebbe essere diverso.'),
     m.estimated?tr('Consumo stimato · {count} token',{count:number(m.budgetTokens??m.total)}):tr('Consumo comunicato dal servizio.'),
     m.cloud&&tr('Costo API')+' · '+tr('Non disponibile')
    ].filter(Boolean).join(' · ')
  })
  return <Button className="plain small" aria-haspopup="dialog" data-managed-usage={m.managed||undefined}
    hint={tr('Metriche della risposta del servizio')} onClick={show}>{[m.backend,m.estimated?tr('Stima'):'',count(m.budgetTokens??m.total)].filter(Boolean).join(' · ')}</Button>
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
// A token should update only its streaming reply. Completed Markdown can
// also be reused across snapshots and draft saves within the same locale.
const AnswerText=memo(RichText)
function StreamingReply({jobId,m,follow,chat}:{jobId?:string;m:Message;follow:()=>void;chat:string}){
 const output=useSyncExternalStore(chunks.subscribe,()=>(jobId&&chunks.get()[jobId])||(m.status==='queued'?'':m.text))
 useLayoutEffect(follow,[follow,output])
 return <>
   <div className="author"><Mark size={23}/>EDEN Carbon
     <ReplyClock job={jobId} chat={chat} message={m.id} started={/\S/.test(output)} queued={m.status==='queued'}/>
   </div>
   <div className="stream">{/^\s*EDEN(?::|$)/.test(output)?tr('Scelta dello strumento…'):output}<span className="cursor"/></div>
 </>
}
const Bubble=memo(function Bubble({m,last,recover,read,grant,dismiss,follow}:{grant?:Receipt;dismiss:()=>void;follow:()=>void;m:Message;last:boolean;recover?:()=>void;read?:(item:Reading)=>void}){
 const s=useStateData()
 const [share,setShare]=useState(false)
 if(m.role==='user')return <article className="bubble user" data-chat-seq={m.seq}><div>{m.text}</div>{m.meta.refs?.map(a=><small key={a.id}><bdi>{referenceName(a.name)}</bdi></small>)}{recover&&<EditRequest open={recover}/>}</article>
 const generating=['queued','streaming'].includes(m.status)
 const job=generating||last?s.jobs.find(j=>j.spec.message===m.id):undefined
 const thinkingOnly=m.meta.thinkingOnly&&!m.text.trim()
 const output=thinkingOnly?'':m.text
 return <article className="bubble assistant" data-chat-seq={m.seq}>
  {generating?<StreamingReply m={m} jobId={job?.id} follow={follow} chat={s.chat}/>:<>
   <div className="author"><Mark size={23}/>EDEN Carbon<ThoughtTime ms={m.meta.thinkingMs}/></div>
   {thinkingOnly&&<small>{tr('Nessun testo di risposta. Prova ad aumentare il limite della risposta.')}</small>}
   {m.status==='done'&&tool(m.meta.edenTool)?<>
     <small>{tr('Proposta di EDEN')} · {tr(tool(m.meta.edenTool)!.name)}</small>
     {last&&grant&&<Proposal key={grant.id} message={m} grant={grant} dismiss={dismiss}/>}
   </>:output&&<AnswerText key={s.profile.locale} text={output}/>}
  </>}
 {m.status!=='done'&&!generating&&!thinkingOnly&&<p className="callout"><AlertCircle size={18}/>{m.meta.reason?tr(m.meta.reason):statusLabel(m.status)}</p>}
 {m.meta.finish==='length'&&!thinkingOnly&&<small>{tr("Raggiunto il limite della risposta. Puoi aumentarlo da Limiti.")}</small>}
 {m.meta.skipped? <small>{tr('Messaggi precedenti esclusi dal contesto · {count}. Gli originali restano salvati.',{count:m.meta.skipped})}</small>:null}
 {!generating&&<div className="actions wrap answer-actions">
  {output&&!tool(m.meta.edenTool)&&<>{m.status==='done'&&<Button className="icon" data-read-reply="" label={tr('Leggi risposta')} disabled={!read||s.stopped||s.paused}
 onClick={e=>{
  // Use the rendered text, without Markdown markers, hidden link targets
  // or other messages. The first click only lists local voices.
  const text=replyText(e.currentTarget.closest('article')?.querySelector<HTMLElement>('.markdown'))
  if(text)read?.({message:m.id,source:output,text})
  else notify('Questa risposta non contiene testo da leggere.',true)
 }}><Volume2 size={17} aria-hidden/></Button>}
 <Button className="answer-label" label={tr("Copia")} onClick={async()=>{await navigator.clipboard.writeText(output);notify('Risposta copiata')}}><Copy aria-hidden/><span>{tr('Copia')}</span></Button>
 <Button className="answer-label" label={tr("Salva nota")} onClick={()=>open('saveNote',{text:output,title:getChat(s).title})}><Notebook aria-hidden/><span>{tr('Salva nota')}</span></Button>
 {m.status==='done'&&<Button className="icon answer-reuse" label={tr('Apri come bozza')} onClick={()=>setShare(true)}><ArrowRight aria-hidden/></Button>}
 {s.profile.mode==='advanced'&&<Button className="icon" label={tr("Delega")} onClick={()=>open('delegate',{prompt:output,refs:s.messages[s.messages.indexOf(m)-1]?.meta.refs})}><Waypoints aria-hidden/></Button>}</>}
 {last&&!s.connection?.active&&!m.meta.external&&!job?.spec.connection&&m.status!=='paused'&&<Button className="icon" label={tr("Rigenera risposta")} onClick={()=>regenerateLocal(s,m.id)}><RotateCcw size={18}/></Button>}
 {(s.profile.mode==='advanced'||m.meta.cloud||m.meta.managed)&&<ResponseMetrics meta={m.meta}/>}
 </div>}
 {share && m.status==='done' && output && <SendDraft key={m.id} project={s.project}
    text={output} choices={['automations','image','video','chat','note','coordinator','skills','plugins','mcp']} untrusted
    validateSource={()=>!!current()?.messages.some(row=>row.id===m.id && row.role===m.role && row.status==='done' && row.text===output)}
    close={()=>setShare(false)}/>}
 </article>
})
type Suggestion={id:string;name:string;icon:React.ElementType;category:string;command?:CommandItem;ref?:Ref;local?:boolean;run?:()=>unknown}
type ComposerTrigger=NonNullable<ReturnType<typeof triggerAt>>&{picker?:ReturnType<typeof referenceShortcut>}
function directManagedChat(s:State){
 const session=managedSession(s)
 return !!session?.id&&session.engine==='Basalt'
}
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
export function Composer({recovery,closeRecovery,voiceStage,onVoice,assistant,manager}:{assistant:ToolSettings;recovery?:Recovery;closeRecovery:()=>void;voiceStage:React.RefObject<HTMLDivElement|null>;onVoice:(active:boolean)=>void;manager:Managed}){
 const s=useStateData(),chat=getChat(s)
 const [text,T]=useState(chat.draft),[refs,R]=useState<Ref[]>(chat.refs||[]),[trigger,setTrigger]=useState<ComposerTrigger|null>(null),[index,I]=useState(0),[busy,B]=useState(false),[attachment,A]=useState(false)
 const input=useRef<HTMLTextAreaElement>(null),file=useRef<HTMLInputElement>(null),menu=useRef<HTMLDivElement>(null),sending=useRef(false),timer=useRef(0)
 const key=useRef({chat:s.chat,project:s.project})
 const reviewing=useRef(recovery),attaching=useRef(0)
 const voiceLock=useRef(false),composing=useRef(false)
 const [voiceLive,setVoiceLive]=useState(false),[adding,setAdding]=useState(false)
 useLayoutEffect(()=>{reviewing.current=recovery;return ()=>{reviewing.current=undefined}},[recovery])
 const latest=useRef({text,refs}),dirty=useRef(false),tail=useRef(Promise.resolve()),priorText=useRef('')
 const caret=useRef<{node:HTMLTextAreaElement;value:string;offset:number}|null>(null)
 // The References shortcut merely overlays a filter on the editor. Its
 // contents never enter the message, draft queue, previews or tools.
 const shown=trigger?.picker?trigger.picker.prefix+trigger.search+trigger.picker.suffix:text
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
      !document.activeElement?.matches('[data-chat-noca-help],[data-chat-tool="open"]'))return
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
 const directManaged=directManagedChat(s)
 const reviewService=!!linked&&!directManaged
 const stoppingNow=stopping.use()
 const suspended=managed&&(s.paused||s.stopped||!!stoppingNow)
 const inventory=useInventory(s)
 const problem=!linked&&getModel(s)&&fileIssue(inventory,s.settings.model)
 const active=activeChat(s),model=linked||(!problem&&getModel(s))
 const resume=active?.status==='paused'&&!isVoiceTurn(active)
 const [tools,showTools]=useState(false)
 const pendingMark=useRef<{mark:'/'|'@';draft:typeof latest.current;field:HTMLTextAreaElement;page:typeof theRoute}|undefined>(undefined)
 useEffect(()=>{
   const next=pendingMark.current
   if(tools||!next)return
   pendingMark.current=undefined
   // The modal has closed and the editor is no longer inert. Don't
   // replace a draft that changed while the tools were visible.
   if(next.field!==input.current||latest.current!==next.draft||route.get()!==next.page||
      sending.current||voiceLock.current||document.querySelector('dialog[open]'))return
   insert(next.mark)
 },[tools])
 const [fileMenu,showFiles]=useState(false)
 const [transfer,reviewTransfer]=useState<{kind:Opening,text:string}>()
 const [plain,asText]=useState(false)
 const [pc,showPc]=useState<{page:typeof theRoute;profile:string;project:string;chat:string;intent:WindowsIntent}>()
 useLayoutEffect(()=>showPc(undefined),[theRoute,s.profile.id,s.profile.locale,s.project,s.chat,s.paused,s.stopped])
 const eligible=requestSettings.task==='Chat'&&!refs.length
 useLayoutEffect(()=>assistant.onEligible(eligible),[eligible,assistant.onEligible])
 const allow=assistant.enabled&&!plain&&eligible
 // This explicit local picker works in any task. Attached files, references,
 // voice calls, assistant replies and quoted text cannot become PC actions.
 const desktop=assistant.enabled&&!plain&&!refs.length?windowsIntent(text):undefined
 const mapped=allow&&!desktop?userAction(text):undefined
 const shortcut=draftShortcut(mapped??text)
 const service=serviceAction(mapped??text)
 const overflow=useMemo(()=>draftOverflow(text,refs),[text,refs])
 const retryDraft=!!chat.temporaryDraft&&chat.draft===text&&chat.refs===refs
 const temporary=!service&&(!!overflow||retryDraft)
 const asTool=!!desktop||!!mapped&&!!(service||shortcut)
 // A local control already owns this turn's review area. Never stack a
 // second proposal over its confirmation or a plan the user is editing.
 const enableGuide=allow&&!desktop&&!mapped&&card?.page!==theRoute&&acceptsTools(text)&&requestSettings.context>=1024
 const guideArgs=enableGuide?{edenTools:true}:{}
 const readyForShortcuts=!voiceLive&&!text&&!refs.length&&!busy&&!active&&!service&&!card&&!trigger&&!attachment&&!recovery&&!fileMenu
 const emptyDraft=readyForShortcuts&&!tools
 const guideAllowed=!!service?.noca||emptyDraft
 const providerToken=/^\s*@provider(?=\s|$)\s*/iu.exec(text)
 const pin=refs.find(r=>r.type==='provider')
 const stalePin=!!pin&&(!linked||pin.id!==linked.id||pin.model!==linked.model)
 const files=refs.filter(r=>r.type!=='provider')
 const shortcutLabel=desktop?tr(desktop==='notepad'?'Blocco note':'Questo PC'):service?tr(service.command.name):providerToken?tr('Servizio'):shortcut?tr(shortcut.kind==='automations'?'Prepara il piano':shortcut.kind==='video'?'Prepara video':'Prepara immagine'):''
 // Scope a one-turn exception to the exact destination. A change to a
 // cloud connection must never inherit the local default in a render.
 const historyScope=JSON.stringify([s.profile.id,s.project,s.chat,linked?.id,managed,!!linked?.cloud])
 const [memoryChoice,setMemoryChoice]=useState<{scope:string;enabled:boolean}|null>(null)
 const withHistory=memoryChoice?.scope===historyScope?memoryChoice.enabled:managed||!linked
 const thinking=reasoningChoices(linked).length?linked?.reasoning:undefined
 const memoryToggle=!!s.messages.length&&(linked?.cloud||managed||(!linked&&model))
 const resetMemory=()=>setMemoryChoice(null)
 const [preview,setPreview]=useState<ServicePreview|null>(null)
 // Changing service also clears any decision to include earlier messages.
 // Invalidate a pending preview on edits, navigation or a session change,
 // even if the user later returns to exactly the same selection.
 const reviewEpoch=useRef(0)
 useLayoutEffect(()=>{setMemoryChoice(null)},[historyScope])
 useLayoutEffect(()=>{
   setPreview(null)
   return ()=>{reviewEpoch.current++}
  },[theRoute,assistant.enabled,enableGuide,plain,requestScope,linked?.reasoning,managed,directManaged,suspended,requestSettings.limit,requestSettings.context,requestSettings.temperature,requestSettings.budget,requestSettings.task,requestSettings.instructions,text,refs,withHistory])
 const items:Suggestion[]=trigger?(trigger.mode==='/'?searchCommands(s,'/'+trigger.search,s.profile.mode!=='advanced').map(c=>({id:c.id,name:tr(c.name),icon:c.icon,category:c.usage||tr(c.example||c.category),command:c})):refsOf(s).filter(r=>r.name.toLowerCase().includes(trigger.search.toLowerCase()))).slice(0,60):[]
 function persist(){
  window.clearTimeout(timer.current)
  // Keep goals, local controls and invalid command arguments out of drafts.
  if(!dirty.current||serviceAction(latest.current.text))return tail.current
  const edit=latest.current
  const draft={...key.current,...edit,profile:s.profile.id};dirty.current=false
  tail.current=writeDraft(draft).catch(()=>{
    // The failed edit stays in the window with its own retry control.
    // Do not mark an edit made in the meantime as failed.
    if(latest.current===edit)dirty.current=true
  })
  return tail.current
 }
 async function retry(){
   if(!retryDraft||busy||overflow||service)return
   dirty.current=true
   await persist()
   returnToMessage(input.current,theRoute,s)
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
 function editMessage(el:HTMLTextAreaElement){
  if(!trigger?.picker)return update(el.value,refs,el.selectionStart)
  const {prefix,suffix}=trigger.picker
  const end=el.value.length-suffix.length
  if(end<prefix.length||!el.value.startsWith(prefix)||!el.value.endsWith(suffix)){
    setTrigger(null)
    return
  }
  I(0)
  setTrigger({...trigger,search:el.value.slice(prefix.length,end),end})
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
  if(theRoute.target?.startsWith('message:')||theRoute.target==='find')return
  if(theRoute.target==='attach'){A(true);file.current?.click()}
  else if(theRoute.target==='refs'){insert('@')}
  else if(theRoute.target?.startsWith('note:')){
   const n=current().notes.find(n=>n.id===theRoute.target!.slice(5));if(n)addRef({type:'note',id:n.id,name:n.title})
  }
  input.current?.focus({preventScroll:true})
 },[theRoute])
 useLayoutEffect(()=>{
   const el=input.current
   if(!el||globalThis.CSS?.supports?.('field-sizing','content'))return
   el.style.height='auto'
   el.style.height=Math.min(el.scrollHeight,160)+'px'
 },[shown,voiceLive])
 // Set the caret only as React commits this completion. A frame callback
 // can instead collapse the user's next selection just before they paste.
 useLayoutEffect(()=>{
   const next=caret.current
   if(!next)return
   caret.current=null
   const el=input.current
   if(!el||el!==next.node||el.value!==next.value||shown!==next.value)return
   if(document.activeElement!==el&&document.activeElement!==document.body)return
   el.focus({preventScroll:true})
   el.setSelectionRange(next.offset,next.offset)
 },[shown,refs,trigger])
 useEffect(()=>{menu.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})},[index,trigger])
 function insert(mode:'@'|'/'){
  if(voiceLock.current)return
  const el=input.current!;el.focus();const start=el.selectionStart,end=el.selectionEnd
  const t=triggerAt(text,start)
  if(mode==='@'){
    if(serviceAction(text))return
    if(start===end&&t?.mode==='@'){setTrigger(t);return}
    const ref=referenceShortcut(text,start,end)
    caret.current={node:el,value:ref.value,offset:ref.offset}
    I(0)
    setTrigger({mode:'@',start:ref.offset-1,end:ref.offset,search:'',picker:ref})
    return
  }
  const pos=t?.start??start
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
   if(current().project!==owner.project||current().chat!==owner.chat||current().profile.id!==s.profile.id||
      route.get()!==theRoute||latest.current!==draft||dirty.current||!input.current?.isConnected)return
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
  if(service.extra&&!(service.noca&&selected?.usage)){
   // Keep the existing inline warning next to the offending text. A second
   // global toast would follow the reader long after the field is corrected.
   setTrigger(null)
   input.current?.focus({preventScroll:true})
   return
  }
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
   // A slash command temporarily replaces the draft. A natural-language
   // action consumes its own text, independent of registry help examples.
   const restore=asTool?'':priorText.current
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
  const quick=trigger.picker
  const before=quick?.before??text.slice(0,trigger.start),after=quick?.after??text.slice(trigger.end)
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
    if(input.current)caret.current={node:input.current,value,offset:before.length}
    update(value,refs,before.length,false)
    await persist()
   },true)
  }
  const kind=x.command&&commandRoute(x.command.id)
  if(kind&&!x.command?.disabled){
   const value=!before.trim()?after.replace(/^[ \t]+/,''):!after?before.replace(/[ \t]$/,''):before+after
   return transferDraft({kind,text:value})
  }
  const v=x.command&&priorText.current?priorText.current:before+after
  if(input.current)caret.current={node:input.current,value:v,offset:before.length}
  update(v,refs,before.length,false)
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
 function reviewWindows(intent:WindowsIntent){
  const now=current()
  if(sending.current||voiceLock.current||attaching.current||pc||active||reviewing.current||
     route.get()!==theRoute||theRoute.view!=='chat'||now.profile.id!==s.profile.id||
     now.project!==s.project||now.chat!==s.chat||latest.current.text!==text||latest.current.refs.length)return
  if(now.stopped||now.paused)return notify('Riprendi la coda per usare i controlli del PC.',true)
  assistant.onReceipt()
  setTrigger(null)
  showPc({page:theRoute,profile:s.profile.id,project:s.project,chat:s.chat,intent})
 }
 async function send(approved=false,confirmed?:Switch):Promise<void>{
  if(sending.current||voiceLock.current||attaching.current||trigger?.picker||temporary)return
  if(approved&&(!reviewService||!preview||preview.connection!==linked?.id))throw Error('Servizio cambiato. Riapri la richiesta.')
  if(desktop){if(!approved&&!confirmed)reviewWindows(desktop);return}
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
  const epoch=reviewEpoch.current,draft=latest.current
  sending.current=true;B(true)
  try{
   await persist()
   if(epoch!==reviewEpoch.current||dirty.current||draft!==latest.current||route.get()!==theRoute)return
   if(!linked){
    checkTarget(s)
    if(route.get()!==theRoute||pendingSwitch(current())!==confirmed||!getModel(current())||knownIssue(current(),s.settings.model))
     throw Error(tr('La selezione è cambiata. Scegli di nuovo il modello.'))
   }
   const request={...key.current,text,refs,...guideArgs}
   let serviceFields={}
   let toolsAccepted=enableGuide
   if(linked){
     const stillHere=()=>{
       const now=current()
       return epoch===reviewEpoch.current&&route.get()===theRoute&&draft===latest.current&&
         !dirty.current&&matchesPreview(s,now)&&!activeChat(now)&&
         (!managed||!now.paused&&!now.stopped&&!stopping.get())&&
         directManagedChat(now)===directManaged&&receiptTarget(s)===receiptTarget(now)&&
         now.settings.instructions===s.settings.instructions
     }
     if(!stillHere())throw Error('Servizio cambiato. Riapri la richiesta.')
     const target={connection:linked.id,history:(!!linked.cloud||managed)&&withHistory}
     let prepared=preview
     if(!approved){
       let result:Omit<ServicePreview,'connection'>
       try{result=await api('connection.preview',{...request,...target})}
       catch(error){if(!stillHere())return;throw error}
       if(!stillHere())return
       prepared={...result,connection:linked.id}
       if(!directManaged){setPreview(prepared);return}
     }
     // Only EDEN's managed Basalt may consume its freshly prepared digest
     // in this same turn. Manual and cloud services require dialog consent.
     if(!prepared||prepared.connection!==linked.id||directManaged&&(
       approved||typeof prepared.digest!=='string'||!/^[a-f0-9]{64}$/.test(prepared.digest)||
       prepared.edenTools&&!enableGuide||!withHistory&&prepared.historyIncluded
     ))throw Error('Servizio cambiato. Riapri la richiesta.')
     serviceFields={...target,digest:prepared.digest,...(directManaged?{directManaged:true}:{consent:true})}
     toolsAccepted=enableGuide&&prepared.edenTools===true
   }
    // Once the native queue has accepted a message, a failed snapshot must
    // never turn a retry of the refresh into a second model submission.
    const queued=await api<{id:string;message:string}>('chat.send',{...request,...confirmedFields(confirmed,s.settings.model),...(!linked&&!withHistory?{history:false}:{}),...serviceFields})
    assistant.onReceipt(toolsAccepted&&
      receiptTarget(current())===receiptTarget(s)&&route.get()===theRoute?receipt(s,theRoute,queued,Date.now()):undefined)
    asText(false)
    setPreview(null)
    resetMemory();T('');R([]);latest.current={text:'',refs:[]};dirty.current=false;setTrigger(null)
    try {await refresh()} catch {
     try {await refresh()} catch {notify('Richiesta ricevuta. Riapri la chat per controllare la risposta.',true)}
    }
    if(confirmed&&current()?.project===s.project&&current().chat===s.chat&&current().profile.id===s.profile.id)acceptChoice(current(),confirmed,s.settings.model)
  }finally{
    sending.current=false;B(false)
    // A receipt can arrive after the user has started a search or opened
    // another control. Restore focus only if the previous one disappeared.
    returnToMessage(input.current,theRoute,s)
  }
 }
 function stop(){if(active)return action('job.action',{id:active.id,action:resume?'resume':'cancel'})}
 function atSuggestion(el:HTMLTextAreaElement){
  return trigger&&el.selectionStart===trigger.end&&el.selectionEnd===trigger.end
 }
 function keyDown(e:React.KeyboardEvent<HTMLTextAreaElement>){
  if(e.nativeEvent.isComposing||voiceLock.current)return
  if(e.key==='Enter'&&!e.shiftKey&&e.repeat){e.preventDefault();return}
  if(trigger){
   // Selection notifications can lag a keyboard move by one event.
   if(!atSuggestion(e.currentTarget)){
    setTrigger(null)
    if(e.key==='Enter'&&!e.shiftKey)e.preventDefault()
    return
   }
   if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();I((index+(e.key==='ArrowDown'?1:-1)+items.length)%Math.max(1,items.length));return}
   if(['Enter','Tab'].includes(e.key)&&!e.shiftKey&&items[index]){e.preventDefault();void attempt(()=>pick(items[index]));return}
   if(e.key==='Escape'){
     e.preventDefault();e.stopPropagation()
     if(trigger.picker)caret.current={node:e.currentTarget,value:text,offset:trigger.picker.before.length}
     setTrigger(null)
     return
   }
   if(trigger.picker&&e.key==='Enter'){e.preventDefault();return}
  }
  if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void attempt(()=>send())}
 }
 async function previewReferences(e:React.MouseEvent<HTMLButtonElement>){
  const button=e.currentTarget
  const valid=()=>{
   const now=current()
   return button.isConnected&&route.get()===theRoute&&sameLibrary(s,now)&&
    now.project===s.project&&now.chat===s.chat&&latest.current.refs===refs&&
    !voiceLock.current&&!sending.current&&!document.querySelector('dialog[open]')
  }
  if(!valid())return
  try{
   const excerpts=await api('references',{...key.current,refs:files})
   if(valid())open('chatPreview',excerpts)
  }catch(error){if(valid())throw error}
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
   T(restored.text);R(restored.refs);I(0);setTrigger(null);resetMemory();A(false)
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
 const voiceBlocked=temporary||busy||fileMenu||adding||!!preview||!!transfer||tools||!!recovery||!!service||!!trigger||!!guide||!!pc||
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
  if(live){resetMemory();setTrigger(null);caret.current=null}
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
 const connectionTag=linked&&<Button className="plain small connection-tag" data-managed={managed||undefined}
   hint={tr(linked.engine)+' · '+linked.model} onClick={()=>go('connections',managed?'managed':undefined)}>
   <span>{tr(linked.engine)} · <bdi>{linked.model} · </bdi>{linked.cloud?tr('Servizio online'):managed?tr('Gestito da EDEN'):tr('Solo questo messaggio e gli allegati')}</span>
   <ArrowRight size={15}/>
 </Button>
 const showContext=!voiceLive&&!asTool&&!service&&!shortcut
 const showMemory=showContext&&memoryToggle
 const memoryLabel=linked?.cloud?tr('Includi fino a 8 messaggi precedenti'):tr('Usa la cronologia della chat')
 const memory=showMemory&&<label className="check chat-memory" title={linked?.cloud?undefined:tr('Il modello locale usa gli scambi recenti di questa chat che entrano nel contesto. Disattiva per inviare solo il prossimo messaggio.')}>
   <input type="checkbox" checked={withHistory} disabled={busy||!!active} aria-label={memoryLabel}
     onChange={e=>setMemoryChoice({scope:historyScope,enabled:e.target.checked})}/>
   {linked?.cloud?memoryLabel:<span>{tr('Usa la cronologia')}</span>}
 </label>
 const quickActions=readyForShortcuts&&<>
   <Button className="plain small" data-coordinator aria-haspopup="dialog" onClick={()=>{showTools(false);open('coordinator')}}>
     <Waypoints size={16}/>{tr('Coordina')}
   </Button>
   <Button className="plain small" data-chat-noca-help aria-haspopup="dialog" onClick={()=>{showTools(false);setGuide(latest.current)}}>
     <Terminal size={16}/>{tr('Comandi NOCA')}
   </Button>
   <Button className="plain small" data-chat-pc aria-haspopup="dialog" onClick={()=>{showTools(false);reviewWindows('computer')}}>
     <Monitor size={16}/>{tr('Questo PC')}
   </Button>
 </>
 function quickInsert(mark:'/'|'@'){
   showTools(false)
   if(mark==='/'&&text.trim())return open('palette')
   if(input.current)pendingMark.current={mark,draft:latest.current,field:input.current,page:theRoute}
 }
 const primaryLabel=shortcutLabel||(reviewService?tr("Anteprima"):model?tr("Invia"):tr("Modello"))
 const sendHint=s.stopped&&!service?tr("Riabilita le richieste dalla barra in alto"):shortcutLabel||
   (reviewService?tr('Controlla il testo prima di confermare l’invio al servizio collegato.'):
    model?tr("Invio per inviare"):tr("Scegli il modello prima di inviare"))
 return <>
 {media.dialog}
 {pc&&pc.page===theRoute&&pc.profile===s.profile.id&&pc.project===s.project&&pc.chat===s.chat&&!s.paused&&!s.stopped&&
   <WindowsChat project={s.project} chat={s.chat} intent={pc.intent} close={()=>{
    showPc(undefined)
    returnToMessage(input.current,theRoute,s)
   }}/>}
 {guide&&guide===latest.current&&guideAllowed&&<CommandHelp close={()=>finishGuide()} insert={finishGuide}/>}
 {recovery&&<RecoveryDialog key={recovery.message} item={recovery} occupied={!!text.length||!!refs.length}
  close={closeRecovery} submit={restore}/>}
 <div className="composearea" onDragOver={e=>{e.preventDefault();if(voiceLock.current)e.dataTransfer.dropEffect='none'}} onDrop={e=>{e.preventDefault();if(voiceLock.current)return;const f=e.dataTransfer.files[0];if(f)void attempt(()=>attach(f))}}>
 {emptyDraft&&!s.messages.length&&<div className="chat-launchers">{quickActions}</div>}
 {card&&card.page===theRoute&&card.profile===s.profile.id&&<NocaCommand action={card.control.action} goal={card.control.goal} close={()=>{
   setCard(undefined)
   returnToMessage(input.current,theRoute,s)
 }}/>}
 {transfer&&<SendDraft project={s.project} text={transfer.text} choices={[transfer.kind]} close={()=>reviewTransfer(undefined)}
   validateSource={()=>current().profile.id===s.profile.id&&current().project===s.project&&current().chat===s.chat&&route.get()===theRoute}/>}
 {fileMenu&&<ChatAttachments choose={openVision} file={()=>{showFiles(false);file.current?.click()}} close={()=>showFiles(false)}/>}
  {tools&&<ChatTools assistant={assistant} eligible={eligible} settingsOnly={!!service} project={s.project} chat={s.chat} input={text} vision={openVision}
    shortcuts={<>
      {quickActions}
      <Button onClick={()=>quickInsert('/')}><Slash size={16}/>{tr('Comandi')}</Button>
      <Button onClick={()=>quickInsert('@')}><AtSign size={16}/>{tr('Riferimenti')}</Button>
      <Button onClick={()=>go('components')}><Package size={16}/>{tr('Componenti')}</Button>
    </>}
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
   it.id==='provider'?tr(directManaged?'Blocca il servizio e il modello per questa bozza.':'Blocca il servizio e il modello per questa bozza. Conferma sempre l’invio in anteprima.'):tr('Allega questo elemento del progetto per la prossima richiesta.')}/>}</div>)}
 {!items.length&&<p className="muted">{tr("Nessun risultato. Prova con un altro nome.")}</p>}</div></div>}
 {attachment&&!refs.length&&<div className="chips"><Button onClick={()=>file.current?.click()}>{tr("Scegli un file di testo")}</Button><Button className="icon" label={tr("Chiudi allegato")} onClick={()=>A(false)}><X/></Button></div>}
 {!voiceLive&&refs.length>0&&<div className="chips">
  {refs.map(a=><Button key={a.id} disabled={busy} label={tr('Rimuovi {name}',{name:a.name})}
   onClick={()=>{if(!sending.current)update(text,refs.filter(x=>x.id!==a.id),0,false)}}>
   {a.type==='provider'?<Plug size={15}/>:<FileText size={15}/>}{a.name}<X size={15}/>
  </Button>)}
  {files.length>0&&<Button className="plain" disabled={busy} onClick={previewReferences}>{tr("Anteprima")}</Button>}
 </div>}
 {stalePin&&<small role="alert">{tr('Il servizio è cambiato. Rimuovi il riferimento per sceglierne un altro.')}</small>}
 {!voiceLive&&!linked&&!service&&!desktop&&!card&&!shortcut&&!trigger&&!stalePin&&<ChatDestination problem={problem||undefined}/>}
 {service?.extra&&!(service.noca&&trigger&&items.length>0)&&<small role="alert">{tr(service.issue!)}</small>}
  {asTool&&<div className="inline spread wrap eden-suggestion" data-eden-local="">
   <span role="status">{tr('Azione locale · {name}',{name:shortcutLabel})}</span>
   <Button className="plain small" disabled={busy} onClick={()=>{asText(true);input.current?.focus()}}>{tr('Invia come testo')}</Button>
  </div>}
  {service?.noca&&!asTool&&!service.extra&&<small role="status">{tr('Comando locale. Il testo e gli allegati non vengono inviati al modello.')}</small>}
 {shortcut&&<small role="status">{tr('Si apre una bozza. Gli allegati restano nella chat.')}</small>}
 {!voiceLive&&connectionTag}
 {linked?.cloud&&showMemory&&<div className="chat-memory-row cloud-memory">{memory}</div>}
 {preview&&linked&&preview.connection===linked.id&&<Dialog title={tr('Invia a {service}?',{service:tr(linked.engine)})} wide onClose={()=>setPreview(null)} submit={()=>send(true)} footer={<><Button onClick={()=>setPreview(null)}>{tr("Annulla")}</Button><Button primary type="submit">{tr("Conferma invio")}</Button></>}>
 <p>{linked.cloud?linked.host:'127.0.0.1 · '+tr('Porta')+' '+linked.port} · {linked.model}</p>
 {linked.engine==='OpenRouter'&&<p>{tr('OpenRouter inoltra il testo a un fornitore del modello scelto. EDEN disattiva i tentativi su altri fornitori.')}</p>}
  {preview.edenTools&&<small>{tr('L’anteprima include la guida agli strumenti di EDEN.')}</small>}
  <ConversationPreview preview={preview} managed={managed}/>
  {thinking&&<small>{effortTitle()} · {effortName(thinking)}</small>}
 {linked.cloud&&<small>{preview.reserve!=null&&tr('Consumo stimato · {count} token',{count:preview.reserve.toLocaleString(regional())})+' · '}{tr('Costo API')} · {tr('Non disponibile')}</small>}
 <small>{formatBytes(preview.bytes)} {tr("di testo · Massimo")} {requestSettings.limit.toLocaleString(regional())} {tr('token di risposta')}{!linked.cloud&&' · '+tr('Temperatura')+' '+requestSettings.temperature.toLocaleString(regional())} · {managed?tr('Gestito da EDEN'):linked.authenticated?tr("Con chiave di accesso"):tr("Senza chiave")}</small>
 {linked.cloud?<p>{tr('Controlla testo e allegati in anteprima. I costi e la conservazione dei dati dipendono dal servizio.')} {tr('Interrompere la ricezione potrebbe non interrompere i costi.')}</p>:managed?<p data-managed="preview">{tr('Basalt riceverà su questo PC il testo mostrato e i parametri della richiesta. Se hai incluso messaggi precedenti, verificali qui sopra. Il calcolo può proseguire dopo l’interruzione.')}</p>:<p>{tr("Il server riceve il testo, gli allegati scelti e i parametri. Può inoltrare i dati e continuare il calcolo dopo l’interruzione. La cronologia non viene aggiunta automaticamente.")}</p>}</Dialog>}
 {temporary&&<div data-chat-draft-warning="">
   <AlertCircle size={17} aria-hidden/>
   <small id="chat-save-warning" role="status">
     <strong>{tr(overflow?.field==='refs'?'Rimuovi alcuni riferimenti':overflow?'Bozza troppo lunga':'Bozza non salvata')}</strong>
     {overflow&&<bdi dir="ltr"> · {tr('{count} byte',{count:overflow.bytes.toLocaleString(regional())+' / '+overflow.max.toLocaleString(regional())})}</bdi>}
     <span>{tr('La bozza è solo in memoria. Copiala prima di ricaricare o chiudere EDEN.')}</span>
   </small>
   <div>
     {!!text&&<CopyText key={text} source={text} disabled={busy}/>}
     {!overflow&&<Button className="small" disabled={busy} onClick={retry}>{tr('Riprova')}</Button>}
   </div>
 </div>}
 <div className="composer">
 <input hidden ref={file} disabled={voiceLive||busy} type="file" accept=".txt,.md,.csv,.tsv,.json,.js,.ts,.rs,.py,.html,.css,.xml,.log,.diff,.patch,.yaml,.toml,.lua,.luau,.cpp,.h,.sql" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void attempt(()=>attach(f))}}/>
 <textarea aria-label={tr("Messaggio")} role="combobox" aria-controls={trigger?'suggestions':undefined} aria-expanded={!!trigger} aria-activedescendant={trigger&&items[index]?'suggest-'+index:undefined}
 aria-invalid={temporary&&!!overflow||undefined} aria-describedby={temporary?'chat-save-warning':undefined}
 onCompositionStart={()=>{composing.current=true}} onCompositionEnd={()=>{composing.current=false}}
 autoComplete="off" spellCheck={service?false:undefined} autoCorrect={service?'off':undefined}
 rows={1} placeholder={tr("Scrivi un messaggio…")} ref={input} value={shown} readOnly={busy||voiceLive} onChange={e=>editMessage(e.currentTarget)}
 onSelect={e=>{if(trigger&&e.currentTarget.value===shown&&!atSuggestion(e.currentTarget))setTrigger(null)}}
 onClick={e=>{
  const el=e.currentTarget
  if(trigger?.picker){if(!atSuggestion(el))setTrigger(null);return}
  I(0);setTrigger(el.selectionStart===el.selectionEnd?triggerAt(text,el.selectionStart):null)
 }} onKeyDown={keyDown}/>
 <div className="attachbuttons" inert={voiceLive}>
   <Button className="icon" data-chat-attach="open" aria-haspopup="dialog" disabled={busy||adding||!!service} label={tr("Allega file")} onClick={()=>{setTrigger(null);showFiles(true)}}><Plus size={19}/></Button>
   <Button className="plain small tools-trigger" data-chat-tool="open" aria-haspopup="dialog" disabled={busy||!!service&&!asTool} label={tr('Strumenti della chat')} onClick={()=>{setTrigger(null);showTools(true)}}>
     <Blocks size={17}/><span>{tr('Strumenti')}</span>
   </Button>
   {!voiceLive&&recall}
   {!voiceLive&&media.button}
   {showContext&&(thinking||showMemory&&!linked?.cloud)&&<div className="chat-memory-row">
     {!linked?.cloud&&memory}
     {thinking&&<Button className="plain small chat-effort" aria-haspopup="dialog" disabled={busy||!!active||!!preview}
       label={effortTitle()+' · '+effortName(thinking)} onClick={()=>open('settings',parameterTarget(s,manager))}>
       <BrainCircuit size={16} aria-hidden/><span>{effortTitle()} · </span>{effortName(thinking)}<ChevronDown size={14} aria-hidden/>
     </Button>}
   </div>}
 </div>
 <ChatVoice stage={voiceStage} blocked={voiceBlocked} empty={!text&&!refs.length} prepare={prepareVoice}
  onActiveChange={voiceChanged} onDictate={dictate}/>
 {active&&!service?<Button primary disabled={voiceLive} onClick={stop}>
   {resume?tr("Riprendi"):tr("Interrompi")}<Square size={15}/>
 </Button>:<Button primary className={model&&!reviewService&&!shortcutLabel?'send-direct':''}
   label={primaryLabel} hint={sendHint} onClick={()=>send()}
   disabled={temporary||voiceLive||adding||busy||!!trigger?.picker||!!service?.extra||(!service&&(s.stopped||suspended&&!shortcut||(!text.trim()&&!!model)))}>
   <span>{primaryLabel}</span><ArrowUp size={19}/>
 </Button>}
 </div></div></>
}
const EarlierMessage=memo(function EarlierMessage({m}:{m:Message}){
 if(m.role==='user')return <article className="bubble user" data-chat-seq={m.seq} data-earlier-message="">
   <div>{m.text}</div>
   {m.meta.refs?.map(a=><small key={a.id}><bdi>{referenceName(a.name)}</bdi></small>)}
 </article>
 const proposal=tool(m.meta.edenTool)
 const thinkingOnly=m.meta.thinkingOnly&&!m.text.trim()
 return <article className="bubble assistant" data-chat-seq={m.seq} data-earlier-message="">
  <div className="author"><Mark size={23}/>EDEN Carbon <small>{date(m.created)}</small><ThoughtTime ms={m.meta.thinkingMs}/></div>
  {thinkingOnly?<small>{tr('Nessun testo di risposta. Prova ad aumentare il limite della risposta.')}</small>:
   proposal?<small>{tr('Proposta di EDEN')} · {tr(proposal.name)}</small>:m.text&&<AnswerText text={m.text}/>}
  {m.status!=='done'&&!thinkingOnly&&<small>{m.meta.reason?tr(m.meta.reason):statusLabel(m.status)}</small>}
  {!proposal&&!thinkingOnly&&m.text&&<div className="actions wrap answer-actions">
     <Button className="answer-label" label={tr('Copia')} onClick={async()=>{await navigator.clipboard.writeText(m.text);notify('Risposta copiata')}}>
       <Copy aria-hidden/><span>{tr('Copia')}</span>
     </Button>
     {m.meta.managed&&<ResponseMetrics meta={m.meta}/>}
   </div>}
 </article>
})
function Thread({manager,find}:{manager:Managed;find:React.RefObject<(()=>void)|null>}){
 const [reading,read]=useState<Reading>(),[voice,setVoice]=useState(false)
 const [away,setAway]=useState(false)
 const voiceStage=useRef<HTMLDivElement>(null)
 const s=useStateData(),history=useRef<HTMLDivElement>(null),bottomGap=useRef(0)
 const page=route.use()
 const earlier=useEarlierMessages(s,history,page)
 const match=earlier.match
 const visited=useRef<typeof page|undefined>(undefined)
 const [missing,setMissing]=useState<typeof page>()
  const recovery=useRecovery(s)
  const [grant,offer]=useState<Receipt>()
  const [enabled,setEnabled]=useState(()=>!toolsOff.has(s.profile.id))
  const [eligible,setEligible]=useState(()=>chatSettings(s).task==='Chat'&&!getChat(s).refs?.length)
  const destination=receiptTarget(s)
  useLayoutEffect(()=>{offer(undefined)},[page,s.profile.id,s.project,s.chat,voice,s.stopped,destination])
  function dismissProposal(){
    offer(undefined)
    returnToMessage(history.current?.closest('.thread')?.querySelector<HTMLTextAreaElement>('.composer textarea'),page,s)
  }
  const assistant:ToolSettings={enabled,onReceipt:offer,onEligible:setEligible,toggle(v){
    if(v)toolsOff.delete(s.profile.id)
    else toolsOff.add(s.profile.id)
    offer(undefined);setEnabled(v)
  }}
 const populated=s.messages.length>0
 const latest=s.messages.at(-1)
 const streaming=latest?.role==='assistant'&&['queued','streaming'].includes(latest.status)
 const restore=useRef<ReturnType<typeof readingPosition>>(undefined)
 const followedTop=useRef(0)
 const readingHit=useRef<LiveMatch>(undefined)
 const needsModel=!s.connection?.active&&!getModel(s)
 const remember=useCallback((box:HTMLDivElement)=>{
   // The return action takes a row only while detached. Measure the space
   // available without it so a wheel tick up and back always reaches the end.
   const height=box.parentElement?.clientHeight??box.clientHeight
   bottomGap.current=box.scrollHeight-box.scrollTop-height
   if(bottomGap.current<=2)followedTop.current=box.scrollTop
   restore.current=bottomGap.current>2?readingPosition(box):undefined
   setAway(bottomGap.current>2)
   return bottomGap.current<=2
 },[])
 function jump(end:boolean){
   const box=history.current
   if(!box)return
   readingHit.current=undefined
   box.scrollTop=end?box.scrollHeight:0
   remember(box)
   box.focus({preventScroll:true})
 }
 const follow=useCallback(()=>{
   const box=history.current
   if(!box||bottomGap.current>2)return
   // A selected result can be flush with the live edge. Once the answer
   // grows below that line, switch to normal reading instead of losing it.
   if(readingHit.current===true&&box.scrollHeight-box.scrollTop-(box.parentElement?.clientHeight??box.clientHeight)>2){
     readingHit.current=box.scrollTop
     remember(box)
     return
   }
   box.scrollTop=box.scrollHeight
   followedTop.current=box.scrollTop
 },[remember])
 useLayoutEffect(()=>{
   if(!populated){
     bottomGap.current=0
     followedTop.current=0
     restore.current=undefined
     setAway(false)
     if(history.current)history.current.scrollTop=0
     return
   }
   // New turns can arrive while a reader is in the archive. Keep the
   // same paragraph in view even as older rows leave the live snapshot.
   if(bottomGap.current>2&&history.current){
     restore.current?.()
     remember(history.current)
   }else follow()
 },[s.messages,populated,follow,remember])
 useLayoutEffect(()=>{
   const box=history.current
   if(!populated||!box)return
   // The transcript changes height when the jump button appears. Observe
   // the whole pane so removing that button cannot undo the next scroll.
   const pane=box.parentElement??box
   let width=pane.clientWidth,height=pane.clientHeight
   const onScroll=()=>{
     // Chromium can clamp scrollTop and dispatch scroll before ResizeObserver
     // at a breakpoint. Only a scroll in the last measured layout is a read.
     if(pane.clientWidth!==width||pane.clientHeight!==height)return
     // A delayed proposal may grow between our scroll and its event. The
     // same scrollTop is still our own write, even if the end just moved.
     if(bottomGap.current<=2&&box.scrollTop===followedTop.current)return
     if(bottomGap.current>2&&box.scrollHeight-box.scrollTop-box.clientHeight<=2)readingHit.current=undefined
     remember(box)
   }
   const size=new ResizeObserver(()=>{
     width=pane.clientWidth
     height=pane.clientHeight
     if(bottomGap.current<=2)follow()
     else restore.current?.()
     remember(box)
   })
   box.addEventListener('scroll',onScroll,{passive:true})
   size.observe(pane)
   return()=>{size.disconnect();box.removeEventListener('scroll',onScroll)}
 },[populated,remember,follow])
 useLayoutEffect(()=>{
   // The live NOCA status can arrive after the reply. Keep its confirmation
   // together in view, unless the reader has scrolled up to older turns.
   const box=history.current
   const card=grant&&box?.querySelector<HTMLElement>('[data-eden-proposal]')
   if(!box||!card)return
   const size=new ResizeObserver(()=>{
     if(bottomGap.current>2||card.clientHeight>=box.clientHeight)return
     // An upward scroll can also precede its event. Respect the new position.
     if(box.scrollTop===followedTop.current)follow()
     else remember(box)
   })
   size.observe(card)
   return()=>size.disconnect()
 },[grant,s.messages,follow,remember])
 useLayoutEffect(()=>{
   const box=history.current
   if(!box||match?.status!=='found'||match.origin!==page||route.get()!==page)return
   const owner=current()
   if(owner?.profile.id!==s.profile.id||owner.project!==s.project||owner.chat!==s.chat)return
   const row=box.querySelector<HTMLElement>('[data-chat-seq="'+match.seq+'"]')
   if(!row){setMissing(page);return}
   // Position only the conversation viewport. Keep normal scroll anchoring
   // afterwards, including while other replies stream or the window resizes.
   row.dataset.chatResult=''
   row.tabIndex=-1
   const query=messageQuery(page,match.seq)
   const passage=query?projectPassage(row,query):undefined
   if(visited.current!==page){
     visited.current=page
     if(passage)reveal(box,passage.range)
     else{
       const rect=row.getBoundingClientRect()
       const inset=Math.max(8,Math.min(box.clientHeight/3,(box.clientHeight-rect.height)/2))
       box.scrollTop+=rect.top-box.getBoundingClientRect().top-inset
     }
     remember(box)
     if(document.activeElement===document.body||document.activeElement===box)row.focus({preventScroll:true})
   }
   const clear=()=>{delete row.dataset.chatResult;passage?.clear()}
   const timer=window.setTimeout(clear,4800)
   return ()=>{
     window.clearTimeout(timer)
     clear()
     row.removeAttribute('tabindex')
   }
 },[match,page,s.profile.id,s.project,s.chat,remember])
 const pageButton=(target?:Message)=><Button className="plain small chat-earlier" data-earlier="" data-gap-before={target?.seq}
   disabled={match?.status==='loading'} onClick={e=>earlier.load(target,e.currentTarget)}
   hint={tr('Mostra altri messaggi. Questa azione non cambia il contesto del modello.')}>
   {target?<><UnfoldVertical size={16} aria-hidden/>{tr('Carica messaggi intermedi')}</>:
     <><ArrowUp size={16} aria-hidden/>{tr('Carica messaggi precedenti')}</>}
 </Button>
 return <div className="thread">
 {!voice&&<ChatFind opener={find} viewport={history} remember={remember} reading={readingHit}
   older={match?.status==='loading'?undefined:earlier.loadOlder}/>}
 {match?.status==='loading'&&<div className="chat-search-notice" role="status">
   <LoaderCircle className="spin" size={16} aria-hidden/>{tr('Apertura…')}
 </div>}
 {match&&(match.status==='unavailable'||missing===page)&&<div className="chat-search-notice" role="alert">
   <AlertCircle size={16} aria-hidden/><span>{tr('Il messaggio cercato non è più disponibile.')}</span>
   <Button className="small" onClick={()=>searchAgain(page,match.seq)}>{tr('Cerca di nuovo')}</Button>
   <Button className="plain icon" label={tr('Chiudi')} onClick={earlier.hideMatch}><X size={15}/></Button>
 </div>}
 <div className="chat-log">
 {away&&!voice&&<Button className="jump-latest" onClick={()=>jump(true)}>
   <ArrowDown size={17} aria-hidden/><span>{tr(streaming?'Segui risposta':'Vai all’ultimo messaggio')}</span>
 </Button>}
 <div className="messages" ref={history} tabIndex={0} role="region" aria-label={tr('Conversazione')}
   onKeyDown={e=>{
     if(e.target!==e.currentTarget||voice||e.defaultPrevented||e.altKey||e.shiftKey||e.ctrlKey||e.metaKey)return
     if(e.key==='Home'||e.key==='End'){e.preventDefault();jump(e.key==='End')}
   }}>
 <div ref={voiceStage} className="cv-stage"/>
 {earlier.more&&pageButton()}
 {earlier.messages.map(m=><Fragment key={s.profile.locale+':'+m.id}>
   {earlier.gaps.includes(m.seq)&&pageButton(m)}
   <EarlierMessage m={m}/>
 </Fragment>)}
 {s.messages[0]&&earlier.gaps.includes(s.messages[0].seq)&&pageButton(s.messages[0])}
 {s.messages.map((m,i)=><Bubble key={m.id} follow={follow} grant={enabled&&!voice&&i===s.messages.length-1?grant:undefined} dismiss={dismissProposal} read={voice?undefined:read} m={m} last={i===s.messages.length-1} recover={m.id===recovery.user?recovery.open:undefined}/>)}
 {!s.messages.length?<Empty icon={Mark} title={tr(needsModel?'Scegli il modello per la chat':'Come posso aiutarti?')}
   action={needsModel?<ModelSetup place="chat"/>:undefined}>
   {s.connection?.active&&!directManagedChat(s)?tr('Controlla il testo prima di confermare l’invio al servizio collegato.'):needsModel?
     tr(s.restored?'Questa copia ripristinata usa soltanto il suo profilo.':'Cerca tra i modelli installati o verifica il profilo usato per il download.'):
     enabled&&eligible?tr('Chiedimi qualcosa o scrivi «Avvia NOCA». Ti chiederò conferma prima di avviarlo.'):tr('Scrivi un messaggio, allega un file o digita @ per usare una nota del progetto.')}
 </Empty>:needsModel&&!activeChat(s)&&<ModelSetup place="thread"/>}
 </div>
 </div>
 <ContextSummary/><Composer assistant={assistant} voiceStage={voiceStage} onVoice={setVoice} recovery={recovery.request} closeRecovery={recovery.close} manager={manager}/>
 {reading&&!voice&&<ReadReply key={reading.message} item={reading} clear={read}/>}</div>
}
export default function ChatView({wide,setWide}:{wide:boolean;setWide:React.Dispatch<React.SetStateAction<boolean>>}){
 const s=useStateData(),chat=getChat(s)
 const page=route.use()
 const active=activeChat(s)
 const voicePending=active?.spec.voiceCall===true&&active.status!=='paused'
 const voiceHint=voicePending?tr('Attendi la risposta vocale o termina la chiamata prima di modificare i parametri.'):undefined
 const manager=useManaged()
 const root=useRef<HTMLDivElement>(null)
 const [size,resize]=useState(innerWidth)
 const [shelf,toggleShelf]=usePanelPreference('chats',s.profile.id)
 const [options,setOptions]=useState(false)
 const [choosing,setChoosing]=useState(false)
 const find=useRef<(()=>void)|null>(null)
 useEffect(()=>{
   if(page.target==='find'&&page===route.get())find.current?.()
 },[page])
 const hard=s.profile.mode==='advanced'
 const details=!wide&&(hard?s.profile.chatDetails===true:s.profile.simpleChatDetails===true)
 const {panel,separator,stacked}=useDetails(root,s.profile,details&&size>900)
 const narrow=size<=900||details&&stacked
 useChatViewport(root,narrow)
 const canList=!wide&&size>=1080
 const showList=canList&&shelf
 const save=(patch:Partial<import('./types').Profile>)=>queueDisplayChange(async()=>{
  const profile=current().profile
  if(profile.id===s.profile.id)await change('profile',{value:{...profile,...patch}})
 })
 useEffect(()=>{
   const onResize=()=>resize(innerWidth)
   onResize()
   window.addEventListener('resize',onResize)
   window.addEventListener('viewzoom',onResize)
   return()=>{window.removeEventListener('resize',onResize);window.removeEventListener('viewzoom',onResize)}
 },[])
 useEffect(()=>{
  const key=(e:KeyboardEvent)=>{
   if(e.defaultPrevented||e.repeat||document.querySelector('dialog[open]'))return
   if(e.ctrlKey&&e.shiftKey&&!e.altKey&&e.code==='KeyF'){
    e.preventDefault()
    const previous=document.activeElement
    setWide(value=>!value)
    requestAnimationFrame(()=>{
     if(!document.hasFocus()||document.querySelector('dialog[open]'))return
     if(document.activeElement!==document.body&&document.activeElement!==previous)return
     if(previous instanceof HTMLElement&&previous.isConnected&&previous.getClientRects().length)return
     document.querySelector<HTMLButtonElement>('[data-chat-focus]')?.focus({preventScroll:true})
    })
   }
  }
  window.addEventListener('keydown',key)
  return ()=>window.removeEventListener('keydown',key)
 },[])
 const title=localTitle(chat.title)
 useLayoutEffect(()=>{setOptions(false);setChoosing(false)},[s.profile.id,s.project,s.chat])
 useLayoutEffect(()=>{if(!wide||voicePending)setChoosing(false)},[wide,voicePending])
 function closeChooser(){
   setChoosing(false)
   const pane=root.current
   requestAnimationFrame(()=>{
     if(!pane?.isConnected||!document.hasFocus()||document.activeElement!==document.body||document.querySelector('dialog[open]'))return
     pane.parentElement?.querySelector<HTMLButtonElement>('[data-chat-more]')?.focus({preventScroll:true})
   })
 }
 return <>
 <ChatShelf key={JSON.stringify([s.profile.id,s.project])} visible={showList}/>
 {wide&&choosing&&!voicePending&&<FocusModelPicker manager={manager} close={closeChooser}/>}
 {options&&<Dialog title={tr('Opzioni della chat')} onClose={()=>setOptions(false)}>
   <div className="chat-more-list">
     <Button aria-keyshortcuts="Control+F" onClick={()=>{setOptions(false);find.current?.()}}>
       <Search aria-hidden/>{tr('Trova nella chat')}<kbd aria-hidden="true">Ctrl F</kbd>
     </Button>
     {wide&&<>
       <Button aria-haspopup="dialog" disabled={voicePending||!!s.connection?.pending} hint={voiceHint}
         onClick={()=>{setOptions(false);setChoosing(true)}}><Box aria-hidden/>{tr('Scegli modello')}</Button>
       <Button onClick={()=>{setOptions(false);return newChat()}}><SquarePen/>{tr('Nuova chat')}</Button>
       <Button onClick={()=>{setOptions(false);open('history')}}><History/>{tr('Cronologia')}</Button>
     </>}
     <Button onClick={()=>{setOptions(false);open('renameChat')}}><Pencil/>{tr('Rinomina chat')}</Button>
     <Button onClick={()=>{setOptions(false);open('chooseProject')}}><Folder/>{tr('Scegli spazio e progetto')}</Button>
     <Button className="api-choice" onClick={()=>{setOptions(false);go('connections','api')}}><Plug/>{tr('Collega API')}</Button>
     {hard&&<Button onClick={()=>{setOptions(false);open('delegate')}}><Waypoints/>{tr('Nuovo lavoro')}</Button>}
     <Button onClick={()=>{setOptions(false);return exportChat()}}><Download/>{tr('Esporta chat')}</Button>
     <DeleteChat chat={chat} menu={()=>setOptions(false)} displayTitle={chatCaption(chat,chatPositions(s.chats).get(chat.id))}/>
   </div>
 </Dialog>}
 <div className="chat-heading" data-chat-expanded={wide||undefined}>
  <div className="pagehead">
   <div className="chat-ident">
    {canList&&<Button className="icon plain" data-chat-shelf-toggle="" aria-expanded={showList}
      aria-controls={showList?'chat-shelf':undefined} label={tr(showList?'Nascondi elenco chat':'Mostra elenco chat')}
      onClick={toggleShelf}>{showList?<PanelLeftClose/>:<PanelLeftOpen/>}</Button>}
    {messageQuery(page)&&<Button className="icon plain" label={tr('Torna ai risultati')}
      onClick={()=>searchAgain(page)}><ArrowLeft aria-hidden/></Button>}
    <h1 title={title}>{title}</h1>
   </div>
   <fieldset className="chat-options" hidden={wide} disabled={voicePending} title={voiceHint}
     aria-label={voiceHint??tr('Parametri del progetto')}>
    <ConfigBar controller={manager} expanded={false}/>
   </fieldset>
   <div className="actions">
    <MemoryButton manager={manager}/>
    {!wide&&<>
     {!showList&&<>
      <Button className="icon" label={tr('Nuova chat')} onClick={()=>newChat()}><SquarePen/></Button>
      <Button className="icon" label={tr("Cronologia")} onClick={()=>open('history')}><History/></Button>
     </>}
     <Button className="icon chat-detail-toggle" label={details?tr('Nascondi dettagli'):tr('Mostra dettagli')} aria-expanded={details}
       onClick={()=>save(hard?{chatDetails:!details}:{simpleChatDetails:!details})}>
       {details?<PanelRightClose/>:<PanelRightOpen/>}<span className="chat-detail-caption">{tr('Dettagli')}</span>
     </Button>
    </>}
    <Button className="icon" data-chat-more="" aria-haspopup="dialog" label={tr('Opzioni della chat')} onClick={()=>setOptions(true)}><MoreHorizontal/></Button>
    <Button className="icon focus-toggle" data-chat-focus="" aria-pressed={wide} aria-keyshortcuts="Control+Shift+F"
      label={tr(wide?'Ripristina vista chat':'Espandi chat')} hint={tr(wide?'Ripristina vista chat':'Espandi chat')+' · Ctrl Shift F'}
      onClick={()=>setWide(!wide)}>{wide?<Minimize2/>:<Maximize2/>}</Button>
   </div>
  </div>
 </div>
 <div ref={root} className={'twocol conversation'+(details?'':' chat-only')+(narrow?' chat-narrow':'')} style={{'--detail-size':panel+'%'} as React.CSSProperties}>
 <Thread key={JSON.stringify([s.profile.id,s.project,chat.id])} manager={manager} find={find}/>
 {details&&<>{!narrow&&<div className="resizebar" {...separator}/>}
 <aside className="panel column"><div className="inline spread wrap"><h2>{tr("Conversazione")}</h2>{hard?<Button className="small" hint={tr("Motori e GPU")} onClick={()=>go(s.connection?.active?'connections':'bench')}>{s.connection?.active?tr(s.connection.engine):s.settings.backend&&s.settings.backend!=='auto'?s.settings.backend:'Auto'} <ArrowRight size={16}/></Button>:<Button className="icon" label={tr('Rinomina chat')} onClick={()=>open('renameChat')}><Pencil size={18}/></Button>}</div><ProjectRows manager={manager}/>
 <div className="inline spread wrap"><small>{s.usageEstimated?tr('Consumo stimato · {count} token',{count:s.usage.toLocaleString(regional())}):tr("Utilizzo chat")+' · '+tr('{count} token',{count:s.usage.toLocaleString(regional())})}</small><Button className="icon" label={tr("Esporta chat")} onClick={exportChat}><Download size={18}/></Button></div>
 <Button primary className="push" onClick={()=>open('chooseProject')}>{tr("Cambia spazio")}</Button></aside></>}
 </div></>
}
