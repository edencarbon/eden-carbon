import {useCallback,useEffect,useId,useLayoutEffect,useRef,useState} from 'react'
import {ArrowUpRight,Monitor,RefreshCw,Square,X} from 'lucide-react'
import {api,current,route,useStateData} from '../client'
import {tr} from '../i18n'
import {Button} from '../ui'
import {nocaControls,type BasaltOffer,type NocaStatus} from '../noca-state'
import {SetupAction} from '../setup/SetupAction'
import {useManaged} from '../managed/useManaged'
import {BasaltBridge} from './BasaltBridge'
import {Planning} from './Planning'
import {DeskCommand} from './DeskCommand'
import {DockerDesktopHelp} from './DockerDesktopHelp'
import {nocaSetup,openNocaPanel,usePlanCard} from './SetupReturn'
import {missingEnvironment,reviewError} from './useReview'
import type {NocaAction} from './command'
import './command.css'

type Props={action:NocaAction;goal:string;close:()=>void;passive?:boolean;validateOffer?:()=>boolean}
const headings={status:'Stato NOCA',setup:'Configura NOCA',start:'Avvia NOCA',stop:'Ferma NOCA',plan:'Piano NOCA','desk-start':'Avvia desktop {n}','desk-stop':'Ferma desktop {n}'}

