import {useEffect,useRef,useState} from 'react'
import {ArrowRight,Blocks} from 'lucide-react'
import {attempt,current,route,useStateData} from '../client'
import {tr} from '../i18n'
import {Button} from '../ui'
import {registry,runCommand,serviceAction} from '../registry'
import {NocaCommand} from '../noca/NocaCommand'
import {draftShortcut,type Opening} from '../launch/intent'
import SendDraft from '../routines/SendDraft'
import type {Message,State} from '../types'
import {validGoal} from '../noca/plan'
import actions from './actions.json'
import {offered,target as receiptTarget,type Receipt} from './logic'
import './style.css'

export function tool(id:unknown){
  if(typeof id!=='string'||!Object.hasOwn(actions,id))return
  const destination=actions[id as keyof typeof actions]
  if(destination.startsWith('/')){
    const draft=draftShortcut(destination)
    if(draft)return {draft:draft.kind,name:draft.kind==='image'?'Genera immagine':draft.kind==='video'?'Genera video':'Automazioni'}
    const action=serviceAction(destination)
    if(action&&!action.extra)return {command:action.command,name:action.command.name}
    return
  }
  const command=registry.find(item=>item.id===destination&&item.view)
  if(command)return {command,name:command.name}
}

// Read-only facts come from the current local snapshot. They are never sent
// to the model, persisted in a cloud conversation or interpreted as actions.
function summary(id:string,s:State) {
  switch(id) {
    case 'models': return tr('Modelli GGUF registrati · {n}',{n:s.models.length})
    case 'download_status':return tr('Download attivi · {n} · In attesa · {q}',{n:s.downloads.active.length,q:s.downloads.waiting.length})
    case 'job_status':return tr('Lavori attivi · {n}',{n:s.jobs.filter(j=>['running','starting','queued'].includes(j.status)).length})
    case 'project_info':return s.projects.find(p=>p.id===s.project)?.name
  }
}
type Props={message:Message;grant:Receipt;dismiss:()=>void}
type Review={id:string;text:string;kind:Opening|'coordinator'}
export function Proposal({message,grant,dismiss}:Props){
  const s=useStateData(),page=route.use()
  const [review,setReview]=useState<Review>(),lock=useRef(false)
  const [expired,expire]=useState(false)
  useEffect(()=>{
    const timer=window.setTimeout(()=>expire(true),Math.max(0,grant.expires-Date.now()))
    return ()=>window.clearTimeout(timer)
  },[grant])
  const now=Date.now(),ended=expired||now>=grant.expires
  const request=offered(s,message,grant,page,now)
  const target=tool(request?.id)
  // Keep the user's editor mounted when its invitation expires, never its
  // permission. Do not recover text across chats, connections or projects.
  const editor=review&&page===grant.page&&s.profile.id===grant.profile&&s.project===grant.project&&
    s.chat===grant.chat&&!s.stopped&&receiptTarget(s)===grant.target&&message.id===grant.message&&
    s.messages.at(-2)?.text===review.text&&<SendDraft project={grant.project} text={review.text}
      choices={[review.kind]} recoverStaleText={ended} onCoordinated={dismiss}
      validateSource={()=>{
        const fresh=offered(current(),message,grant,route.get(),Date.now())
        return !ended&&fresh?.id===review.id&&fresh.user===review.text
      }}
      close={()=>{setReview(undefined);if(ended)dismiss()}}/>
  if(ended)return <>{null}{editor}</>
  if(!request||!target)return null
  const valid=()=>offered(current(),message,grant,route.get(),Date.now())?.id===request.id
  const command=target.command
  const draft=target.draft
  const fact=summary(request.id,s)
  const handoff=draft??(request.id==='coordinate'?'coordinator':undefined)
  const control=command?.control
  // The existing status and consent cards own NOCA calls and server checks.
  // Never synthesize a click or forward a model-supplied argument.
  if(control&&control.action!=='plan')return <div data-eden-proposal={request.id} className="eden-offer"
    onClickCapture={e=>{
      if(!valid()){e.preventDefault();e.stopPropagation();dismiss()}
    }}>
    <NocaCommand passive validateOffer={valid} action={control.action} goal="" close={dismiss}/>
  </div>
  const goal=request.user.trim()
  const omitGoal=control?.action==='plan'&&!validGoal(goal)
  const accept=()=>{
    if(lock.current||!valid())return
    if(handoff){setReview({id:request.id,text:request.user,kind:handoff});return}
    if(!command)return
    lock.current=true
    dismiss()
    // A suggested plan may carry only the user's original, editable goal.
    // The model cannot provide arguments, so no generated text is forwarded.
    const item=control?.action==='plan'&&!omitGoal
      ? {...command,control:{...control,goal}}
      : command
    void attempt(async()=>{await runCommand(item)})
  }
  return <><section className="eden-offer" data-eden-proposal={request.id} aria-label={tr('Proposta di EDEN')}>
    <div className="inline wrap spread">
      <strong className="inline"><Blocks size={17} aria-hidden/>{tr(target.name)}</strong>
      {fact&&<span>{fact}</span>}
    </div>
    {omitGoal&&<small role="status">{tr('Usa un obiettivo di massimo 1.024 byte senza credenziali.')}</small>}
    <div className="inline spread wrap">
      <span>{handoff?tr('Vuoi rivedere la tua richiesta come bozza?'):tr('Vuoi aprire questo strumento?')}</span>
      <div className="inline">
        <Button data-eden-no="" onClick={dismiss}>{tr('No')}</Button>
        <Button data-eden-yes="" primary onClick={accept}>{tr('Sì, apri')}<ArrowRight size={15}/></Button>
      </div>
    </div>
  </section>{editor}</>
}
