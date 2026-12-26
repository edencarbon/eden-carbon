import {BookOpenText, Plug, Puzzle} from 'lucide-react'
import {go,route} from './client'
import {tr} from './i18n'
import {Button,PageHead} from './ui'
import ExtensionsPanel from './ExtensionsPanel'
import Mcp from './Mcp'
import {IncomingText} from './actionbridge/Incoming'

const tabs = [
  ['plugins','Plugin',Puzzle],
  ['skills','Skill',BookOpenText],
  ['mcp','MCP',Plug],
] as const

export default function Extensions(){
  const target=route.use().target
  const active=target==='skills'||target==='mcp'?target:'plugins'
  return <>
    <PageHead title={tr('Plugin e skill')}/>
    <div role="group" className="tabs" aria-label={tr('Plugin e skill')}>
      {tabs.map(([key,label,Icon])=>
        <Button key={key} data-ext-tab={key} aria-pressed={key===active}
          className={key===active?'selected':''} onClick={()=>go('extensions',key)}>
          <Icon size={16} aria-hidden="true"/>{tr(label)}
        </Button>)}
    </div>
    <IncomingText>
      {active==='mcp'?<Mcp/>:<ExtensionsPanel kind={active==='skills'?'skill':'plugin'}/>}
    </IncomingText>
  </>
}
