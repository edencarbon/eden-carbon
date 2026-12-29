import {useEffect, useRef, useState} from 'react'
import {ArrowRight, Check, Copy, FileText, History, RefreshCw, Square} from 'lucide-react'
import {api, date, fail, go, refresh, snapshot, statusLabel} from '../client'
import {regional, tr} from '../i18n'
import type {State} from '../types'
import {Button, Empty, Select} from '../ui'
import {completed, historyPage, linkStep, reuse, roles, routineOwner, running} from './plan'
import type {Plan, Run} from './plan'
import {exitRoutine} from './leave'
import {StepDraft} from '../toolbridge'
import Proposal from './planner/Proposal'
import {isProposalRun} from './planner/logic'
import type {Suggestions} from './planner/selection'

export function role(agent:string, name:string) {
  const match = roles.find(([id])=>id===agent)
  return match ? tr(match[1]) : name
}
export const tokens = (n:number) => tr('{count} token',{count:n.toLocaleString(regional())})
export const message = (error:unknown) => tr(error instanceof Error ? error.message : String(error))

const stateName = (status:string) => status === 'waiting' ? tr('In attesa') :
  status === 'skipped' ? tr('Saltato') : statusLabel(status)
const caption = (run:Run) => [date(run.created),isProposalRun(run) ? tr('Suggerimenti IA') : '',statusLabel(run.status),
  Array.from(run.goal.replace(/\s+/g,' ')).slice(0,55).join('')].filter(Boolean).join(' · ')
type HistoryProps = {s:State; requested?:string; requestedJob?:string; onReuse:(plan:Plan)=>void; dirty:boolean; disabled:boolean; planner:Suggestions}
type List = {runs:Run[]; requested?:string; error?:string}
type Result = {revision:string; run?:Run; error?:string}

function Execution({s,summary,requestedJob,onReuse,reload,revision,dirty,disabled,planner}:HistoryProps & {
  summary:Run; reload:()=>void; revision:number
}) {
  const [detail, setDetail] = useState<Result>()
  const [step, inspect] = useState<number|undefined>(()=>linkStep(summary,requestedJob))
  const [stopping, setStopping] = useState(false)
  const [failure, setFailure] = useState('')
  const stopLock = useRef(false)
  const advanced = s.profile.mode === 'advanced'
  const {id,project} = summary
  const owner = routineOwner(s)
  const key = [id,project,summary.modified,summary.status,revision,
    ...summary.steps.map(row=>row.status)].join('/')
  useEffect(()=>{
    let stale = false
    const here = () => !stale && routineOwner(snapshot.get())===owner
    api<Run[]>('routine.list',{project,id}).then(items=>{
      if (!here()) return
      const result = items.find(row=>row.project===project && row.id===id)
      setDetail(result ? {revision:key,run:result} : {revision:key,error:tr('Esecuzione non disponibile.')})
    }).catch(error=>{ if(here()) setDetail({revision:key,error:message(error)}) })
    return ()=>{ stale = true }
  },[project,id,key,owner])

  const full = detail?.revision === key ? detail : undefined
  const run = full?.run ?? summary
  const done = completed(run)
  const proposal = planner.editor.request?.id===id || isProposalRun(summary) || isProposalRun(run)
  const active = run.steps.findIndex(row=>['error','running','queued','cancelled','interrupted'].includes(row.status))
  const index = step ?? (requestedJob ? -1 : active >= 0 ? active : Math.max(0,done-1))
  const selected = run.steps[index]
  const saved = run.noteId && s.notes.find(n=>n.id===run.noteId && !n.archived)
  async function stop() {
    if (stopLock.current || !running(run) || routineOwner(snapshot.get())!==owner) return
    stopLock.current = true
    setStopping(true)
    setFailure('')
    try {
      await api('routine.stop',{project,id})
      if (routineOwner(snapshot.get())===owner) void refresh().catch(fail)
    } catch (error) {
      stopLock.current = false
      setStopping(false)
      setFailure(message(error))
    } finally {
      if (routineOwner(snapshot.get())===owner) reload()
    }
  }

  return <article className="rt-run">
    <div className="rt-line">
      <strong className="rt-badge" role="status">{statusLabel(run.status)}</strong>
      <small>{date(run.modified)}</small>
    </div>
    <p className="rt-goal" dir="auto" tabIndex={0}>{run.goal}</p>
    {proposal ? <strong>{tr('Suggerimenti IA')}</strong> : <div className="rt-progress">
      <span>{tr('Passaggi completati')}</span>
      <b>{done} / {run.steps.length}</b>
      <progress value={done} max={run.steps.length} aria-label={tr('Passaggi completati')}/>
    </div>}
    <small>{tr('Consumo della routine')} · {tokens(run.used)} / {tokens(run.budget)}{run.estimated && ' · '+tr('Stima')}</small>
    {running(run) && <Button className="rt-stop" disabled={stopping} onClick={stop}>
      <Square size={15}/>{stopping ? tr('Interruzione in corso') : proposal ? tr('Interrompi proposta') : tr('Interrompi routine')}
    </Button>}
    {failure && <div role="alert" className="callout">{failure}</div>}
    {run.error && <div role="alert" className="callout">{tr(run.error)}</div>}
    {proposal ? !full ? <small>{tr('Lettura dei risultati…')}</small> :
      full.error ? <div role="alert" className="callout">{full.error}</div> :
      <Proposal run={run} id={id} disabled={disabled} planner={planner}/> : <>
    {run.note && <small><FileText size={14} aria-hidden/> {tr('Nota di partenza')} · {run.note.title} · v{run.note.rev}</small>}
    {index<0 && <small role="status">{tr('Il passaggio richiesto non è disponibile. Scegline un altro.')}</small>}
    <ol className="rt-list" aria-label={tr('Risultati per passaggio')}>
      {run.steps.map((row,i)=><li key={i}>
        <Button className="rt-result" aria-pressed={index===i} onClick={()=>inspect(i)}>
          <span className="rt-index">{i+1}</span><strong>{role(row.agent,row.name)}</strong>
          <span>{row.status==='done' && <Check size={14} aria-hidden/>}{stateName(row.status)}</span>
        </Button>
      </li>)}
    </ol>
    {selected && <section className="rt-readout" aria-label={tr('Passaggio {n}',{n:index+1})}>
      <div className="rt-line">
        <h3>{tr('Passaggio {n}',{n:index+1})}</h3>
        {advanced && <small>{selected.modelName} · {tokens(selected.used)}</small>}
      </div>
      <p dir="auto">{selected.task}</p>
      {selected.error && selected.error !== run.error && <div className="callout">{tr(selected.error)}</div>}
      {!full ? <small>{tr('Lettura dei risultati…')}</small> :
        full.error ? <div role="alert" className="callout">{full.error}</div> :
        selected.text ? <>
          <pre className="rt-text" tabIndex={0} dir="auto">{selected.text}</pre>
          {full.run && <StepDraft run={full.run} index={index} dirty={dirty} disabled={disabled}/>}
        </> : <small>{stateName(selected.status)}</small>}
    </section>}
    {saved ? <Button primary onClick={()=>exitRoutine(()=>go('library',saved.id))}><FileText size={17}/>{tr('Apri nota')}<ArrowRight size={16}/></Button> :
      run.noteId && <small>{tr('La nota creata non è più disponibile.')}</small>}
    <Button disabled={disabled} onClick={()=>onReuse(reuse(run))}><Copy size={16}/>{tr('Riutilizza piano')}</Button>
    <small>{tr('Riprendi obiettivo e passaggi. Seleziona di nuovo la nota e il salvataggio.')}</small>
    </>}
  </article>
}

