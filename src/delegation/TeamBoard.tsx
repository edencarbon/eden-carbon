import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Check, ChevronRight, Copy, ListTree, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { api, change, listObjects, statusLabel, useStateData } from '../client'
import { tr } from '../i18n'
import { Button, Help, Select } from '../ui'
import type { Job, ObjectRow } from '../types'
import type { Agent } from '../Agents'
import { blocked, enabled, newPlan, newStep, outline, ready, removable, toggle } from './plan'
import type { Plan, Step, TeamJob } from './plan'
import { Assignment } from './Assignment'
import { BudgetField, BudgetSummary } from './TeamBudget'
import type { TeamUsage } from './plan'
import './team.css'

type Props = { agents: Agent[]; panel: (job: Job) => ReactNode }
type Draft = { id?: string; rev?: number; name: string; data: Plan }
type History = { key: string; rows: TeamJob[]; budget?: TeamUsage | null; error?: string }
type Label = (step: Step) => string

const fresh = (budget: number): Draft => ({ name: '', data: newPlan(tr, budget) })
const agentName = (profile: Agent) => profile.rev ? profile.name : tr(profile.name)

function EditStep({ steps, step, agents, label, update, remove, advanced }: {
  steps: Step[]; step: Step; agents: Agent[]; label: Label
  update: (patch: Partial<Step>) => void; remove: () => void; advanced: boolean
}) {
  const parents = blocked(steps, step.id, 'parent')
  const cycles = blocked(steps, step.id, 'needs')
  const profile = agents.find(a => a.id === step.agent)
  const allowed = removable(steps, step)
  return <section className="panel column">
    <div className="inline spread wrap"><h2>{tr('Incarico')}</h2>
      {step.parent && <Button disabled={!allowed} onClick={remove}
        hint={allowed ? tr('Rimuovi') : tr('Prima riassegna i collaboratori e scollega le dipendenze.')}>
        <Trash2 size={16}/>{tr('Rimuovi')}
      </Button>}
    </div>
    <label>{tr('Agente')}
      <Select label={tr('Agente')} value={step.agent}
        items={[...(!profile ? [[step.agent, tr('Agente assente nel progetto')] as [string,string]] : []),
          ...agents.map(a => [a.id, agentName(a)] as [string,string])]}
        onChange={agent => update({ agent })}/>
    </label>
    {profile && <small>{profile.rev ? profile.instructions : tr(profile.instructions)}</small>}
    <label>{tr('Responsabilità')}
      <textarea rows={3} maxLength={3000} value={step.task} onChange={e => update({ task: e.target.value })}/>
    </label>
    <details className="team-settings" open={advanced}>
      <summary>{tr('Dipendenze')} · {step.needs.length}</summary>
      <div className="list">
        <small>{tr('La gerarchia indica chi coordina. Le dipendenze indicano quali lavori attendere.')}</small>
        {step.parent && <label>{tr('Risponde a')}
          <Select label={tr('Risponde a')} value={step.parent} onChange={parent => update({ parent })}
            items={steps.filter(x => !parents.has(x.id)).map(x => [x.id, label(x)])}/>
        </label>}
        <label>{tr('Priorità')}
          <Select value={String(step.priority)} label={tr('Priorità')}
            items={[[ '3', tr('Bassa') ], [ '5', tr('Normale') ], [ '8', tr('Alta') ]]}
            onChange={v => update({ priority: Number(v) as Step['priority'] })}/>
        </label>
        <fieldset className="team-options"><legend>{tr('Attendi il completamento di')}</legend>
          {steps.length === 1 && <small>{tr('Nessuna dipendenza')}</small>}
          {steps.filter(x => x.id !== step.id).map(x => <label className="check" key={x.id}>
            <input type="checkbox" disabled={cycles.has(x.id)} checked={step.needs.includes(x.id)}
              onChange={() => update({ needs: toggle(step.needs, x.id) })}/>
            {label(x)} {cycles.has(x.id) && <small>· {tr('Creerebbe un ciclo')}</small>}
          </label>)}
        </fieldset>
      </div>
    </details>
  </section>
}

function firstAvailable(plan: Plan, jobs: Map<string, TeamJob>) {
  return plan.steps.find(s => ready(s, jobs)) || plan.steps[0]
}

