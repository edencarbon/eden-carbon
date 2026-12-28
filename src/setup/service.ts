import {useSyncExternalStore} from 'react'
import {api,current,notify,refresh,snapshot,stopping,telemetry} from '../client'
import {tr} from '../i18n'
import type {State} from '../types'
import {busyStates,expired,interrupted,reviewScope,sameScope,type SetupInput,type SetupPlan} from './plan'
import {deadlineMs,runSetup,type Work} from './run'
import {voiceKit} from './voice-kit'
import {recordVoiceCheck} from './voice-recheck'

export type SetupState={plan:SetupPlan;work:Work;stopping?:boolean;finished?:'success'|'failed';message?:string}
let session:SetupState|undefined
let cancel:((reason:string)=>void)|undefined
const listeners=new Set<()=>void>()
const subscribe=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn)}}
const status=()=>session
const publish=(value:SetupState|undefined)=>{session=value;listeners.forEach(fn=>fn())}
export const useSetup=()=>useSyncExternalStore(subscribe,status,status)
export const closeSetup=()=>{if(session?.finished)publish(undefined)}
export const clearSetupFailure=(task:SetupState|undefined)=>{
 if(task?.finished==='failed'&&session===task)publish(undefined)
}
export const stopSetup=()=>cancel?.(interrupted)

export function setupError(error:unknown){
 const message=error instanceof Error?error.message:String(error)
 const suffix=' · scarica prima il pacchetto'
 return message.endsWith(suffix)?tr('{name} · scarica prima il pacchetto',{name:message.slice(0,-suffix.length)}):message
}

// A stalled read cannot authorize a later write. Native writes keep the
// coordinator occupied until their result or native cancellation arrives.
async function readOnly<T>(method:string,scope:{project:string;chat:string}):Promise<T>{
 let timeout:number|undefined
 try{
  return await Promise.race([
   api<T>(method,scope),
   new Promise<never>((_,reject)=>{timeout=window.setTimeout(()=>reject(Error(expired)),45_000)}),
  ])
 }finally{window.clearTimeout(timeout)}
}

// The coordinator belongs to the application, not to the card or route.
// Only an explicit click starts it. Nothing is persisted for automatic replay.
export async function beginSetup(plan:SetupPlan,mayLaunch?:(slot:number)=>boolean):Promise<'declined'|'success'|'failed'>{
 if(session&&!session.finished)return 'declined'
 if(plan.extras?.launch!==undefined&&mayLaunch?.(plan.extras.launch)!==true)return 'declined'
 reviewScope(current(),plan)
 const {project,chat}=plan.scope
 const scope={project,chat}
 const owns=()=>sameScope(current(),plan.scope)
 const downloads=new Set<string>()
 let native=false,reason='',cachedNoca:SetupInput['noca']
 let timer:number|undefined
 let wake:(()=>void)|undefined
 const work:Work={phase:'review',ready:plan.files.filter(f=>f.ready).length,total:plan.files.length,remaining:plan.bytes}
 const check=()=>{
  if(reason||stopping.get())throw Error(reason||interrupted)
  reviewScope(current(),plan)
 }
 async function pauseOwned(){
  if(!owns()||!downloads.size)return
  const data=await readOnly<State>('snapshot',scope)
  if(!owns()||!sameScope(data,plan.scope))return
  const owned=data.transfers.filter(t=>{
   if(!downloads.has(t.id)||!busyStates.includes(t.state))return false
   const pin=plan.files.find(f=>f.pin.id===t.id)?.pin
   return !!pin&&t.meta?.id===pin.id&&t.meta.revision===pin.revision&&t.meta.component===pin.component&&
     t.size===pin.bytes&&t.meta.bytes===pin.bytes&&t.meta.file===pin.file&&t.meta.repo===pin.repo
  })
  await Promise.allSettled(owned.map(({id})=>api('download.pause',{...scope,id})))
 }
 function abort(value:string){
  if(reason||session?.plan!==plan||session.finished)return
  reason=value
  publish({...session,stopping:true})
  if(native&&plan.method!=='cuda.install'&&owns())void api('component.stop',scope).catch(()=>{})
  wake?.()
 }
 cancel=abort
 const guard=()=>{try{check()}catch{abort(interrupted)}}
 const offState=snapshot.subscribe(guard),offStop=stopping.subscribe(guard)
 const limit=window.setTimeout(()=>abort(expired),deadlineMs)
 publish({plan,work})
 try{
  await runSetup(plan,{
   now:Date.now,check,
   async read(poll){
    const s=await readOnly<State>('snapshot',scope)
    reviewScope(s,plan)
    check()
    const inv=await readOnly<SetupInput['inv']>('component.status',scope)
    check()
    const data:SetupInput={s,inv,diskFree:telemetry.get().at(-1)?.diskFree}
    // The CUDA installer performs its own explicit device test before commit.
    // Polling, preflight and receipt checks must never launch a GPU process.
    if(plan.code==='cuda')data.cuda=inv.cuda
    if(plan.code.startsWith('noca')){
     data.noca=poll?cachedNoca:await readOnly('noca.status',scope)
     cachedNoca=data.noca
    }
    return data
   },
   async enqueue(id){
    const reply=await api<{id:string}>('download.start',{...scope,id,consent:true})
    if(reply?.id===id)downloads.add(id)
    return reply
   },
   desktopStatus:()=>readOnly('noca.screens.status',scope),
   async startDesktop(slot){
    check()
    // Closing or hiding the originating view revokes the launch. Preparation
    // may finish in the background. Viewing or entering input is never part of setup.
    if(document.hidden||slot!==plan.extras?.launch||mayLaunch?.(slot)!==true)throw Error(interrupted)
    return api('noca.screens.start',{...scope,slot,consent:true})
   },
   async install(method){
    check()
    native=true
    try{
     const extra=method==='component.install'||method==='component.verify'?{code:plan.code}:method==='noca.agent'?{imageConsent:true}:{}
     return await api(method,{...scope,...extra,consent:true})
    }finally{native=false}
   },
   delay:()=>new Promise<void>(resolve=>{
    wake=()=>{window.clearTimeout(timer);wake=undefined;resolve()}
    timer=window.setTimeout(wake,900)
   }),
   show:(next)=>{if(!reason)publish({plan,work:next})},
  })
  check()
  if(plan.code===voiceKit)recordVoiceCheck(plan.scope.profile,true)
  publish({plan,work:session!.work,finished:'success'})
  if(owns())notify(plan.method==='files'?'File verificati':'Operazione completata')
  return 'success'
 }catch(error){
  // Preserve partial files and never affect unrelated queue entries.
  if(!native&&owns())await pauseOwned().catch(()=>{})
  const message=reason||setupError(error)
  if(plan.code===voiceKit&&session!.work.phase==='verify')recordVoiceCheck(plan.scope.profile,false)
  publish({plan,work:session!.work,finished:'failed',message})
  if(owns())notify(message,true)
  return 'failed'
 }finally{
  offState();offStop()
  window.clearTimeout(limit)
  window.clearTimeout(timer)
  if(cancel===abort)cancel=undefined
  await refresh().catch(()=>{})
 }
}