export default function RunHistory({s,requested,requestedJob,onReuse,dirty,disabled,planner,unavailableLink,onLocated}:HistoryProps & {
  unavailableLink:boolean; onLocated:()=>void
}) {
  const [selected, select] = useState(requested ?? '')
  const [list, setList] = useState<List>()
  const [revision, tick] = useState(0)
  const project = s.project
  const owner = routineOwner(s)
  // The worker already publishes a snapshot at job transitions. No timer
  // polls the service and no routine is launched by this read-only effect.
  const signature = s.jobs.filter(j=>j.kind==='routine').map(j=>j.id+'.'+j.status).join('/')
  useEffect(()=>{ if (requested) select(requested) },[requested,planner.locate])
  useEffect(()=>{
    let stale = false
    const here = () => !stale && routineOwner(snapshot.get())===owner
    api<Run[]>('routine.list',{project}).then(async items=>{
      if (!here()) return
      const runs = await historyPage(project,requested,items,id=>api<Run[]>('routine.list',{project,id}))
      if (here()) setList({runs,requested})
    }).catch(error=>{
      if (here()) setList(prev=>({runs:prev?.runs ?? [],requested,error:message(error)}))
    })
    return ()=>{ stale = true }
  },[project,signature,revision,requested,s.notes.length,owner])
  const runs = list?.runs ?? []
  const tracked = runs.find(row=>row.id===planner.editor.request?.id)
  const report = planner.seen
  useEffect(()=>{ if (tracked) report(tracked.id,tracked.status) },[tracked,report])
  // An expired job link must never display a different run by default.
  const focus = selected ? runs.find(r=>r.id===selected) : unavailableLink ? undefined : runs[0]
  const ready = !!list && list.requested===requested
  useEffect(()=>{
    if (ready && (requested || unavailableLink)) onLocated()
  },[ready,requested,unavailableLink,planner.locate,onLocated])
  const reload = () => tick(n=>n+1)
  return <section className="panel rt-history">
    <header className="rt-line">
      <h2><History size={21} aria-hidden/>{tr('Esecuzioni recenti')}</h2>
      <Button className="icon" label={tr('Aggiorna esecuzioni')} onClick={reload}><RefreshCw size={17}/></Button>
    </header>
    {list?.error && <div className="callout" role="alert">{list.error}</div>}
    {!ready ? <small>{tr('Lettura del registro…')}</small> :
      !runs.length && (requested || unavailableLink) ? <small role="status">{tr('Esecuzione non disponibile.')}</small> :
      !runs.length ? !list?.error && <Empty icon={History} title={tr('Nessuna routine avviata')}>
        {tr('Qui seguirai i passaggi e potrai riutilizzare i piani di questo progetto.')}
      </Empty> : <>
        <Select label={tr('Esecuzioni recenti')} value={focus?.id ?? ''}
          items={[...(!focus ? [['',tr('Scegli un’esecuzione')]] as [string,string][] : []),
            ...runs.map(r=>[r.id,caption(r)] as [string,string])]}
          onChange={select}/>
        {focus ? <Execution key={focus.id} requestedJob={focus.id===requested ? requestedJob : undefined} s={s} onReuse={onReuse} summary={focus} reload={reload} revision={revision} dirty={dirty} disabled={disabled} planner={planner}/> :
          <small role="status">{tr(selected || unavailableLink ? 'Esecuzione non disponibile.' : 'Scegli un’esecuzione')}</small>}
      </>}
  </section>
}
