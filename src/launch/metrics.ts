import type { Message, System } from '../types'
import { counter, freshFor } from '../pressure/logic.ts'

type Recorded = Pick<Message, 'status'|'role'|'meta'>
export const readings = 90
export const responses = 30

export function contextHistory(messages: Recorded[]) {
  // The maximum belongs to the completed request. A later model change
  // must never resize old points, even when restoring a legacy chat.
  const values:{ used:number; limit:number; percent:number }[] = []
  for (let i=messages.length-1;i>=0 && values.length<responses;i--) {
    const {role,status,meta}=messages[i]
    if (role!=='assistant' || status!=='done' || !meta) continue
    const {total,context}=meta
    if (total==null || context==null || !Number.isSafeInteger(context) || !Number.isSafeInteger(total) ||
        context<=0 || total<=0) continue
    values.push({used:total,limit:context,percent:100*total/context})
  }
  return values.reverse()
}

type Reading = Pick<System, 'at'|'cpu'|'gpu'|'used'|'available'|'total'|'diskTotal'|'diskFree'>
export type Resource = 'cpu'|'gpu'|'vram'|'ram'|'disk'
type Measurement = {percent?:number; used?:number; total?:number; free?:number}

export function resourceOrder(gpu: Reading['gpu']): Resource[] {
  return gpu ? ['gpu','vram','ram'] : ['cpu','ram','disk']
}

// The card, its segments and the plot all use the same validated counters.
// Windows can return null for either drive counter when a read fails.
export function measurement(row: Reading | undefined, resource: Resource): Measurement {
  if (!row) return {}
  if (resource==='disk') {
    const disk=counter(row.diskFree,row.diskTotal)
    if (!disk) return {}
    const {total,available:free}=disk
    const used=total-free
    return {percent:100*used/total, used, total, free}
  }
  const video=resource==='gpu' || resource==='vram'
  const memory=video ? row.gpu : row
  if (!memory) return {}
  const {used,total}=memory
  const valid=counter(used,total)
  // Windows reports available RAM separately. The GPU provides only used
  // and total VRAM, so its free capacity is their difference.
  const free=video ? valid && total-used : counter(row.available,total)?.available
  if (resource==='cpu' || resource==='gpu') {
    const load = video ? row.gpu?.load : row.cpu
    const percent = load!=null && Number.isFinite(load) && load>=0 && load<=100 ? load : undefined
    return {percent,free}
  }
  return valid ? {percent:100*used/total, used, total, free} : {free}
}

export function metricHistory(rows: Reading[], focus: number) {
  const active = rows.at(-1)?.gpu
  const resource=resourceOrder(active)[focus]
  if(!resource)return []
  const values:number[]=[]
  for(let i=rows.length-1;i>=0 && values.length<readings;i--) {
    const row=rows[i]
    // RAM just moves to another card when the adapter appears. The other
    // cards change meaning, so start a fresh trace on a device transition.
    if(resource!=='ram' && row.gpu?.name!==active?.name)break
    const next=rows[i+1]
    if(next?.at!=null && row.at!=null && !freshFor(row.at,next.at))break
    const amount=measurement(row,resource).percent
    if(amount===undefined)break
    values.push(amount)
  }
  return values.reverse()
}

export function fixedPoints(series:number[], count:number, maximum=100) {
  const slots=Math.max(2,count)
  const data=series.slice(-slots)
  return data.map((y,i)=>[
    4+(slots-data.length+i)*512/(slots-1),
    143-Math.min(1,Math.max(0,y/Math.max(1,maximum)))*135
  ] as const)
}
