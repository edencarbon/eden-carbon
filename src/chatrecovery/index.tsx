import { useLayoutEffect, useMemo, useState } from 'react'
import { Pencil } from 'lucide-react'
import { activeChat, notify, route } from '../client'
import { tr } from '../i18n'
import type { State } from '../types'
import { Button, Dialog } from '../ui'
import { recoverable, referenceName, sameRecovery, type Recovery } from './logic'
import './recovery.css'

const changed='La chat o la bozza è cambiata. Controlla prima di recuperare la richiesta.'
export function useRecovery(s:State){
  const origin=route.use()
  const offer=useMemo(()=>!activeChat(s)?recoverable(s):undefined,[s])
  const [picked,set]=useState<{item:Recovery;origin:typeof origin}>()
  const valid=picked && picked.origin===origin && sameRecovery(picked.item,offer)
  useLayoutEffect(()=>{
    if(!picked || valid)return
    set(undefined)
    if(picked.origin===origin && picked.item.chat===s.chat && picked.item.project===s.project)
      notify(changed,true)
  },[picked,valid,origin,s.chat,s.project])
  return {
    user:offer?.user,
    open:()=>{if(offer)set({item:offer,origin})},
    request:valid?picked?.item:undefined,
    close:()=>set(undefined),
  }
}

export function EditRequest({open}:{open:()=>void}){
  return <Button className="small recover-request" data-chat-recover="" onClick={open} aria-haspopup="dialog">
    <Pencil size={15} aria-hidden="true"/>{tr('Modifica richiesta')}
  </Button>
}

export function RecoveryDialog({item,occupied,close,submit}:{
  item:Recovery
  occupied:boolean
  close:()=>void
  submit:()=>Promise<boolean>
}){
  const [denied,setDenied]=useState(false)
  const blocked=occupied || denied
  async function accept(){
    if(blocked)return
    try {if(!await submit())setDenied(true)}
    catch {setDenied(true)}
  }
  return <Dialog title={tr('Modifica richiesta')} onClose={close} submit={accept}
    footer={<>
      <Button onClick={close}>{tr('Annulla')}</Button>
      <Button primary type="submit" data-chat-recover-confirm="" disabled={blocked}>{tr('Usa solo il testo')}</Button>
    </>}>
    <div className="recover-review" data-chat-recover-review="">
      <p>{tr('Il testo torna nella bozza di questa chat. La cronologia resta intatta e non viene inviato nulla.')}</p>
      <div className="recover-text" dir="auto" tabIndex={0} data-focus>{item.text}</div>
      {item.refs.length>0&&<section>
        <h3>{tr('Riferimenti')} · {item.refs.length}</h3>
        <p>{tr('I riferimenti non vengono allegati. Per usarli, selezionali di nuovo.')}</p>
        <ul>{item.refs.map((r,i)=><li key={i}>
          <small>{tr(r.type==='file'?'File':r.type==='note'?'Nota':'Chat')}</small>
          <bdi>{referenceName(r.name)}</bdi>
        </li>)}</ul>
      </section>}
      {blocked&&<p className="callout" role="alert">{tr(denied?changed:
        'Questa chat ha già una bozza. Puoi recuperare il testo quando il campo è vuoto e senza allegati.')}</p>}
    </div>
  </Dialog>
}
