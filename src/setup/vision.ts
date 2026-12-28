import type {State} from '../types'

export const visionIds={
 qwen:'66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a',
 projector:'256f3a43bd4205ffef48d6b92715e1e70b5b0e9aef06522584967513a9985331',
 omni:'cd605c0633d50be46dba060a763840a065b00bcf9d7ab47e8753e91428109357',
} as const
export const omniSource={repo:'hjc4869/OmniParser-v2.0-ONNX',file:'icon_detect/model.onnx'} as const

export type Engine='qwen'|'omni'
type FileState='missing'|'present'|'restore'|'busy'|'review'
type Pin={id:string;file:string;bytes:number;container:'GGUF'|'ONNX';external:boolean}
type Source={engine:Engine;repo:string;revision:string;license:string;page:string;licensePage:string}
type Entry=Pin&{state:FileState;page:string}
export type Group=Source&{files:Entry[];ticket?:string}
export type Manifest={profile:string;groups:Group[]}
export const visionTTL=120_000
export const staleVision='Il riepilogo è scaduto o è cambiato. Controlla di nuovo i file locali.'
export const visionError='Impossibile verificare i componenti di visione.'
const qwen='Qwen/Qwen3-VL-4B-Instruct-GGUF',qRev='1cd86afb9a95c410a6038ab3b40d8b578c892266'
const omni=omniSource.repo,oRev='fb003f610597ceb7acf111fe29c8289e4e3ee8e7'
const hf='https://huggingface.co/'
const states:FileState[]=['missing','present','restore','busy','review']
export const order:Engine[]=['qwen','omni']
export const visionSources:Record<Engine,Source&{files:Pin[]}>={
 qwen:{engine:'qwen',repo:qwen,revision:qRev,license:'apache-2.0',
  page:hf+qwen+'/tree/'+qRev,licensePage:'https://www.apache.org/licenses/LICENSE-2.0',
  files:[
   {id:visionIds.qwen,file:'Qwen3VL-4B-Instruct-Q4_K_M.gguf',container:'GGUF',bytes:2_497_281_664,external:false},
   {id:visionIds.projector,file:'mmproj-Qwen3VL-4B-Instruct-F16.gguf',container:'GGUF',bytes:836_180_256,external:true},
  ]},
 omni:{engine:'omni',repo:omni,revision:oRev,license:'other',page:hf+omni+'/tree/'+oRev,
  licensePage:hf+omni+'/blob/'+oRev+'/icon_detect/LICENSE',
  files:[{id:visionIds.omni,file:omniSource.file,container:'ONNX',bytes:116_430_055,external:true}]},
}
const visibleIds=new Set<string>(Object.values(visionIds))

// A local receipt is only a hint to invalidate a preview. The native inventory
// owns all present, missing and repair decisions.
export function visionKey(s:Pick<State,'profile'|'project'|'chat'|'stopped'|'paused'|'transfers'|'models'>){
 return JSON.stringify([s.profile.id,s.project,s.chat,s.profile.offline,s.paused,s.stopped,
  s.transfers.filter(row=>visibleIds.has(row.id)).map(row=>[row.id,row.state,row.done,row.size,row.updated,
   row.meta?.repo,row.meta?.revision,row.meta?.file]),
  s.models.filter(model=>model.id===visionIds.qwen).map(model=>[model.id,model.bytes,model.installed])])
}
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
function ensure(ok:unknown):asserts ok{if(!ok)throw Error(visionError)}
export function visionStep(group:Group){
 // The existing restore flow needs the registered text model before it can
 // recover a removed projector. This ticket can only cover the missing GGUF.
 if(group.engine==='qwen'&&group.files[0]?.state==='missing'&&group.files[1]?.state==='restore')return 'missing'
 for(const status of ['busy','review','restore','missing'] as const){
  if(group.files.some(item=>item.state===status))return status
 }
 return 'present'
}

// Rebuild the summary from the same public pins as the native setup. Neither
// a query nor an old transfer can add a file, change its license or choose a URL.
export function readVision(data:unknown,profile:string):Manifest{
 ensure(record(data)&&profile&&data.profile===profile)
 const groups=data.groups
 ensure(Array.isArray(groups)&&groups.length===order.length)
 const tickets=new Set<string>()
 return {profile,groups:order.map(engine=>{
  const {files:pins,...source}=visionSources[engine]
  const row:unknown=groups.find(g=>g?.engine===engine)
  ensure(record(row)&&Object.entries(source).every(([key,v])=>row[key]===v))
  const list=row.files
  ensure(Array.isArray(list)&&list.length===pins.length)
  const files=pins.map((pin,index):Entry=>{
   const item:unknown=list[index]
   const page=hf+source.repo+'/blob/'+source.revision+'/'+pin.file
   ensure(record(item)&&Object.entries(pin).every(([key,v])=>item[key]===v)&&item.page===page)
   const state=states.find(value=>value===item.state)
   ensure(state)
   return {...pin,page,state}
  })
  const group:Group={...source,files}
  const {ticket}=row
  if(visionStep(group)==='missing'){
   ensure(typeof ticket==='string'&&/^[a-f0-9]{32}$/.test(ticket)&&!tickets.has(ticket))
   tickets.add(ticket)
   group.ticket=ticket
  }else ensure(ticket==null)
  return group
 })}
}
export function visionOrder(manifest:Manifest,engine:Engine){
 const group=manifest.groups.find(row=>row.engine===engine)
 ensure(group&&visionStep(group)==='missing'&&group.ticket)
 const selected=group.files.filter(item=>item.state==='missing')
 return {profile:manifest.profile,engine,revision:group.revision,ticket:group.ticket,
  files:selected.map(item=>item.id),bytes:selected.reduce((total,file)=>total+file.bytes,0)}
}
export function enoughSpace(bytes:number,diskFree?:number){
 return Number.isSafeInteger(bytes)&&bytes>0&&typeof diskFree==='number'&&Number.isFinite(diskFree)&&
  diskFree>=bytes+32*1024**2
}
