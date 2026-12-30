import {invoke,isTauri} from '@tauri-apps/api/core'
import {listen} from '@tauri-apps/api/event'
import {useSyncExternalStore} from 'react'
import type {State,View,Dialog,DialogName,System,EventData,Settings,Job,ChatReasoning} from './types'
import {draftBuffer,draftKey,draftOverflow,type PendingDraft} from './chat-layout/draftBuffer'
import {ReplyStreams} from './chat-layout/liveText'
import {receiveTime,reconcileTimes,type ReplyTimes} from './chat-layout/replyTime'

import {deferRoutineExit} from './routines/leave'
import {continuity, studioExitWarning, type Page, type StudioExit} from './continuity/session'
import {draftArgs,type ReviewedSource} from './chatcontext/logic'
import {recordTraffic} from './traffic'
import {memoryArgs,samplePeriodMs} from './pressure/logic'
import {applyLanguage,prepareLanguage,regional,tr} from './i18n'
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
// A component check can finish on a different page. The engine is still
// installed, so a plain snapshot refresh cannot convey the new verdict.
export const basaltChecks=observable(0)
export const importProgress=observable(0)
export const chunks=observable<Record<string,string>>({})
export const replyTimes=observable<ReplyTimes>(new Map())
const replies=new ReplyStreams()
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
// Authorize only the requested transition. Never keep a global bypass
// while an asynchronous project or chat selection is in flight.
type StudioPermit={page:Page;project:string;reason:StudioExit}
function deferStudioExit(next:(permit:StudioPermit)=>unknown,permit?:StudioPermit){
 const page=route.get(),project=snapshot.get()?.project
 if(!project || page.view!=='studio')return false
 const reason=continuity.beforeStudioTab(project,page)
 if(!reason || permit?.page===page && permit.project===project && permit.reason===reason)return false
 confirmAction(tr('Uscire da Genera?'),tr(studioExitWarning[reason]),tr('Scarta ed esci'),async()=>{
   if(route.get()!==page || snapshot.get()?.project!==project)return
   if(continuity.beforeStudioTab(project,page)!==reason)return notify('Il lavoro è cambiato. Controlla lo stato.')
   await next({page,project,reason})
 })
 return true
}
type Arrived=(page:Page)=>void
export function go(view:View,target?:string,arrived?:Arrived){navigate(view,target,undefined,arrived)}
// The editor takes ownership of an accepted preview in the same turn.
// Menu, search and keyboard changes of editor always use go().
export function transferStudioResult(target:'images'|'media'){
 if(route.get().view==='studio')navigate('studio',target,undefined,undefined,true)
}
function navigate(view:View,target?:string,permit?:StudioPermit,arrived?:Arrived,transfer=false){
 if(permit && route.get()!==permit.page)return
 const from=route.get()
 // Reopening the current workspace should not reset its format or editor.
 if(view==='studio' && from.view==='studio' && !target){dismiss();return}
 const next={view,target}, s=snapshot.get()
 const trip=s && continuity.visit(s.project,from,next)
 if(trip==='busy')return notify('Concludi il lavoro o scarta l’anteprima prima di aprire la preparazione.',true)
 const resume=()=>go(view,target,arrived)
 if(trip==='discard'){discardPreparation(resume);return}
 if(trip!=='park' && view!=='automations' && deferRoutineExit(resume))return
 // Genera keeps both forms mounted when switching between image and video.
 const inGenerator=view==='studio' && (target==='generation'||target==='generate-image'||target==='generate-video')
 if(trip!=='park' && !inGenerator && !transfer && deferStudioExit(p=>navigate(view,target,p,arrived),permit))return
 dismiss();route.set(next);window.scrollTo(0,0)
 if(route.get()===next)arrived?.(next)
}
export type ConfirmationStep={title:string;details:string;ok:string;onAccept:()=>Promise<unknown>|void}
export function confirmAction(title:string,details:string,ok:string,onAccept:ConfirmationStep['onAccept'],
  onBlocked?:(message:string)=>ConfirmationStep|undefined){
  open('confirm',{title,details,ok,onAccept,onBlocked})
}
export function api<T=unknown>(method:string,args:Record<string,unknown>={}){
 const s=snapshot.get()
 return invoke<T>('call',{method,args:{project:s?.project,chat:s?.chat,...args}})
}
const deletingChats=new Map<string,{profile:string;removed:Promise<boolean>}>()
export async function deleteConversation(s:State, chat:State['chats'][number]){
 const key=draftKey(s.profile.id,s.project,chat.id)
 if(deletingChats.has(key))return
 // Capture the existing tail before publishing the deletion. Later saves
 // wait for this removal, so waiting on them here would create a cycle.
 const remove=Promise.resolve(draftBuffer.get(key)?.done).then(()=>{
   const now=current(),row=now?.chats.find(c=>c.id===chat.id)
   if(now?.profile.id!==s.profile.id||now.project!==s.project||now.chat!==s.chat||
      !row||row.title!==chat.title||row.modified!==chat.modified)
     throw Error(tr('La chat è cambiata. Riapri la cronologia e riprova.'))
   return api('chat.delete',{project:s.project,chat:chat.id,title:chat.title,modified:chat.modified,consent:true})
 })
 // A refresh failure cannot undo a successful database commit.
 deletingChats.set(key,{profile:s.profile.id,removed:remove.then(()=>true,()=>false)})
 try{
   await remove
   draftBuffer.delete(key)
   reading?.delete(key)
   await refresh()
   notify('Chat eliminata')
 }finally{deletingChats.delete(key)}
}
let reading:Map<string,PendingDraft>|undefined
function reflectDraft(state:State,draft:PendingDraft){
 if(state.profile.id!==draft.profile||state.project!==draft.project)return state
 // An in-flight save can complete while the user is already in another
 // conversation. Mirror the native snapshot and expose only a draft marker
 // for that row, keeping the text and attachment names in the active chat.
 const active=state.chat===draft.chat
 const slot=draftBuffer.get(draftKey(draft.profile,draft.project,draft.chat))
 const temporaryDraft=active&&slot?.draft===draft&&!slot.done
 const hasDraft=!!(draft.text.trim()||draft.refs.length)
 return {...state,chats:state.chats.map(chat=>chat.id===draft.chat
   ? {...chat,hasDraft,temporaryDraft,draft:active?draft.text:'',refs:active?draft.refs:[]} : chat)}
}
// Navigating away unmounts the composer, sometimes before SQLite can reply.
// Serialize writes across mounts and keep a concurrent snapshot from rolling
// the draft (including its destination pin) back to an older version.
export function writeDraft(draft:PendingDraft){
 const key=draftKey(draft.profile,draft.project,draft.chat)
 const state=snapshot.get()
 if(state?.profile.id===draft.profile&&state.project===draft.project&&!state.chats.some(chat=>chat.id===draft.chat))
   return Promise.resolve()
 const previous=draftBuffer.get(key)?.done,deletion=deletingChats.get(key)
 const save=async()=>{
   if(deletion){
     if(await deletion.removed)return true
     // A rejected deletion leaves the draft valid even after selecting
     // another conversation in the same project.
     const now=snapshot.get()
     if(now?.profile.id!==deletion.profile||now.project!==draft.project||
        !now.chats.some(chat=>chat.id===draft.chat))return false
   }
   const {profile,...args}=draft
   if(snapshot.get()?.profile.id!==profile||draftOverflow(draft.text,draft.refs))return false
   await api<void>('draft',args)
   return true
 }
 const done=previous?previous.then(save,save):save()
 draftBuffer.set(key,{draft,done})
 reading?.set(key,draft)
 const s=snapshot.get()
 if(s)snapshot.set(reflectDraft(s,draft))
 function finish(saved:boolean){
   // Earlier writes must not mark a newer edit as temporary or recreate
   // a deleted conversation. Keep failed text and refs in the same slot.
   if(draftBuffer.get(key)?.done!==done)return
   if(saved){draftBuffer.delete(key);return}
   draftBuffer.set(key,{draft})
   const now=snapshot.get()
   if(now)snapshot.set(reflectDraft(now,draft))
 }
 return done.then(finish,error=>{
   if(draftBuffer.get(key)?.done!==done)return
   finish(false)
   throw error
 })
}
// A superseded read must not release a pending profile write with stale
// state. Wait for its successor, retaining the current draft overlay.
let latestRead:Promise<void>
export function refresh():Promise<void>{
 return latestRead=readSnapshot(++request)
}
async function readSnapshot(ticket:number):Promise<void>{
 const overlay=new Map(Array.from(draftBuffer,([key,item])=>[key,item.draft] as const))
 reading=overlay
 let next:State
 try{
   next=await api<State>('snapshot')
   if(ticket!==request)return latestRead
   const loading=prepareLanguage(next.profile.locale)
   if(loading)await loading
 }
 finally{if(reading===overlay)reading=undefined}
 if(ticket!==request)return latestRead
 for(const draft of overlay.values())next=reflectDraft(next,draft)
 const prev=snapshot.get()
 if(prev && (prev.project!==next.project||prev.profile.id!==next.profile.id)){
   continuity.clear();replies.clear();chunks.set({});replyTimes.set(new Map())
 }else{
   const restored=replies.reconcile(next,chunks.get())
   if(restored!==chunks.get())chunks.set(restored)
 }
 const timings=reconcileTimes(next,replyTimes.get(),chunks.get())
 if(timings!==replyTimes.get())replyTimes.set(timings)
 const available=applyLanguage(next.profile.locale)
 observeChatService(next);snapshot.set(next)
 if(!available&&prev?.profile.locale!==next.profile.locale){
   notify('Impossibile caricare la lingua scelta. Per ora EDEN usa l’inglese. Scegli un’altra lingua o riavvia EDEN per riprovare.',true)
 }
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
export const setSettings=async (patch:Partial<Settings>,target?:SettingsTarget,message?:string,reasoning?:ChatReasoning)=>
 change('options',optionsFor(current(),patch,target,reasoning),message)
export async function newChat(text?:string,source?:ReviewedSource){
 if(creating || discardPreparation(()=>newChat(text,source)) || deferRoutineExit(()=>newChat(text,source)))return
 if(deferStudioExit(p=>createChat(text,source,p)))return
 return createChat(text,source)
}
async function createChat(text?:string,source?:ReviewedSource,permit?:StudioPermit){
 if(creating)return
 creating=true
 try{
  const project=current().project, origin=route.get()
  const args=source?draftArgs(snapshot.get(),source,text):{project,...(text?{draft:text}:{})}
  if(!args || source && origin.view!=='chat')throw Error('La sorgente è cambiata. Chiudi la bozza e riprova.')
  const c=await api<{id:string}>('chat.new',args)
  await refresh()
  if(current().project!==project || current().chat!==c.id || route.get()!==origin)return
  navigate('chat',undefined,permit)
  return true
 }catch(e){if(source)throw e;fail(e)}finally{creating=false}
}
let creating=false
export async function selectChat(id:string,matchSeq?:number,arrived?:Arrived){
 const owner=current(),origin=route.get()
 const stillHere=()=>route.get()===origin && current().profile.id===owner.profile.id && current().project===owner.project
 const retry=()=>stillHere()&&selectChat(id,matchSeq,arrived)
 if(discardPreparation(retry) || deferRoutineExit(retry))return
 const target=matchSeq&&Number.isSafeInteger(matchSeq)&&matchSeq>0?'message:'+matchSeq:undefined
 const select=async(permit?:StudioPermit)=>{
  if(!stillHere())return
  if(current().chat!==id)await change('chat.select',{chat:id})
  if(stillHere()&&current().chat===id)navigate('chat',target,permit,arrived)
 }
 if(!deferStudioExit(select))await select()
}
export async function chooseProject(id:string,view:View='spaces'){
 if(id!==current().project && (discardPreparation(()=>chooseProject(id,view)) || deferRoutineExit(()=>chooseProject(id,view))))return
 const select=async(permit?:StudioPermit)=>{
  await change('project.select',{project:id})
  if(current().project===id)navigate(view,undefined,permit)
 }
 if(!deferStudioExit(select))await select()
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
 case 'thinking':{
  const state=snapshot.get()
  if(!state)return
  const next=receiveTime(state,replyTimes.get(),chunks.get(),e)
  if(next!==replyTimes.get())replyTimes.set(next)
  break
 }
 case 'chunk':{
  const state=snapshot.get()
  if(!state)return
  const update=replies.receive(state,chunks.get(),e)
  if(update.chunks!==chunks.get())chunks.set(update.chunks)
  if(update.afterRead)void refresh().catch(fail).finally(update.afterRead)
  break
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
