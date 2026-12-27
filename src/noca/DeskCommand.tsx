import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Monitor,Play,Square} from 'lucide-react'
import {api,go,stopping} from '../client'
import {tr} from '../i18n'
import {Button} from '../ui'
import {SetupAction} from '../setup/SetupAction'
import {useSetup} from '../setup/service'
import type {NocaStatus} from '../noca-state'
import {checked,isSlot,type Status} from './screens/protocol'

type Props={
 slot:number
 start:boolean
 state:NocaStatus
 valid:()=>boolean
 ready:boolean
 revision:number
 disabled:boolean
 refresh:()=>Promise<void>
}

// Read one roster. Explicitly choosing this card's action never authorizes
// viewing, typing, starting a second desktop or picking a different slot.
export function DeskCommand({slot,start,state,valid,ready,disabled,refresh,revision}:Props){
 const [status,set]=useState<Status>(),[err,warn]=useState(''),[busy,wait]=useState(false)
 const launched=useRef(false),mounted=useRef(false)
 const task=useSetup()
 const preparing=!!task&&!task.finished&&task.plan.code==='noca'
 const [iteration,recheck]=useState(0)
 useLayoutEffect(()=>{
   mounted.current=true
   return ()=>{mounted.current=false}
 },[])
 const permitted=ready&&state.host.ready&&!state.host.pending&&isSlot(slot)&&!disabled&&!preparing
 useEffect(()=>{
   if(launched.current)return
   let live=true
   set(undefined)
   warn('')
   if(!permitted||!valid())return
   api<Status>('noca.screens.status').then(checked).then(r=>{
     if(live&&valid())set(r)
   }).catch(()=>{if(live&&valid())warn('Impossibile verificare i desktop. Controlla la sessione NOCA e riprova.')})
   return ()=>{live=false}
 },[permitted,slot,iteration,valid,state.live?.phase,revision])
 if(!isSlot(slot))return <small role="alert">{tr('Scegli uno schermo virtuale NOCA da 1 a 8.')}</small>
 const running=status?.running.includes(slot)
 const possible=permitted&&status?.available&&status.installed&&!status.busy&&running!==start
 async function accept(){
   if(!possible||launched.current||!valid()||stopping.get()||document.hidden)return
   launched.current=true
   warn('');wait(true)
   try{
     const response=checked(await api<Status>(start?'noca.screens.start':'noca.screens.stop',{slot,consent:true}))
     if(!mounted.current||!valid())return
     set(response)
     if(!response.available||response.running.includes(slot)!==start)throw Error()
   }catch{
     if(valid()&&mounted.current)warn(start?'Avvio interrotto. Verifica le risorse disponibili e le postazioni già attive.':
       'Arresto non confermato. Aggiorna lo stato dei desktop.')
   }finally{
     launched.current=false
     if(valid()&&mounted.current)wait(false)
   }
 }
 const review=()=>{recheck(x=>x+1);void refresh()}
 const mayLaunch=(requested:number)=>mounted.current&&valid()&&start&&requested===slot&&!document.hidden
 const setup=<SetupAction code="noca" state={state} options={{desktops:true,agent:false,launch:slot}}
   mayLaunch={mayLaunch} onComplete={refresh}/>
 return <>
   {preparing?<small role="status">{tr('Operazione in corso')}</small>:
     disabled?<small>{tr('Sessione NOCA non disponibile.')}</small>:!ready||!state.host.ready||state.host.pending?
     start?setup:<small>{tr('Fermo')}</small>:
     err?<div className="inline wrap"><small role="alert">{tr(err)}</small><Button onClick={review}>{tr('Aggiorna')}</Button></div>:
     !status?<small role="status">{tr('Verifica in corso')}</small>:
     !status.available||status.busy?<div className="inline wrap">
      <small>{tr(status.busy?'Operazione in corso':'Sessione NOCA non disponibile.')}</small><Button onClick={review}>{tr('Aggiorna')}</Button>
     </div>:
     !status.installed&&start?setup:
     <>
       <strong role="status">{tr('Desktop Linux {n}',{n:slot})} · {tr(busy?'Operazione in corso':running?'In esecuzione':'Fermo')}</strong>
       {possible&&<small>{tr(start?'Ogni desktop può usare fino a 384 MiB di RAM e un quarto di CPU logica. Per otto desktop considera 3 GiB di RAM oltre ai servizi WSL.':
          'Fermando un desktop o la sessione NOCA perdi i dati temporanei del desktop.')}</small>}
     </>}
   <div className="inline wrap desk-actions">
     {possible&&!err&&<Button primary data-noca-desk-confirm disabled={busy} onClick={accept}>
       {start?<Play size={16}/>:<Square size={16}/>}{tr(start?'Avvia desktop {n}':'Ferma desktop {n}',{n:slot})}
     </Button>}
     <Button onClick={()=>go('noca','screens:'+slot)} disabled={busy}>
       <Monitor size={16}/>{tr('Schermi virtuali NOCA')} · {slot}
     </Button>
   </div>
 </>
}
