import {useId,useLayoutEffect,useState} from 'react'
import {createPortal} from 'react-dom'
import {BookOpenText,Check,ChevronDown,Database,Download,FolderOpen,LoaderCircle,Plus,RefreshCw,Search,Square,Trash2} from 'lucide-react'
import {current,date,formatBytes,getProject,go,route,useStateData} from '../client'
import {regional,tr} from '../i18n'
import {Button,Dialog,Select} from '../ui'
import {hasSearch,size,validQuery,type Scope,type Summary} from './model'
import {useRecall} from './useRecall'
import {memoryRoute,takeMemory} from './access'
import './style.css'

type Props={
  disabled?:boolean;initialQuery:string;roles?:string[];identity:string
  insert:(entry:string,recipient:string)=>void
}
type Recall=ReturnType<typeof useRecall>
const count=(n:number)=>n.toLocaleString(regional())
export function RecallButton(props:Props){
  const [opened,setOpen]=useState<{scope:string;index:boolean}>()
  const s=useStateData(),page=route.use()
  const disabled=props.disabled || s.paused || s.stopped
  const scope=JSON.stringify([s.profile.id,s.project,s.chat,props.identity])
  useLayoutEffect(()=>{if(disabled || scope!==opened?.scope)setOpen(undefined)},[disabled,scope,opened])
  useLayoutEffect(()=>{
    if(props.roles||page.view!=='chat'||page.target!==memoryRoute)return
    let live=true
    queueMicrotask(()=>{
      if(live&&route.get()===page&&takeMemory(page,current())&&!disabled)setOpen({scope,index:true})
    })
    return ()=>{live=false}
  },[page,scope,disabled,!!props.roles])
  return <>
    <Button className="small recall-open" data-recall="open" disabled={disabled}
      onClick={()=>setOpen({scope,index:false})} label={tr('Memoria del progetto')} aria-haspopup="dialog">
      <BookOpenText aria-hidden size={17}/><span>{tr('Memoria')}</span>
    </Button>
    {opened?.scope===scope && !disabled && createPortal(
      <Reader {...props} showIndex={opened.index} scope={{project:s.project,chat:s.chat}} close={()=>setOpen(undefined)}/>,
      document.body)}
  </>
}

