import {ArrowRight} from 'lucide-react'
import {change,confirmAction,current,go,route,useStateData} from '../client'
import {tr} from '../i18n'
import type {ServiceConnection,System} from '../types'
import {Button} from '../ui'
import {engineFiles,gpuHint,strataExample,weightEngine,type Engine} from './logic'
import './guide.css'

type Guidance={engine:Engine;adapters:System['adapters']}

export function HardwareHint({engine,adapters,managed=false}:Guidance & {managed?:boolean}) {
  const match=gpuHint(engine,adapters)
  if(managed&&engine==='Basalt')return <p className="engine-hint" data-gpu-hint={match?'compute':'unknown'}>
    Windows x64 · NVIDIA Blackwell · Compute 12.0<br/>
    {match?tr('Rilevata {gpu}. EDEN controlla i requisiti all’avvio del motore.',{gpu:match.name}):
      tr('Compatibilità da verificare. EDEN controlla i requisiti all’avvio del motore.')}
  </p>
  const text=engine==='Basalt'
    ?match?tr('Rilevata {gpu} con Compute 12.0. Verifica anche driver, cuBLAS 13, memoria e formato del modello.',{gpu:match.name})
      :tr('Il profilo Windows x64 richiede Blackwell con Compute 12.0. EDEN non ha confermato questo requisito qui.')
    :match?tr('La famiglia di {gpu} è tra quelle da verificare con Strata. Controlla la variante del server prevista per i driver in uso.',{gpu:match.name})
      :tr('Controlla nella guida di Strata le specifiche per NVIDIA, AMD o Intel Arc e i modelli disponibili.')
  return <p className="engine-hint" data-gpu-hint={match?engine==='Basalt'?'compute':'family':'unknown'}>{text}</p>
}

export function EngineGuide({engine,adapters}:Guidance) {
  const s=useStateData()
  const {revision,weights}=engineFiles(engine,s.transfers)
  const first=s.transfers.find(t=>weightEngine(t)===engine)
  return <section className="engine-guide" data-engine-guide={engine}>
    <h3>{tr('{engine} sul tuo computer',{engine})}</h3>
    <HardwareHint engine={engine} adapters={adapters}/>
    <ol>
      <li><div>
        <strong>{engine==='Basalt'?tr('Estrai lo ZIP di Basalt'):tr('Installa Strata dal file EXE')}</strong>
        <small>{tr(engine==='Basalt'?'Per un server esterno scegli Solo ZIP. Per agenti e NOCA scegli Gestito da EDEN.':
          'Se il programma è già pronto, passa al modello. EDEN non avvia il server.')}</small>
        {revision&&<small data-guide-revision>{tr('Pacchetto registrato · {revision}',{revision})}</small>}
        <Button className="small" data-guide="package" onClick={()=>go('components',engine.toLowerCase())}>
          {tr('Pacchetto Windows')} <ArrowRight size={15}/>
        </Button>
      </div></li>
      <li><div>
        <strong>{tr('Carica il modello in {engine}',{engine})}</strong>
        <small>{tr('Controlla i file richiesti, il profilo GPU e la memoria disponibile nel programma.')}</small>
        <div className="inline wrap">
          <Button className="small" data-guide="models" onClick={()=>go('hub',engine)}>
            {tr('Modelli {engine}',{engine})} <ArrowRight size={15}/>
          </Button>
          {weights>0&&first&&<Button className="small" data-guide="weights" onClick={()=>go('hub','installed:'+first.id)}>
            {tr('File scaricati · {count}',{count:weights})}
          </Button>}
        </div>
        {engine==='Strata'&&<>
          <small>{tr('Strata supporta anche alcuni GGUF. Controlla il file e la quantizzazione nella guida del produttore.')}</small>
          <Button className="small" data-guide="strata-gguf" onClick={()=>go('hub',strataExample.target)}>
            {tr('Esempio GGUF')} · {strataExample.query} <ArrowRight size={15}/>
          </Button>
        </>}
      </div></li>
      <li><div>
        <strong>{tr('Avvia il server e verifica la connessione')}</strong>
        <small>{tr('Copia dal server la porta e l’identificatore del modello. Il nome del file può essere diverso.')}</small>
      </div></li>
    </ol>
  </section>
}

export function ServiceSwitch({info,requested}:{info:ServiceConnection;requested:Engine}) {
  const {project}=useStateData()
  const service=tr(info.engine)
  function review() {
    const page=route.get()
    confirmAction(tr('Scollegare {service}?',{service}),
      tr('La sessione terminerà e le richieste collegate verranno interrotte. Le chiavi salvate in Windows resteranno disponibili.'),
      tr('Scollega servizio'),async()=>{
        if(route.get()!==page || current().project!==project || current().connection?.id!==info.id)
          throw Error('La connessione è cambiata')
        await change('connection.disable',{project,id:info.id},'Servizio scollegato')
      })
  }
  return <article className="panel column engine-switch" data-engine-switch={requested}>
    <h2>{tr('Collega {service}',{service:requested})}</h2>
    <p>{tr('Questo progetto usa già una connessione a {service}. Scollegala per configurare {engine}.',{service,engine:requested})}</p>
    <div className="inline wrap">
      <Button data-guide="keep" onClick={()=>go('connections',info.cloud?'api':'local')}>{tr('Mantieni {service}',{service})}</Button>
      <Button data-guide="switch" disabled={!info.id} onClick={review}>{tr('Scollega e continua')} <ArrowRight size={16}/></Button>
    </div>
  </article>
}