export default function TeamBoard({ agents, panel }: Props) {
  const s = useStateData()
  const teams = listObjects<Plan>(s, 'delegation')
  const create = () => fresh(s.settings.budget)
  const [picked, pick] = useState(teams[0]?.id || '')
  const team: ObjectRow<Plan> | undefined = teams.find(t => t.id === picked)
  const [draft, edit] = useState<Draft | null>(() => teams.length ? null : create())
  const active = draft || team
  const [target, focus] = useState('')
  const [history, setHistory] = useState<History>()
  const [tick, reload] = useState(0)
  const [saving, saveBusy] = useState(false)
  const plan = active?.data
  const step = plan?.steps.find(x => x.id === target) || plan?.steps[0]
  const id = active?.id, rev = active?.rev
  // A new child in an unsaved edit has no server-side row yet. Read the
  // existing coordinator for its status list until the new revision is saved.
  const savedStep = team?.data.steps.find(x => x.id === step?.id) || team?.data.steps[0]
  const key = [s.project, id, rev, savedStep?.id].join('/')
  const advanced = s.profile.mode === 'advanced'

  // The main snapshot only holds the most recent 150 jobs. A selected team
  // must still find older results and must never suggest running them again.
  useEffect(() => {
    // Saving refreshes the snapshot before the draft is replaced. Do not
    // request the old revision while the new plan is already in storage.
    if (!id || !savedStep || saving) return
    let stale = false
    api<{jobs: TeamJob[]; budget: TeamUsage | null}>('delegation.jobs', {
      project: s.project, id, rev, step: savedStep.id, usage: true
    }).then(({jobs, budget}) => { if (!stale) setHistory({ key, rows: jobs, budget }) })
      .catch(error => { if (!stale) setHistory({ key, rows: [], error: String(error) }) })
    return () => { stale = true }
  }, [key, s.jobs, tick, saving])

  const changeTeam = (value: string) => { pick(value); focus(''); edit(null) }
  if (!active || !plan || !step) return <div className="actions wrap">
    {teams.length > 0 && <Button onClick={() => changeTeam(teams[0].id)}>{tr('Riapri squadra')}</Button>}
    <Button onClick={() => edit(create())}>{tr('Nuova squadra')}</Button>
  </div>

  const current = history?.key === key ? history : undefined
  const waiting = !!id && !current
  const jobs = new Map((current?.rows || []).map(job => [job.spec.step, job]))
  const job = jobs.get(step.id)
  const progress = [...jobs.values()].filter(j => j.status === 'done').length
  const names = new Map(agents.map(a => [a.id, agentName(a)]))
  const number = new Map(plan.steps.map((x, i) => [x.id, i + 1]))
  const label: Label = x => number.get(x.id) + ' · ' + (names.get(x.agent) || tr('Agente assente nel progetto'))
  const { steps } = plan
  const setPlan = (patch: Partial<Plan>) => edit({ ...active, data: { ...plan, ...patch } })
  const update = (patch: Partial<Step>) => setPlan({ steps: steps.map(x => x.id === step.id ? { ...x, ...patch } : x) })
  function add() {
    const child = newStep(step!.id, 'A02')
    setPlan({ steps: [...steps, child] })
    focus(child.id)
  }
  async function save() {
    if (!draft || saving) return
    saveBusy(true)
    try {
      const name = draft.name.trim() || draft.data.goal.trim().split(/\r?\n/)[0].slice(0, 48)
      const result = await change<{ id: string }>('object.save', {
        project: s.project, kind: 'delegation', id: draft.id, rev: draft.rev, name, data: draft.data,
      }, 'Piano salvato')
      changeTeam(result.id)
      focus(draft.id && step && jobs.get(step.id)?.status === 'paused'
        ? step.id : firstAvailable(draft.data, jobs).id)
    } finally { saveBusy(false) }
  }
  const locked = !!job || !!current?.error || waiting
  const minimum = jobs.size ? team?.data.teamBudget ?? 1 : 1
  // Recorded steps are locked and use the settings saved with their job.
  // Copies have no job history, so every step in a copy still needs a profile.
  const canSave = enabled(plan) && steps.every(x => jobs.has(x.id) || names.has(x.agent)) && !current?.error
    && (plan.teamBudget === undefined || plan.teamBudget >= minimum)
  const copy = () => edit({ name: tr('{name} · copia', { name: active.name }).slice(0, 48),
    data: { ...plan, teamBudget: plan.teamBudget ?? s.settings.budget } })
  const next = firstAvailable(plan, jobs)
  return <div className="team-board">
    <section className="panel team-goal">
      <div className="inline spread wrap">
        <div className="inline"><ListTree size={21}/><h2>{tr('Squadra')}</h2>
          <Help topic={tr('Squadra')} text={tr('Salva il piano, scegli un incarico pronto e controlla il testo. Ogni avvio richiede conferma. La ripresa rigenera la risposta.')}/>
        </div>
        {draft ? <div className="actions wrap">
          {team && <Button disabled={saving} onClick={() => changeTeam(team.id)}>{tr('Annulla')}</Button>}
          {id && <Button disabled={saving} onClick={copy}><Copy size={16}/>{tr('Crea copia')}</Button>}
          <Button primary disabled={!canSave || waiting || saving} onClick={save}><Check size={17}/>{tr('Salva piano')}</Button>
        </div> : <div className="actions wrap">
          <Button onClick={() => { edit(create()); focus('') }}><Plus size={16}/>{tr('Nuova squadra')}</Button>
          <Button onClick={copy}><Copy size={16}/>{tr('Crea copia')}</Button>
          <Button disabled={waiting || !!current?.error} onClick={() => edit(active)}>{tr('Modifica')}</Button>
          <Button className="icon" label={tr('Aggiorna')} onClick={() => reload(tick + 1)}><RefreshCw size={17}/></Button>
        </div>}
      </div>
      {draft ? <>
        <div className="team-fields">
          <label>{tr('Nome della squadra')}
            <input maxLength={48} value={draft.name} disabled={saving} placeholder={tr('Usa la prima riga dell’obiettivo')}
              onChange={e => edit({ ...draft, name: e.target.value })}/>
          </label>
          <label>{tr('Obiettivo comune')}
            <textarea rows={2} maxLength={8000} disabled={saving || waiting || !!jobs.size || !!current?.error} value={plan.goal}
              onChange={e => setPlan({ goal: e.target.value })} placeholder={tr('Quale risultato vuoi ottenere?')}/>
          </label>
        </div>
        <BudgetField value={plan.teamBudget} minimum={minimum} started={!!jobs.size}
          disabled={saving || waiting || !!current?.error} initial={s.settings.budget}
          update={teamBudget => setPlan({ teamBudget })}/>
        <small>{jobs.size ? tr('Per cambiare l’obiettivo o un incarico già avviato, crea una copia.') :
          tr('Bozza non salvata. Completa l’obiettivo e le responsabilità prima di uscire.')}</small>
      </> : <>
        <div className="team-fields"><Select label={tr('Squadra')} value={picked} items={teams.map(t => [t.id, t.name])} onChange={changeTeam}/>
          <p className="team-text">{plan.goal}</p>
        </div>
        {current && !current.error && <BudgetSummary usage={current.budget}
          output={s.settings.limit} edit={() => edit(active)}/>}
        {current && !current.error && <div className="inline wrap spread">
          <small role="status">{tr('{done} incarichi completati su {total}', { done: progress, total: steps.length })}</small>
          {next.id !== step.id && ready(next, jobs) && <Button className="plain small" onClick={() => focus(next.id)}>
            {tr('Incarico pronto')} · {label(next)}<ChevronRight size={16}/>
          </Button>}
        </div>}
      </>}
    </section>
    {current?.error && <div className="callout" role="alert">{tr(current.error)}</div>}
    <div className="team-layout">
      <section className="panel team-tree" aria-label={tr('Gerarchia')}>
        <div className="inline spread wrap"><h3>{tr('Gerarchia')}</h3>
          {draft && <Button className="small" disabled={saving} onClick={add}><Plus size={15}/>{tr('Aggiungi collaboratore')}</Button>}
        </div>
        <ol>{outline(steps).map(({ step: x, depth }) => {
          const record = jobs.get(x.id)
          const status = waiting || current?.error ? '…' : record ? statusLabel(record.status) :
            draft ? tr('Bozza') : ready(x, jobs) ? tr('Incarico pronto') : tr('In attesa')
          return <li key={x.id} style={{ paddingInlineStart: Math.min(depth, 5) * 0.85 + 'rem' }}>
            <Button className={'team-branch' + (depth ? ' member' : '')} aria-pressed={x.id === step.id}
              disabled={saving} onClick={() => focus(x.id)}>
              <span className="inline spread wrap"><strong>{label(x)}</strong><small>{status}</small></span>
              <span className="team-task">{x.task || tr('Aggiungi una responsabilità')}</span>
              {(x.parent || x.needs.length > 0) && <small className="team-links">
                {x.parent && <span>{tr('Risponde a')} {number.get(x.parent)}</span>}
                {!!x.needs.length && <span>{tr('Dipendenze')} · {x.needs.map(n => number.get(n)).join(', ')}</span>}
              </small>}
            </Button>
          </li>
        })}</ol>
      </section>
      {waiting ? <p role="status">{tr('Lettura del registro…')}</p> : current?.error ? null :
        draft && !locked ? <fieldset className="team-edit" disabled={saving}>
          <EditStep steps={steps} step={step} agents={agents} label={label} update={update} advanced={advanced}
            remove={() => { setPlan({ steps: steps.filter(x => x.id !== step.id) }); focus(step.parent) }}/>
        </fieldset> : job ? <div className="list">
          <strong>{label(step)} · {step.task}</strong>
          <details className="team-settings"><summary>{tr('Testo approvato')}</summary>
            <pre className="team-text">{job.spec.prompt}</pre>
          </details>
          {panel(job)}
        </div> : id && rev ? <Assignment key={key} id={id} rev={rev} step={step} steps={steps}
          jobs={jobs} agents={agents} label={label} focus={focus} refresh={() => reload(x => x + 1)}/> : null}
    </div>
  </div>
}
