import {useId} from 'react'
import {BookOpenText, Folder, Plug, Puzzle} from 'lucide-react'
import {getProject,go,route,useStateData} from './client'
import {localTitle,tr} from './i18n'
import {Button,PageHead} from './ui'
import ExtensionsPanel from './ExtensionsPanel'
import Mcp from './Mcp'
import {IncomingText} from './actionbridge/Incoming'

const tabs = [
  ['plugins','Plugin',Puzzle,'Elabora testo sul PC'],
  ['skills','Skill',BookOpenText,'Prepara bozze per la chat'],
  ['mcp','MCP',Plug,'Collega strumenti esterni'],
] as const

export default function Extensions(){
  const s=useStateData(), uid=useId()
  const target=route.use().target
  const active=target==='skills'||target==='mcp'?target:'plugins'
  const title=tr('Plugin, skill e MCP')
  const project=localTitle(getProject(s).name)
  return <>
    <PageHead title={title}>
      <span className="ex-project"><Folder size={15} aria-hidden/>{tr('Progetto')} · <bdi title={project}>{project}</bdi></span>
    </PageHead>
    <div role="group" className="ex-tabs" aria-label={title}>
      {tabs.map(([key,label,Icon,detail])=>
        <Button key={key} data-ext-tab={key} aria-pressed={key===active}
          label={tr(label)} aria-describedby={uid+key} className="plain"
          onClick={()=>{if(key!==active)go('extensions',key)}}>
          <Icon size={17} aria-hidden/>
          <span>
            <strong>{tr(label)}</strong>
            <small id={uid+key}>{tr(key==='mcp'&&s.profile.offline?'MCP sospeso in modalità solo locale':detail)}</small>
          </span>
        </Button>)}
    </div>
    <IncomingText>
      {active==='mcp'?<Mcp/>:<ExtensionsPanel kind={active==='skills'?'skill':'plugin'}/>}
    </IncomingText>
  </>
}
