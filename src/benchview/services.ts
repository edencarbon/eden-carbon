import type {DeviceList, Job, ServiceBench} from '../types'
import {adapterKey,median} from './history.ts'

const available = new Set(['Basalt','Strata','Ollama','LM Studio','vLLM','Compatibile'])
const positive = (v:unknown): v is number => typeof v==='number' && Number.isSafeInteger(v) && v>0
const present = (v:unknown): v is string => typeof v==='string' && !!v.trim() && v.length<=2048

// The variant is declared by the user. Different servers can expose the same
// weights under different aliases. Verify each alias against its own request.
function protocol(job:Job, r:ServiceBench, data:DeviceList, context:number) {
 const spec=job.spec as Job['spec']&{variant?:string;version?:string;engine?:string}
 const hw=r.hardware, input=r.summary?.input
 if(job.status!=='done'||job.result.error!=null||!present(job.id)||!positive(r.at)||r.at>8.64e15
   ||!available.has(r.engine)||!present(r.variant)||!present(r.version)||!present(r.model)
   ||!present(r.prompt)||!positive(r.context)||r.maxTokens!==64||r.samples!==3
   ||(r as ServiceBench&{temperature?:number}).temperature!==0
   ||spec?.engine!==r.engine||spec.variant!==r.variant||spec.version!==r.version
   ||spec.settings?.model!==r.model||spec.settings.context!==r.context
   ||spec.settings.temperature!==0||spec.prompt!==r.prompt
   ||!hw||!present(hw.cpu)||!positive(hw.logicalCores)||!positive(hw.ram)||!present(hw.os)||!present(hw.app)
   ||r.summary?.valid!==true||!positive(input)||input+64>r.context
   ||!Array.isArray(r.runs)||r.runs.length!==3) return
 for(const run of r.runs) {
   if(!run||run.external!==true||run.cloud!==false||run.estimated!==false||run.partialUsage!==false
     ||run.backend!==r.engine||run.model!==r.model||run.context!==r.context
     ||run.prompt!==input||run.output!==64||!positive(run.total)||run.total<input+64
     ||!positive(run.duration)||!(run.ttft===0||positive(run.ttft))||run.ttft>run.duration) return
 }
 if(r.summary.elapsed!==median(r.runs.map(run=>run.duration!))
   ||r.summary.ttft!==median(r.runs.map(run=>run.ttft!))) return
 // Loopback servers may be used on CPU-only machines. Preserve an unknown
 // driver as unknown. Do not equate it with a named driver or infer GPU use.
 const cards=adapterKey(hw.adapters as DeviceList['adapters'],true)
 if(!cards)return
 return {
   key:JSON.stringify([r.variant,r.context,r.prompt,input,hw.cpu,hw.logicalCores,hw.ram,hw.os,hw.app,cards]),
   current:r.context===context && r.prompt===data.prompt && cards===adapterKey(data.adapters,true)
 }
}

export function serviceRanking(jobs:readonly Job[], selected:string, data:DeviceList, context:number){
 const all=jobs.flatMap(job=>{
   const r=job.kind==='servicebench' ? job.result?.service : undefined
   if(!r||!present(job.id)||!present(r.engine)||!present(r.version)||!present(r.variant)||!positive(r.at)||r.at>8.64e15)return []
   return [{id:job.id,key:job.id+':'+r.at,record:r,evidence:protocol(job,r,data,context)}]
 }).sort((a,b)=>b.record.at-a.record.at||a.id.localeCompare(b.id))
 const chosen=selected?all.find(row=>row.key===selected):all[0]
 const ranked=new Map<string,(typeof all)[number]>()
 if(chosen?.evidence){
   // Pin the exact result, even if a newer run of the same engine exists.
   ranked.set(chosen.record.engine,chosen)
   for(const row of all){
     if(row.evidence?.key===chosen.evidence.key&&!ranked.has(row.record.engine))ranked.set(row.record.engine,row)
   }
 }
 const [first,second]=[...ranked.values()].sort((a,b)=>a.record.summary.elapsed-b.record.summary.elapsed)
 const best=chosen?.evidence?.current&&second&&first.record.summary.elapsed<second.record.summary.elapsed?first:undefined
 const tied=!!chosen?.evidence?.current&&!!second&&first.record.summary.elapsed===second.record.summary.elapsed
 return {all,chosen,ranked,best,tied}
}