// The command only reveals a local control. Opening the card never sends a goal,
// installs a package, starts Linux or grants a connection to a model.
export function NocaCommand(props:Props){
 const {profile,project,chat}=useStateData()
 return <Card key={JSON.stringify([profile.id,project,chat,profile.locale,props.action,props.goal])} {...props}/>
}
function Card({action,goal,close,passive,validateOffer}:Props){
 const s=useStateData(),page=route.use()
 const heading=tr(headings[action],{n:goal})
 const stopNotice=useId()
 const [draft,edit]=useState(goal)
 const setupPlan=(target:'managed'|'basalt'|'noca')=>nocaSetup(target,{kind:'plan',goal:draft})
 const deskAction=action==='desk-start'||action==='desk-stop'
 const [revision,reloadDesks]=useState(0)
 const [state,set]=useState<NocaStatus>(),[err,warn]=useState(''),[stale,expired]=useState(false)
 const [stopping,stop]=useState(false),[linking,link]=useState(false),[planning,plan]=useState(false)
 const ticket=useRef(0),mounted=useRef(false),ref=useRef<HTMLElement>(null)
 const {project,chat,profile:{id}}=s
 const managed=useManaged(action==='plan'&&s.managedInstalled===true)
 const valid=useCallback(()=>{
   const now=current()
   return mounted.current&&route.get()===page&&now?.project===project&&now.chat===chat&&now.profile.id===id
 },[project,chat,id,page])
 const refresh=useCallback(async()=>{
   const seq=++ticket.current
   try{
     const fresh=await api<NocaStatus>('noca.status')
     if(seq!==ticket.current||!valid())return
     set(fresh);expired(false)
   }catch{
     if(seq===ticket.current&&valid())expired(true)
   }
 },[valid])
 useLayoutEffect(()=>{
   mounted.current=true
   // A proposal can arrive while a different message is being written.
   if(!passive)ref.current?.focus({preventScroll:true})
   return ()=>{mounted.current=false; ticket.current++}
 },[passive])
 const busy=stopping||linking||planning
 usePlanCard(page,s,action==='plan'?draft:'',busy)
 useEffect(()=>{
   if(busy)return
   void refresh()
   const timer=window.setInterval(()=>{if(!document.hidden)void refresh()},8000)
   return ()=>{ticket.current++; window.clearInterval(timer)}
 },[busy,refresh,s.stopped,s.profile.offline])
 const c=state&&nocaControls(state,'','','')
 const blocked=!!(stale||s.paused||s.stopped||s.profile.offline||!state?.host.ready||state.host.pending||
                   c?.moving||c?.needsStop||state?.live?.testing)
 const summary=stale?'Stato non disponibile':!state?'Verifica in corso':c?.needsStop?'Arresto da confermare':
              c?.moving||stopping||linking?'Operazione in corso':c?.ready?'Sessione WSL aperta':
              state.host.pending?'Riavvio in attesa':!state.registered||!state.record.gateway?'Da configurare':'Ferma'
 const mayBorrow=!!(s.personalProfile&&!s.restored&&!state?.registered&&err!==missingEnvironment)
 async function halt(){
   if(busy||!valid()||!state?.owned||c?.phase==='stopping'||passive&&stale)return
    if(validateOffer&&!validateOffer()){close();return}
   stop(true);warn('')
   try{
     const reply=await api<{forced?:boolean}|null>('noca.stop',{consent:true})
     if(valid()&&reply?.forced)warn('Sospensione NOCA non confermata.')
   }catch(e){if(valid())warn(reviewError(e))}
   finally{if(valid())stop(false)}
 }
 async function connect(offer:BasaltOffer){
   if(busy||blocked||!valid())return
   link(true);warn('')
   try{
     const r=await api<Pick<BasaltOffer,'model'|'port'|'borrow'>>('noca.basalt.connect',
       {project,chat,ticket:offer.ticket,consent:true,borrow:offer.borrow})
     if(valid()&&(r?.model!==offer.model||r.port!==offer.port||r.borrow!==offer.borrow))warn('Aggiorna lo stato di NOCA prima di riprovare.')
   }catch(e){
     void api('noca.basalt.cancel',{project,chat,ticket:offer.ticket}).catch(()=>{})
     if(valid())warn(reviewError(e))
   }finally{if(valid())link(false)}
 }
 const canPlan=c?.linked&&c.canTestModels&&c.ready&&c.bridge
 const otherWork=s.jobs.some(job=>['running','starting','queued'].includes(job.status))
 return <section className="panel column noca-command" tabIndex={-1} ref={ref} data-noca-command={action}
   aria-label={heading} onKeyDown={e=>{
    if(e.key==='Escape'&&!busy&&!e.defaultPrevented&&!(e.target as HTMLElement).closest('dialog')){
      e.preventDefault();e.stopPropagation();close()
    }
   }}>
   <header className="inline spread wrap">
     <strong>{heading}</strong>
     <div className="inline">
       <small role="status">{tr(summary)}</small>
       <Button className="plain icon" label={tr('Aggiorna')} disabled={busy} onClick={()=>{warn('');void refresh().then(()=>{if(valid())reloadDesks(n=>n+1)})}}><RefreshCw size={16}/></Button>
       <Button data-noca-command-close className="plain icon" label={tr('Chiudi')} disabled={stopping||linking} onClick={close}><X size={17}/></Button>
     </div>
   </header>
   {err&&<p role="alert">{tr(err)}</p>}
   {stale&&<DockerDesktopHelp/>}
   {state&&c&&(!stale||action==='plan'&&canPlan)&&<>
    {deskAction&&<DeskCommand revision={revision} slot={Number(goal)} start={action==='desk-start'} state={state} valid={valid} ready={c.ready}
       disabled={!!(c.moving||c.needsStop||state.live?.testing||s.paused||s.stopped||s.profile.offline)}
       refresh={refresh}/>}
    {action==='status'&&<div className="inline wrap">
      <span>{tr('Ambiente dedicato')} · {tr(state.registered&&state.record.gateway?'Ambiente installato':'Da configurare')}</span>
      <span>Basalt · {c.linked&&c.ready?c.bridge?.model:tr('In attesa del collegamento')}</span>
    </div>}
    {!c.ready&&(action==='setup'||action==='start'||action==='status'&&!state.owned)&&
      <SetupAction code="noca" state={state} disabled={busy} onComplete={refresh} onBegin={validateOffer}
        onDeclineStart={action==='start'?close:undefined}/>}
    {action==='plan'&&(canPlan?
      <Planning initialGoal={draft} onGoal={edit} bridge={canPlan} enabled={!blocked&&!linking&&!stopping} otherWork={otherWork} onBusy={plan} refresh={refresh}/>:
      <>
       {draft&&<p className="noca-target" dir="auto">{draft}</p>}
       {!s.managedInstalled?<><small>{tr('Per il piano, installa Basalt da Componenti. Lo ZIP da solo e i servizi esterni non abilitano il piano.')}</small>
         <Button onClick={()=>setupPlan('basalt')}>{tr('Installa Basalt')}</Button></>:
        state.host.ready&&!state.host.pending&&(state.registered&&state.record.gateway||mayBorrow)?
         <BasaltBridge service={managed} bridge={c.bridge} connected={false} owned={state.owned}
          connecting={linking} blocked={blocked||stopping} mayBorrow={mayBorrow} onConnect={connect} onMissing={warn}
          onManage={()=>setupPlan('managed')}/>:
         <SetupAction code="noca" state={state} onComplete={refresh} onOpenComponents={()=>setupPlan('noca')}/>}
      </>)}
   </>}
   {(action==='stop'||action==='plan'&&!canPlan)&&state?.owned&&<div className="inline wrap"
      role={action==='stop'?'group':undefined} data-noca-confirm={action==='stop'?'stop':undefined}
      aria-label={action==='stop'?heading:undefined} aria-describedby={action==='stop'?stopNotice:undefined}>
     <small id={stopNotice}>{tr('Arresta i servizi NOCA e chiude le postazioni virtuali. I file temporanei delle postazioni andranno persi.')}</small>
     {action==='stop'&&<strong>{tr('Confermi?')}</strong>}
     <div className="noca-decisions">
       {action==='stop'&&<Button data-noca-decline="stop" disabled={busy} onClick={close}>{tr('No')}</Button>}
       <Button data-noca-command-stop disabled={busy||c?.phase==='stopping'||!!passive&&stale} onClick={halt}>
         <Square size={15}/>{action==='stop'?tr('Sì, arresta'):tr('Ferma NOCA')}
       </Button>
     </div>
   </div>}
   {(!deskAction||stale)&&!(passive&&!stale&&state?.owned&&action==='stop')&&<div className="inline wrap">
      <Button className="plain" disabled={busy} onClick={()=>openNocaPanel()}>NVIDIA NOCA <ArrowUpRight size={16}/></Button>
      <Button className="plain" disabled={busy} onClick={()=>openNocaPanel('screens')}><Monitor size={16}/>{tr('Schermi virtuali NOCA')}</Button>
   </div>}
 </section>
}