function IndexPanel({c,summary,showIndex}:{c:Recall;summary:Summary;showIndex:boolean}){
  const {item,index:i,ready}=summary
  const s=useStateData()
  const transfer=s.transfers.find(t=>t.id===item.id)
  const pending=transfer && ['running','queued','checking','paused'].includes(transfer.state)
  const [days,setDays]=useState('30')
  const [remove,setRemove]=useState(false)
  const pendingIndex=c.busy==='index'
  const locked=!!c.busy
  const complete=i.bytes>0 && i.covered===i.bytes
  const term=tr('Durata dei nuovi dati')
  return <details className="recall-index" data-recall="settings" open={showIndex||undefined}>
    <summary>
      <Database aria-hidden size={17}/>
      <span>{tr('Indice semantico')}<small>{ready?tr('Note indicizzate · {done}/{total}',{done:count(i.complete),total:count(i.eligible)}):tr('Facoltativo · CPU locale')}</small></span>
      <ChevronDown aria-hidden size={17}/>
    </summary>
    <div className="recall-settings">
      <p>{tr('La ricerca per parole è sempre disponibile. Per trovare concetti simili, anche in un’altra lingua, puoi creare un indice su questo PC.')}</p>
      {!ready && <>
        <div className="recall-package">
          <strong>{item.name} · {formatBytes(item.bytes)}</strong>
          <small>Hugging Face · {item.repo} · {item.license}</small>
          <details><summary>{tr('Verifica SHA-256')}</summary>
            <code>{item.file}</code><code>SHA-256 · {item.id}</code>
            {item.revision&&<code>{tr('Revisione')} · {item.revision}</code>}
            {item.url&&<code>{item.url}</code>}
          </details>
        </div>
        <div className="recall-line">
          {pending?<Button disabled={locked} onClick={()=>{c.close();go('downloads')}}>{tr('Vedi download')}</Button>
          :<><Button data-recall="download" disabled={locked || s.profile.offline} primary onClick={()=>c.install('download')}>
            <Download size={16}/>{tr('Scarica')} · {formatBytes(item.bytes)}
          </Button>
          <Button data-recall="import" disabled={locked} onClick={()=>c.install('import')}><FolderOpen size={16}/>{tr('Importa cartella')}</Button></>}
        </div>
        {s.profile.offline && <small>{tr('Solo locale attivo. Importa una cartella o abilita la rete dal profilo.')}</small>}
      </>}
      {ready && <>
        <div className="recall-line"><small>{item.name} · CPU</small>
          {complete && <span className="recall-ok"><Check size={15}/>{tr('Indice aggiornato')}</span>}
        </div>
        {i.bytes>0 && <div>
          <progress aria-label={tr('Indice semantico')} max={i.bytes} value={i.covered}/>
          <small>{formatBytes(i.covered)} / {formatBytes(i.bytes)} · {tr('Estratti · {n}',{n:count(i.passages)})}</small>
        </div>}
      </>}
      {i.expires!=null && <small>{tr('Prima scadenza · {date}',{date:date(i.expires)})}</small>}
      {ready && !complete && i.eligible>0 && <>
        <p>{tr('EDEN salva sul PC una rappresentazione numerica delle note attive del progetto. Ogni modifica o esclusione rimuove i dati della nota dall’indice.')}</p>
        <div className="recall-line">
          <label className="recall-field"><small>{term}</small>
            <Select value={days} label={term} disabled={locked} onChange={setDays}
              items={[...['7','30','90'].map((v):[string,string]=>[v,tr('{n} giorni',{n:v})]),['0',tr('Fino alla cancellazione')]]}/>
          </label>
          <Button data-recall="index" primary disabled={locked || remove} onClick={()=>c.build(Number(days))}>
            <Database size={16}/>{tr(i.passages?'Completa indice':'Crea indice locale')}
          </Button>
        </div>
        {pendingIndex && <small>{tr('Puoi interrompere e riprendere dai passaggi già completati.')}</small>}
      </>}
      {i.passages>0 && (remove?<div className="recall-clear">
        <p>{tr('Eliminare l’indice di questo progetto? Le note e le citazioni già copiate resteranno al loro posto.')}</p>
        <div className="recall-line">
          <Button disabled={locked} onClick={()=>setRemove(false)}>{tr('Annulla')}</Button>
          <Button data-recall="confirm-clear" primary disabled={locked} onClick={async()=>{await c.clear();setRemove(false)}}>{tr('Elimina indice')}</Button>
        </div>
      </div>:<Button className="small plain" data-recall="clear" disabled={locked} onClick={()=>setRemove(true)}>
        <Trash2 size={16}/>{tr('Elimina indice')}
      </Button>)}
    </div>
  </details>
}

