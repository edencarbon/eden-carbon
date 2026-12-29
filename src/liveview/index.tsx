import {useEffect, useId, useRef, useState} from 'react'
import {Activity, ArrowRight, CircleAlert, Clock3, History, Layers, ListFilter, Monitor, Pause, Play, RefreshCw, Square} from 'lucide-react'
import {change, chunks, getProject, go, open, refresh, snapshot, statusLabel, useStateData} from '../client'
import {localTitle, regional, tr} from '../i18n'
import type {Job, State} from '../types'
import {Button, Empty, SearchBox} from '../ui'
import {actions, allowedNow, bench, canRepeat, excerpt, group, groups, linked, matches, move, ordered} from './jobs'
import type {Group, JobAction} from './jobs'
import Journal from './Journal'
import {BlindArena,blindRound} from './BlindArena'
import './live.css'

type Props = {agentName:(job:Job)=>string}
const icons = {active:Activity,queued:Clock3,attention:CircleAlert,history:History}
const filters = {active:'In corso',queued:'In coda',attention:'Da gestire',history:'Storico',all:'Tutti'} as const
const resultReady = (job:Job) => ['done','approval'].includes(job.status)

function label(job:Job,agentName:Props['agentName']) {
  if (job.kind === 'routine') return tr('Automazioni') + ' · ' + agentName(job)
  if (job.kind === 'agent') return agentName(job)
  if (job.kind === 'flow') return tr('Flusso')
  if (job.kind === 'arena') return tr('Arena')
  if (bench(job)) return tr('Benchmark')
  return tr('Chat')
}

function Controls({job,s}:{job:Job; s:State}) {
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const allowed = actions(job,s.stopped)
  const repeatable = canRepeat(job)
  const last = job.attempt >= 3 && repeatable
  const blocked = repeatable && ['draft','paused','interrupted','error'].includes(job.status)
  async function act(action:JobAction) {
    if (lock.current) return
    if (!allowedNow(s,job,snapshot.get(),action)) throw Error(tr('Il lavoro è cambiato. Controlla lo stato.'))
    lock.current = true
    setBusy(true)
    try { await change('job.action',{project:s.project,id:job.id,action}) }
    finally { lock.current = false; setBusy(false) }
  }
  return <div className="lv-controls">
    <div className="lv-actions">
      {allowed.includes('start') && <Button primary disabled={busy} onClick={() => act('start')}>
        <Play size={16}/>{job.status === 'draft' ? tr('Avvia') : job.status === 'error' ? tr('Riprova') : tr('Riprendi')}
      </Button>}
      {allowed.includes('pause') && <Button disabled={busy} onClick={() => act('pause')}><Pause size={16}/>{tr('Pausa')}</Button>}
      {allowed.includes('cancel') && <Button disabled={busy} onClick={() => act('cancel')}><Square size={15}/>{tr('Interrompi')}</Button>}
      <Button primary={job.status === 'approval'} onClick={() => go('agents',job.id)}>
        {job.status === 'approval' ? tr('Esamina anteprima') : tr('Dettagli lavoro')}<ArrowRight size={16}/>
      </Button>
    </div>
    {job.chatDeleted ? <small>{tr('Chat eliminata')}</small> :
      blocked && last ? <small>{tr('Limite tentativi raggiunto')}</small> :
      blocked && s.stopped ? <small>{tr('Riabilita le richieste')}</small> :
      last && job.status === 'running' ? <small>{tr('Ultimo tentativo. Dopo una pausa dovrai creare un nuovo lavoro.')}</small> :
      allowed.includes('start') && job.attempt > 0 ? <small>{tr('La ripresa ripete la richiesta salvata.')}</small> :
      linked(job) && job.status === 'running' ? <small>{tr('Il servizio può continuare anche se interrompi la ricezione.')}</small> : null}
  </div>
}

function TextPreview({job,s,stream=''}:{job:Job; s:State; stream?:string}) {
  const {tail,clipped} = excerpt(job,stream,s.messages)
  if (!tail) return job.status === 'running' && !bench(job) ?
    <small>{job.attempt === 1 ? tr('Nessun testo ricevuto in questa vista.') :
      tr('Per i nuovi tentativi il testo compare solo a lavoro concluso.')}</small> : null
  return <details className="lv-preview">
    <summary>{job.status === 'running' ? tr('Testo in arrivo') : tr('Estratto del risultato')}{clipped && ' · '+tr('Parte finale')}</summary>
    <pre tabIndex={0} aria-live="off" dir="auto">{tail}</pre>
  </details>
}

