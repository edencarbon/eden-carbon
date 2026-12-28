import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {Activity as Pulse, ArrowRight, ChevronDown, Layers, ListChecks, Package, RefreshCw} from 'lucide-react'
import {api, confirmAction, date, go, notify, refresh, route, snapshot, statusLabel} from '../client'
import {continuity} from '../continuity/session'
import {tr} from '../i18n'
import {timestamp} from '../liveview/jobs'
import type {State as Parallel} from '../parallel/model'
import type {Run} from '../routines/plan'
import {setupTarget} from '../setup/SetupAction'
import {sameScope} from '../setup/plan'
import {useSetup, type SetupState} from '../setup/service'
import type {State} from '../types'
import {Button} from '../ui'
import {activityScope, jobLink, recentJobs, routineProgress, teamLink, teamSummary, type Link} from './activity-state'
import './activity.css'

// Only summary requests, only while expanded. Keep previous reads out of the
// next revision, including when a project or chat changes before IPC returns.
function useSummary<T>(key:string, read:()=>Promise<T>):{pending?:boolean; data?:T; error?:boolean} {
  const [result,set] = useState<{key:string; data?:T; error?:boolean}>()
  useEffect(()=>{
    if (!key) {set(undefined); return}
    let active = true
    void Promise.resolve().then(async()=>{
      if (!active) return
      try {
        const data = await read()
        if (active) set({key,data})
      } catch {
        if (active) set({key,error:true})
      }
    })
    return ()=>{active=false}
  },[key])
  return key && result?.key === key ? result : {pending:!!key}
}

function setupStatus({finished,stopping,work}:SetupState) {
  if (finished) return statusLabel(finished === 'success' ? 'done' : 'error')
  if (stopping) return tr('Interruzione in corso')
  if (work.phase === 'download') return tr('Download')
  if (work.phase === 'install') return tr('Configurazione in corso')
  if (work.phase === 'agent') return tr('Preparazione e verifica dell’agente…')
  if (work.phase === 'desktops') return tr('Preparazione dei desktop in corso…')
  if (work.phase === 'launch') return tr('Avvio')
  return tr('Verifica in corso')
}

