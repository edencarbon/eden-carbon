import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Copy, FileImage, Film, Images, LoaderCircle, Square, X } from 'lucide-react'
import { activeChat, api, notify, route, snapshot } from '../../client'
import { regional, tr } from '../../i18n'
import SendDraft from '../../routines/SendDraft'
import type { State } from '../../types'
import { Button, Dialog } from '../../ui'
import {
  expired, explanation, invalidAnswer, invalidFile, mediaOwner, questionIssue, questionLimit, questionSize,
  readAnswer, requestFor, scope, selection, stillHere, ticketOf,
  type Answer, type Owner, type Selection,
} from './model'
import './media.css'

type Origin = Owner & { page:ReturnType<typeof route.get> }
type Work = { ticket?:string; timer?:number; started?:boolean }
type Stage =
  | { kind:'choose'; message?:string }
  | { kind:'picking' }
  | { kind:'review'; file:Selection; until:number }
  | { kind:'running' }
  | { kind:'result'; answer:Answer }

function valid(origin:Origin) {
  const live=snapshot.get()
  return !!live && route.get()===origin.page && origin.page.view==='chat' &&
    stillHere(origin,live) && !activeChat(live)
}

// The panel is a sibling of the composer. Drops in a dialog must never
// reach the composer's ordinary text-file attachment handler.
export function useManagedMedia(s:State,blocked:boolean,onOpen:()=>void) {
  const page=route.use()
  const [origin,show]=useState<Origin>()
  const link=s.connection
  const visible=!!link?.active && !!link.managed && !link.cloud && link.engine==='Basalt'
  const source=mediaOwner(s)
  const open=origin && !blocked && origin.page===page && stillHere(origin,s)
  useLayoutEffect(()=>{
    if(origin && !open)show(undefined)
  },[origin,open])

  function start() {
    if(!source || blocked || origin)return
    const next={...source,page}
    if(!valid(next))return
    onOpen()
    show(next)
  }
  return {
    button:visible && <Button data-media="open" className="small managed-media-open"
      hint={tr(!source||blocked?'Attendi che Basalt e la chat siano disponibili.':'Fai una domanda su una foto o un video del PC.')}
      aria-haspopup="dialog" disabled={!source || blocked} onClick={start}>
      <Images size={17} aria-hidden="true"/>{tr('Foto o video')}
    </Button>,
    dialog:open && origin && <MediaDialog key={JSON.stringify([origin.profile,origin.project,origin.chat,origin.id,origin.model])} origin={origin} close={()=>show(undefined)}/>,
  }
}

function time(at:number) {
  return new Date(at).toLocaleTimeString(regional(),{hour:'2-digit',minute:'2-digit',second:'2-digit'})
}
function fileSize(bytes:number) {
  const scale=bytes>=1024*1024?1024*1024:bytes>=1024?1024:1
  const unit=scale===1?'B':scale===1024?'KiB':'MiB'
  return (bytes/scale).toLocaleString(regional(),{maximumFractionDigits:2})+' '+unit
}
function seconds(ms:number){
  return (ms/1000).toLocaleString(regional(),{maximumFractionDigits:3})+' s'
}
function Preview({file,until,remove}:{file:Selection;until:number;remove:()=>void}) {
  const [broken,hide]=useState(false)
  const Icon=file.kind==='video'?Film:FileImage
  return <div className="mm-file" data-media="file">
    {file.preview && !broken
      ? <img alt={tr('Miniatura del file selezionato')} src={file.preview} onError={()=>hide(true)}/>
      : <Icon size={28} aria-hidden="true"/>}
    <div>
      <strong><bdi>{file.name}</bdi></strong>
      <small>{tr(file.kind==='video'?'Video':'Immagine')} · {file.width} × {file.height} px · <span title={file.bytes.toLocaleString(regional())+' B'}>{fileSize(file.bytes)}</span>
        {file.durationMs!=null && ' · '+seconds(file.durationMs)}</small>
      <small>{tr('Scade alle {time}',{time:time(until)})}</small>
    </div>
    <Button className="icon" data-media="remove" label={tr('Rimuovi')} onClick={remove}><X/></Button>
  </div>
}

