import {useEffect,useState} from 'react'
import {Check,ExternalLink,Folder,FolderHeart,Power,Search} from 'lucide-react'
import {Dialog,Button} from './ui'
import {api,close,dialogOpening,modal,notify,open,refresh,route,snapshot,stopping} from './client'
import {minimizing} from './desktop/screens/minimize'
import {tr} from './i18n'
import './profiles.css'

type Choice={key:string;current:boolean;personal:boolean;startup?:boolean;startupInvalid?:boolean}
type OpenResult={busy?:boolean;secondaryOnly?:boolean}|null
const unavailable='Profilo non disponibile. Riapri la lista dei profili.'
const occupiedText=(secondaryOnly?:boolean)=>secondaryOnly?
 'Il profilo è già aperto. Passa alla sua finestra quando vuoi, senza interrompere il lavoro sullo schermo principale.':
 'Il profilo è già in uso in un’altra copia di EDEN. Chiudila e riprova.'
function validList(list:Choice[]){
 return Array.isArray(list)&&list.every(row=>row&&typeof row.key==='string'&&row.key&&
   typeof row.current==='boolean'&&typeof row.personal==='boolean')&&list.filter(row=>row.current).length===1
}

// Another window may have registered or removed a profile. The native list
// already refreshed the standard window's count. Read the current profile
// again only when a shortcut or the startup recovery notice must change.
async function reconcileShortcuts(list:Choice[],saved=false){
 const current=snapshot.get()
 if(!current||current.restored)return
 const standard=!current.personalProfile&&list.some(row=>row.current&&!row.personal)
 const changed=standard&&Math.min(2,list.filter(row=>row.personal).length)!==(current.personalCount??0)
 if(changed||saved&&current.startupFallback)await refresh()
}

// The direct action is valid only for the uninterrupted visit which requested
// the list. Losing focus and returning before a delayed response still cancels it.
let pending:AbortController|undefined
export async function openPersonalProfile(){
 const page=route.get(),initial=snapshot.get()
 if(!initial||pending)return
 const controller=new AbortController(), {signal}=controller
 function active(){
  const s=snapshot.get()
  return !signal.aborted&&page===route.get()&&!!s&&s.profile.id===initial?.profile.id&&
   s.project===initial.project&&s.chat===initial.chat&&!s.restored&&!s.personalProfile&&s.personalCount===1&&
   !s.paused&&!s.stopped&&!stopping.get()&&!modal.get().length&&!document.querySelector('dialog[open]')&&
   !document.hidden&&document.hasFocus()
 }
 if(!active())return
 pending=controller
 const cancel=()=>controller.abort()
 const off=[route.subscribe(cancel),modal.subscribe(cancel),stopping.subscribe(cancel),
  snapshot.subscribe(()=>{if(!active())cancel()})]
 signal.addEventListener('abort',()=>{
  for(const stop of off)stop()
  if(pending===controller)pending=undefined
 },{once:true})
 for(const event of ['blur','pagehide',dialogOpening,minimizing])window.addEventListener(event,cancel,{signal})
 document.addEventListener('visibilitychange',cancel,{signal})
 try{
  const list=await api<Choice[]>('profiles.list')
  if(!active())return
  if(!validList(list))throw Error()
  const available=list.filter(row=>row.personal&&!row.current)
  if(available.length!==1){open('profiles');return}
  // Only an opaque registration key may cross this boundary. Do not copy
  // drafts, inspect a different inventory or alter the startup preference.
  const result=await api<OpenResult>('profiles.open',{key:available[0].key,consent:true})
  if(result?.busy&&active())notify(occupiedText(result.secondaryOnly),true)
 }catch{if(active()){open('profiles');notify(unavailable,true)}}
 finally{cancel()}
}

