import {useEffect,useRef,useState,type ReactNode} from 'react'
import {ArrowRight, BookOpenText, Clapperboard, Image, Network, Globe, LayoutGrid, Mic, Monitor, Plug, Puzzle, ScanText, Settings2, Users, Waypoints} from 'lucide-react'
import {api,current,go,fail,route} from './client'
import {Button,Dialog,Tabs} from './ui'
import {openDraft} from './launch/open'
import {openNocaPanel} from './noca/SetupReturn'
import {book} from './coordinator/session'
import SendDraft from './routines/SendDraft'
import {chatDraftGoal,coordinatorOwner,draftIssue,type ActionTarget} from './routines/handoff'
import type {Opening} from './launch/intent'
import {tr} from './i18n'
import {descriptionOf,titleOf} from './extensions/content'
import type {ExtensionRow,ToolResult} from './extensions/types'
import {ChatVision,type VisionAction} from './desktop/vision/ChatVision'

type Props={assistant:{enabled:boolean;toggle:(v:boolean)=>void};eligible:boolean;settingsOnly:boolean;project:string;chat:string;input:string;close:()=>void;insert:(text:string)=>void;vision:(action:VisionAction)=>void;coordinate:(text:string)=>void;shortcuts?:ReactNode}
export default function ChatTools({assistant,eligible,settingsOnly,project,chat,input,close,insert,vision,coordinate,shortcuts}:Props) {
  const [section,show]=useState('Chat')
  const [origin]=useState(()=>({page:route.get(),profile:current().profile.id,epoch:book.epoch(),owner:coordinatorOwner(current())}))
  const [target,choose]=useState<ActionTarget|Opening>()
  const [skills,load]=useState<ExtensionRow[]>()
  const [selected,select]=useState<ExtensionRow>()
  const [result,display]=useState('')
  const menu=useRef<HTMLDivElement>(null)
  const preview=useRef<HTMLPreElement>(null)
  const returnTo=useRef('')
  useEffect(()=>{
    if(settingsOnly)return
    let live=true
    api<ExtensionRow[]>('extension.list',{project,kind:'skill',activeOnly:true})
      .then(rows=>{if(live)load(rows)})
      .catch(error=>{if(live){load([]);fail(error)}})
    return ()=>{live=false}
  },[project,settingsOnly])
  function here(){return route.get()===origin.page&&current().profile.id===origin.profile&&current().project===project&&current().chat===chat}
  useEffect(()=>{
    // Both reviews replace the invoking button. Restore its new instance on return.
    const previous=returnTo.current
    returnTo.current=selected?.manifest.id??target??''
    if(target||(!selected&&!previous)||!here()||document.hidden||!document.hasFocus())return
    const next=selected?preview.current:
      Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[data-chat-skill],[data-chat-tool]')??[])
        .find(button=>button.dataset.chatSkill===previous||button.dataset.chatTool===previous)
    if(next?.closest('dialog[open][data-front]'))next.focus()
  },[selected,target])
  function readGoal(){
    const now=current()
    if(!now||origin.epoch!==book.epoch()||now.project!==project||now.chat!==chat||origin.page!==route.get()||origin.page.view!=='chat')return
    return chatDraftGoal(origin.owner,now,input)
  }
  async function review(row:ExtensionRow,button:HTMLButtonElement){
    const draft=await api<ToolResult>('extension.run',{project,id:row.id,rev:row.rev,input})
    if(button.isConnected&&here()){select(row);display(draft.text)}
  }
  async function apply(row:ExtensionRow){
    if(!here())return close()
    const reviewed=preview.current
    if(!reviewed)return
    // Review is deliberately separate from insertion. Check revision and permission again.
    const draft=await api<ToolResult>('extension.run',{project,id:row.id,rev:row.rev,input})
    // Back or Escape may have dismissed this preview during the check.
    if(preview.current!==reviewed||!reviewed.isConnected)return
    if(!here())return close()
    if(result!==draft.text){display(draft.text);return}
    insert(draft.text)
    close()
  }
  function aim(kind:Opening) {
    if(!here())return close()
    if(input.trim()&&draftIssue(kind,input))return choose(kind)
    openDraft(kind,project,input)
  }
  if(target)return <SendDraft key={target} project={project} text={input} choices={[target]} validateSource={here} close={()=>choose(undefined)}/>
  const goal=selected?undefined:readGoal()
  return <Dialog title={selected?titleOf(selected.manifest):tr('Strumenti della chat')} onClose={close}
    footer={selected?<><Button onClick={()=>select(undefined)}>{tr('Indietro')}</Button>
      <Button primary data-chat-tool="insert" onClick={()=>apply(selected)}>{tr('Inserisci nella bozza')}<ArrowRight size={16}/></Button></>:<Button onClick={close}>{tr('Chiudi')}</Button>}>
    {selected?<><p>{tr('Controlla le istruzioni e il tuo testo. Potrai modificarli prima di inviare.')}</p>
      <pre className="joboutput skill-review" ref={preview} tabIndex={0} dir="auto"
        role="region" aria-label={titleOf(selected.manifest)}>{result}</pre></>:<div ref={menu} className="chat-tool-sections">
      {!settingsOnly&&<Tabs value={section} items={['Chat','Schermi e attività','Altri strumenti']} onChange={show}/>}
      {(settingsOnly||section==='Chat')&&<>
      <div className="column eden-plain-switch">
        <label className="check"><input data-eden-enabled="" type="checkbox" checked={assistant.enabled}
          onChange={event=>{if(here())assistant.toggle(event.target.checked)}}/>
          <strong>{tr('Azioni di EDEN nella chat')}</strong>
        </label>
        <small>{eligible?tr('Scrivi «Mostrami i modelli» o «Avvia NOCA». Il modello può proporre uno strumento. Conferma le azioni importanti. La scelta vale per questa finestra.'):
          tr('Senza allegati o riferimenti puoi scrivere «Mostrami le finestre aperte» in ogni compito. Per le altre azioni scegli Chat.')}</small>
      </div>
      {!settingsOnly&&<>
      {shortcuts&&<div className="chat-toolbox" role="group" aria-label={tr('Azioni rapide')}>{shortcuts}</div>}
      <small>{input.trim()?tr('Trasferisci solo il testo della bozza. Potrai rivederlo prima di iniziare.'):tr('Crea')}</small>
      <div className="chat-toolbox">
        {goal&&<Button data-chat-tool="coordinator" aria-haspopup="dialog" onClick={()=>{
          if(readGoal()===goal)coordinate(goal)
        }}><Waypoints aria-hidden/>{tr('Coordina')}</Button>}
        <Button onClick={()=>aim('automations')}><Network/>{tr('Automatizza')}</Button>
        <Button onClick={()=>aim('image')}><Image/>{tr('Genera immagine')}</Button>
        <Button onClick={()=>aim('video')}><Clapperboard/>{tr('Genera video')}</Button>
        {!!input.trim()&&<>
          <Button data-chat-tool="plugins" onClick={()=>choose('plugins')}><Puzzle/>{tr('Plugin')}</Button>
          <Button data-chat-tool="mcp" onClick={()=>choose('mcp')}><Plug/>MCP</Button>
        </>}
      </div>
      </>}
      </>}
      {!settingsOnly&&section==='Schermi e attività'&&<>
      <small id="chat-desks">{tr('Schermi e attività')}</small>
      <div className="chat-toolbox" role="group" aria-labelledby="chat-desks" data-chat-screens="">
        <Button data-chat-tool="pc" onClick={()=>{if(here())go('desktop','screens')}}>
          <Monitor aria-hidden/><span>{tr('Questo PC')} · Windows</span></Button>
        <Button data-chat-tool="virtual" onClick={()=>{if(here())openNocaPanel('screens')}}>
          <LayoutGrid aria-hidden/><span>{tr('Schermi virtuali NOCA')} · Linux</span></Button>
        <Button data-chat-tool="noca" onClick={()=>{if(here())openNocaPanel()}}>
          <Settings2 aria-hidden/><span>{tr('Configurazione NOCA')}</span></Button>
        <Button data-chat-tool="agents" onClick={()=>{if(here())go('agents')}}>
          <Users aria-hidden/><span>{tr('Agenti')}</span></Button>
        <Button onClick={()=>go('desktop')}><ScanText/>{tr('Assistente desktop')}</Button>
        <ChatVision choose={vision}/>
      </div>
      </>}
      {!settingsOnly&&section==='Altri strumenti'&&<>
      <small>{tr('Apri uno strumento senza trasferire la bozza')}</small>
      <div className="chat-toolbox">
        <Button onClick={()=>go('voice')}><Mic/>{tr('Voce locale')}</Button>
        <Button onClick={()=>go('research')}><Globe/>{tr('Ricerca web')}</Button>
        <Button onClick={()=>go('extensions','plugins')}><Puzzle/>{tr('Plugin')}</Button>
        <Button onClick={()=>go('extensions','mcp')}><Plug/>MCP</Button>
      </div>
      <div className="inline spread wrap"><h3>{tr('Skill attive')}</h3>
        <Button onClick={()=>go('extensions','skills')}><BookOpenText size={17}/>{tr('Gestisci skill')}</Button>
      </div>
      {skills?.length===0&&<p className="muted">{tr('Attiva una skill per aggiungere istruzioni alla bozza.')}</p>}
      {skills?.map(row=><Button className="chat-tool" key={row.id} data-chat-skill={row.manifest.id} onClick={event=>review(row,event.currentTarget)}>
        <span><strong dir="auto">{titleOf(row.manifest)}</strong><small dir="auto">{descriptionOf(row.manifest)}</small></span><ArrowRight aria-hidden size={17}/>
      </Button>)}
      </>}
    </div>}
  </Dialog>
}