function MediaDialog({origin,close}:{origin:Origin;close:()=>void}) {
  const [stage,set]=useState<Stage>({kind:'choose'})
  const [prompt,write]=useState('')
  const [approved,allow]=useState(false)
  const [sharing,share]=useState(false)
  const action=useRef<Work|undefined>(undefined)
  const live=useRef(true)
  const chooser=useRef<HTMLDivElement>(null)
  const question=useRef<HTMLTextAreaElement>(null)
  const answer=useRef<HTMLDivElement>(null)
  const here=()=>live.current && valid(origin)
  const owns=(step:Work)=>action.current===step && here()
  const issue=questionIssue(prompt)
  const ready=!!prompt.trim() && !issue

  function revoke(ticket?:string) {
    if(!ticket)return
    void api('managed.media.cancel',{...scope(origin),ticket}).catch(()=>{
      if(stillHere(origin,snapshot.get()))notify('Interruzione non confermata. Controlla Basalt in Connessioni.',true)
    })
  }
  function drop() {
    const step=action.current
    action.current=undefined
    window.clearTimeout(step?.timer)
    revoke(step?.ticket)
  }
  function reset(message?:string) {
    drop()
    allow(false)
    set({kind:'choose',message})
  }
  function dismiss() {
    live.current=false
    drop()
    close()
  }
  useLayoutEffect(()=>{
    live.current=true
    window.addEventListener('pagehide',dismiss)
    return ()=>{
      window.removeEventListener('pagehide',dismiss)
      live.current=false
      drop()
    }
  },[])
  useEffect(()=>{
    if(stage.kind==='choose')chooser.current?.querySelector('button')?.focus()
    if(stage.kind==='review')question.current?.focus()
    if(stage.kind==='result' && !sharing)answer.current?.focus()
  },[stage.kind,sharing])

  async function pick() {
    if(!here() || action.current || stage.kind!=='choose')return
    const step:Work={}
    action.current=step
    set({kind:'picking'})
    try {
      const raw=await api('managed.media.pick',scope(origin))
      if(!owns(step)){revoke(ticketOf(raw));return}
      if(raw===null)return reset()
      step.ticket=ticketOf(raw)
      const file=selection(raw,origin.model)
      if(!file)return reset(invalidFile)
      const until=Date.now()+file.expiresIn*1000
      step.timer=window.setTimeout(()=>{
        if(owns(step) && !step.started)reset(expired)
      },file.expiresIn*1000)
      allow(false)
      set({kind:'review',file,until})
    } catch (error) {
      if(owns(step))reset(explanation(error,invalidFile))
    }
  }
  async function ask() {
    const step=action.current
    if(!step || step.started || !owns(step) || stage.kind!=='review' || step.ticket!==stage.file.ticket)return
    const now=Date.now()
    if(now>=stage.until)return reset(expired)
    const args=requestFor(origin,snapshot.get(),stage.file,stage.until,now,prompt,approved)
    if(!args)return
    step.started=true
    window.clearTimeout(step.timer)
    allow(false)
    set({kind:'running'})
    try {
      const raw=await api('managed.media.ask',args)
      if(!owns(step))return
      const result=readAnswer(raw,origin.model)
      if(!result)return reset(invalidAnswer)
      action.current=undefined
      set({kind:'result',answer:result})
    } catch (error) {
      if(owns(step))reset(explanation(error,invalidAnswer))
    }
  }
  async function copy() {
    if(!here() || stage.kind!=='result')return
    await navigator.clipboard.writeText(stage.answer.text)
    if(here())notify('Risposta copiata')
  }
  if(stage.kind==='result' && sharing)return <SendDraft project={origin.project} text={stage.answer.text}
    choices={['chat']} untrusted validateSource={here} close={()=>share(false)}/>

  const running=stage.kind==='running'
  const selecting=stage.kind==='picking'
  const result=stage.kind==='result'
  return <Dialog wide title={tr('Chiedi a Basalt')} onClose={dismiss} footer={<>
    <Button data-media="close" onClick={dismiss}>
      {running&&<Square size={15} aria-hidden="true"/>}
      {tr(running?'Interrompi':result?'Chiudi':'Annulla')}
    </Button>
    {stage.kind==='review' && <Button data-media="ask" primary disabled={!ready||!approved} onClick={ask}>
      {tr('Analizza una volta')}<ArrowRight size={17} aria-hidden="true"/>
    </Button>}
    {result && <Button primary data-media="draft" onClick={()=>{if(here())share(true)}}>
      {tr('Apri come bozza')}<ArrowRight size={17} aria-hidden="true"/>
    </Button>}
  </>}>
    <section className="mm-body" data-media-stage={stage.kind}>
      <div className="mm-local"><span>{tr('Gestito da EDEN')}</span><bdi>{origin.model}</bdi></div>
      {stage.kind==='choose' && <>
        <p>{tr('Scegli un solo file dal PC. Potrai controllarlo prima dell’analisi.')}</p>
        <div ref={chooser} className="mm-pick">
          <Button data-focus data-media="pick" primary onClick={pick}>
            <Images size={19} aria-hidden="true"/>{tr('Scegli foto o video')}
          </Button>
          <small>{tr('JPEG o PNG fino a 8 MiB. MP4 fino a 16 MiB, 10 secondi e 1920 × 1080 px, anche verticale.')}</small>
        </div>
        {stage.message && <div className="callout" role="alert">{tr(stage.message)}</div>}
      </>}
      {stage.kind==='review' && <Preview file={stage.file} until={stage.until} remove={()=>reset()}/>}
      {(selecting||running) && <div className="mm-status" role="status">
        <LoaderCircle className="spin" size={18} aria-hidden="true"/>
        {tr(selecting?'Scelta del file in corso…':'Analisi sul PC in corso…')}
      </div>}
      {(stage.kind==='choose'||stage.kind==='review') && <>
        <label className="mm-question">
          <span>{tr('Domanda')}<small>{questionSize(prompt).toLocaleString(regional())} / {questionLimit.toLocaleString(regional())} B</small></span>
          <textarea ref={question} data-media="question" value={prompt} rows={3}
            aria-label={tr('Domanda')} aria-invalid={!!issue} autoComplete="off" spellCheck={false} dir="auto"
            placeholder={tr('Che cosa si vede sullo sfondo?')}
            onChange={event=>{write(event.currentTarget.value);allow(false)}}/>
        </label>
        {issue && <small role="alert">{tr(issue)}</small>}
        <p>{tr('EDEN legge il file originale completo solo su questo PC. Basalt riceve la domanda e l’immagine elaborata o fino a 2 fotogrammi al secondo, senza audio. La cronologia resta esclusa.')}</p>
        {stage.kind==='review' && <label className="check mm-check">
          <input type="checkbox" data-media="consent" checked={approved} disabled={!ready} onChange={e=>allow(e.currentTarget.checked)}/>
          {tr('Autorizzo questa analisi locale del file e della domanda.')}
        </label>}
      </>}
      {running && <small>{tr('Interrompere l’attesa può lasciare il calcolo attivo su Basalt.')}</small>}
      {stage.kind==='result' && <>
        <div className="mm-summary">
          <h3>{tr('Risposta locale')}</h3>
          <small>{seconds(stage.answer.elapsed)}</small>
          <Button className="small" data-media="copy" onClick={copy}><Copy size={16} aria-hidden="true"/>{tr('Copia')}</Button>
        </div>
        {stage.answer.partial && <small role="status" data-media="partial">
          {tr('Risposta parziale. Basalt ha raggiunto il limite di generazione.')}
        </small>}
        <div ref={answer} data-media="answer" className="mm-answer" tabIndex={0} role="region"
          aria-label={tr('Risposta locale')} dir="auto">{stage.answer.text}</div>
        <small>{tr('Questa risposta resta in memoria fino alla chiusura. Puoi copiarla o rivederla come bozza in una nuova chat.')}</small>
      </>}
    </section>
  </Dialog>
}
