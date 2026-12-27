import {useEffect,useState} from 'react'
import {Check,ExternalLink,Folder,FolderHeart,Search} from 'lucide-react'
import {Dialog,Button} from './ui'
import {api,close,modal} from './client'
import {tr} from './i18n'
import './profiles.css'

type Choice={key:string;current:boolean;personal:boolean}
export function ProfileSwitcher(){
 const [items,setItems]=useState<Choice[]>([])
 const [error,setError]=useState(false),[busy,setBusy]=useState(true),[attempt,retry]=useState(0)
 const [review,setReview]=useState(false),[added,setAdded]=useState<number>()
 const [occupied,setOccupied]=useState<false|'busy'|'active'>(false)
 useEffect(()=>{
  let live=true
  setBusy(true);setError(false);setOccupied(false)
  api<Choice[]>('profiles.list').then(list=>{
   if(!Array.isArray(list)||!list.some(item=>item.current))throw Error()
   if(live)setItems(list)
  }).catch(()=>{if(live)setError(true)}).finally(()=>{if(live)setBusy(false)})
  return ()=>{live=false}
 },[attempt])
 async function choose(key:string){
  const dialog=modal.get().at(-1)
  setBusy(true);setOccupied(false)
  try{
   const result=await api<{busy?:boolean;secondaryOnly?:boolean}|null>('profiles.open',{key,consent:true})
   if(result?.busy){
    setOccupied(result.secondaryOnly?'active':'busy')
    setBusy(false)
    return
   }
   if(modal.get().at(-1)===dialog)close()
  }
  catch{setError(true);setBusy(false)}
 }
 async function discover(){
  if(!review||busy)return
  setReview(false);setBusy(true);setAdded(undefined);setOccupied(false)
  try{
   const result=await api<{added:number}>('profiles.discover',{consent:true})
   setAdded(result.added)
   retry(n=>n+1)
  }catch{setError(true);setBusy(false)}
 }
 return <Dialog title={tr('Cambia profilo')}>
  <p>{tr('Ogni profilo ha i suoi modelli, le sue chat e i suoi progetti.')}</p>
  {error?<div className="callout" role="alert">{tr('Profilo non disponibile. Riapri la lista dei profili.')} <Button onClick={()=>retry(n=>n+1)}>{tr('Riprova')}</Button></div>:
   !items.length?<p role="status">{tr('Caricamento…')}</p>:
   <div className="profile-choices">
    {items.map((item,i)=>{
     const Icon=item.personal?FolderHeart:Folder
     const title=item.personal?tr('Profilo personale'):tr('Profilo standard')
     const number=items.filter((x,j)=>x.personal&&j<=i).length
     return <div key={item.key} aria-current={item.current||undefined}><Icon size={20}/><strong>{title}{number>1?' '+number:''}</strong>
      {item.current?<span><Check size={16}/>{tr('In uso qui')}</span>:<Button disabled={busy||review} onClick={()=>choose(item.key)}>{tr('Apri')}<ExternalLink size={15}/></Button>}
     </div>
    })}
    {occupied&&<p role="alert" data-profile-occupied>{
     occupied==='active'?tr('Il profilo è già aperto. Passa alla sua finestra quando vuoi, senza interrompere il lavoro sullo schermo principale.'):
     tr('Il profilo è già in uso in un’altra copia di EDEN. Chiudila e riprova.')
    }</p>}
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
