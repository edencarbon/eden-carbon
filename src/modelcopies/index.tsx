import { modelNames } from '../model-library/labels'
import { resolvedFiles } from '../model-library/checks'
import {useEffect,useId,useRef,useState,useSyncExternalStore} from 'react'
import {ArrowRight,Files,FolderOpen,ShieldCheck,Square,Undo2} from 'lucide-react'
import {api,formatBytes,go,route,snapshot,telemetry,time,useStateData} from '../client'
import {regional,tr} from '../i18n'
import type {State} from '../types'
import {Button,Dialog} from '../ui'
import {blocked,issue,progress,task,visible} from './logic'
import type {Environment,Group,Moving,Offer,Status} from './logic'
import {FolderSession,reserved} from './session'
import type {Screen} from './session'
import './panel.css'

function environment(s:State,scanning:boolean,engine:boolean):Environment {
  return {project:s.project,profile:s.profile.id,models:s.models,stopped:s.stopped,paused:s.paused,
    transfer:!!s.downloads.active.length,job:s.jobs.some(j=>['running','starting'].includes(j.status)),engine,scanning}
}

export function useFolders(scanning:boolean) {
  const s=useStateData(), engine=!!telemetry.use().at(-1)?.engine
  const busy=useRef(scanning)
  busy.current=scanning
  // Storage is keyed by profile and project. Check the live owner as well as
  // the mounted component before accepting a response from the native picker.
  const scope={profile:{id:s.profile.id},personalProfile:s.personalProfile,restored:s.restored,
    models:s.models,transfers:s.transfers}
  const [session]=useState(()=>new FolderSession(s.project,s.profile.id,()=>{
    const live=snapshot.get()
    if (live && route.get().view==='storage') return environment(live,busy.current,!!telemetry.get().at(-1)?.engine)
  },api,Date.now,ids=>resolvedFiles(scope,ids)))
  const screen=useSyncExternalStore(session.subscribe,session.snapshot,session.snapshot)
  useEffect(session.connect,[session])
  useEffect(()=>session.reconcile(),[session,s,screen.offer,scanning,engine])
  const record=screen.status?.record
  const active=new Set(!screen.statusError && record?.state==='active' ? record.ids : [])
  return {session,screen,active,reserved:reserved(screen),env:environment(s,scanning,engine)}
}

type Folders=ReturnType<typeof useFolders>
const count=(n:number)=>n.toLocaleString(regional())
const summary=(group:Group)=>count(group.count)+' GGUF · '+formatBytes(group.bytes,2)

function FolderPath({path,label}:{path:string;label:string}) {
  return <div className="copies-path"><small>{label}</small><bdi dir="ltr">{visible(path)}</bdi></div>
}

function Members({group,env}:{group:Group;env:Environment}) {
  const [shown,show]=useState(false)
  const names=shown ? modelNames(env.models) : undefined
  return <details onToggle={e=>show(e.currentTarget.open)}>
    <summary>{tr('Modelli')} · {summary(group)}</summary>
    {names && <ul className="copies-files" tabIndex={0} aria-label={tr('Modelli')}>
      {group.ids.map(id=><li key={id}>
        <bdi>{visible(names.get(id)||'GGUF')}</bdi>
        <small dir="ltr">SHA-256 · {id}</small>
      </li>)}
    </ul>}
  </details>
}

