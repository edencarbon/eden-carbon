import { useId } from 'react'
import { AlertCircle, ArrowRight, ChevronDown, SlidersHorizontal } from 'lucide-react'
import { go, open, telemetry, time, useStateData } from '../client'
import { regional, tr } from '../i18n'
import { settingsTarget } from '../serviceLimits'
import { Button } from '../ui'
import { assess, binarySize, counter, type Assessment, type Counter } from './logic'
import { useFreshReading } from './fresh'
import './pressure.css'

const titles:Record<Assessment['state'],string>={
  waiting:'In attesa di misure',
  unavailable:'Stima di caricamento non disponibile',
  stale:'Misura precedente. In attesa di nuovi dati.',
  service:'La stima riguarda solo i GGUF caricati da EDEN',
  choose:'Scegli un modello locale per vedere la stima',
  invalid:'Verifica il modello e il contesto selezionati',
  resident:'Modello già in memoria con questo contesto',
  ok:'Il margine supera la stima iniziale',
  ram:'Per il caricamento serve più RAM',
  commit:'Per il caricamento serve più margine di commit',
  both:'Per il caricamento servono più RAM e più margine di commit',
}

function Meter({label,value}:{label:string;value?:Counter}){
  return <div className="wm-reading">
    <dt>{tr(label)}</dt>
    <dd>{value?<><strong>{binarySize(value.available,regional())}</strong>
      <span> / {binarySize(value.total,regional())}</span></>:tr('Non disponibile')}</dd>
    {value && <meter aria-hidden="true" min={0} max={value.total} value={value.available}/>}
  </div>
}

function LoadAdvice({status,advanced,adjust}:{status:Assessment;advanced:boolean;adjust:()=>void}){
  const {state,name,context,required}=status
  const low=state==='ram' || state==='commit' || state==='both'
  const edit=low||state==='invalid'
  const hint=low ?
    advanced?'Chiudi le app che non usi, riduci il contesto o scegli un modello più piccolo.':
      'Chiudi le app che non usi o scegli un modello più piccolo.':
    state==='ok'?'EDEN ricontrolla la memoria prima del caricamento.':
    state==='resident'?'Se cambi le impostazioni, EDEN potrebbe dover ricaricare il modello.':''
  return <div className="wm-advice" data-memory-state={state}>
    <div role="status" aria-atomic="true">
      <h3>{edit && <AlertCircle size={19} aria-hidden="true"/>}{tr(titles[state])}</h3>
    </div>
    {name && context && <p className="wm-model">
      <bdi>{name}</bdi>
      <span>{tr('{count} token',{count:context.toLocaleString(regional())})}</span>
      {required && <strong>{tr('Stima di avvio · {size}',{size:binarySize(required,regional())})}</strong>}
    </p>}
    {hint && <p>{tr(hint)}</p>}
    {(edit || state==='choose') && <div className="wm-options">
      {edit && advanced && <Button className="small" onClick={adjust}>
        <SlidersHorizontal size={15} aria-hidden="true"/>{tr('Parametri del progetto')}
      </Button>}
      <Button className="small" onClick={()=>go('hub')}>
        {tr('Scegli modello')}<ArrowRight size={15} aria-hidden="true"/>
      </Button>
    </div>}
  </div>
}

export default function WindowsMemory(){
  const s=useStateData(), row=telemetry.use().at(-1), heading=useId()
  const at=row?.at
  const fresh=useFreshReading(at)
  const status=assess(s,row,fresh)
  return <section className="panel windows-memory" aria-labelledby={heading}>
    <div className="wm-body">
      <div className="wm-counters">
        <div className="wm-heading">
          <h2 id={heading}>{tr('Memoria di Windows')}</h2>
          {at!=null && Number.isFinite(new Date(at).getTime()) && at>0 &&
            <small>{tr('Ultima misura ·')} {time(at)}</small>}
        </div>
        <dl>
          <Meter label="RAM disponibile" value={counter(row?.available,row?.total)}/>
          <Meter label="Margine di commit" value={counter(row?.commitAvailable,row?.commitLimit)}/>
        </dl>
        <details>
          <summary><ChevronDown size={16} aria-hidden="true"/>{tr('Come leggere i valori')}</summary>
          <p>{tr('La RAM disponibile è la memoria fisica utilizzabile subito. Il margine di commit indica quanta memoria Windows può ancora riservare alle app, tenendo conto anche del file di paging.')}</p>
          <p>{tr('I due valori non si sommano. La stima include una riserva per Windows. Il consumo reale varia e la memoria video si misura a parte.')}</p>
        </details>
      </div>
      <LoadAdvice status={status} advanced={s.profile.mode==='advanced'}
        adjust={()=>open('settings',{...settingsTarget(s,true),expanded:true})}/>
    </div>
  </section>
}
