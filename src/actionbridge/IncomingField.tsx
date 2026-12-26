import {useState} from 'react'
import {tr} from '../i18n'
import {Button, Select} from '../ui'
import {plain, type Server, type Tool} from '../mcp/model'
import type {Values} from '../mcp/payload'
import {useIncoming} from './Incoming'
import {insertField, textFields} from './logic'

type Props = {
  server:Server
  tool:Tool
  values:Values
  busy:boolean
  raw:boolean
  apply:(name:string,next:Values)=>void
}

export function IncomingField({server,tool,values,busy,raw,apply}:Props) {
  const incoming = useIncoming()
  const [field,select] = useState('')
  if (!incoming || incoming.offer.tab!=='mcp' || !tool.allowed) return null
  const fields = textFields(server,tool)
  if (!fields.length) return <small>{tr('Lo strumento non accetta il trasferimento assistito. Scegline un altro.')}</small>
  if (raw) return <small>{tr('Per inserire il risultato, passa alla vista con i campi.')}</small>
  const chosen = fields.includes(field) ? field : ''
  const proposal = chosen ? insertField(server,tool,values,chosen,incoming.offer.text) : null
  function insert() {
    if (!incoming || !chosen || busy || raw) return
    const checked = insertField(server,tool,values,chosen,incoming.offer.text)
    if (checked.next && incoming.take()) apply(chosen,checked.next)
  }
  const label = tr('Campo per il risultato')
  return <section className="ab-field" aria-label={label}>
    <small><bdi>{plain(server.url)}</bdi> · <bdi>{plain(tool.name)}</bdi></small>
    <div className="ab-line">
      <Select label={label} value={chosen} disabled={busy} onChange={select}
        items={[[ '',label ], ...fields.map((name):[string,string]=>[name,plain(name)])]}/>
      <Button className="small" disabled={busy || !proposal?.next} onClick={insert} data-agent-insert="">
        {tr('Inserisci qui')}
      </Button>
    </div>
    {proposal?.error && <small role="alert">{tr(proposal.error)}</small>}
  </section>
}