function ReviewDialog({session,status,offer,env}:{
  session:FolderSession;status:Status;offer:Offer;env:Environment
}) {
  const [approved,agree]=useState(false)
  const reason=issue(offer,status,env,Date.now())
  const review=offer.kind==='verify' ? offer.item : undefined
  const move=review?.action==='move'
  const title=!review ? 'Dimenticare questa cartella?' : move ? 'Verifica la seconda cartella' : 'Tornare agli originali?'
  const command=!review ? 'Dimentica senza eliminare file' : move ? 'Copia e verifica' : 'Verifica e torna agli originali'
  const close=()=>session.close(offer)
  return <Dialog wide title={tr(title)} onClose={close}
    submit={()=>{if (approved && !reason) void session.confirm(offer,true)}}
    footer={<>
      <Button onClick={close}>{tr(reason?'Chiudi':'Annulla')}</Button>
      <Button primary type="submit" disabled={!approved||!!reason}>{tr(command)}</Button>
    </>}>
    <div className="copies-review">
      <p data-focus tabIndex={-1}>{tr(!review
        ? 'Resta in uso la cartella originale. Annota il percorso se vuoi ritrovare le copie, anche parziali.'
        : move
          ? 'EDEN copierà tutti i GGUF attuali del profilo in una nuova sottocartella. Li userà solo dopo la verifica SHA-256.'
          : 'EDEN verificherà tutti gli originali. Se un file manca o è cambiato, resterà attiva la seconda cartella.')}</p>
      <FolderPath label={tr(review?'Destinazione':'Seconda cartella')} path={offer.item.folder}/>
      {review && !move && status.record && <FolderPath label={tr('Seconda cartella')} path={status.record.folder}/>}
      <Members group={offer.item} env={env}/>
      {review && move && <>
        <dl className="copies-space">
          <div><dt>{tr('Spazio necessario')}</dt><dd>{formatBytes(review.required,2)}</dd></div>
          <div><dt>{tr('Spazio disponibile')}</dt><dd>{review.free===null ? tr('Non disponibile') : formatBytes(review.free,2)}</dd></div>
        </dl>
        <small>{tr('Sono inclusi 32 MiB di riserva. Lascia almeno 4 MiB liberi sul disco originale.')}</small>
        <p>{tr('I nuovi download resteranno nella cartella originale. Torna agli originali prima di rimuovere questi modelli o usare una versione precedente di EDEN.')}</p>
      </>}
      {offer.kind==='verify' && <small>{tr('Anteprima valida fino alle {time}',{time:time(offer.expires)})}</small>}
      {reason ? <p role="alert" className="callout">{tr(reason)}</p> :
        <label className="copies-agree">
          <input type="checkbox" checked={approved} onChange={e=>agree(e.currentTarget.checked)}/>
          <span>{tr(!review ? 'Rimuovi solo il riferimento da EDEN. Tutti i file resteranno sul disco.'
            : move ? 'Conserverò gli originali per il rientro. Questa copia non libera spazio.'
            : 'Usa gli originali verificati e lascia intatte le copie nella seconda cartella.')}</span>
        </label>}
    </div>
  </Dialog>
}

function Transfer({run,screen,session}:{run:Moving;screen:Screen;session:FolderSession}) {
  const final=run.phase==='commit', copying=run.action==='move'
  const title=tr(copying?'Copia e verifica':'Verifica degli originali')
  const phase=tr(final?'Aggiornamento della posizione…':run.phase==='verify'?'Verifica SHA-256':'Copia in corso')
  const cancel=screen.cancel
  return <div className="copies-flow">
    <div className="inline spread wrap"><strong role="status">{phase}</strong>
      <span>{progress(run)}% · {formatBytes(run.done,2)} / {formatBytes(run.total,2)}</span>
    </div>
    <progress aria-label={title} value={run.done} max={run.total}/>
    <div className="inline spread wrap">
      <small role="status">{tr(final || cancel==='late' ? 'Operazione in chiusura. Attendi lo stato finale.'
        : cancel ? 'Interruzione richiesta…'
        : copying ? 'Il totale comprende copia e verifica. Puoi tornare qui per seguire il lavoro.'
        : 'Puoi verificare gli originali anche senza il secondo disco.')}</small>
      <Button disabled={final||!!cancel} onClick={()=>session.cancel(run)}>
        <Square size={15} aria-hidden="true"/>{tr('Interrompi')}
      </Button>
    </div>
  </div>
}

