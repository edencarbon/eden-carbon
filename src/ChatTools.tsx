import {useEffect,useState} from 'react'
import {ArrowRight, BookOpenText, Clapperboard, Image, Network, Globe, Mic, Plug, Puzzle, ScanText} from 'lucide-react'
import {api,current,go,fail} from './client'
import {Button,Dialog} from './ui'
import {openDraft} from './launch/open'
import SendDraft from './routines/SendDraft'
import {draftIssue,type ActionTarget} from './routines/handoff'
import type {Opening} from './launch/intent'
import {tr} from './i18n'
import type {ExtensionRow,ToolResult} from './extensions/types'

type Props={project:string;chat:string;input:string;close:()=>void;insert:(text:string)=>void}
export default function ChatTools({project,chat,input,close,insert}:Props) {
  const [target,choose]=useState<ActionTarget|Opening>()
  const [skills,load]=useState<ExtensionRow[]>()
  const [selected,select]=useState<ExtensionRow>()
  const [result,display]=useState('')
  useEffect(()=>{
    let live=true
    api<ExtensionRow[]>('extension.list',{project,kind:'skill',activeOnly:true})
      .then(rows=>{if(live)load(rows)})
      .catch(error=>{if(live){load([]);fail(error)}})
    return ()=>{live=false}
  },[project])
  function here(){return current().project===project&&current().chat===chat}
  async function review(row:ExtensionRow){
    const draft=await api<ToolResult>('extension.run',{project,id:row.id,rev:row.rev,input})
    if(here()){select(row);display(draft.text)}
  }
  async function apply(row:ExtensionRow){
    if(!here())return close()
    // Review is deliberately separate from insertion. Check revision and permission again.
    const draft=await api<ToolResult>('extension.run',{project,id:row.id,rev:row.rev,input})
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
  return <Dialog title={selected?.manifest.name||tr('Strumenti della chat')} onClose={close}
    footer={selected?<><Button onClick={()=>select(undefined)}>{tr('Indietro')}</Button>
      <Button primary data-chat-tool="insert" onClick={()=>apply(selected)}>{tr('Inserisci nella bozza')}<ArrowRight size={16}/></Button></>:<Button onClick={close}>{tr('Chiudi')}</Button>}>
    {selected?<><p>{tr('Controlla le istruzioni e il tuo testo. Potrai modificarli prima di inviare.')}</p>
      <pre className="joboutput skill-review">{result}</pre></>:<>
      <small>{tr('Trasferisci solo il testo della bozza. Potrai rivederlo prima di iniziare.')}</small>
      <div className="chat-toolbox">
        <Button onClick={()=>aim('automations')}><Network/>{tr('Automatizza')}</Button>
        <Button onClick={()=>aim('image')}><Image/>{tr('Genera immagine')}</Button>
        <Button onClick={()=>aim('video')}><Clapperboard/>{tr('Genera video')}</Button>
        {!!input.trim()&&<>
          <Button data-chat-tool="plugins" onClick={()=>choose('plugins')}><Puzzle/>{tr('Plugin')}</Button>
          <Button data-chat-tool="mcp" onClick={()=>choose('mcp')}><Plug/>MCP</Button>
        </>}
      </div>
      <small>{tr('Apri uno strumento senza trasferire la bozza')}</small>
      <div className="chat-toolbox">
        <Button onClick={()=>go('voice')}><Mic/>{tr('Voce locale')}</Button>
        <Button onClick={()=>go('desktop')}><ScanText/>{tr('Assistente desktop')}</Button>
        <Button onClick={()=>go('research')}><Globe/>{tr('Ricerca web')}</Button>
        {!input.trim()&&<>
          <Button onClick={()=>go('extensions','plugins')}><Puzzle/>{tr('Plugin')}</Button>
          <Button onClick={()=>go('extensions','mcp')}><Plug/>MCP</Button>
        </>}
      </div>
      <div className="inline spread wrap"><h3>{tr('Skill attive')}</h3>
        <Button onClick={()=>go('extensions','skills')}><BookOpenText size={17}/>{tr('Gestisci skill')}</Button>
      </div>
      {skills?.length===0&&<p className="muted">{tr('Attiva una skill per aggiungere istruzioni alla bozza.')}</p>}
      {skills?.map(row=><Button className="chat-tool" key={row.id} data-chat-skill={row.manifest.id} onClick={()=>review(row)}>
        <span><strong>{row.manifest.name}</strong><small>{row.manifest.description}</small></span><ArrowRight size={17}/>
      </Button>)}
    </>}
  </Dialog>
}
