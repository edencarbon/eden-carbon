import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {api,current,useStateData} from '../client'
import {validTicket} from '../noca-state'

export const expired = 'La verifica è scaduta o è cambiata. Riapri l’anteprima.'
export const missingEnvironment = 'Installa prima l’ambiente NOCA dedicato.'
const known = new Set([
  'Attendi la fine dell’operazione in corso',
  'Verifica gli ID dei modelli NOCA nella sessione attuale.',
  'Riapri l’anteprima di verifica dei modelli NOCA.',
  'Riprendi EDEN e abilita le connessioni per verificare i modelli NOCA.',
  'Memoria insufficiente per verificare i modelli NOCA.',
  'Per collegare NOCA serve un servizio Basalt locale con autenticazione.',
  'Avvia il modello Basalt da EDEN e verifica la connessione locale.',
  'Riapri l’anteprima del collegamento a Basalt.',
  missingEnvironment,
  'Collegamento privato a NOCA non disponibile. Ferma NOCA e riprova.',
  'Un altro profilo sta usando l’ambiente NOCA.',
  'Ferma la sessione NOCA prima di riavviare.',
  'Riapri l’anteprima del piano NOCA.',
  'Usa un obiettivo di massimo 1.024 byte senza credenziali.',
  'Tempo esaurito per il piano NOCA.',
  'Il modello ha esaurito i token senza produrre un piano leggibile.',
  'Il modello non ha restituito un piano testuale valido.',
  'Piano NOCA interrotto.',
  expired
])

export function reviewError(reason:unknown) {
  const key=reason instanceof Error?reason.message:String(reason)
  return known.has(key)?key:'Aggiorna lo stato di NOCA prima di riprovare.'
}

type Ticket={ticket:string;expires:number}
type Kind='noca.basalt'|'noca.capabilities'|'noca.plan'

// The parent keys the component by project, chat, language and route.
// Disabled controls and late IPC replies release the exact pending token.
// An admitted run has separate cancellation and is not a pending review.
export function useReview<T extends Ticket>(kind:Kind, enabled:boolean, valid:(value:T)=>boolean,
  draft?:{goal:string;locale:string}) {
  const {project,chat,profile}=useStateData()
  const [offer,show]=useState<T>()
  const [reading,read]=useState(false)
  const [error,warn]=useState('')
  const serial=useRef(0), pending=useRef<T|null>(null), mounted=useRef(false), waiting=useRef(false)
  const settings=useRef({enabled,valid})
  const scope=()=>{
    const s=current()
    return mounted.current && !!s && s.project===project && s.chat===chat &&
      s.profile.id===profile.id && s.profile.locale===profile.locale &&
      !s.stopped && !s.paused && !s.profile.offline
  }
  function release(value?:T|null) {
    if(validTicket(value?.ticket))
      void api(kind+'.cancel',{project,chat,ticket:value!.ticket}).catch(()=>{})
  }
  function discard() {
    serial.current++
    release(pending.current)
    pending.current=null
    waiting.current=false
    show(undefined)
    read(false)
  }
  useLayoutEffect(()=>{
    mounted.current=true
    return ()=>{
      mounted.current=false
      serial.current++
      release(pending.current)
      pending.current=null
      waiting.current=false
    }
  },[])
  useLayoutEffect(()=>{
    settings.current={enabled,valid}
    if((!enabled || (pending.current && !valid(pending.current))) && (pending.current||waiting.current)) {
      discard()
      warn(expired)
    }
  })
  useEffect(()=>{
    if(!offer)return
    const handle=window.setTimeout(()=>{
      if(pending.current===offer){
        discard()
        warn(expired)
      }
    }, Math.max(0,offer.expires-Date.now()))
    return ()=>window.clearTimeout(handle)
  },[offer])

  async function review(){
    if(!scope()||!settings.current.enabled||pending.current||waiting.current)return
    const request=++serial.current
    waiting.current=true
    warn('')
    read(true)
    try{
      const data=await api<T>(kind+'.preview',kind==='noca.plan'
        ? {project,chat,goal:draft?.goal,locale:draft?.locale}
        : {project,chat})
      if(!scope()||request!==serial.current||!settings.current.enabled||!settings.current.valid(data)){
        release(data)
        if(mounted.current&&request===serial.current)warn(expired)
        return
      }
      pending.current=data
      show(data)
    }catch(e){
      if(mounted.current&&request===serial.current)warn(reviewError(e))
    }finally{
      if(mounted.current&&request===serial.current){
        read(false)
        waiting.current=false
      }
    }
  }
  function take(){
    if(!offer||pending.current!==offer)return
    if(!settings.current.enabled||!scope()||!settings.current.valid(offer)){
      discard()
      warn(expired)
      return
    }
    serial.current++
    pending.current=null
    show(undefined)
    return offer
  }
  return {offer,reading,error,warn,discard,review,take,mounted}
}
