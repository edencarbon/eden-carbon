import {useLayoutEffect, useState} from 'react'

type Panel='rail'|'chats'
const keyFor=(panel:Panel,profile:string)=>'eden.hud.'+panel+'.v1:'+profile
const reduced={rail:'icons',chats:'hidden'}
const changeEvent='eden:panel-choice'
const session=new Map<string,boolean>()

// A narrow viewport or focus mode is temporary. Only a deliberate change
// from a panel button or Reset appearance writes a preference.
function choice(panel:Panel,key:string){
  const fallback=session.get(key)
  if(fallback!==undefined)return fallback
  try{return localStorage.getItem(key)!==reduced[panel]}
  catch{return true}
}

function save(panel:Panel,profile:string,expanded:boolean){
  const key=keyFor(panel,profile)
  try{
    if(expanded)localStorage.removeItem(key)
    else localStorage.setItem(key,reduced[panel])
    session.delete(key)
  }catch{session.set(key,expanded)}
  window.dispatchEvent(new CustomEvent(changeEvent,{detail:key}))
}

export function resetPanels(profile:string){
  save('rail',profile,true)
  save('chats',profile,true)
}

export function usePanelPreference(panel:Panel,profile:string){
  const key=keyFor(panel,profile)
  const [stored,update]=useState(()=>({key,value:choice(panel,key)}))
  useLayoutEffect(()=>{
    function read(){
      const value=choice(panel,key)
      update(previous=>previous.key===key&&previous.value===value?previous:{key,value})
    }
    function local(event:Event){
      if((event as CustomEvent<string>).detail===key)read()
    }
    function external(event:StorageEvent){
      if(event.key===key||event.key===null)read()
    }
    window.addEventListener(changeEvent,local)
    window.addEventListener('storage',external)
    read()
    return()=>{
      window.removeEventListener(changeEvent,local)
      window.removeEventListener('storage',external)
    }
  },[key,panel])
  const expanded=stored.key===key?stored.value:choice(panel,key)
  return [expanded,()=>save(panel,profile,!expanded)] as const
}
