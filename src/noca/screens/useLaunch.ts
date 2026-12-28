import { useLayoutEffect, useRef } from 'react'
import { route } from '../../client'
import { watchMinimize } from '../../desktop/screens/minimize'
import { useSetup } from '../../setup/service'
import { isSlot } from './protocol'

// The image may finish preparing in the background. Only a fresh click on
// the numbered setup button may start a desktop, never a preview or input.
export function useLaunch(slot:number|undefined, valid:()=>boolean) {
  const page=route.use()
  const task=useSetup()
  const grant=useRef<AbortController|null>(null)
  function revoke() {
    grant.current?.abort()
    grant.current=null
  }
  useLayoutEffect(()=>revoke,[page,slot])
  useLayoutEffect(()=>{if(task?.finished)revoke()},[task?.finished])
  const here=()=>!document.hidden&&route.get()===page&&valid()
  function authorize() {
    revoke()
    if(!isSlot(slot)||!here())return false
    const handle=new AbortController()
    grant.current=handle
    const {signal}=handle
    const cancel=()=>handle.abort()
    // Drop the grant on the first route change, even if React batches a
    // return to this page before unmounting the previous view.
    const off=route.subscribe(()=>{if(route.get()!==page)cancel()})
    signal.addEventListener('abort',off,{once:true})
    document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel()},{signal})
    window.addEventListener('pagehide',cancel,{signal})
    watchMinimize(signal,cancel)
    return !signal.aborted
  }
  const mayLaunch=(requested:number)=>requested===slot&&!!grant.current&&!grant.current.signal.aborted&&here()
  const pending=task?.plan.code==='noca'&&!task.finished?task.plan.scope:undefined
  return {authorize,mayLaunch,pending}
}
