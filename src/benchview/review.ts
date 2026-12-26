import {useEffect,useRef} from 'react'
import {current,getModel,inProgress,route,telemetry,useStateData} from '../client'
import type {Benchmark,DeviceList,State} from '../types'
import {benchmarkPanel} from './history'

export type ReviewedList=DeviceList&{
 selection?:{ticket:string;model:string;context:number;previous:string;automatic:string|null}
}
export const measuring=(s:State)=>s.jobs.some(j=>(j.kind==='benchmark'||j.kind==='servicebench')&&inProgress(j))

export function reviewedPanel(s:State,data:ReviewedList,latest?:Benchmark,threads?:number) {
 const offer=data.selection, model=getModel(s)
 const ready=!!offer?.ticket && offer.previous===(s.settings.backend||'auto')
   && offer.model===s.settings.model && offer.context===s.settings.context
 const verified=ready && !!model && model.context>=s.settings.context && !!threads
   && offer?.automatic!=null && offer.automatic===data.advice?.best
 const panel=benchmarkPanel(s.settings,verified?data:{...data,advice:undefined},latest,threads)
 const automatic=!!panel.winner || (ready&&!data.advice&&offer?.automatic==='CPU'&&data.items.some(item=>item.id==='CPU'))
 return {...panel,ready,automatic}
}

function scope(s:State){
 const c=s.connection, cfg=s.settings, model=getModel(s)
 return JSON.stringify([s.project,s.chat,s.profile.locale,s.profile.energy,s.profile.offline,s.paused,s.stopped,
   cfg.model,cfg.context,cfg.limit,cfg.budget,cfg.backend,model?.installed,model?.context,
   c?.id,c?.active,c?.pending,c?.tested,c?.model,c?.engine,c?.port,c?.cloud,c?.resource,
   telemetry.get().at(-1)?.threadProfiles?.[s.profile.energy],
   s.jobs.filter(j=>j.kind==='benchmark'||j.kind==='servicebench'||(c&&j.spec?.connection===c.id&&inProgress(j)))
     .map(j=>[j.id,j.status,j.modified,j.result?.benchmark?.at])])
}

// A confirmation dialog can outlive its originating tab, project or probe.
// Invalidate it on unmount or a changed review, including a change and return.
export function useBenchReview(data:DeviceList) {
 const state=useStateData(), page=route.use(), revision=useRef(0), reviewed=scope(state)
 useEffect(()=>()=>{revision.current++},[data,page,reviewed])
 return ()=>{
   const at=revision.current
   return ()=>{
     if(revision.current!==at||page!==route.get()||reviewed!==scope(current())){
       throw new Error('La configurazione è cambiata. Rileva di nuovo i dispositivi.')
     }
   }
 }
}
