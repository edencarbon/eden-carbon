import {localTitle, regional, tr} from '../i18n'
import type {Chat} from '../types'

// Inactive chats expose only the flag. Never use draft contents as a title.
export function isChatDraft(chat:Chat){
  return !!(chat.hasDraft || chat.draft?.trim() || chat.refs?.length)
}

// The same caption identifies a row when the final confirmation opens.
export function chatCaption(chat:Chat,position?:string,title=localTitle(chat.title)){
  return [title,isChatDraft(chat)&&title!==tr('Bozza')&&tr('Bozza'),position].filter(Boolean).join(' · ')
}

// Use the full project order, including rows beyond the shelf limit. Two
// conversations may share both the displayed title and the last edited minute.
export function chatPositions(chats:readonly Chat[]):Map<string,string>{
  const locale=regional()
  const groups=new Map<string,string[]>()
  for(const chat of chats){
    const key=localTitle(chat.title).normalize().trim().replace(/\s+/gu,' ').toLocaleLowerCase(locale)
    const ids=groups.get(key)
    if(ids)ids.push(chat.id)
    else groups.set(key,[chat.id])
  }
  const positions=new Map<string,string>()
  for(const ids of groups.values()){
    if(ids.length<2)continue
    ids.forEach((id,index)=>positions.set(id,tr('{index} di {total}',{index:index+1,total:ids.length})))
  }
  return positions
}
