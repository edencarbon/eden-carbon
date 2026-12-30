import {regional,tr} from '../i18n'
import type {Metrics} from '../types'
import {basaltUsage} from './replyUsage'
import './reply-usage.css'

// Keep the existing service details dialog and keyboard return path. These
// counts belong to the saved answer, even after changing models or projects.
export function replyUsageDetails(m:Metrics){
  const usage=basaltUsage(m)
  if(!usage)return
  const number=(n?:number)=>n?.toLocaleString(regional())??'—'
  return <span className="reply-usage">
    <strong>Basalt{m.model&&<> · <bdi>{m.model}</bdi></>}</strong>
    {usage.cached!==undefined&&m.prompt!=null&&<span data-prompt-reuse="">
      {tr('Token del prompt riutilizzati · {cached} di {total}',{cached:number(usage.cached),total:number(m.prompt)})}
      <span className="reply-usage-track" aria-hidden="true">
        <span style={{width:(100*usage.cached/m.prompt)+'%'}}/>
      </span>
    </span>}
    <span>{tr('Token comunicati dal servizio · input {input} · output {output}',{input:number(m.prompt),output:number(m.output)})}</span>
    {usage.reasoning!==undefined&&<span data-reasoning-tokens="">
      {tr('Token di risposta usati per il ragionamento · {count} di {total}',{count:number(usage.reasoning),total:number(m.output)})}
    </span>}
    {m.ttft!=null&&<span>{tr('Primo testo dopo {first} ms · Durata {total} ms.',{first:number(m.ttft),total:number(m.duration)})}</span>}
  </span>
}