function CurrentFolder({status,env,screen,session}:Folders & {status:Status}) {
  const {record,running}=status
  const action=task(status)
  const reason=action ? blocked(env,action) : ''
  const active=record?.state==='active'
  const incomplete=record?.state==='copying'
  const button=action==='forget'?'Dimentica riferimento…':active?'Torna agli originali…':'Scegli cartella…'
  const Icon=active ? Undo2 : action==='forget'?Files:FolderOpen
  const hint=useId()
  if (running) return <Transfer run={running} screen={screen} session={session}/>
  if (screen.working) return <small role="status">{tr(screen.working==='preview'?'Preparazione anteprima…':'Aggiornamento della posizione…')}</small>
  return <>
    <div className="copies-layout">
      <div>
        <p>{tr(!record ? 'Usa una copia verificata dei GGUF su un altro disco locale. Gli originali restano sul disco e lo spazio occupato non diminuisce.'
          : active ? 'EDEN usa queste copie. Conserva gli originali per il rientro, possibile anche senza il secondo disco.'
          : incomplete ? 'Copia interrotta. EDEN usa gli originali. La seconda cartella può contenere file incompleti.'
          : 'EDEN usa gli originali. Le copie nella seconda cartella sono rimaste sul disco.')}</p>
        {record && <small>{tr(incomplete?'Dimensione prevista':'Dimensione registrata')} · {summary(record)}</small>}
        {reason && <small id={hint}>{tr(reason)}</small>}
      </div>
      <div className="copies-actions">
        <Button primary={action!=='forget'} disabled={!!reason||reserved(screen)} aria-describedby={reason?hint:undefined}
          onClick={session.prepare}><Icon size={18} aria-hidden="true"/>{tr(button)}</Button>
        {reason && !env.scanning && !env.stopped && !env.paused && action!=='forget' &&
          (!env.models.length && action==='move' ? <Button className="plain small" onClick={()=>go('hub')}>{tr('Apri Model Hub')}<ArrowRight size={16}/></Button>
            : env.engine ? <Button className="plain small" onClick={()=>go('system')}>{tr('Apri sistema')}<ArrowRight size={16}/></Button>
            : env.transfer ? <Button className="plain small" onClick={()=>go('downloads')}>{tr('Download')}<ArrowRight size={16}/></Button>
            : null)}
      </div>
    </div>
    {record && <details className="copies-details" key={record.id+record.state}>
      <summary>{tr('Cartella e modelli')}</summary>
      <FolderPath label={tr('Seconda cartella')} path={record.folder}/>
      <Members group={record} env={env}/>
      <small>{tr(active ? 'Solo i modelli elencati usano questa cartella. Per rimuoverli, torna prima agli originali.'
        : 'Per usare un’altra cartella, dimentica il riferimento. Una nuova copia userà una nuova sottocartella.')}</small>
    </details>}
  </>
}

export function ModelCopies(props:Folders) {
  const {session,screen,env}=props
  const {status,statusError,error,notice,offer}=screen
  const heading=useRef<HTMLHeadingElement>(null)
  const open=useRef(false), id=useId()
  useEffect(()=>{
    const showing=!!offer || screen.working==='preview'
    if (open.current && !showing) heading.current?.focus({preventScroll:true})
    open.current=showing
  },[offer,screen.working])
  const busy=status?.running
  const label=busy ? busy.action==='move'?'Copia e verifica':'Verifica degli originali'
    : status?.record?.state==='active' ? 'Seconda cartella in uso' : 'Originali in uso'
  return <section className="panel copies-panel" aria-labelledby={id}>
    <div className="inline spread wrap">
      <h2 id={id} ref={heading} tabIndex={-1}><ShieldCheck aria-hidden="true" size={22}/>{tr('Seconda cartella dei modelli')}</h2>
      {!statusError && status && (status.record || busy || env.models.length>0) && <strong className="copies-state">{tr(label)}</strong>}
    </div>
    {statusError ? <div className="inline spread wrap">
      <span role="alert">{tr(statusError)}</span>
      <Button disabled={!!screen.loading} onClick={()=>session.reload()}>{tr('Riprova')}</Button>
    </div> : !status ? <small role="status">{tr('Caricamento…')}</small> :
      <CurrentFolder {...props} status={status}/>}
    {!statusError && error && <p className="callout" role="alert">{tr(error)}</p>}
    {!statusError && notice && <small role="status">{tr(notice)}</small>}
    {offer && status && <ReviewDialog session={session} status={status} offer={offer} env={env}/>}
  </section>
}