function Stream({job,s}:{job:Job; s:State}) {
  return <TextPreview job={job} s={s} stream={chunks.use()[job.id]}/>
}

function Detail({job,s,revision,agentName}:{job:Job; s:State; revision:number} & Props) {
  const round = blindRound(s,job)
  if (round) return <div className="lv-head"><BlindArena s={s} job={job} round={round}/></div>
  const metrics = resultReady(job) && job.result?.metrics || undefined
  const model = linked(job) ? undefined : s.models.find(m => m.id === job.spec?.settings?.model)?.name
  const environment = linked(job) ? tr('Tramite connettore') : tr('Ambiente locale')
  const advanced = s.profile.mode === 'advanced'
  const StateIcon = icons[group(job.status)]
  return <>
    <div className="lv-head">
      <div className="lv-between">
        <small>{label(job,agentName)} · {environment}</small>
        <span className="lv-state" role="status"><StateIcon size={16} aria-hidden/>{statusLabel(job.status)}</span>
      </div>
      <h2>{job.title}</h2>
      {advanced && <div className="lv-meta">
        {model && <span>{model}</span>}
        {metrics?.backend && <span>{metrics.backend}</span>}
        <span>{tr('Priorità {priority} · Tentativo {attempt} di 3',{priority:job.priority,attempt:job.attempt})}</span>
        {typeof metrics?.duration === 'number' && Number.isFinite(metrics.duration) && metrics.duration >= 0 &&
          <span>{tr('Durata misurata')} · {metrics.duration.toLocaleString(regional())} ms</span>}
        {typeof metrics?.output === 'number' && Number.isFinite(metrics.output) && metrics.output >= 0 &&
          <span>{tr('Output')} · {tr('{count} token',{count:metrics.output.toLocaleString(regional())})}
            {metrics.estimated && ' · '+tr('Stima')}</span>}
      </div>}
      {job.status === 'error' && job.result?.error && <p className="lv-error">{tr(job.result.error)}</p>}
      <Controls job={job} s={s}/>
      {job.status === 'running' && !bench(job) ? <Stream job={job} s={s}/> :
        resultReady(job) ? <TextPreview job={job} s={s}/> : null}
    </div>
    <Journal project={s.project} job={job} revision={revision}/>
  </>
}

