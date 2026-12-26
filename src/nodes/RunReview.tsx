import { useLayoutEffect, useRef, useState } from 'react'
import { FileText, ScrollText, ShieldCheck } from 'lucide-react'
import { api, fail, go, refresh, route, snapshot, time } from '../client'
import { regional, tr } from '../i18n'
import type { Ref, Settings, State } from '../types'
import type { Graph } from '../workflow'
import './runReview.css'

type Input = {
  project: string
  graph: Graph
  prompt: string
  name: string
  refs: (Ref & {rev?:number})[]
  review: Pick<Settings, 'model'|'context'|'limit'|'budget'|'temperature'|'backend'|'instructions'>
}
type Receipt = {
  ticket:string; expiresIn:300; project:string; name:string; model:string
  context:number; limit:number; budget:number; inputEstimate:number
  sources:number; destination:string; instructions:string
}
type Card = Omit<Receipt,'ticket'|'expiresIn'> & {
  prompt:string; refs:Input['refs']; projectName:string; modelName:string; expires:number
}
type Attempt = {
  input:Input; stamp:string; origin:ReturnType<typeof route.get>
  expires:number; ticket?:string; timer?:number
}
const changed='Le impostazioni sono cambiate. Prepara un nuovo avvio'
const expired='La conferma del flusso è scaduta o i dati sono cambiati. Rivedi l’avvio.'
const unavailable='Revisione non disponibile. Controlla il flusso e riprova.'
const uncertain='Avvio non confermato. Controlla la coda prima di riprovare.'
const known=new Set([changed,expired,unavailable,uncertain,
  'Le fonti sono cambiate. Prepara un nuovo avvio','Fonte non disponibile nel progetto',
  'Allegati troppo grandi per la richiesta','Configurazione troppo lunga','Richiesta troppo grande',
  'Scegli un modello installato e un contesto supportato','Riprendi la coda prima di iniziare',
  'Budget insufficiente. Aumenta il budget o riduci la risposta massima',
  'La risposta deve lasciare spazio alle istruzioni e al messaggio','Arresto globale attivo',
])
function reason(e:unknown,fallback:string) {
  const text=e instanceof Error?e.message:typeof e==='string'?e:''
  // Never surface a native exception containing a ticket, prompt or path.
  return known.has(text)?text:fallback
}
const isTicket=(v:unknown):v is string=>typeof v==='string' && /^[a-f0-9]{32}$/.test(v)
function discard(project:string,ticket:unknown){
  if(isTicket(ticket))void api('flow.discard',{project,ticket}).catch(()=>{})
}

// Bind the exact outgoing payload and the data relevant to this review. A
// replacement snapshot with unchanged values must not evict an active review.
function signature(s:State,input:Input){
  const project=s.projects.find(p=>p.id===input.project)
  const model=s.models.find(m=>m.id===input.review.model)
  const refs=input.refs.map(r=>{
    if(r.type==='note'){
      const n=s.notes.find(n=>n.id===r.id)
      return n && [n.id,n.title,n.modified,n.rev,n.archived,n.excluded]
    }
    const a=s.assets.find(a=>a.id===r.id)
    return a && [a.id,a.name,a.kind,a.bytes,a.created]
  })
  return JSON.stringify([input,s.project,s.chat,s.profile.id,s.profile.locale,s.profile.offline,s.profile.energy,s.settings,
    s.connection?.active,s.connection?.id,s.connection?.model,s.paused,s.stopped,project?.name,project?.archived,
    model?.name,model?.context,model?.bytes,model?.installed,refs])
}
function valid(value:Receipt,input:Input){
  const config=input.review
  return !!value && isTicket(value.ticket) && value.expiresIn===300 &&
    value.project===input.project && value.name===input.name.trim() && value.model===config.model &&
    value.context===config.context && value.limit===config.limit && value.budget===config.budget &&
    Number.isSafeInteger(value.inputEstimate) && value.inputEstimate>=0 && value.sources===input.refs.length &&
    ['Report Markdown','Bozza Markdown','Risposta chat'].includes(value.destination) &&
    value.destination===input.graph.nodes.find(n=>n.data.kind==='dest')?.data.value &&
    typeof value.instructions==='string' && !!value.instructions.trim()
}

