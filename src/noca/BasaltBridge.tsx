import {useEffect,useState} from 'react'
import {ArrowRight,Check,Link2,RefreshCw} from 'lucide-react'
import {go,route} from '../client'
import {tr} from '../i18n'
import type {Managed} from '../managed/useManaged'
import {basaltTarget,matchesBasalt,type BasaltLink,type BasaltOffer} from '../noca-state'
import {Button,Dialog} from '../ui'
import {Expiry} from './ModelChecks'
import {missingEnvironment,useReview} from './useReview'

type Props={
  guided?:boolean
  service:Managed
  bridge?:BasaltLink
  owned:boolean
  connected:boolean
  connecting:boolean
  blocked:boolean
  mayBorrow:boolean
  onMissing:(message:string)=>void
  onManage?:()=>void
  onConnect:(offer:BasaltOffer)=>Promise<void>
}

function ConfirmBridge({offer,discard,accept}:{
  offer:BasaltOffer
  discard:()=>void
  accept:()=>Promise<void>
}){
  const [borrow,consent]=useState(false)
  const permitted=!offer.borrow||borrow
  return <Dialog title={tr('Collega Basalt a NOCA')} onClose={discard} footer={<>
    <Button data-focus onClick={discard}>{tr('Annulla')}</Button>
    <Button primary data-noca="confirm-basalt" disabled={!permitted} onClick={()=>permitted&&accept()}>
      {tr('Collega e avvia NOCA')}
    </Button>
  </>}>
    <div className="noca-review">
      <dl>
        <div><dt>Basalt · Windows</dt><dd>http://127.0.0.1:{offer.port}/v1/models</dd></div>
        <div><dt>NOCA · Linux</dt><dd>127.0.0.1:8090</dd></div>
        <div><dt>noca/planning · noca/general</dt><dd>{offer.model}</dd></div>
      </dl>
      <p>{tr('EDEN controllerà il catalogo locale e avvierà i servizi Linux, il gateway e un router temporaneo. Il gateway può accedere alla rete. L’agente resterà fermo.')}</p>
      <p>{tr('La chiave di Basalt resta in Windows. Il piano e le prove richiedono conferme separate.')}</p>
      {offer.borrow&&<div className="noca-warning">
        <p>{tr('Questo profilo non ha un ambiente NOCA proprio. Quello del profilo standard sarà riservato fino all’arresto di NOCA. Gli archivi dei profili restano separati.')}</p>
        <label className="noca-borrow">
          <input type="checkbox" checked={borrow} onChange={e=>consent(e.currentTarget.checked)}/>
          <span>{tr('Usa l’ambiente NOCA del profilo standard per questa sessione')}</span>
        </label>
      </div>}
      <small>{tr('Ferma NOCA per chiudere il collegamento. Il modello Windows resterà attivo.')}</small>
      <Expiry expires={offer.expires}/>
    </div>
  </Dialog>
}

export function BasaltBridge({service,bridge,owned,connected,connecting,blocked,onConnect,mayBorrow,onMissing,onManage,guided=false}:Props){
  const inChat=route.use().view==='chat'
  const target=basaltTarget(service.status)
  const enabled=!!target&&!blocked&&!connecting&&!owned&&!bridge&&!service.stale
  const review=useReview<BasaltOffer>('noca.basalt',enabled,
    offer=>matchesBasalt(offer,target,Date.now())&&offer.borrow===mayBorrow)
  // An incomplete local instance can be present without registration. If
  // preview found one, fall back to setup instead of suggesting another review.
  useEffect(()=>{
    if(mayBorrow&&review.error===missingEnvironment)onMissing(review.error)
  },[mayBorrow,review.error,onMissing])
  const accept=async()=>{
    const offer=review.take()
    if(offer)await onConnect(offer)
  }

  const canReview=!bridge&&!connecting&&!owned&&target&&!service.stale
  const details=bridge?<>{connected?<div className="noca-check-results">
      <span className="inline"><Check aria-hidden size={16}/>{tr('Collegamento temporaneo attivo')}</span>
      <dl>
        <div><dt>Basalt · Windows</dt><dd>127.0.0.1:{bridge.port}</dd></div>
        <div><dt>NOCA · Linux</dt><dd>127.0.0.1:8090</dd></div>
        <div><dt>{tr('Modello per entrambi i ruoli')}</dt><dd>{bridge.model}</dd></div>
      </dl>
      {bridge.borrow&&<small>{tr('L’ambiente NOCA del profilo standard è riservato a questa sessione.')}</small>}
    </div>:<p className="noca-warning" role="alert">{tr('Collegamento privato a NOCA non disponibile. Ferma NOCA e riprova.')}</p>}
      <p>{tr('Ferma NOCA per chiudere il collegamento. Il modello Windows resterà attivo.')}</p>
    </>:<>
      {(!guided||!canReview)&&<p className="muted">{tr('Usa un unico modello Windows per pianificare un incarico o provarne le capacità. Serve un ambiente NOCA già installato.')}</p>}
      {connecting?<p role="status">{tr(inChat?
        'Collegamento a Basalt in corso. Per arrestare tutto usa Ctrl+K e cerca /stop. La conferma interrompe anche gli altri lavori e mette in pausa i download.':
        'Collegamento a Basalt in corso. Puoi interromperlo con Ferma NOCA.')}</p>
      :owned?<small>{tr('Ferma la sessione NOCA prima di riavviare.')}</small>
      :target&&!service.stale?<div className={guided?'noca-bridge-ready':'noca-check-results'}>
        {guided?<div><strong>{tr('Basalt per NOCA')}</strong><small><bdi>{target.model}</bdi></small></div>:
          <dl><div><dt>127.0.0.1:{target.port}</dt><dd>{target.model}</dd></div></dl>}
        <Button data-noca="preview-basalt" primary disabled={!enabled||review.reading} onClick={review.review}>
          <Link2 aria-hidden size={16}/>{tr('Esamina collegamento')}
        </Button>
      </div>:<div className="column">
        {service.reading?<small role="status">{tr('Verifica in corso')}</small>:
          <small>{tr(service.stale?'Impossibile verificare lo stato di Basalt. Aggiorna prima di riprovare.':
            'Avvia il modello Basalt da EDEN e verifica la connessione locale.')}</small>}
        <div className="inline wrap">
          <Button data-noca="manage-basalt" onClick={()=>onManage?onManage():go('connections','managed')}>
            {tr('Gestisci Basalt')}<ArrowRight size={16} aria-hidden/>
          </Button>
          <Button className="icon" label={tr('Aggiorna Basalt')} disabled={service.reading} onClick={service.read}>
            <RefreshCw size={16} aria-hidden/>
          </Button>
        </div>
      </div>}
    </>
  // The guided view already explains startup and offers the next action.
  // Keep the model visible and retain all connection details on demand.
  const secondary=guided&&!canReview&&(!bridge||connected)
  return <section className={'panel column noca-proof'+(secondary?' noca-bridge-details':'')} data-step="basalt">
    {secondary?<details className="noca-log">
      <summary>{tr('Dettagli di Basalt')}{connected&&bridge&&<bdi>{bridge.model}</bdi>}</summary>
      <div className="column">{details}</div>
    </details>:<>
      {(!guided||!canReview)&&<h2>{tr('Basalt per NOCA')}</h2>}
      {details}
    </>}
    {review.error&&<p role="alert" className="noca-warning">{tr(review.error)}</p>}
    {review.offer&&<ConfirmBridge key={review.offer.ticket} offer={review.offer} discard={review.discard} accept={accept}/>}
  </section>
}
