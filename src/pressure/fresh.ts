import { useEffect, useState } from 'react'
import { freshFor } from './logic'

// Expire advice even if the native sampler stops sending updates entirely.
export function useFreshReading(at?:number){
  const [expired,expire]=useState<number>()
  const fresh=expired!==at && freshFor(at,Date.now())>0
  useEffect(()=>{
    if(!fresh)return
    const id=window.setTimeout(()=>expire(at),freshFor(at,Date.now()))
    return ()=>window.clearTimeout(id)
  },[at,fresh])
  return fresh
}
