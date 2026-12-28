import type {Inventory} from '../package-state.ts'
import type {State} from '../types'
import type {Inventory as Voices} from '../voice/signal'
import {busyStates} from './plan.ts'
import {voiceRecovery} from './voice-kit.ts'

// A metadata refresh must not overrule an explicit failed verification. The
// warning belongs to the loaded profile, independently of any project or chat.
// Never persist approval, paths, or a claim that the engine is trusted.
const failed = new Set<string>()
const listeners = new Set<() => void>()
export function subscribeVoiceCheck(listener:()=>void){
 listeners.add(listener)
 return ()=>{listeners.delete(listener)}
}
export function recordVoiceCheck(profile:string,verified:boolean){
 const wasBlocked=failed.has(profile)
 if(wasBlocked === !verified)return
 if(verified)failed.delete(profile)
 else failed.add(profile)
 for(const listener of listeners)listener()
}
export const needsVoiceCheck=(profile:string)=>failed.has(profile)
function fromKit(id:string){
 return id.startsWith('whisper-turbo:')||id.startsWith('kokoro:')
}
export function canUseSpeech(profile:string,...engines:string[]){
 return !needsVoiceCheck(profile)||!engines.some(fromKit)
}
// A failed kit verification says nothing about SAPI or Whisper Tiny. Keep
// their individual availability and repair flags from the native inventory.
export function reviewedSpeech(profile:string,inv:Voices):Voices {
 if(!needsVoiceCheck(profile))return inv
 return {...inv,engines:inv.engines.filter(e=>!fromKit(e.id))}
}

// Missing python.exe may need the embedded archive even when the separate
// Python environment is installed. This review only covers one vendor ZIP.
// The host still resolves the ID and checks the file and tree on repair.
export function voiceArchive(inv:Inventory,s:State){
 if(voiceRecovery(inv)?.kind!=='archive'||inv.stage||!s.profile.id||!s.project||!s.chat)return
 const pin=inv.items.find(item=>item.code==='python')
 if(!pin||pin.origin!=='vendor'||pin.format!=='ZIP'||pin.blocked||pin.ticket||
    !/^[a-f0-9]{64}$/.test(pin.id)||!Number.isSafeInteger(pin.bytes)||pin.bytes<1||
    !/^[a-z0-9._-]+\.zip$/i.test(pin.file)||!pin.revision||!pin.repo||!pin.license||
    !pin.source?.startsWith('https://')||!pin.url?.startsWith('https://')||
    inv.items.some(item=>item!==pin&&item.id===pin.id))return
 const [row,extra]=s.transfers.filter(t=>t.id===pin.id)
 const issue=inv.packageIssues?.[pin.id]
 if(extra)return
 if(row){
  const m=row.meta
  if(!m||m.blocked||m.external||m.ticket||m.weightkit||m.origin!==pin.origin||m.component!==pin.component||
     row.id!==pin.id||m.id!==pin.id||m.code!==pin.code||m.repo!==pin.repo||m.revision!==pin.revision||
     m.file!==pin.file||m.source!==pin.source||m.url!==pin.url||m.license!==pin.license||
     m.bytes!==pin.bytes||row.size!==pin.bytes||!Number.isSafeInteger(row.done)||row.done<0||row.done>row.size||
     !Number.isSafeInteger(row.updated))return
  if(row.state==='done'){
   if(row.done!==pin.bytes||issue?.kind!=='missing'||issue.updated!==row.updated)return
  }else if(!busyStates.includes(row.state)&&!['paused','error'].includes(row.state)&&
    !(['removed','cancelled'].includes(row.state)&&row.done===0))return
 }
 const busy=!!row&&busyStates.includes(row.state)
 const partial=row&&(row.state==='paused'||row.state==='error')?row.done:0
 const remaining=pin.bytes-partial
 // Keep 32 MiB for native admission plus at most 1 MiB for python.exe.
 const required=remaining+33*1024**2
 const key=JSON.stringify([s.profile.id,s.project,s.chat,s.profile.offline,s.paused,s.stopped,
  pin.id,pin.file,pin.bytes,pin.repo,pin.revision,pin.source,pin.url,pin.license,
  row?.state,row?.done,row?.updated,issue?.kind,issue?.updated])
 return {pin,key,busy,remaining,required}
}

export function canFetchVoiceArchive(archive:ReturnType<typeof voiceArchive>,s:State,free?:number){
 return !!archive&&!archive.busy&&!s.profile.offline&&!s.stopped&&!s.paused&&
  typeof free==='number'&&Number.isFinite(free)&&free>=archive.required
}
