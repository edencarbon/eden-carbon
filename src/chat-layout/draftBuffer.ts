import type {Ref} from '../types'

export type PendingDraft={profile:string;project:string;chat:string;text:string;refs:Ref[]}
export type DraftSlot={draft:PendingDraft;done?:Promise<boolean>}

// A slot exists only while a write is pending or the latest attempt could
// not be saved. All contents stay in this window. Losing the slot on a
// successful write lets a later snapshot take precedence again.
export const draftBuffer=new Map<string,DraftSlot>()
export const draftKey=(profile:string,project:string,chat:string)=>JSON.stringify([profile,project,chat])

export function forgetChatDrafts(project:string){
  for(const [key,{draft}] of draftBuffer)if(draft.project===project)draftBuffer.delete(key)
}

const encoder=new TextEncoder()
const textMax=256_000,refsMax=20_000
// The native draft command limits both fields in UTF-8 bytes, including
// the JSON around references. A UTF-16 code unit needs at most three bytes.
export function draftOverflow(text:string,refs:Ref[]){
  if(text.length*3>textMax){
    const bytes=encoder.encode(text).length
    if(bytes>textMax)return {field:'text',bytes,max:textMax} as const
  }
  if(refs.length){
    const bytes=encoder.encode(JSON.stringify(refs)).length
    if(bytes>refsMax)return {field:'refs',bytes,max:refsMax} as const
  }
}
