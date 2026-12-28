import {invoke,isTauri} from '@tauri-apps/api/core'
import {listen} from '@tauri-apps/api/event'
import {useSyncExternalStore} from 'react'
import type {State,View,Dialog,DialogName,System,EventData,Settings,Job,Ref} from './types'

import {deferRoutineExit} from './routines/leave'
import {continuity} from './continuity/session'
import {draftArgs,type ReviewedSource} from './chatcontext/logic'
import {recordTraffic} from './traffic'
import {memoryArgs,samplePeriodMs} from './pressure/logic'
import {applyLanguage,regional,tr} from './i18n'
import {firstScreen,checkUpdatesOnLaunch,launchUpdate} from './launch/start'
import {observeChatService} from './model-memory/chatSession'
import {optionsFor, type SettingsTarget} from './serviceLimits'
function observable<T>(initial:T){
 let value=initial
 const listeners=new Set<()=>void>()
 const subscribe=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener)}}
 const get=()=>value
 return {get,subscribe,set(next:T){value=next;listeners.forEach(f=>f())},use(){return useSyncExternalStore(subscribe,get)}}
}
export const snapshot=observable<State|null>(null)
// Stop local capture synchronously, before waiting for a model or NOCA to unload.
// Count overlapping requests so a late reply cannot release a newer stop.
export const stopping=observable(0)
export const useStateData=()=>snapshot.use()!
export const current=()=>snapshot.get()!
export const route=observable<{view:View;target?:string}>({view:'home'})
export const modal=observable<Dialog[]>([])
// Component-owned dialogs do not enter the app modal stack. The live
// microphone must be stopped before a second surface can cover its controls.
export const dialogOpening='eden:dialog-opening'
export const toast=observable<{text:string;error?:boolean}|null>(null)
export const telemetry=observable<System[]>([])
export const importProgress=observable(0)
export const chunks=observable<Record<string,string>>({})
export const bootError=observable('')
let timer=0,request=0,started=false
export function notify(text:string,error=false){
 window.clearTimeout(timer);toast.set({text:tr(text),error});timer=window.setTimeout(()=>toast.set(null),error?6800:3200)
}
export function fail(error:unknown){notify(error instanceof Error?error.message:String(error),true)}
export function open(name:DialogName,data?:unknown){modal.set([...modal.get(),{name,data}])}
export function close(){modal.set(modal.get().slice(0,-1))}
export function dismiss(){modal.set([])}
export function discardPreparation(next?:()=>unknown){
 const card=continuity.current(), page=route.get()
 if(!card)return false
 confirmAction(tr('Scartare la bozza in memoria?'),
   tr('Uscendo dalla preparazione perderai questa bozza. I download resteranno disponibili.'),
   tr('Scarta bozza'),async()=>{
     if(route.get()===page && snapshot.get()?.project===card.project && continuity.discard(card))await next?.()
   })
 return true
}
export function go(view:View,target?:string){
 const next={view,target}, s=snapshot.get()
 const trip=s && continuity.visit(s.project,route.get(),next)
 if(trip==='busy')return notify('Concludi il lavoro o scarta l’anteprima prima di aprire la preparazione.',true)
 if(trip==='discard'){discardPreparation(()=>go(view,target));return}
 if(trip!=='park' && view!=='automations' && deferRoutineExit(()=>go(view,target)))return
 dismiss();route.set(next);window.scrollTo(0,0)
}
export function confirmAction(title:string,details:string,ok:string,onAccept:()=>Promise<unknown>|void){open('confirm',{title,details,ok,onAccept})}
export function api<T=unknown>(method:string,args:Record<string,unknown>={}){
 const s=snapshot.get()
 return invoke<T>('call',{method,args:{project:s?.project,chat:s?.chat,...args}})
}
type PendingDraft={project:string;chat:string;text:string;refs:Ref[]}
const writes=new Map<string,{draft:PendingDraft;done:Promise<void>}>()
let reading:Map<string,PendingDraft>|undefined
function reflectDraft(state:State,draft:PendingDraft){
 if(state.project!==draft.project)return state
 return {...state,chats:state.chats.map(chat=>chat.id===draft.chat
   ? {...chat,draft:draft.text,refs:draft.refs} : chat)}
}
// Navigating away unmounts the composer, sometimes before SQLite can reply.
// Serialize writes across mounts and keep a concurrent snapshot from rolling
// the draft (including its destination pin) back to an older version.
export function writeDraft(draft:PendingDraft){
 const key=draft.project+':'+draft.chat
 const previous=writes.get(key)
 const save=()=>api<void>('draft',draft)
 const done=previous?previous.done.then(save,save):save()
 writes.set(key,{draft,done})
 reading?.set(key,draft)
 const s=snapshot.get()
 if(s?.project===draft.project)snapshot.set(reflectDraft(s,draft))
 return done.finally(()=>{if(writes.get(key)?.done===done)writes.delete(key)})
}
export async function refresh(){
 const ticket=++request
 const overlay=new Map(Array.from(writes,([key,item])=>[key,item.draft] as const))
 reading=overlay
 let next:State
 try{next=await api<State>('snapshot')}
 finally{if(reading===overlay)reading=undefined}
 if(ticket!==request)return
 for(const draft of overlay.values())next=reflectDraft(next,draft)
 const prev=snapshot.get()
 if(prev && prev.project!==next.project){continuity.clear();chunks.set({})}
 applyLanguage(next.profile.locale);observeChatService(next);snapshot.set(next)
}
export async function change<T=unknown>(method:string,args:Record<string,unknown>={},message?:string){
 const halt=method==='global'&&(args.action==='stop'||args.action==='pause')
 if(halt)stopping.set(stopping.get()+1)
 try{
   const result=await api<T>(method,args)
   await refresh(); if(message)notify(message)
   return result
 }catch(error){
   if(halt)await refresh().catch(()=>{})
   throw error
 }finally{if(halt)stopping.set(stopping.get()-1)}
}
export async function attempt<T>(fn:()=>Promise<T>){try{return await fn()}catch(err){fail(err)}}
export function action(method:string,args:Record<string,unknown>={},message?:string){return attempt(()=>change(method,args,message))}
export const getChat=(s:State)=>s.chats.find(c=>c.id===s.chat)!
export const getProject=(s:State)=>s.projects.find(p=>p.id===s.project)!
export const getSpace=(s:State)=>s.spaces.find(x=>x.id===getProject(s).space)!
export const getModel=(s:State)=>s.models.find(m=>m.id===s.settings.model)
export const inProgress=(j:Job)=>['queued','running','starting','paused'].includes(j.status)
export const activeChat=(s:State)=>s.jobs.find(j=>j.kind==='chat'&&inProgress(j)&&s.messages.some(m=>m.id===j.spec.message))
export const setSettings=async (patch:Partial<Settings>,target?:SettingsTarget,message?:string)=>
 change('options',optionsFor(current(),patch,target),message)
