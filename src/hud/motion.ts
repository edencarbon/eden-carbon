import {useSyncExternalStore} from 'react'
import type {Profile} from '../types'

const reducedQuery='(prefers-reduced-motion: reduce)'
const forcedQuery='(forced-colors: active)'

function observe(change:()=>void){
  const media=[matchMedia(reducedQuery),matchMedia(forcedQuery)]
  for(const entry of media)entry.addEventListener('change',change)
  return ()=>{for(const entry of media)entry.removeEventListener('change',change)}
}

function flags(){
  return (matchMedia(reducedQuery).matches?1:0) | (matchMedia(forcedQuery).matches?2:0)
}

// Preserve the OS default for existing profiles. An explicit EDEN-only opt-in
// is distinct from the old checkbox (normal motion while Windows allows it).
export function motionPolicy(p:Profile,mask:number){
  const reduced=!!(mask&1),forced=!!(mask&2)
  const enabled=!forced&&p.motion!==false&&(!reduced||p.motionOverride===true)
  const interactive=enabled&&(p.backdrop??'interactive')==='interactive'
  return {enabled,reduced,forced,interactive,wave:interactive&&!p.wavePaused}
}

export function useMotion(p:Profile){
  return motionPolicy(p,useSyncExternalStore(observe,flags,()=>1))
}
