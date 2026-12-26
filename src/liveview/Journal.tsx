import {useEffect, useId, useState} from 'react'
import {ChevronRight, Filter, NotebookText, RefreshCw} from 'lucide-react'
import {api, chunks, open, snapshot, statusLabel} from '../client'
import {regional, tr} from '../i18n'
import {Button, SearchBox, Select} from '../ui'
import type {Job} from '../types'
import {bench, elapsed, linked, matches, phases, timestamp, trial} from './jobs'
import type {Entry} from './jobs'

export function stamp(at:number) {
  return timestamp(at) ? new Date(at).toLocaleString(regional(), {dateStyle:'medium',timeStyle:'medium'}) : '—'
}

function eventText(job:Job, info:string) {
  // Jobs uses one start marker even for requests sent to an approved service.
  if (info === 'Avvio inferenza locale' && linked(job)) return tr('Avvio richiesta al servizio')
  if (bench(job)) {
    const marker = trial(info)
    if (marker) return tr('{engine} · prova {index} di {count}', marker)
    const warming = /^(.+) · riscaldamento$/.exec(info)
    if (warming) return tr('{engine} · riscaldamento', {engine:warming[1]})
  }
  return tr(info)
}

function Clock({start,end}:{start:number;end?:number}) {
  const [now,setNow] = useState(Date.now)
  useEffect(() => {
    if (end != null) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [end])
  return <span className="lv-number">{elapsed(start,end ?? now)}</span>
}

function BenchmarkUpdates({id, update}:{id:string;update:(length:number)=>void}) {
  const length = chunks.use()[id]?.length ?? 0
  useEffect(() => { if (length) update(length) }, [id,length,update])
  return null
}

type Log = {scope:string; key:string; rows:Entry[]; failed?:boolean}
type JournalProps = {job:Job; project:string; revision:number}

// Job id and project are part of the component's React key. Reject late
// reads too, including a previous attempt of the same job. While mounted,
// only native progress markers and state changes trigger a fresh log read.
export default function Journal({job, project, revision}:JournalProps) {
  const [marker, setMarker] = useState(0)
  const [retry, setRetry] = useState(0)
  const [log, setLog] = useState<Log>()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [filters, setFilters] = useState(false)
  const filterId = useId()
  const scope = [project,job.id,job.status,job.attempt].join(':')
  const key = [scope,revision,retry,marker].join(':')
  useEffect(() => {
    let stale = false
    const valid = () => !stale && snapshot.get()?.project === project
    api<Entry[]>('job.events', {project,id:job.id}).then(rows => {
      if (valid()) setLog({scope,key,rows})
    }).catch(() => {
      if (valid()) setLog({scope,key,rows:[],failed:true})
    })
    return () => { stale = true }
  }, [key,scope,project,job.id])

  const loaded = log !== undefined && scope === log.scope
  const pending = key !== log?.key
  const rows = loaded ? log.rows : []
  const {states,start,end} = phases(rows,job.status)
  const latest = rows.at(-1)
  const updated = Math.max(timestamp(job.modified) ? job.modified : 0, latest && timestamp(latest.at) ? latest.at : 0)
  const available = [...new Set(rows.map(e => e.status))]
  const display = rows.map((row,i) => ({...row,i, label:statusLabel(row.status),text:eventText(job,row.info),date:stamp(row.at)}))
  const visible = display.filter(e => (!filter || filter === e.status) && matches(query,e.label,e.text,e.date)).reverse()
  const measuring = bench(job) && job.status === 'running'
  const step = measuring && latest?.status === 'running' && latest.info !== 'Avvio inferenza locale'
    ? eventText(job,latest.info) : ''
  function reset(){
    setFilter('')
    setQuery('')
  }
  function save() {
    if (!loaded || pending || log.failed || snapshot.get()?.project !== project) return
    // Save the complete visible event source, never prompts, filenames,
    // settings, messages or a continuously changing stream.
    const title = tr('Registro')+' · '+tr('Live View')+' · '+job.id.slice(0,8)
    const text = [
      '# '+title,
      statusLabel(job.status)+' · '+stamp(updated),
      tr('Priorità {priority} · Tentativo {attempt} di 3',{priority:job.priority,attempt:job.attempt}),
      ...display.map(e => e.date+' · '+e.label+' · '+e.text),
    ].join('\n\n')
    open('saveNote',{kind:'report',title,text})
  }

  return <>
    {measuring && <BenchmarkUpdates id={job.id} update={setMarker}/>}
    <section className="lv-phase" aria-label={tr('Fasi del lavoro')}>
      <ol className="lv-track">
        {states.slice(-5).map((state,i,tail) =>
          <li key={i} aria-current={i === tail.length-1 ? 'step' : undefined}>
            {(i > 0 || states.length > tail.length) && <ChevronRight size={14} aria-hidden/>}
            {statusLabel(state)}
          </li>)}
      </ol>
      {step && <p className="lv-marker" role="status">{step}</p>}
      <dl className="lv-times">
        <div><dt>{tr('Creato')}</dt><dd>{stamp(job.created)}</dd></div>
        {start != null && <div><dt>{tr('Tempo dell’ultimo tentativo')}</dt><dd><Clock key={start} start={start} end={end}/></dd></div>}
        <div><dt>{tr('Ultimo aggiornamento')}</dt><dd>{stamp(updated)}</dd></div>
      </dl>
    </section>
    <section className="lv-journal" aria-label={tr('Registro')} aria-busy={pending}>
      <div className="lv-between">
        <h3>{tr('Registro')}{loaded && !log.failed && <small> · {visible.length}/{rows.length}</small>}</h3>
        <div className="lv-actions">
          <Button className="small" aria-expanded={filters} aria-controls={filterId} onClick={() => {
            if (filters) reset()
            setFilters(!filters)
          }}><Filter size={15}/>{tr('Filtra')}</Button>
          <Button className="small" onClick={save} disabled={pending || !rows.length}
            hint={tr('Crea una nota con tutti gli eventi del lavoro.')}>
            <NotebookText size={16}/>{tr('Salva registro completo')}
          </Button>
        </div>
      </div>
      <div id={filterId} hidden={!filters}>
        <div className="lv-log-filters">
          <SearchBox value={query} onChange={setQuery} placeholder={tr('Cerca nel registro…')}/>
          <Select label={tr('Stato degli eventi')} value={filter} onChange={setFilter}
            items={[[ '',tr('Tutti gli stati')],...available.map(k => [k,statusLabel(k)] as [string,string])]}/>
        </div>
      </div>
      {!loaded ? <small>{tr('Lettura del registro…')}</small> : log.failed ?
        <div className="lv-between"><span role="alert">{tr('Registro non disponibile.')}</span>
          <Button onClick={() => setRetry(i=>i+1)}><RefreshCw size={16}/>{tr('Riprova')}</Button></div> :
        !rows.length ? <small>{tr('Nessun evento registrato.')}</small> :
        !visible.length ? <div className="lv-between"><small>{tr('Nessun risultato')}</small>
          <Button className="small" onClick={reset}>{tr('Azzera filtri')}</Button></div> :
        <ol className="lv-events" aria-label={tr('Eventi dal più recente')} tabIndex={0}>
          {visible.map(e => <li key={e.i}>
            <div className="lv-between"><strong>{e.label}</strong><small>{e.date}</small></div>
            <p>{e.text}</p>
          </li>)}
        </ol>}
    </section>
  </>
}