function ProjectJobs({s,agentName}:{s:State} & Props) {
  const jobs = ordered(s.jobs)
  const [id, select] = useState(jobs[0]?.id ?? '')
  const [query, search] = useState('')
  const [filter, show] = useState<'all' | Group>('all')
  const [revision, bump] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const detail = useRef<HTMLElement>(null)
  const uid = useId()
  const selected = jobs.find(j=>j.id === id)
  const current = jobs.find(j=>group(j.status) === 'active')
  const title = (job:Job) => blindRound(s,job)?.title ?? job.title
  const visible = jobs.filter(j => (filter === 'all' || filter === group(j.status)) &&
    matches(query, title(j), label(j,agentName), statusLabel(j.status)))
  const index = visible.findIndex(j=>j.id === id)
  const itemId = (key:string) => uid+'-job-'+key
  function reset() {
    search('')
    show('all')
  }
  function reveal(target:string) {
    reset()
    select(target)
  }
  const first = jobs[0]?.id
  useEffect(() => {
    if (!id && first) select(first)
  }, [first,id])
  useEffect(() => {
    // Scroll only the roster. A priority change must never pull the user
    // away from the focused event log or another control on the page.
    const host = list.current, row = host?.children[index]
    if (!host || !row) return
    const box = host.getBoundingClientRect(), item = row.getBoundingClientRect()
    if (item.top < box.top) host.scrollTop += item.top - box.top
    else if (item.bottom > box.bottom) host.scrollTop += item.bottom - box.bottom
  }, [index,id])
  async function reload() {
    await refresh()
    bump(x=>x+1)
  }

  return <section className="lv" aria-label={tr('Live View')}>
    <header className="lv-between lv-top">
      <div className="lv-project">
        <Activity size={21} aria-hidden/>
        <strong>{localTitle(getProject(s).name)}</strong>
        <small>{tr('Monitora l’output dei lavori autorizzati senza catturare il desktop.')}</small>
      </div>
      <div className="lv-actions">
        <Button className="small" onClick={()=>go('desktop','screens')}><Monitor size={16}/>{tr('Schermi')}</Button>
        {s.managedInstalled&&<Button className="small" onClick={()=>go('agents','parallel:history')}>
          <Layers size={16}/>{tr('Risposte Basalt')}
        </Button>}
        {current && current.id !== id && <Button className="small" onClick={()=>reveal(current.id)}>
          <Activity size={16}/>{tr('Mostra lavoro attivo')}
        </Button>}
        <Button className="small" onClick={reload}><RefreshCw size={15}/>{tr('Aggiorna')}</Button>
        <Button className="small lv-global" disabled={s.stopped}
          hint={tr('Ferma il motore, annulla le richieste in coda e mette in pausa i trasferimenti. Riabilita manualmente le attività.')}
          onClick={()=>change('global',{action:'stop'},'Arresto globale attivo')}>
          <Square size={15}/>{s.stopped ? tr('Arresto globale attivo') : tr('Arresta tutto')}
        </Button>
      </div>
    </header>
    {!jobs.length ? <div className="panel"><Empty icon={Activity} title={tr('Nessun lavoro assegnato')}
      action={<Button primary onClick={()=>open('delegate')}>{tr('Nuovo lavoro')}</Button>}>
      {tr('Crea una bozza oppure avvia una conversazione nel progetto.')}
    </Empty></div> : <div className="lv-board">
      <section className="panel lv-queue">
        <div className="lv-between"><h2>{tr('Coda del progetto')}</h2><small>{visible.length}/{jobs.length}</small></div>
        <div className="lv-groups" role="group" aria-label={tr('Filtra per stato')}>
          {(['all',...groups] as const).map(k=><Button key={k} className="small"
            aria-pressed={filter === k} onClick={()=>show(k)}>
            {tr(filters[k])}<span>{k === 'all' ? jobs.length : jobs.filter(j=>group(j.status)===k).length}</span>
          </Button>)}
        </div>
        <SearchBox value={query} onChange={search} placeholder={tr('Filtra lavori e agenti…')}/>
        {selected && index < 0 && <Button className="small" onClick={reset}>{tr('Mostra selezione e azzera filtri')}</Button>}
        {!visible.length ? <Empty icon={ListFilter} title={tr('Nessun risultato')}
          action={<Button onClick={reset}>{tr('Azzera filtri')}</Button>}/> :
        <div className="lv-list" role="listbox" aria-label={tr('Lavori')} tabIndex={0} ref={list}
          aria-describedby={uid+'-keys'} aria-controls={uid+'-detail'}
          aria-activedescendant={index >= 0 ? itemId(id) : undefined}
          onKeyDown={e => {
            if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
            if (e.key === 'Enter' && index >= 0) {
              e.preventDefault()
              detail.current?.focus()
              return
            }
            const next = move(e.key,index,visible.length)
            if (next >= 0) {
              e.preventDefault()
              select(visible[next].id)
            }
          }}>
          {visible.map(j => {
            const Icon = icons[group(j.status)]
            return <div className="lv-option" role="option" key={j.id} id={itemId(j.id)}
              aria-selected={j.id === id} onClick={()=>{
                select(j.id)
                list.current?.focus({preventScroll:true})
              }}>
              <span className="lv-between"><strong><Icon size={15} aria-hidden/>{statusLabel(j.status)}</strong>
                <span>{label(j,agentName)}</span></span>
              <span className="lv-title">{title(j)}</span>
            </div>
          })}
        </div>}
        <small id={uid+'-keys'}>{tr('↑ e ↓ selezionano. Invio apre i dettagli.')}</small>
        {jobs.length >= 150 && <small>{tr('Sono visibili solo gli ultimi 150 lavori del progetto.')}</small>}
      </section>
      <section className="panel lv-detail" ref={detail} id={uid+'-detail'} tabIndex={-1} aria-label={tr('Dettagli lavoro')}>
        {selected ? <Detail key={selected.id} s={s} job={selected} agentName={agentName} revision={revision}/> :
          <Empty icon={ListFilter} title={tr('Seleziona un lavoro')}>{tr('Il lavoro precedente non è più in elenco.')}</Empty>}
        <Button className="small plain lv-return" onClick={()=>list.current?.focus()} disabled={!visible.length}>
          {tr('Torna alla coda')}
        </Button>
      </section>
    </div>}
  </section>
}

export default function LiveView(props:Props) {
  const s = useStateData()
  return <ProjectJobs key={s.project} s={s} {...props}/>
}
