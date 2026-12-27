import { useLayoutEffect, useRef, useState } from 'react'
import { watchMinimize } from '../../desktop/screens/minimize'
import { route, snapshot, stopping } from '../../client'
import { call, isSlot, valid, type Scope, type Input } from './protocol'

// Keep one native frame request in flight even across a rapid tab switch.
let reading = false, nextLarge = 0, nextTile = 0
const due = new Map<number,number>()
type View = {ticket:string; width:number; height:number}
type Control = {ticket:string; signal:AbortSignal; release:()=>void; token?:string}
type Session = {
  abort:AbortController
  small:boolean
  slots:number[]
  tickets:Map<number,string>
  timer?:number
  control?:Control
  arming?:boolean
}
type Picture = {url:string; readyAt:number}

export function useFeed(scope:Scope, problem:(text:string)=>void) {
  const active = useRef<Session|null>(null)
  const [viewing, setViewing] = useState<number[]>([])
  const [images,show] = useState<Record<number,Picture>>({})
  const close=(ticket:string)=>void call(scope,'close',{ticket}).catch(()=>{})

  function clear(unmount=false) {
    const stream=active.current
    active.current=null
    if(stream){
      clearTimeout(stream.timer)
      stream.control?.release()
      stream.abort.abort()
      for(const ticket of stream.tickets.values())close(ticket)
      stream.tickets.clear()
    }
    if(!unmount){show({});setViewing([])}
  }
  useLayoutEffect(()=>{
    const end=()=>{if(active.current&&!valid(scope))clear()}
    const off=[snapshot.subscribe(end),route.subscribe(end),stopping.subscribe(end)]
    const leave=()=>clear()
    document.addEventListener('visibilitychange',end)
    window.addEventListener('pagehide',leave)
    return ()=>{
      for(const unsubscribe of off)unsubscribe()
      document.removeEventListener('visibilitychange',end)
      window.removeEventListener('pagehide',leave)
      clear(true)
    }
  },[])

  function live(stream:Session) {
    return active.current===stream&&!stream.abort.signal.aborted&&valid(scope)
  }
  function lost(stream:Session) {
    if(active.current!==stream)return
    clear()
    problem('Anteprima interrotta. Aggiorna lo stato dei desktop e riprova.')
  }
  async function frame(stream:Session,index:number) {
    if(!live(stream))return
    const {small,slots,tickets}=stream
    const slot=slots[index], ticket=tickets.get(slot)
    if(!ticket){lost(stream);return}
    const now=performance.now()
    const next=small?Math.max(nextTile,due.get(slot)??0):nextLarge
    if(reading||now<next){
      stream.timer=window.setTimeout(()=>void frame(stream,index),Math.max(80,Math.ceil(next-now)))
      return
    }
    reading=true
    if(small){
      due.set(slot,now+8050)
      nextTile=now+1000
    }else nextLarge=now+680
    try{
      const data=await call<{jpeg:string}>(scope,'frame',{ticket,small})
      if(!live(stream))return
      const jpeg=data?.jpeg
      if(typeof jpeg!=='string'||jpeg.length<32||jpeg.length>750*1024||
        !jpeg.startsWith('/9j/')||!/^[a-zA-Z0-9+/]+=*$/.test(jpeg))throw Error()
      const picture={url:'data:image/jpeg;base64,'+jpeg,readyAt:performance.now()}
      show(old=>({...old,[slot]:picture}))
      stream.timer=window.setTimeout(()=>void frame(stream,(index+1)%slots.length),20)
    }catch{lost(stream)}
    finally{reading=false}
  }

  // Called exclusively by a viewing action. Starting sessions, selecting a
  // slot via a route, or returning to the app can never start a feed.
  async function view(slots:number[], small:boolean) {
    if(!valid(scope)||!slots.length||!slots.every(isSlot)||new Set(slots).size!==slots.length||!small&&slots.length!==1)return
    clear()
    problem('')
    const stream:Session={abort:new AbortController(),slots:[...slots],small,tickets:new Map()}
    active.current=stream
    setViewing(stream.slots)
    watchMinimize(stream.abort.signal,()=>{if(active.current===stream)clear()})
    try{
      for(const slot of stream.slots){
        if(!live(stream))return
        const reply=await call<View>(scope,'open',{slot,consent:true})
        if(typeof reply?.ticket!=='string'||!/^[a-f0-9]{32}$/.test(reply.ticket))throw Error()
        if(!live(stream)){close(reply.ticket);return}
        if([...stream.tickets.values()].includes(reply.ticket))throw Error()
        stream.tickets.set(slot,reply.ticket)
        if(reply.width!==1024||reply.height!==640)throw Error()
      }
      void frame(stream,0)
    }catch{lost(stream)}
  }
  async function arm(slot:number,signal:AbortSignal){
    const stream=active.current
    const ticket=stream?.tickets.get(slot)
    if(!stream||stream.small||stream.slots.length!==1||!ticket||!live(stream)||signal.aborted||
      !document.hasFocus()||stream.control||stream.arming)return false
    const grant:Control={ticket,signal,release:()=>{
      signal.removeEventListener('abort',grant.release)
      if(stream.control===grant)stream.control=undefined
      const control=grant.token
      if(control){
        grant.token=undefined
        void call(scope,'disarm',{ticket,control}).catch(()=>{})
      }
    }}
    stream.control=grant
    stream.arming=true
    signal.addEventListener('abort',grant.release,{once:true})
    problem('')
    try{
      const reply=await call<{control:string}>(scope,'arm',{ticket,consent:true})
      if(typeof reply?.control!=='string'||!/^[a-f0-9]{32}$/.test(reply.control)||reply.control===ticket)throw Error()
      grant.token=reply.control
      // Revoke an acknowledgement that arrived after Escape, blur or close.
      // Only the matching native grant can be released by this callback.
      if(stream.control!==grant||signal.aborted||!live(stream)||!document.hasFocus()){
        grant.release()
        return false
      }
      return true
    }catch{
      if(stream.control===grant&&live(stream)&&!signal.aborted)
        problem('Controllo non disponibile. Attendi il prossimo aggiornamento del desktop e riprova.')
      grant.release()
      return false
    }finally{stream.arming=false}
  }
  async function send(slot:number,event:Input){
    const stream=active.current
    const ticket=stream?.tickets.get(slot)
    const grant=stream?.control
    if(!stream||stream.small||stream.slots.length!==1||!ticket||!live(stream)||!document.hasFocus()||
      !grant||grant.ticket!==ticket||grant.signal.aborted||!grant.token)return false
    try{
      await call(scope,'input',{ticket,control:grant.token,event})
      return live(stream)&&stream.control===grant&&!grant.signal.aborted
    }catch{
      if(live(stream)&&stream.control===grant&&!grant.signal.aborted){
        clear()
        problem('Il desktop non ha ricevuto il comando. Riapri la vista e controlla lo stato prima di riprovare.')
      }
      return false
    }
  }
  return {images,viewing,view,arm,send,clear,isViewing:()=>active.current!==null}
}