function Results({s}:{s:State}) {
  const page = route.use()
  const scope = activityScope(s)
  const task = useSetup()
  const setup = task && sameScope(s,task.plan.scope) ? task : undefined
  const pendingLaunch = !!setup && !setup.finished && setup.plan.extras?.launch !== undefined
  const [version,bump] = useState(0)
  const {project,chat} = s
  const jobs = recentJobs(s.jobs)
  const routines = jobs.filter(j=>j.kind === 'routine' && j.parent)
  const revision = routines.map(j=>[j.id,j.parent,j.status,j.modified])
  const plans = useSummary(routines.length ? JSON.stringify([version,revision]) : '',async()=>{
    const runs = await api<Run[]>('routine.list',{project,chat})
    return routineProgress(project,routines,runs)
  })
  const basalt = useSummary(s.managedInstalled ? JSON.stringify([version,s.connection?.id]) : '',async()=>{
    const state = await api<Parallel>('parallel.state',{project,chat})
    const summary = teamSummary(s,state)
    if (!summary && (state.active || state.history.length)) throw Error('activity.changed')
    return summary
  })
  const busy = plans.pending || basalt.pending
  const failed = plans.error || basalt.error
  const team = basalt.data
  const latest = useRef<{setup?:SetupState; pendingLaunch:boolean} | null>(null)
  useLayoutEffect(()=>{
    latest.current = {setup,pendingLaunch}
    return ()=>{latest.current=null}
  },[setup,pendingLaunch])

  function follow(resolve:(current:State)=>Link|undefined) {
    const leave = ()=>{
      const current = snapshot.get()
      if (!latest.current || latest.current.pendingLaunch || !current ||
          route.get() !== page || activityScope(current) !== scope) return
      const to = resolve(current)
      if (!to) return notify('Il lavoro è cambiato. Controlla lo stato.',true)
      go(to.view,to.target)
    }
    // go already protects automation drafts and parked setup trips. Other
    // editors keep local drafts that are lost when their page is unmounted.
    const editor = ['studio','canvas','nodes','research','library'].includes(page.view) ||
      page.view === 'agents' && (page.target === 'team' || page.target?.startsWith('parallel'))
    if (editor && !continuity.current()) {
      confirmAction(tr('Aprire l’attività?'),tr('Le modifiche non salvate in questa pagina potrebbero andare perse.'),tr('Apri'),leave)
    } else leave()
  }

  function row(kind:'setup'|'routine'|'job'|'basalt', id:string, title:string, status:string,
    detail:string, resolve:(current:State)=>Link|undefined) {
    const Icon = kind === 'setup' ? Package : kind === 'basalt' ? Layers : kind === 'routine' ? ListChecks : Pulse
    return <li key={kind + id}>
      <Button className="plain ca-link" data-coord-result={kind} disabled={pendingLaunch} onClick={()=>follow(resolve)}>
        <Icon size={16} aria-hidden/>
        <span className="ca-description">
          <bdi>{title}</bdi>
          <small>{[status,detail].filter(Boolean).join(' · ')}</small>
        </span>
        <ArrowRight size={15} aria-hidden/>
      </Button>
    </li>
  }

  return <div className="ca-results">
    {pendingLaunch && <small>{tr('Attendi la fine dell’avvio prima di cambiare pagina.')}</small>}
    <ul>
      {setup && row('setup',setup.plan.code,setup.plan.name,setupStatus(setup),
        !setup.finished && setup.work.phase === 'download' && setup.work.total > 0
          ? setup.work.ready+' / '+setup.work.total+' '+tr('file') : tr('Componenti'),
        ()=>latest.current?.setup?.plan === setup.plan
          ? {view:'components',target:setupTarget(setup.plan.code)} : undefined)}
      {jobs.map(item=>{
        const routine = item.kind === 'routine' && !!item.parent
        const progress = plans.data?.get(item.id)
        const status = progress?.status ?? item.status
        const label = routine && status === 'interrupted' ? tr('Interrotto') : statusLabel(status)
        const extra = progress ? tr('Passaggi completati')+' '+progress.done+' / '+progress.total :
          timestamp(item.modified) ? date(item.modified) : ''
        return row(routine ? 'routine' : 'job',item.id,item.title || tr('Lavoro'),
          routine && !progress ? tr('Stato del passaggio')+' · '+label : label,
          extra,current=>jobLink(current,scope,item,page.view))
      })}
      {team && row('basalt',team.id,tr('Risposte Basalt'),
        team.status === 'interrupted' ? tr('Interrotto') : statusLabel(team.status === 'failed' ? 'error' : team.status),
        tr('Risposte completate')+' '+team.done+' / '+team.total+(timestamp(team.updated) ? ' · '+date(team.updated) : ''),
        current=>teamLink(current,scope,team))}
    </ul>
    {busy ? <small role="status">{tr('Verifica in corso')}</small> :
      failed ? <small role="status">{tr('Alcuni dati delle attività non sono disponibili. Riprova.')}</small> :
      !setup && !team && !jobs.length ? <small>{tr('Nessuna attività recente nel progetto.')}</small> :
      team?.status === 'running' ? <small>{tr('Premi Aggiorna per vedere i progressi della squadra Basalt.')}</small> : null}
    <div className="ca-links">
      <Button className="plain small" disabled={pendingLaunch} onClick={()=>follow(()=>({view:'agents',target:'live'}))}>
        {tr('Live View')} <ArrowRight size={14} aria-hidden/>
      </Button>
      <Button className="small" disabled={busy} onClick={async()=>{
        await refresh()
        if (latest.current) bump(v=>v+1)
      }}><RefreshCw size={14} aria-hidden/>{tr('Aggiorna')}</Button>
    </div>
  </div>
}

function Section({s}:{s:State}) {
  const [expanded,setExpanded] = useState(false)
  const details=useRef<HTMLDetailsElement>(null)
  useLayoutEffect(()=>{
    // Reveal the expanded rows in the dialog itself. Avoid moving the
    // underlying page or jumping again when a live counter changes.
    const element=details.current
    const scroll=element?.closest<HTMLElement>('.dialogbody')
    if(!expanded||!element||!scroll)return
    const box=element.getBoundingClientRect(), viewport=scroll.getBoundingClientRect()
    if(box.bottom>viewport.bottom||box.top<viewport.top)
      scroll.scrollTop+=box.top-viewport.top-8
  },[expanded])
  return <details ref={details} className="coord-activity" onToggle={event=>setExpanded(event.currentTarget.open)}>
    <summary><Pulse size={16} aria-hidden/>{tr('Attività del progetto')}<ChevronDown size={16} aria-hidden/></summary>
    {expanded && <Results s={s}/>}
  </details>
}

export function Activity({s}:{s:State}) {
  if (!s.profile.id || !s.project || !s.chat) return null
  return <Section key={activityScope(s)} s={s}/>
}
