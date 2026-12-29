import {useId, useLayoutEffect, useRef, useState} from 'react'
import {ArrowUpRight, FileText, LayoutGrid, Monitor, ShieldCheck} from 'lucide-react'
import {api, current, go, route, stopping} from '../client'
import {tr} from '../i18n'
import {Button, Dialog} from '../ui'
import {ScreenDesk} from '../desktop/screens'
import {watchMinimize} from '../desktop/screens/minimize'
import {openNocaPanel} from '../noca/SetupReturn'
import type {WindowsIntent} from './windows'
import './windows-chat.css'

type Props = {project:string; chat:string; intent:WindowsIntent; close:()=>void}
type Request = {session?:string; timeout:number; watch:AbortController}
const result = {
  opened:'Blocco note è in primo piano.',
  requested:'Windows ha ricevuto la richiesta. Controlla se Blocco note è visibile.',
  cancelled:'Azione annullata',
  expired:'Richiesta scaduta',
  revoked:'Autorizzazione revocata',
  unavailable:'Blocco note non è disponibile. Controlla l’installazione di Windows.',
  unknown:'Esito non confermato. Controlla se Blocco note è aperto prima di riprovare.',
} as const
type Outcome = keyof typeof result

// Never infer a successful launch from the app losing focus, a timeout
// or an unrecognised response. The host owns the final Windows decision.
function Notepad({project,chat,close,here}:Pick<Props,'project'|'chat'|'close'>&{here:()=>boolean}) {
  const [status,setStatus]=useState<Outcome|'pending'>()
  const job=useRef<Request|undefined>(undefined)
  const panel=useRef<HTMLElement>(null),titleId=useId(),detailsId=useId()
  const reviewing=!status
  const scope={project,chat}
  // Direct entry uses Dialog's initial focus. Replacing the list in an
  // already open dialog or starting a request removes the active control.
  useLayoutEffect(()=>{
    const root=panel.current
    const dialog=root?.closest('dialog[open][data-front]')
    if(!root||!dialog||!here()||!document.hasFocus()||
       (document.activeElement!==document.body&&document.activeElement!==dialog))return
    root.querySelector<HTMLButtonElement>(reviewing?'[data-pc-note-no]':'[data-pc-note-close]')?.focus()
  },[reviewing])
  function release(session:string){
    void api('desktop.screens.release',{...scope,session}).catch(()=>{})
  }
  function finish(next?:Outcome){
    const active=job.current
    if(!active)return
    job.current=undefined
    window.clearTimeout(active.timeout)
    active.watch.abort()
    if(active.session)release(active.session)
    if(next)setStatus(next)
  }
  useLayoutEffect(()=>{
    const cancel=()=>finish('unknown')
    const hide=()=>{if(document.hidden)cancel()}
    const off=stopping.subscribe(()=>{if(stopping.get())cancel()})
    document.addEventListener('visibilitychange',hide)
    window.addEventListener('pagehide',cancel)
    return ()=>{
      off()
      document.removeEventListener('visibilitychange',hide)
      window.removeEventListener('pagehide',cancel)
      finish()
    }
  },[])
  async function review(){
    if(!here()||job.current||status||!document.hasFocus())return
    const request:Request={watch:new AbortController(),timeout:0}
    job.current=request
    const currentJob=()=>job.current===request
    const cancel=()=>{if(currentJob())finish('unknown')}
    setStatus('pending')
    request.timeout=window.setTimeout(cancel,4000)
    watchMinimize(request.watch.signal,cancel)
    try{
      const session=await api('desktop.screens.notepad.prepare',scope)
      if(typeof session!=='string'||!/^[a-f0-9]{32}$/.test(session))return cancel()
      if(!currentJob()||!here()||!document.hasFocus()){release(session);cancel();return}
      request.session=session
      window.clearTimeout(request.timeout)
      request.timeout=window.setTimeout(cancel,18000)
      const reply=await api('desktop.screens.notepad',{...scope,session,consent:true})
      if(!currentJob())return
      if(typeof reply!=='string'||!Object.hasOwn(result,reply))return cancel()
      request.session=undefined
      finish(reply as Outcome)
    }catch{cancel()}
  }
  return <section ref={panel} className="pc-note" data-pc-note={status||'review'} role="group" aria-labelledby={titleId} aria-describedby={detailsId}>
    <h3 id={titleId}><FileText size={20} aria-hidden/>{tr('Aprire Blocco note di Windows?')}</h3>
    {reviewing&&<>
      <p id={detailsId}>{tr('Windows può ripristinare le schede precedenti. EDEN non legge le schede e non passa file o testo. Conferma anche nella finestra di Windows.')}</p>
      <div className="inline wrap">
        <Button data-pc-note-no data-focus onClick={close}>{tr('No')}</Button>
        <Button data-pc-note-yes primary onClick={()=>void review()}>{tr('Sì, apri')}</Button>
      </div>
    </>}
    {status&&<>
      <p id={detailsId} role="status">{tr(status==='pending'?'Conferma in Windows. Hai fino a 15 secondi. Premi Esc per annullare.':result[status])}</p>
      <Button data-pc-note-close onClick={close}>{tr(status==='pending'?'Annulla':'Chiudi')}</Button>
    </>}
  </section>
}

export function WindowsChat({project,chat,intent,close}:Props) {
  const [start]=useState(()=>({page:route.get(),profile:current().profile.id}))
  const [note,showNote]=useState(false)
  function here(){
    const state=current()
    return !stopping.get()&&!document.hidden&&start.page.view==='chat'&&route.get()===start.page&&
      !!state&&!state.stopped&&!state.paused&&state.profile.id===start.profile&&state.project===project&&state.chat===chat
  }
  function leave(dest:'preview'|'noca'){
    if(!here())return
    close()
    if(dest==='preview')go('desktop','screens')
    else openNocaPanel('screens')
  }
  return <Dialog title={tr('Questo PC')+' · Windows'} onClose={close} newNoticesOnly>
    <div className="windows-chat" data-pc-chat={intent}>
      <div className="pc-local"><ShieldCheck size={18} aria-hidden/>
        <small>{tr('Controlli locali. Nessun dato di queste finestre viene inviato al modello.')}</small>
      </div>
      {intent==='notepad'||note?<Notepad project={project} chat={chat} close={close} here={here}/>:<>
        <ScreenDesk project={project} chat={chat} embedded={intent} paused={false} pauseNotice=""/>
        <div className="pc-routes">
          <Button className="plain" data-pc-route="note" onClick={()=>{if(here())showNote(true)}}>
            <FileText size={18} aria-hidden/><span>{tr('Apri Blocco note')}</span>
          </Button>
          <Button className="plain" data-pc-route="preview" onClick={()=>leave('preview')}>
            <Monitor size={18} aria-hidden/><span>{tr('Anteprima dal vivo')}
              <small>{tr('Scegli cosa condividere in Schermi.')}</small></span><ArrowUpRight size={16} aria-hidden/>
          </Button>
          <Button className="plain" data-pc-route="noca" onClick={()=>leave('noca')}>
            <LayoutGrid size={18} aria-hidden/><span>{tr('Schermi virtuali NOCA')}
              <small>{tr('Interagisci con i desktop Linux separati dal tuo PC.')}</small></span><ArrowUpRight size={16} aria-hidden/>
          </Button>
        </div>
      </>}
    </div>
  </Dialog>
}
