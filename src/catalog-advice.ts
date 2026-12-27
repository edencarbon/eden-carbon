import type {Catalog,System,Transfer} from './types'

const local=(f:Catalog)=>!f.external&&!f.component&&!f.weightkit
  &&(!f.container||f.container==='GGUF')&&f.file.toLowerCase().endsWith('.gguf')

// Keep an explicit selection, even a blocked file the user wants to inspect.
// Never let changing telemetry silently switch a selected file.
export function candidate(files:Catalog[],selected:string):Catalog|undefined{
  return files.find(f=>f.file===selected)
    ??files.find(f=>!f.blocked&&local(f)&&f.quant==='Q4_K_M')
    ??files.find(f=>!f.blocked&&local(f))
    ??files.find(f=>!f.blocked)
    ??files[0]
}

// A cleared, empty failure has no row to open in Downloads. Let the usual
// review dialog request a fresh download. Retain every resumable partial.
export function catalogTransfer(file:Catalog,transfers:Transfer[]){
  return transfers.find(t=>t.id===file.id&&t.state!=='removed'&&t.state!=='cancelled'
    &&!(t.state==='error'&&t.done===0&&t.historyEntry===null))
}

// A digest can be reused by several repositories or different package kinds.
// Only present file-management actions for the package actually selected.
export function samePackage(file:Catalog,transfer:Transfer){
  const meta=transfer.meta
  return !!file.external&&!file.blocked&&transfer.state==='done'&&transfer.id===file.id
    &&!!meta.external&&!meta.component&&!meta.weightkit&&meta.id===file.id
    &&meta.repo===file.repo&&meta.revision===file.revision&&meta.file===file.file
    &&meta.bytes===file.bytes&&meta.container===file.container
}

type Estimate={required?:number;state:'unknown'|'ram'|'commit'|'possible'}
const bytes=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0

// The native memory guard supplies the entire 4K overhead. Free VRAM is
// informational only, even when GPU offload is enabled. No probe or IPC here.
export function hostEstimate(file:Catalog,sys?:System):Estimate|undefined{
  if(!local(file)||file.blocked)return
  const reserve=sys?.memoryReserve4k
  if(!bytes(file.bytes)||!file.bytes||!bytes(reserve)||!reserve)return {state:'unknown'}
  const required=file.bytes+reserve
  if(!bytes(required))return {state:'unknown'}
  const ram=sys?.available,commit=sys?.commitAvailable
  if(bytes(ram)&&ram<=required)return {required,state:'ram'}
  if(bytes(commit)&&commit<=required)return {required,state:'commit'}
  return {required,state:bytes(ram)&&bytes(commit)?'possible':'unknown'}
}
