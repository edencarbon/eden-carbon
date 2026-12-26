import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Check,CircleMinus,ShieldCheck,Square,TriangleAlert} from 'lucide-react'
import {api,useStateData} from '../client'
import {regional,tr} from '../i18n'
import {Button,Dialog} from '../ui'
import {checks,matchesOffer,validReport,type BasaltLink,type CapabilityOutcome,
  type CapabilityReport,type ModelRoute,type TestOffer} from '../noca-state'
import {reviewError,useReview} from './useReview'
import './checks.css'

const titles={
  planningTool:'Pianificazione · Strumenti',
  generalTool:'Generale · Strumenti',
  generalVision:'Generale · Immagine'
} as const
const labels:Record<CapabilityOutcome,string>={
  pass:'Risposta corretta', mismatch:'Risposta diversa', rejected:'Richiesta rifiutata',
  invalid:'Formato inatteso', unavailable:'Servizio non raggiungibile', timeout:'Tempo scaduto',
  cancelled:'Prova interrotta', skipped:'Prova saltata'
}
const details:Record<CapabilityOutcome,string>={
  pass:'',
  mismatch:'Controlla se il modello supporta lo strumento o riconosce i quattro colori nell’ordine richiesto.',
  rejected:'Il servizio non ha accettato i parametri della prova.',
  invalid:'Verifica il formato Chat Completions e l’ID restituito dal servizio.',
  unavailable:'Verifica che il servizio e il modello siano ancora attivi.',
  timeout:'La prova ha superato il tempo disponibile. Attendi prima di riprovare.',
  cancelled:'EDEN non invierà altre richieste per questa prova.',
  skipped:''
}
const summary:Record<CapabilityReport['status'],string>={
  complete:'Tre risposte corrette', partial:'Verifica parziale', failed:'Nessuna prova superata',
  cancelled:'Prova interrotta', timeout:'Tempo scaduto'
}

export function Expiry({expires}:{expires:number}){
  const time=new Date(expires).toLocaleTimeString(regional(),{hour:'2-digit',minute:'2-digit',second:'2-digit'})
  return <small>{tr('Conferma entro le {time}',{time})}</small>
}

export function CheckResults({report,working}:{report?:CapabilityReport|null;working:boolean}){
  const data=!working&&validReport(report)?report:undefined
  const hints=data?[...new Set(checks.map(k=>details[data[k]]).filter(Boolean))]:[]
  return <div className="noca-check-results" aria-live="polite" aria-atomic="true">
    {data&&<strong data-verdict={data.status}>{tr(summary[data.status])}</strong>}
    <dl>{checks.map(key=>{
      const outcome=data?.[key]
      const Icon=outcome==='pass'?Check:!outcome||outcome==='skipped'?CircleMinus:TriangleAlert
      return <div key={key} data-check={key} data-result={outcome}>
        <dt>{tr(titles[key])}</dt>
        <dd><Icon aria-hidden size={15}/>{tr(outcome?labels[outcome]:working?'In attesa di esito':'Da verificare')}</dd>
      </div>
    })}</dl>
    {hints.map(hint=><small key={hint}>{tr(hint)}</small>)}
  </div>
}

type Props={
  route:ModelRoute
  bridge?:BasaltLink
  enabled:boolean
  checked:boolean
  otherWork:boolean
  testing:boolean
  onBusy:(active:boolean)=>void
  refresh:()=>Promise<void>
  report?:CapabilityReport|null
}

