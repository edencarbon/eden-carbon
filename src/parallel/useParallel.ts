import { useState, useRef, useEffect, useMemo } from 'react'
import { api, current, useStateData } from '../client'
import { teamGoal } from '../launch/open'
import { accepts, candidate, type Approval, type Config, type Form, type Member, type Run, type State } from './model'

const issue = (err:unknown) => {
  const code = String(err).match(/\bPT-[A-Z]+\b/)?.[0]
  if(code==='PT-BUDGET') return 'Il budget non copre tutti i ruoli. Riduci il testo o i limiti di risposta.'
  if(code==='PT-BUSY') return 'È già in corso una squadra locale.'
  if(code==='PT-REVIEW'||code==='PT-SCOPE') return 'L’anteprima è scaduta. Rivedi le richieste.'
  if(code==='PT-OFFLINE') return 'Collega Basalt al progetto prima di continuare.'
  return 'Operazione non completata. Aggiorna lo stato e verifica la squadra.'
}
type Pending = {review:Approval,config:Config,projectBudget:number}
type Options = {
  result?: string
  browse?: boolean
  // The guided, single-role dialog only needs availability and a review.
  // The dashboard will read the resulting run after explicit confirmation.
  task?: {goal:string, onStarted:(id:string)=>void}
}

export function useParallel(defaults:Member[], {result, browse=false, task}:Options={}) {
  const s=useStateData(), {project,chat}=s
  const scope=useMemo(()=>({project,chat}),[project,chat])
  const [form,setForm]=useState<Form>(()=>({
    goal:task?.goal??(result?'':teamGoal(s)), agents:defaults, concurrency:'',
    limit:task?String(Math.min(s.settings.limit,4096)):'1024', budget:''
  }))
  const [state,setState]=useState<State>()
  const [grant,setGrant]=useState<Pending>()
  const [working,setWorking]=useState('')
  const [error,setError]=useState('')
  const [selected,select]=useState<string|undefined>(result)
  // Only remember where this visit began. The editable form stays in this
  // instance, and opening any history row still discards the review ticket.
  const [returnTo,setReturnTo]=useState<'editor'|'draft'>()
  const edited=useRef(false)
  const [run,setRun]=useState<Run>()
  const [version,refresh]=useState(0)
  const alive=useRef(false),serial=useRef(0),last=useRef<Pending|undefined>(undefined)
  const isHere=()=>alive.current&&current()?.project===project&&current()?.chat===chat
  const discard=(ticket:string)=>{void api('parallel.discard',{...scope,ticket}).catch(()=>undefined)}
  function reset(){
    if(last.current){discard(last.current.review.ticket);last.current=undefined}
    setGrant(undefined)
  }
  useEffect(()=>{
    alive.current=true
    return ()=>{
      alive.current=false
      ++serial.current
      if(last.current){discard(last.current.review.ticket);last.current=undefined}
    }
  },[scope])

  useEffect(()=>{
    ++serial.current
    reset();setWorking('')
  },[s.connection?.id,s.stopped,s.paused,s.settings.budget])

  const fetchAgain=()=>refresh(n=>n+1)
  useEffect(()=>{
    let lost=false,timer:number|undefined
    const ok=()=>!lost&&isHere()
    const load=async()=>{
      try{
        const value=await api<State>('parallel.state',scope)
        if(!ok())return
        setState(value)
        const pending=last.current
        if(pending&&(!value.ready||value.active||pending.projectBudget!==value.budget||
            !accepts(pending.review,pending.config,value))){
          reset();setError(issue('PT-REVIEW'))
        }
        // A cleared numeric field is an edit too. Never refill it on a read.
        if(!edited.current)setForm(prev=>({
          ...prev,
          budget:prev.budget||String(Math.min(value.budget,24000)),
          concurrency:prev.concurrency||(value.ready?String(Math.min(prev.agents.length,value.parallel)):'')
        }))
        const id=task?undefined:selected||value.active
        if(id){
          const result=await api<Run>('parallel.read',{...scope,id})
          if(!ok())return
          setRun(result)
          if(!selected)select(id)
        }else setRun(undefined)
        if(value.active)timer=window.setTimeout(load,1100)
      }catch(e){
        if(!ok())return
        reset();setError(issue(e));setState(undefined)
      }
    }
    void load()
    return ()=>{lost=true;window.clearTimeout(timer)}
  },[scope,selected,version,s.connection?.id,s.paused,s.stopped,s.settings.budget])

  useEffect(()=>{
    if(!grant)return
    const t=setTimeout(()=>{
      if(last.current!==grant)return
      reset();setError('L’anteprima è scaduta. Rivedi le richieste.')
    },grant.review.expiresIn*1000)
    return ()=>clearTimeout(t)
  },[grant])

  function update(next:Form){
    if(working)return
    if(!task)edited.current=true
    reset();setError('');setForm(next)
  }
  function show(id?:string){
    if(working)return
    if(!id)setReturnTo(undefined)
    else if(!task&&!browse&&!selected&&!state?.active&&enabled)
      setReturnTo(edited.current||form.goal?'draft':'editor')
    reset();setError('');setRun(undefined);select(id);fetchAgain()
  }
  const enabled=!!state?.ready&&!s.paused&&!s.stopped&&!!s.connection?.managed&&!!s.connection.active&&
    !s.connection.cloud&&!s.connection.pending
  const config=enabled?candidate(scope,form,state):undefined
  async function act(action:'review'|'start'|'cancel'){
    if(working)return
    const order=++serial.current,live=()=>isHere()&&serial.current===order
    setWorking(action);setError('')
    try{
      if(action==='cancel'){
        if(!state?.active)return
        await api('parallel.cancel',{...scope,id:state.active})
        if(live())fetchAgain()
      }else if(action==='review'){
        if(!config||!state)return
        reset()
        const review=await api<Approval>('parallel.review',config)
        if(!live()||!accepts(review,config,state)){
          if(review?.ticket)discard(review.ticket)
          if(live())setError(issue('PT-REVIEW'))
          return
        }
        const pending={config,review,projectBudget:state.budget}
        last.current=pending;setGrant(pending)
      }else{
        if(!grant||grant!==last.current||!config||!state||grant.projectBudget!==state.budget||!accepts(grant.review,config,state)){
          reset();setError(issue('PT-REVIEW'));return
        }
        last.current=undefined;setGrant(undefined)
        const {id}=await api<{id:string}>('parallel.start',{...grant.config,ticket:grant.review.ticket,consent:true})
        if(live()){
          if(task)task.onStarted(id)
          else{setRun(undefined);select(id);fetchAgain()}
        }
      }
    }catch(e){
      if(live()){
        reset();setError(issue(e));fetchAgain()
      }
    }finally{if(live())setWorking('')}
  }
  return {state,form,update,grant:grant?.review,reset,working,enabled,valid:!!config,error,act,show,selected,run,returnTo,refresh:fetchAgain}
}
