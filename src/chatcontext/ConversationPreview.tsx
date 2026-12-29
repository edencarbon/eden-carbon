import { tr } from '../i18n'
import './conversation-preview.css'

export type ServicePreview = {
  connection:string
  text:string
  digest:string
  bytes:number
  reserve?:number
  edenTools?:boolean
  messages?:{role:'system'|'assistant'|'user';content:string}[]
  historyIncluded?:number
  historyOmitted?:number
}

export function ConversationPreview({preview,managed}:{preview:ServicePreview;managed:boolean}){
  const messages=preview.messages
  if(!managed || !messages?.length || !messages.every(m=>
    (m.role==='user'||m.role==='assistant'||m.role==='system')&&typeof m.content==='string'
  )) return <pre className="connection-preview">{preview.text}</pre>
  const last=messages.at(-1)!
  if(last.role!=='user')return <pre className="connection-preview">{preview.text}</pre>
  const previous=messages.slice(0,-1)
  return <div className="chat-review" data-chat-review="">
    <pre className="connection-preview">{last.content}</pre>
    {!!previous.length&&<details>
      <summary>{tr('Contesto da inviare · {count} scambi precedenti',{count:preview.historyIncluded??0})}</summary>
      <div className="chat-review-turns" tabIndex={0}>
        {previous.map((row,index)=><div key={index}>
          <b>{row.role==='system'?tr('Istruzioni'):row.role==='user'?tr('Utente'):'EDEN Carbon'}</b>
          <pre>{row.content}</pre>
        </div>)}
      </div>
    </details>}
    {!!preview.historyOmitted&&<small role="status">{tr('Alcuni messaggi più vecchi restano nella chat ma non entrano in questa richiesta.')}</small>}
  </div>
}
