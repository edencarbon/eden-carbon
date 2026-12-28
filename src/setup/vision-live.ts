import type {Transfer} from '../types'
import {order,visionSources,type Engine} from './vision.ts'

// Receipts are navigation hints only. A matching download cannot confer
// readiness, create a setup ticket, or substitute for the local inventory.
const stages=['error','paused','checking','running','queued','cancelled','removed','done'] as const
type Stage=typeof stages[number]
export type VisionProgress={
 files:{id:string;stage?:Stage;percent:number}[]
 stage?:Stage|'partial'|'unknown'
 target?:string
}
export function visionTransferEngine(t:Transfer):Engine|undefined{
 const m=t.meta
 if(!m||m.id!==t.id||m.origin!=='hf'||m.blocked||m.component||m.ticket!=null||m.weightkit!=null||
   !Number.isSafeInteger(t.done)||t.done<0||t.done>t.size||m.bytes!==t.size||
   (t.state==='done'&&t.done!==t.size)||(['removed','cancelled'].includes(t.state)&&t.done!==0)||
   !stages.some(stage=>stage===t.state))return
 return order.find(engine=>{
  const source=visionSources[engine]
  return m.repo===source.repo&&m.revision===source.revision&&m.license===source.license&&
   source.files.some(pin=>t.id===pin.id&&t.size===pin.bytes&&m.file===pin.file&&
    m.container===pin.container&&m.external===pin.external)
 })
}

export function visionProgress(engine:Engine,transfers:Transfer[],submitted:readonly string[]=[]):VisionProgress{
 const files=visionSources[engine].files.map(pin=>{
  const matches=transfers.filter(t=>t.id===pin.id)
  const t=matches.length===1?matches[0]:undefined
  if(t&&visionTransferEngine(t)===engine)return {id:pin.id,stage:t.state as Stage,
   percent:Math.floor(100*t.done/t.size)}
  return {id:pin.id,stage:undefined,percent:0}
 })
 // Prioritise the file needing a decision, regardless of completion order.
 // A cancelled or removed file requires a new inventory before any repair.
 for(const stage of stages){
  if(stage==='done')break
  const row=files.find(file=>file.stage===stage)
  if(row)return {files,stage,target:stage==='removed'||stage==='cancelled'?undefined:'vision:'+row.id}
 }
 if(files.some(file=>!file.stage&&submitted.includes(file.id)))return {files,stage:'unknown'}
 if(files.every(file=>file.stage==='done'))return {files,stage:'done'}
 if(files.some(file=>file.stage==='done'))return {files,stage:'partial'}
 return {files,stage:undefined}
}