export function ModelChecks({route,bridge,enabled,checked,otherWork,testing,onBusy,refresh,report}:Props){
  const {project,chat,paused,stopped,profile}=useStateData()
  const [running,run]=useState(false),[cancelling,stopping]=useState(false)
  const [latest,setLatest]=useState<CapabilityReport>()
  const active=useRef<string|null>(null)
  const working=running||testing
  const review=useReview<TestOffer>('noca.capabilities',enabled&&!working,
    value=>matchesOffer(value,route,Date.now(),bridge))
  const {offer,warn,mounted}=review

  function revoke(ticket:string) {
    return api<{cancelled:boolean}>('noca.capabilities.cancel',{ticket,project,chat})
  }
  useLayoutEffect(()=>()=>{
    if(active.current){
      void revoke(active.current).catch(()=>{})
      active.current=null
      onBusy(false)
    }
  },[])
  useEffect(()=>{
    if(active.current&&(paused||stopped||profile.offline))void revoke(active.current).catch(()=>{})
  },[paused,stopped,profile.offline])

  async function stop(){
    const ticket=active.current
    if(!ticket||cancelling)return
    stopping(true)
    try{
      const answer=await revoke(ticket)
      if(active.current===ticket&&answer?.cancelled!==true){
        stopping(false)
        warn('Aggiorna lo stato di NOCA prima di riprovare.')
      }
    }catch(e){
      if(active.current===ticket){stopping(false);warn(reviewError(e))}
    }
  }

  async function confirm(){
    if(active.current)return
    const grant=review.take()
    if(!grant)return
    const ticket=grant.ticket
    active.current=ticket
    setLatest(undefined)
    run(true)
    onBusy(true)
    warn('')
    try{
      const answer=await api<CapabilityReport>('noca.capabilities.run',{ticket,project,chat,consent:true})
      if(!mounted.current||active.current!==ticket)return
      if(validReport(answer))setLatest(answer)
      else warn('Aggiorna lo stato di NOCA prima di riprovare.')
    }catch(e){
      void revoke(ticket).catch(()=>{})
      if(mounted.current&&active.current===ticket)warn(reviewError(e))
    }finally{
      if(mounted.current&&active.current===ticket){
        active.current=null
        stopping(false)
        run(false)
        onBusy(false)
        await refresh()
        if(mounted.current&&!active.current)setLatest(undefined)
      }
    }
  }

  return <section className="noca-proof noca-divider" data-noca="model-checks">
    <h3>{tr('Capacità dei modelli')}</h3>
    <p className="muted">{tr('Verifica se i modelli sanno richiedere uno strumento e riconoscere quattro colori. Nessuno strumento viene eseguito.')}</p>
    <CheckResults report={latest??report} working={working}/>
    {review.error&&<p role="alert" className="noca-warning">{tr(review.error)}</p>}
    {otherWork&&!working&&<small>{tr('Ci sono altri lavori in coda o in corso. Per limitare l’uso di memoria, attendi che finiscano.')}</small>}
    {running?<div className="inline wrap">
      <Button data-noca="cancel-checks" disabled={cancelling} onClick={stop}>
        <Square size={15} aria-hidden/>{tr(cancelling?'Interruzione in corso':'Interrompi prova')}
      </Button>
      <small role="status">{tr('Il servizio può terminare la richiesta già ricevuta.')}</small>
    </div>:<Button data-noca="preview-checks" disabled={!enabled||working||review.reading} onClick={review.review}>
      <ShieldCheck size={16} aria-hidden/>{tr('Esamina le tre prove')}
    </Button>}
    {!checked&&!working&&!bridge&&<small>{tr('Salva le destinazioni e verifica i nomi dei modelli per abilitare la prova.')}</small>}
    {validReport(latest??report)&&!working&&<small>{tr('Gli esiti riguardano solo questi esempi e questa sessione.')}</small>}
    {offer&&<Dialog title={tr('Prova i modelli NOCA')} onClose={review.discard} footer={<>
      <Button data-focus onClick={review.discard}>{tr('Annulla')}</Button>
      <Button primary data-noca="confirm-checks" onClick={confirm}>{tr('Avvia le tre prove')}</Button>
    </>}>
      <div className="noca-review">
        <p>{tr(bridge?'Il router NOCA trasmetterà solo i tre esempi approvati al servizio Basalt di Windows.':
          'EDEN contatterà direttamente il servizio Linux, senza passare per il router NOCA.')}</p>
        <dl>
          <div><dt>{bridge?'NOCA · Linux':'Linux'}</dt><dd>http://127.0.0.1:{offer.port}/v1/chat/completions</dd></div>
          {bridge&&<div><dt>Basalt · Windows</dt><dd>http://127.0.0.1:{bridge.port}/v1/chat/completions</dd></div>}
          <div><dt>noca/planning</dt><dd>{offer.planning}</dd></div>
          <div><dt>noca/general</dt><dd>{offer.general}</dd></div>
        </dl>
        <p>{tr('Ogni ruolo riceve un codice casuale da restituire con una funzione simulata. Il modello generale riceve anche quattro quadrati colorati.')}</p>
        <p>{tr('EDEN non invia chat, note o schermate e non esegue strumenti. Conserva solo gli esiti in memoria.')}</p>
        <p>{tr(offer.maxTokens===576?
          'Tre richieste in sequenza, fino a 576 token di risposta (192 + 192 + 192). Limite di 30 secondi per richiesta e 90 in totale.':
          'Tre richieste in sequenza, fino a 136 token di risposta (64 + 64 + 8). Limite di 30 secondi per richiesta e 90 in totale.')}</p>
        <small>{tr(bridge?'Basalt può utilizzare memoria e GPU durante le prove.':
          'Usa un servizio fidato. Può registrare o inoltrare le richieste e applicare costi propri.')}</small>
        <small>{tr('Puoi interrompere le prove. Il servizio può terminare la richiesta già ricevuta.')}</small>
        <Expiry expires={offer.expires}/>
      </div>
    </Dialog>}
  </section>
}
