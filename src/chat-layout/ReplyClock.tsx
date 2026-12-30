import {useEffect,useState,useSyncExternalStore} from 'react'
import {LoaderCircle} from 'lucide-react'
import {replyTimes} from '../client'
import {regional,tr} from '../i18n'
import {durationKnown} from './replyTime'
import './reply-time.css'

export function ThoughtTime({ms}:{ms?:number}){
  if(!durationKnown(ms))return null
  const seconds=(ms/1000).toLocaleString(regional(),{maximumFractionDigits:1})
  const time=ms<100?'<'+(0.1).toLocaleString(regional()):seconds
  return <small data-reply-time="done">{tr('Ha ragionato per {time} s',{time})}</small>
}

// Only this number ticks. Background throttling or a remount after a chat
// switch must not turn a count of callbacks into a measure of elapsed time.
function Seconds({since}:{since:number}){
  const elapsed=()=>Math.max(0,performance.now()-since)
  const [seconds,setSeconds]=useState(()=>Math.floor(elapsed()/1000))
  useEffect(()=>{
    let timer:number
    const tick=()=>{
      const ms=elapsed()
      setSeconds(Math.floor(ms/1000))
      timer=window.setTimeout(tick,Math.ceil(1000-ms%1000))
    }
    tick()
    return ()=>window.clearTimeout(timer)
  },[since])
  return <span role="timer" aria-live="off">{seconds.toLocaleString(regional())} s</span>
}

export function ReplyClock({job,chat,message,started,queued}:{
  job?:string;chat:string;message:string;started:boolean;queued:boolean
}){
  const frame=useSyncExternalStore(replyTimes.subscribe,()=>job?replyTimes.get().get(job):undefined)
  if(frame&&frame.chat===chat&&frame.message===message){
    if(frame.phase==='done')return <ThoughtTime ms={frame.thinkingMs}/>
    if(!started)return <span className="muted loading" data-reply-time={frame.phase}>
      <LoaderCircle size={16} className="spin" aria-hidden/>
      <span role="status">{tr(frame.phase==='thinking'?'Sta ragionando':'In attesa')}</span>
      <Seconds key={frame.since} since={frame.since}/>
    </span>
  }
  return <span className="muted loading" role="status"><LoaderCircle size={16} className="spin" aria-hidden/>
    {queued&&!started?tr('Preparazione…'):tr('Generazione…')}</span>
}
