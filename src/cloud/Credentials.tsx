import {useEffect,useRef,useState} from 'react'
import {KeyRound,Trash2} from 'lucide-react'
import {api,current,notify} from '../client'
import {Button,Dialog} from '../ui'
import {tr} from '../i18n'

type Scope={project:string;engine:string;resource?:string}
type Confirmation={saved:boolean}
type Decision='save'|'replace'|'forget'
type RecordForScope={tag:string;saved?:boolean;error?:string}

export function useCredentials(scope:Scope,valid:boolean) {
 const tag=JSON.stringify(scope)
 const [state,set]=useState<RecordForScope>()
 const serial=useRef(0)
 useEffect(()=>{
  set(undefined)
  if(!valid)return
  const ticket=++serial.current
  const timer=window.setTimeout(async()=>{
   try {
    const {saved}=await api<Confirmation>('connection.saved',scope)
    if(serial.current===ticket)set({tag,saved})
   } catch(e) {if(serial.current===ticket)set({tag,error:String(e)})}
  },scope.resource?200:0)
  return ()=>{++serial.current;window.clearTimeout(timer)}
 },[tag,valid])
 const live=valid&&state?.tag===tag?state:undefined
 async function confirm(decision:Decision,session?:string) {
  if(!live||current().project!==scope.project||live.saved!==(decision!=='save'))throw Error(tr('Il progetto o la sessione API è cambiato. Controlla la selezione.'))
  const removing=decision==='forget'
  if(!removing&&(!session||session!==current().connection?.id))throw Error(tr('Verifica il catalogo con la chiave prima di salvarla.'))
  const ticket=++serial.current
  try {
   // The native session owns the credential. Only its identifier and the
   // chosen scope cross this boundary, never the saved credential itself.
   const {saved}=await api<Confirmation>(removing?'connection.forget':'connection.remember',{
    ...scope,consent:true,...(removing?{}:{id:session,replace:decision==='replace'})})
   if(serial.current===ticket){
    set({tag,saved})
    notify(saved?'Chiave salvata in Windows.':'Chiave rimossa da Windows.')
   }
  } catch(e){throw Error(tr(String(e)))}
 }
 return {tag,saved:live?.saved,error:live?.error,confirm}
}

const titles={
 save:'Salva la chiave in Windows',
 replace:'Sostituisci la chiave salvata',
 forget:'Rimuovi la chiave da Windows',
}
type Props={
 credentials:ReturnType<typeof useCredentials>;host:string;session?:string
 showSave:boolean;onChange:(saved:boolean)=>void
}
export function CredentialActions({credentials,host,session,showSave,onChange}:Props) {
 const [choice,choose]=useState<Decision>()
 const close=()=>choose(undefined)
 const {saved,error}=credentials
 if(error)return <small role="alert">{tr(error)}</small>
 if(saved===undefined||(!saved&&!showSave))return null
 const save=saved?'replace':'save'
 return <div className="credential-actions">
  {showSave&&<Button className="small" data-vault={save} onClick={()=>choose(save)}>
   <KeyRound size={16}/>{tr(titles[save])}</Button>}
  {saved&&<Button className="small" data-vault="forget" onClick={()=>choose('forget')}>
   <Trash2 size={16}/>{tr(titles.forget)}</Button>}
  {choice&&<Dialog title={tr(titles[choice])} onClose={close}
   submit={async()=>{await credentials.confirm(choice,session);close();onChange(choice!=='forget')}}
   footer={<><Button onClick={close}>{tr('Annulla')}</Button>
    <Button primary type="submit" data-vault="confirm">{tr('Conferma')}</Button></>}>
   <p className="wrapurl">{host}</p>
   <p>{tr(choice==='forget'?'La chiave verrà rimossa dal Gestore credenziali per questo progetto. La sessione già aperta resta attiva fino alla disconnessione.':
    'Solo per questo profilo, progetto e servizio. Windows conserva la chiave su questo PC. Per riusarla dovrai sceglierla e confermare la connessione.')}</p>
   {choice==='replace'&&<p>{tr('La chiave della sessione corrente sostituirà quella salvata. Questa operazione non revoca la vecchia chiave presso il fornitore.')}</p>}
   {choice!=='forget'&&<small>{tr('Prima di eliminare il progetto puoi rimuovere la chiave qui. Resta gestibile anche da Windows.')}</small>}
  </Dialog>}
 </div>
}