export function ProfileSwitcher(){
 const [items,setItems]=useState<Choice[]>([])
 const [error,setError]=useState(false),[busy,setBusy]=useState(true),[attempt,retry]=useState(0)
 const [review,setReview]=useState(false),[added,setAdded]=useState<number>()
 const [occupied,setOccupied]=useState<false|'busy'|'active'>(false)
 useEffect(()=>{
  let live=true
  setBusy(true);setError(false);setOccupied(false)
  api<Choice[]>('profiles.list').then(async list=>{
   if(!validList(list))throw Error()
   if(!live)return
   setItems(list)
   await reconcileShortcuts(list)
  }).catch(()=>{if(live)setError(true)}).finally(()=>{if(live)setBusy(false)})
  return ()=>{live=false}
 },[attempt])
 async function choose(key:string){
  const dialog=modal.get().at(-1)
  setBusy(true);setOccupied(false)
  try{
   const result=await api<OpenResult>('profiles.open',{key,consent:true})
   if(result?.busy){
    setOccupied(result.secondaryOnly?'active':'busy')
    setBusy(false)
    return
   }
   if(modal.get().at(-1)===dialog)close()
  }
  catch{setError(true);setBusy(false)}
 }
 async function prefer(key:string){
  if(busy||review)return
  setBusy(true);setOccupied(false)
  try{
   const list=await api<Choice[]>('profiles.startup',{key,consent:true})
   if(!validList(list)||!list.some(row=>row.key===key&&row.startup))throw Error()
   setItems(list)
   await reconcileShortcuts(list,true)
   notify('Profilo di avvio salvato. La finestra attuale resta aperta.')
  }catch{setError(true)}
  finally{setBusy(false)}
 }
 async function discover(){
  if(!review||busy)return
  setReview(false);setBusy(true);setAdded(undefined);setOccupied(false)
  try{
   const result=await api<{added:number}>('profiles.discover',{consent:true})
   setAdded(result.added)
   await refresh()
   retry(n=>n+1)
  }catch{setError(true);setBusy(false)}
 }
 return <Dialog title={tr('Cambia profilo')}>
  <p>{tr('Ogni profilo ha i suoi modelli, le sue chat e i suoi progetti.')}</p>
  {error?<div className="callout" role="alert">{tr('Profilo non disponibile. Riapri la lista dei profili.')} <Button onClick={()=>retry(n=>n+1)}>{tr('Riprova')}</Button></div>:
   !items.length?<p role="status">{tr('Caricamento…')}</p>:
   <div className="profile-choices">
    {items.some(item=>item.startupInvalid)&&<p role="alert">{tr('Scegli un profilo disponibile per il prossimo avvio.')}</p>}
    {items.map((item,i)=>{
     const Icon=item.personal?FolderHeart:Folder
     const title=item.personal?tr('Profilo personale'):tr('Profilo standard')
     const number=items.filter((x,j)=>x.personal&&j<=i).length
     const label=title+(number>1?' '+number:'')
     return <div key={item.key} aria-current={item.current||undefined} role="group" aria-label={label}>
      <Icon aria-hidden size={20}/>
      <div className="profile-label"><strong>{label}</strong>
       {item.current&&<small><Check size={14}/>{tr('In uso qui')}</small>}
      </div>
      {item.startup?<span className="profile-default" data-profile-default=""><Power size={15}/>{tr('All’avvio')}</span>:
       (items.length>1||item.startupInvalid)&&<Button disabled={busy||review} data-profile-startup="" className="small" onClick={()=>prefer(item.key)}>
        {tr('Usa all’avvio')}
       </Button>}
      {!item.current&&<Button primary disabled={busy||review} onClick={()=>choose(item.key)}>{tr('Apri')}<ExternalLink size={15}/></Button>}
     </div>
    })}
    {occupied&&<p role="alert" data-profile-occupied>{tr(occupiedText(occupied==='active'))}</p>}
    {items.length>1&&<small>{tr('La scelta di avvio vale per l’icona EDEN Carbon e per l’eseguibile. I collegamenti personali aprono sempre il proprio profilo.')}</small>}
    <small>{items.length>1?tr('Si apre una finestra separata. Il cambio di profilo non avvia modelli.'):tr('Su questo PC non ci sono altri profili registrati.')}</small>
    {!busy&&added!==undefined&&<small role="status">{added?tr('Nuovi profili registrati · {count}',{count:added}):tr('Nessun altro profilo disponibile. Se è in uso, chiudilo e riprova.')}</small>}
    <small>{tr('Manca un profilo? Dopo un aggiornamento basta aprirlo una volta dal suo collegamento personale.')}</small>
    {review?<section className="callout" data-profile-review>
     <p>{tr('EDEN controlla gli identificativi dei profili chiusi nella cartella locale Profili. Se riconosce un profilo, aggiunge un piccolo file di registrazione. Chat e modelli restano privati.')}</p>
     <div className="actions wrap">
      <Button onClick={()=>setReview(false)}>{tr('Annulla')}</Button>
      <Button primary data-profile-discover onClick={discover}>{tr('Cerca e registra')}</Button>
     </div>
    </section>:<Button className="small" disabled={busy} data-profile-search onClick={()=>setReview(true)}><Search size={16}/>{tr('Cerca profili esistenti')}</Button>}
   </div>}
 </Dialog>
}
