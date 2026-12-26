import type { State, System } from '../types'

// The existing system sampler is the only data source. Two missed updates make
// the last assessment stale. Memory admission itself belongs entirely to Rust.
export const samplePeriodMs = 2000
type Selection = Pick<State,'models'|'settings'|'connection'>
type Reading = Pick<System,'at'|'available'|'total'|'commitAvailable'|'commitLimit'|'memoryCheck'|'engine'>
type Check = NonNullable<System['memoryCheck']>
type Status = Check['state']|'service'|'choose'|'invalid'|'waiting'|'unavailable'|'stale'|'resident'
export type Assessment = {state:Status; name?:string; context?:number; required?:number}
export type Counter = {available:number; total:number}

const positive=(v:unknown):v is number=>typeof v==='number' && Number.isSafeInteger(v) && v>0
const linked=(s:Selection)=>!!(s.connection?.active || s.connection?.pending)
function local(s:Selection){
  const m=s.models.find(x=>x.id===s.settings.model)
  const context=s.settings.context
  if(!m || !/^[0-9a-f]{64}$/.test(m.id) || !positive(m.bytes) ||
     !positive(context) || !positive(m.context) || context>m.context)return
  return {model:m,context}
}

// Only the registered local GGUF, size and requested context are relevant.
// This payload must never include prompts, paths or connection details.
export function memoryArgs(view:string,s:Selection|null){
  if(view!=='system' || !s || linked(s))return {}
  const target=local(s)
  return target?{memoryModel:target.model.id,memoryBytes:target.model.bytes,memoryContext:target.context}:{}
}

export function counter(available:unknown,total:unknown):Counter|undefined {
  if(!positive(total) || typeof available!=='number' || !Number.isSafeInteger(available) ||
     available<0 || available>total)return
  return {available,total}
}
export function binarySize(bytes:number,locale:string){
  const units=['B','KiB','MiB','GiB','TiB','PiB']
  let i=0
  while(i+1<units.length && bytes>=1024**(i+1))i++
  return (bytes/1024**i).toLocaleString(locale,{maximumFractionDigits:2})+' '+units[i]
}
export function freshFor(at:number|undefined,now:number) {
  if(!positive(at) || !positive(now) || at>now)return 0
  return Math.max(0,2*samplePeriodMs-(now-at))
}
export function assess(s:Selection,row:Reading|undefined,fresh:boolean):Assessment {
  if(!row)return {state:'waiting'}
  if(!fresh)return {state:'stale'}
  if(linked(s))return {state:'service'}
  const target=local(s)
  if(!target)return {state:s.models.some(m=>m.id===s.settings.model)?'invalid':'choose'}
  const {model,context}=target
  const label={name:model.name,context}
  // A fresh launch estimate cannot predict the cost of reusing a resident
  // instance. Backend or thread changes may still require a fresh process.
  if(row.engine?.model===model.id && row.engine.context===context)
    return {state:'resident',...label}
  const c=row.memoryCheck
  if(!counter(row.available,row.total) || !counter(row.commitAvailable,row.commitLimit))
    return {state:'unavailable'}
  if(!c)return {state:c===null?'unavailable':'waiting'}
  if(c.model!==model.id || c.context!==context)return {state:'waiting'}
  if(!positive(c.required) || !['ok','ram','commit','both'].includes(c.state))
    return {state:'unavailable'}
  return {state:c.state,required:c.required,...label}
}