export async function newChat(text?:string,source?:ReviewedSource){
 if(creating || discardPreparation(()=>newChat(text,source)) || deferRoutineExit(()=>newChat(text,source)))return
 creating=true
 try{
  const project=current().project, origin=route.get()
  const args=source?draftArgs(snapshot.get(),source,text):{project,...(text?{draft:text}:{})}
  if(!args || source && origin.view!=='chat')throw Error('La sorgente è cambiata. Chiudi la bozza e riprova.')
  const c=await api<{id:string}>('chat.new',args)
  await refresh()
  if(current().project!==project || current().chat!==c.id || route.get()!==origin)return
  go('chat')
  return true
 }catch(e){if(source)throw e;fail(e)}finally{creating=false}
}
let creating=false
export async function selectChat(id:string){
 if(discardPreparation(()=>selectChat(id)) || deferRoutineExit(()=>selectChat(id)))return
 await change('chat.select',{chat:id});go('chat')
}
export async function chooseProject(id:string,view:View='spaces'){
 if(id!==current().project && (discardPreparation(()=>chooseProject(id,view)) || deferRoutineExit(()=>chooseProject(id,view))))return
 await change('project.select',{project:id});go(view)
}
export async function exportText(text:string,format='md'){if(await api<boolean>('export.text',{text,format}))notify('Copia esportata')}
export function favorite(id:string){const ids=current().favorites||[];return change('preferences',{key:'favorites',value:ids.includes(id)?ids.filter(x=>x!==id):[...ids,id]})}
export function listObjects<T>(s:State,kind:string){return s.objects.filter(o=>o.kind===kind) as unknown as import('./types').ObjectRow<T>[]}
export function formatBytes(n:number|undefined,digits=1){
 if(n==null || !Number.isFinite(n))return '—'
 const k=Math.min(4,Math.max(0,Math.floor(Math.log10(Math.max(1,n))/3)))
 return (n/1000**k).toLocaleString(regional(),{maximumFractionDigits:k?digits:0})+' '+['B','KB','MB','GB','TB'][k]
}
export const gb=(n:number)=>Math.round(n/1073741824)
export const kilo=(n:number)=>n>=1024&&n%1024===0?n/1024+'K':n.toLocaleString(regional())
export const date=(n:number)=>new Date(n).toLocaleDateString(regional(),{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})
export const time=(n:number)=>new Date(n).toLocaleTimeString(regional())
export const statusLabel=(s:string)=>tr(({running:'In corso',done:'Completato',streaming:'Generazione',queued:'In coda',paused:'In pausa',cancelled:'Interrotto',error:'Errore',starting:'Avvio',checking:'Verifica',draft:'Bozza',approval:'Da approvare',writing:'Salvataggio',interrupted:'Da riprendere',blocked:'Bloccato',removed:'Rimosso'} as Record<string,string>)[s]||s)
function received(e:EventData){
 switch(e.kind){
 case 'daily':
  if(e.project===snapshot.get()?.project){
   notify('Riepilogo giornaliero pronto in Automazioni.')
   window.dispatchEvent(new CustomEvent('eden-daily',{detail:e.project}))
  }
  break
 case 'chunk':{
  if(e.project!==snapshot.get()?.project)return
  const old=chunks.get()
  chunks.set({...old,[e.id]:(old[e.id]||'')+e.text});break
 }
 case 'refresh':
  refresh().then(()=>{
   const live=current().jobs.filter(inProgress).map(j=>j.id)
   chunks.set(Object.fromEntries(Object.entries(chunks.get()).filter(([k])=>live.includes(k))))
  }).catch(fail);break
 case 'error':notify(e.message,true);break
 case 'import':importProgress.set(e.size?e.done/e.size:0);break
 case 'traffic':{
  recordTraffic(e);break
 }
 case 'transfer':{
  if(!snapshot.get())break
  const s=current()
  const t=s.transfers.find(t=>t.id===e.id)
  if(e.state==='error' && t?.state!=='error')notify('Download interrotto. Apri Download per controllare e riprovare.',true)
  if(t)snapshot.set({...s,transfers:s.transfers.map(x=>x.id===e.id?{...x,state:e.state,done:e.done,speed:e.speed,reason:e.reason,updated:e.time,historyEntry:x.state===e.state?x.historyEntry:undefined}:x)})
  else refresh().catch(fail)
  break
 }
 }
}
let measuring=false
export async function measure(){
 if(measuring)return
 measuring=true
 try{
  const args=memoryArgs(route.get().view,snapshot.get())
  const row=await api<System>('system',args)
  // Distinguish an unavailable check from a sample taken on a different page.
  if('memoryModel' in args && row.memoryCheck===undefined)row.memoryCheck=null
  telemetry.set([...telemetry.get().slice(-119),row])
 }finally{measuring=false}
}
export async function start(){
 if(started)return
 started=true
 try{
  if(!isTauri())throw new Error('Apri EDEN Carbon dall’app Windows. Il servizio locale è disponibile solo nella finestra del programma.')
  window.addEventListener('pagehide',continuity.clear)
  await listen<EventData>('carbon',e=>received(e.payload))
  await refresh()
  const s=current()
  route.set({view:firstScreen(s)})
  if(!s.intro)open('intro')
  else void launchUpdate(s,()=>change('update.check',{startup:true}),refresh).then(result=>{
   if(result!=='failed')return
   const state=snapshot.get()
   if(state&&checkUpdatesOnLaunch(state))notify('Controllo aggiornamenti non riuscito. Riprova nelle impostazioni.',true)
  })
  await measure().catch(fail)
  setInterval(()=>{if(!document.hidden)measure().catch(()=>{})},samplePeriodMs)
 }catch(e){bootError.set(String(e));started=false}
}
