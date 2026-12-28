import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ClipboardList,Square} from 'lucide-react'
import {api,current,useStateData} from '../client'
import {tr} from '../i18n'
import {Button,Dialog} from '../ui'
import type {BasaltLink} from '../noca-state'
import {Expiry} from './ModelChecks'
import {reviewError,useReview} from './useReview'
import {byteLength,matchesAnswer,matchesPlan,validGoal,type PlanPreview,type PlanResult} from './plan'
import './planning.css'

type Props={
  initialGoal?:string
  onGoal?:(goal:string)=>void
  bridge:BasaltLink
  enabled:boolean
  otherWork:boolean
  onBusy:(active:boolean)=>void
  refresh:()=>Promise<void>
}

export function Planning({initialGoal='',onGoal,bridge,enabled,otherWork,onBusy,refresh}:Props){
  const {project,chat,profile,paused,stopped}=useStateData()
  const [goal,edit]=useState(initialGoal),[result,display]=useState<PlanResult>()
  const [running,run]=useState(false),[cancelling,stopping]=useState(false)
  const active=useRef<string|null>(null),revoked=useRef(false)
  const locale=profile.locale, text=goal.trim(), bytes=byteLength(text)
  const valid=validGoal(text)
  const review=useReview<PlanPreview>('noca.plan',enabled&&!running&&valid,
    item=>matchesPlan(item,bridge,text,locale,Date.now()),{goal:text,locale})
  const {offer,mounted,warn}=review

  function revoke(ticket:string){
    return api<{cancelled:boolean}>('noca.plan.cancel',{project,chat,ticket})
  }
  useLayoutEffect(()=>()=> {
    const ticket=active.current
    if(ticket){
      active.current=null
      revoked.current=true
      void revoke(ticket).catch(()=>{})
      onBusy(false)
    }
  },[])
  useEffect(()=>{
    if(active.current&&(paused||stopped||profile.offline))void stop()
  },[paused,stopped,profile.offline])

  async function stop(){
    const ticket=active.current
    if(!ticket||revoked.current)return
    revoked.current=true
    stopping(true)
    try{
      await revoke(ticket)
    }catch{
      if(active.current===ticket)warn('Aggiorna lo stato di NOCA prima di riprovare.')
    }
  }
  function change(value:string){
    if(active.current||offer||review.reading)return
    edit(value)
    onGoal?.(value)
    display(undefined)
    warn('')
  }
  async function confirm(){
    if(active.current)return
    const grant=review.take()
    if(!grant)return
    const ticket=grant.ticket
    active.current=ticket
    revoked.current=false
    display(undefined)
    run(true)
    onBusy(true)
    warn('')
    try{
      const answer=await api<PlanResult>('noca.plan.run',{project,chat,ticket,consent:true})
      if(!mounted.current||active.current!==ticket)return
      const now=current()
      if(revoked.current||!now||now.project!==project||now.chat!==chat||now.profile.id!==profile.id||
        now.profile.locale!==locale||now.paused||now.stopped||now.profile.offline){
        warn('Piano NOCA interrotto.')
      }else if(matchesAnswer(answer,grant)){
        display(answer)
      }else warn('Il modello non ha restituito un piano testuale valido.')
    }catch(e){
      if(!revoked.current)void revoke(ticket).catch(()=>{})
      if(mounted.current&&active.current===ticket)warn(revoked.current?'Piano NOCA interrotto.':reviewError(e))
    }finally{
      if(mounted.current&&active.current===ticket){
        active.current=null
        stopping(false)
        run(false)
        onBusy(false)
        await refresh()
      }
    }
  }

  return <section className="panel column noca-proof noca-plan" data-step="plan">
    <h2>{tr('Piano di lavoro con NOCA')}</h2>
    <p className="muted">{tr('Descrivi cosa vuoi verificare. Il modello propone passaggi e risultati attesi. Non vede il desktop e non esegue azioni.')}</p>
    <label>{tr('Obiettivo del piano')}
      <textarea data-noca="goal" value={goal} rows={3} maxLength={1024} disabled={running||review.reading||!!offer}
        onChange={event=>change(event.currentTarget.value)} spellCheck={false} autoCorrect="off" autoComplete="off"
        placeholder={tr('Come posso verificare che una schermata di installazione sia leggibile?')}/>
    </label>
    <div className="inline spread wrap">
      <small>{bridge.model} · noca/planning</small><small>{bytes} / 1024 B</small>
    </div>
    {!!text&&!valid&&<small role="alert">{tr('Usa un obiettivo di massimo 1.024 byte senza credenziali.')}</small>}
    {otherWork&&!running&&<small>{tr('Ci sono altri lavori in coda o in corso. Per limitare l’uso di memoria, attendi che finiscano.')}</small>}
    {running?<div className="inline wrap" role="status">
      <Button data-noca="cancel-plan" onClick={stop} disabled={cancelling}>
        <Square size={16} aria-hidden/>{tr(cancelling?'Interruzione in corso':'Interrompi piano')}
      </Button>
      <small>{tr('Il servizio può terminare la richiesta già ricevuta.')}</small>
    </div>:<div className="inline wrap">
      <Button primary data-noca="preview-plan" disabled={!enabled||!valid||review.reading} onClick={review.review}>
        <ClipboardList size={16} aria-hidden/>{tr('Esamina obiettivo')}
      </Button>
      {goal&&<Button data-noca="clear-plan" disabled={review.reading} onClick={()=>change('')}>{tr('Cancella testo e piano')}</Button>}
    </div>}
    {review.error&&<p role="alert" className="noca-warning">{tr(review.error)}</p>}
    {result&&<div className="noca-plan-result" data-noca="plan-result" data-truncated={result.truncated}>
      <strong role="status">{tr(result.truncated?'Piano incompleto · Limite di risposta raggiunto':'Piano proposto')}</strong>
      <small>{result.model} · {result.alias} · {result.elapsedMs} ms</small>
      <div className="noca-plan-text" dir="auto">{result.text}</div>
      <small>{tr('Verifica il piano prima di usarlo. Nessun passaggio è stato eseguito. Il testo resta in questa pagina.')}</small>
    </div>}
    {offer&&<Dialog title={tr('Invia questo obiettivo al modello locale?')} onClose={review.discard} footer={<>
      <Button data-focus onClick={review.discard}>{tr('Annulla')}</Button>
      <Button primary data-noca="confirm-plan" onClick={confirm}>{tr('Genera un piano')}</Button>
    </>}>
      <div className="noca-review">
        <strong>{tr('Obiettivo del piano')}</strong>
        <div className="noca-plan-text" dir="auto">{offer.goal}</div>
        <dl>
          <div><dt>NOCA · Linux</dt><dd>127.0.0.1:8090 · {offer.alias}</dd></div>
          <div><dt>Basalt · Windows</dt><dd>127.0.0.1:{offer.port} · {offer.model}</dd></div>
        </dl>
        {offer.borrow&&<small>{tr('L’ambiente NOCA del profilo standard è riservato a questa sessione.')}</small>}
        <p>{tr('L’obiettivo e la risposta passano per il router NOCA in WSL. Non inserire dati riservati. EDEN non allega chat, file o immagini.')}</p>
        <p>{tr('Una richiesta, fino a 768 token di risposta e 30 secondi in totale. Il modello ha 22 secondi per rispondere e può usare la GPU.')}</p>
        <details><summary>{tr('Istruzioni inviate al modello')}</summary><p>{offer.instructions}</p></details>
        <small>{tr('Il risultato è solo testo. Nessuno strumento o comando verrà eseguito.')}</small>
        <Expiry expires={offer.expires}/>
      </div>
    </Dialog>}
  </section>
}