export function useRunReview(s:State,input:Input|undefined){
  const [card,show]=useState<Card>()
  const [pending,wait]=useState(false)
  const [error,warn]=useState('')
  const slot=useRef<Attempt|undefined>(undefined)
  const mounted=useRef(false)
  const sending=useRef(false)
  function release(){
    const attempt=slot.current
    slot.current=undefined
    if(attempt){
      window.clearTimeout(attempt.timer)
      discard(attempt.input.project,attempt.ticket)
    }
  }
  function reset(message=''){
    release()
    show(undefined)
    wait(false)
    warn(message)
  }
  function current(attempt:Attempt){
    const live=snapshot.get()
    return mounted.current && slot.current===attempt && route.get()===attempt.origin &&
      !!live && !live.paused && !live.stopped && live.project===attempt.input.project &&
      signature(live,attempt.input)===attempt.stamp
  }
  useLayoutEffect(()=>{
    mounted.current=true
    return ()=>{mounted.current=false;release()}
  },[])
  useLayoutEffect(()=>{
    const attempt=slot.current
    if(attempt && (!input || signature(s,input)!==attempt.stamp || !current(attempt)))
      reset(input ? changed : '')
  })
  async function prepare(){
    if(!input || slot.current || sending.current || s.paused || s.stopped)return
    const model=s.models.find(m=>m.id===input.review.model)
    const project=s.projects.find(p=>p.id===input.project)
    if(!model || !project || project.archived){warn(changed);return}
    const attempt:Attempt={
      input:structuredClone(input),stamp:signature(s,input),origin:route.get(),expires:Date.now()+300000,
    }
    slot.current=attempt
    if(!current(attempt)){reset(changed);return}
    warn('')
    wait(true)
    try{
      const data=await api<Receipt>('flow.prepare',attempt.input)
      if(!current(attempt)){
        discard(attempt.input.project,data?.ticket)
        if(slot.current===attempt)reset(changed)
        return
      }
      attempt.ticket=data?.ticket
      if(!valid(data,attempt.input)){reset(unavailable);return}
      const left=attempt.expires-Date.now()
      if(left<=0){reset(expired);return}
      attempt.timer=window.setTimeout(()=>{if(slot.current===attempt)reset(expired)},left)
      wait(false)
      show({project:data.project,name:data.name,model:data.model,context:data.context,limit:data.limit,
        budget:data.budget,inputEstimate:data.inputEstimate,sources:data.sources,destination:data.destination,
        instructions:data.instructions,expires:attempt.expires,prompt:attempt.input.prompt.trim(),
        refs:attempt.input.refs,projectName:project.name,modelName:model.name})
    }catch(e){
      if(slot.current===attempt)reset(reason(e,unavailable))
    }
  }
  async function confirm(){
    const attempt=slot.current
    if(sending.current || !card || !attempt?.ticket)return
    if(!input || signature(s,input)!==attempt.stamp || !current(attempt)){reset(changed);return}
    if(Date.now()>=attempt.expires){reset(expired);return}
    // Consume this exact review before IPC, even on a double click. The stored
    // request is immutable and is never reconstructed from the visible summary.
    sending.current=true
    slot.current=undefined
    window.clearTimeout(attempt.timer)
    try {
      const result=await api<{id:string}>('flow.submit',{
        ...attempt.input,consent:true,ticket:attempt.ticket,
      })
      if(!result?.id)throw Error(uncertain)
      // A failed refresh must not cause another submission. Respect navigation
      // made while the worker was registering the job.
      await refresh().catch(fail)
      if(mounted.current && route.get()===attempt.origin && snapshot.get()?.project===attempt.input.project)
        go('agents',result.id)
    } catch(e){
      discard(attempt.input.project,attempt.ticket)
      sending.current=false
      if(mounted.current)reset(reason(e,uncertain))
    }
  }
  return {card,error,pending,prepare,confirm,reset}
}

const count=(n:number)=>n.toLocaleString(regional())
export function RunSummary({card}:{card:Card}){
  return <div className="nodesRun flow-receipt" data-flow-review="">
    <div className="flow-receipt-top">
      <strong><ShieldCheck size={18} aria-hidden="true"/>{tr('Solo locale')}</strong>
      <small>{tr('Anteprima valida fino alle {time}',{time:time(card.expires)})}</small>
    </div>
    <h3 data-focus tabIndex={-1}><bdi>{card.name}</bdi></h3>
    <dl className="flow-receipt-facts">
      <div><dt>{tr('Progetto')}</dt><dd><bdi>{card.projectName}</bdi></dd></div>
      <div><dt>{tr('Modello locale')}</dt><dd><bdi>{card.modelName}</bdi></dd></div>
      <div>
        <dt>{tr('Destinazione')}</dt>
        <dd>{tr(card.destination)}
          {card.destination==='Risposta chat' ? ' · '+tr('Nuova chat') :
            card.destination==='Bozza Markdown' ? ' · '+tr('Nuova nota') : ''}
        </dd>
      </div>
    </dl>
    <section>
      <h4>{tr('Richiesta')}</h4>
      <div className="flow-receipt-text" data-flow-prompt="" dir="auto" tabIndex={0}>{card.prompt}</div>
    </section>
    <section>
      <h4>{tr('Fonti autorizzate')} · {count(card.sources)}</h4>
      {card.sources>0 ?
        <ul className="flow-receipt-sources">
          {card.refs.map(r=><li key={r.type+r.id}>
            {r.type==='note'?<ScrollText size={16} aria-hidden="true"/>:<FileText size={16} aria-hidden="true"/>}
            <bdi>{r.name}</bdi>
            <small>{tr(r.type==='note'?'Nota':'File')}{r.rev!=null?' · '+tr('Versione')+' '+count(r.rev):''}</small>
          </li>)}
        </ul>
        : <small>{tr('Questo percorso non usa fonti del progetto.')}</small>}
    </section>
    <section>
      <h4>{tr('Istruzioni effettive del modello')}</h4>
      <div className="flow-receipt-text" data-flow-instructions="" dir="auto" tabIndex={0}>{card.instructions}</div>
    </section>
    <dl className="flow-receipt-facts flow-receipt-tokens">
      <div><dt>{tr('Token in ingresso stimati')}</dt><dd>{count(card.inputEstimate)}</dd></div>
      <div><dt>{tr('Contesto / risposta')}</dt><dd>{count(card.context)} / {count(card.limit)}</dd></div>
      <div><dt>{tr('Budget di token')}</dt><dd>{count(card.budget)}</dd></div>
    </dl>
    <small>{tr('La stima dei token dipende dal testo. Il modello verifica il conteggio effettivo.')}</small>
    <p>{tr('Il risultato resta nei lavori. Solo la tua approvazione crea la nota o la chat.')}</p>
  </div>
}