function Reader({scope,roles,initialQuery,insert,close,showIndex}:Props & {scope:Scope;close:()=>void;showIndex:boolean}){
  const s=useStateData()
  const c=useRecall(scope,{insert,close},initialQuery)
  const [recipient,choose]=useState('')
  const summary=c.status
  const queryId=useId()
  const loading=c.busy==='status'
  const working=c.busy==='index' || c.busy==='find'
  const locked=!!c.busy
  const bytes=size(c.query.trim())
  const enabled=summary && validQuery(c.query) && !locked && summary.index.eligible>0
  const semantic=!!summary && hasSearch(summary)
  // Keep the form submit synchronous so Esc and Stop remain available
  // throughout a long index operation.
  return <Dialog wide title={tr('Memoria del progetto')} onClose={c.close} submit={()=>{if(enabled)void c.find()}}>
    <div className="recall-body">
      <div className="recall-scope">
        <span><bdi>{getProject(s).name}</bdi><small>{tr('La ricerca ignora le note archiviate o escluse.')}</small></span>
        <Button className="icon" label={tr('Aggiorna')} disabled={locked} onClick={c.load}><RefreshCw size={17}/></Button>
      </div>
      {summary && <>
        {summary.index.eligible>0?<div className="recall-query">
          <div className="recall-search">
            <input data-focus data-recall="query" aria-label={tr('Cerca nelle note')} placeholder={tr('Cerca un termine o scrivi una domanda')}
              disabled={locked} dir="auto" aria-invalid={bytes>440} aria-describedby={bytes>440?queryId:undefined} value={c.query} onChange={e=>c.edit(e.target.value)}/>
            <Button data-recall="search" primary type="submit" disabled={!enabled}><Search size={16}/>{tr('Cerca nelle note')}</Button>
          </div>
          {bytes>440 && <small id={queryId} role="alert">{tr('Accorcia la ricerca · {n} di 440 byte',{n:count(bytes)})}</small>}
          {semantic && <label className="check"><input data-recall="semantic" type="checkbox" checked={c.semantic}
            disabled={locked} onChange={e=>c.toggle(e.target.checked)}/>{tr('Cerca anche per significato')}</label>}
        </div>
        :<div className="recall-empty">
          <span>{tr('Non ci sono note attive da cercare. Crea una nota nella Biblioteca o riattivane una.')}</span>
          {!roles && <Button onClick={()=>{c.close();go('library')}}>{tr('Apri Biblioteca')}</Button>}
        </div>}
        <IndexPanel c={c} summary={summary} showIndex={showIndex}/>
      </>}
      {c.error && <div className="callout" data-recall="error" role="alert">
        {tr(c.error)}{!summary && <Button disabled={locked} onClick={c.load}>{tr('Riprova')}</Button>}
      </div>}
      {(c.notice || working || loading) && <div className="recall-line" role="status">
        {(working || loading) && <LoaderCircle aria-hidden size={17} className="spin"/>}
        <small>{tr(c.notice || (c.stopping?'Interruzione in corso':loading?'Aggiornamento in corso':c.busy==='index'?'Creazione indice in corso':'Ricerca nelle note in corso'))}</small>
        {working && <Button className="small" data-recall="stop" disabled={c.stopping} onClick={c.cancel}><Square size={14}/>{tr('Interrompi')}</Button>}
      </div>}
      {c.result && <div className="recall-results">
        <div className="recall-line">
          <strong role="status">{c.result.hits.length?tr('Estratti · {n}',{n:c.result.hits.length}):tr('Nessun risultato')}</strong>
          {roles && !!c.result.hits.length && <Select label={tr('Destinatario della citazione')} value={recipient} disabled={locked}
            items={[['',tr('Scegli un ruolo')],...roles.map((name,i):[string,string]=>[String(i),(i+1)+' · '+(name.trim()||tr('Ruolo'))]),['all',tr('Tutta la squadra')]]} onChange={choose}/>}
        </div>
        {c.result.skipped>0 && <small>{tr('Alcune fonti sono cambiate sul disco. Controllale nella Biblioteca.')}</small>}
        {c.result.hits.length>0 && <small>{tr('Leggi la citazione prima di copiarla. La copia resta nel testo anche se elimini la nota o l’indice.')}</small>}
        {c.result.hits.map(hit=><article data-recall="hit" className="recall-hit" key={hit.stamp}>
          <div className="recall-line">
            <strong><bdi>{hit.title}</bdi></strong>
            <small>{tr('Revisione {n}',{n:hit.rev})} · ~{count(hit.tokens)} token</small>
          </div>
          <blockquote dir="auto">{hit.text}</blockquote>
          <div className="recall-line">
            <small>{tr(hit.similarity==null?'Parole trovate':hit.literal?'Parole e significato':'Significato simile')}</small>
            <Button className="small" data-recall="copy" disabled={locked || !!roles && !recipient} onClick={()=>c.take(hit,recipient)}>
              <Plus size={16}/>{tr(roles?'Aggiungi al contesto':'Aggiungi alla bozza')}
            </Button>
          </div>
        </article>)}
      </div>}
    </div>
  </Dialog>
}
