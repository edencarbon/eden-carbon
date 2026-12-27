import { useLayoutEffect, useRef, useState } from 'react'
import { stopping } from '../../client'
import { watchMinimize } from '../../desktop/screens/minimize'
import { call, checked, isSlot, valid, type Scope, type Status } from './protocol'
import { useFeed } from './useFeed'

export type Job = {action:'start'|'stop'|'stopAll'|'prepare'; slots:number[]}

export function useDesktops(scope:Scope, poll:boolean) {
  const [status,set] = useState<Status>()
  const [problem,warn] = useState('')
  const [review,ask] = useState<Job>()
  const [work,wait] = useState<Job>()
  const [loading,loadingStatus] = useState(false)
  const serial=useRef(0), mounted=useRef(false), busy=useRef(false), reading=useRef(false)
  const pending=useRef<AbortController|null>(null)
  const feed=useFeed(scope,warn)
  const latest=useRef<Status|undefined>(undefined)
  const apply=(value:Status,silent=false)=>{
    const old=latest.current
    const changed=old&&(old.available!==value.available||old.installed!==value.installed||
      old.running.join()!==value.running.join())
    // A background poll can encounter our own frame on the shared NOCA
    // channel. A busy copy of the same inventory is not a revoked grant.
    if(silent&&old&&!changed&&value.busy&&feed.isViewing())return
    // A changed inventory invalidates any review and existing permissions.
    if(old&&(changed||value.busy)){
      feed.clear()
      ask(undefined)
    }
    latest.current=value
    set(value)
  }
  const allowed=(id:number)=>mounted.current&&serial.current===id&&valid(scope)
  async function refresh(silent=false) {
    if(reading.current||busy.current||!mounted.current||!valid(scope))return
    const id=++serial.current
    reading.current=true
    if(!silent){loadingStatus(true);warn('')}
    try {
      const data=checked(await call<Status>(scope,'status'))
      if(allowed(id))apply(data,silent)
    }catch{
      if(allowed(id)){
        latest.current=undefined
        set(undefined)
        ask(undefined)
        feed.clear()
        warn('Impossibile verificare i desktop. Controlla la sessione NOCA e riprova.')
      }
    }finally{
      if(serial.current===id){reading.current=false;loadingStatus(false)}
    }
  }
  function invalidate(unmount=false){
    serial.current++
    pending.current?.abort()
    pending.current=null
    busy.current=reading.current=false
    if(!unmount){
      feed.clear()
      ask(undefined)
      wait(undefined)
      loadingStatus(false)
    }
  }
  useLayoutEffect(()=>{
    mounted.current=true
    const visibility=()=>{
      if(document.hidden)invalidate()
      else if(poll)void refresh()
    }
    const off=stopping.subscribe(()=>{if(stopping.get())invalidate()})
    const hide=()=>invalidate()
    document.addEventListener('visibilitychange',visibility)
    window.addEventListener('pagehide',hide)
    if(poll)void refresh()
    const timer=poll?window.setInterval(()=>void refresh(true),15_000):undefined
    return ()=>{
      mounted.current=false
      invalidate(true)
      off()
      clearInterval(timer)
      document.removeEventListener('visibilitychange',visibility)
      window.removeEventListener('pagehide',hide)
    }
  },[])
  useLayoutEffect(()=>{
    if(!review)return
    const controller=new AbortController()
    watchMinimize(controller.signal,()=>ask(undefined))
    return ()=>controller.abort()
  },[review])

  function request(action:Job['action'],slots:number[]=[]){
    if(!valid(scope)||busy.current||!status?.available||status.busy||
      (action!=='prepare'&&(!status.installed||!slots.length||!slots.every(isSlot))))return
    // Revoke input and stop requesting images before the review appears.
    // Cancelling the review leaves all views closed until the next consent.
    feed.clear()
    ask({action,slots:[...slots]})
  }

  async function accept(){
    const job=review
    if(!job||busy.current||!valid(scope)||!status?.available||latest.current!==status||status.busy)return
    const {action,slots}=job
    ask(undefined)
    feed.clear()
    busy.current=true
    reading.current=false
    loadingStatus(false)
    wait(job)
    warn('')
    const id=++serial.current
    const controller=new AbortController()
    pending.current=controller
    watchMinimize(controller.signal,()=>{if(serial.current===id)invalidate()})
    try{
      if(action==='prepare'||action==='stopAll'){
        const reply=checked(await call<Status>(scope,action,{consent:true}))
        if(!allowed(id))return
        apply(reply)
        if(action==='prepare'?!reply.installed:reply.running.length>0)throw Error()
      }else{
        // Respect partial starts and native resource limits. Never retry an
        // unsuccessful start automatically or stop a pre-existing desktop.
        for(const slot of slots){
          if(!allowed(id))return
          const known=latest.current
          if(!known?.available||!known.installed||known.busy)throw Error()
          if(known.running.includes(slot)===(action==='start'))continue
          wait({action,slots:[slot]})
          const reply=checked(await call<Status>(scope,action,{slot,consent:true}))
          if(!allowed(id))return
          apply(reply)
          if(reply.running.includes(slot)!==(action==='start'))throw Error()
        }
      }
    }catch{
      if(allowed(id)){
        warn(action==='start'?'Avvio interrotto. Verifica le risorse disponibili e le postazioni già attive.':
          action==='prepare'?'Preparazione non riuscita. Controlla la rete, lo spazio libero e la sessione NOCA.':
            'Arresto non confermato. Aggiorna lo stato dei desktop.')
        try{
          const reply=checked(await call<Status>(scope,'status'))
          if(allowed(id))apply(reply)
        }catch{if(allowed(id)){set(undefined);latest.current=undefined}}
      }
    }finally{
      controller.abort()
      if(serial.current===id){
        pending.current=null
        wait(undefined)
        busy.current=false
      }
    }
  }
  return {status,loading,problem,refresh,request,accept,work,review,cancel:()=>ask(undefined),
    feed, warn, locked:!!work||!!status?.busy||loading}
}
