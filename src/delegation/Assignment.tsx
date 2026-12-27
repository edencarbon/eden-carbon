import { modelNames } from '../model-library/labels'
import { useState } from 'react'
import { ChevronRight, Eye, Play } from 'lucide-react'
import { api, change, getProject, open, statusLabel, useStateData } from '../client'
import { chooseAgentModel } from '../agents-guide/modelVisit'
import type { Agent } from '../Agents'
import { localTitle, tr } from '../i18n'
import { Button, Dialog, Help, Row, Select } from '../ui'
import type { Job } from '../types'
import { canShare, ready, toggle } from './plan'
import type { Step, TeamJob, TeamUsage } from './plan'

type Props = {
  id: string; rev: number; step: Step; steps: Step[]
  agents: Agent[]; jobs: Map<string, TeamJob>
  label: (step: Step) => string; focus: (id: string) => void; refresh: () => void
}
type Request = { project: string; id: string; rev: number; step: string; note: string | null; shared: string[] }
type Review = { request: Request; digest: string; spec: Job['spec'] & {teamReserve?: number}
  priority: number; system: string; budget: TeamUsage | null }

export function Assignment({ id, rev, step, steps, agents, jobs, label, focus, refresh }: Props) {
  const s = useStateData()
  const [note, attach] = useState('')
  const [shared, share] = useState<string[]>([])
  const [review, show] = useState<Review>()
  const profile = agents.find(a => a.id === step.agent)
  const model = s.models.find(m => m.id === (profile?.model || s.settings.model))
  const notes = s.notes.filter(n => !n.excluded && !n.archived)
  const waiting = !ready(step, jobs)
  const paused = s.stopped || s.paused
  const allowed = !!profile && !!model && !waiting && (!note || notes.some(n => n.id === note))
  const inputs = steps.filter(x => step.needs.includes(x.id))
  const reviewedModel = s.models.find(m => m.id === review?.spec.settings.model)
  const privacy = tr('Solo testo locale. Nessun accesso a rete, strumenti o desktop.')

  async function preview() {
    const request = { project: s.project, id, rev, step: step.id, shared, note: note || null }
    const response = await api<Omit<Review, 'request'>>('delegation.preview', request)
    show({ request, ...response })
  }
  async function start() {
    if (!review || paused || !allowed) return
    await change('delegation.start', { ...review.request, digest: review.digest, consent: true })
    show(undefined)
    refresh()
  }

  return <section className="panel column">
    <div className="inline spread wrap">
      <h2>{label(step)}</h2>
      <small>{waiting ? tr('In attesa') : tr('Incarico pronto')}</small>
    </div>
    <p className="team-text">{step.task}</p>
    <div className="rows">
      <Row label={tr('Modello locale')}>{model && modelNames(s.models).get(model.id) || tr('Da scegliere')}</Row>
      <Row label={tr('Permessi')}>{privacy}</Row>
    </div>
    {!profile ? <p className="callout">{tr('Agente assente nel progetto')}</p> :
      !model && (profile.model ?
        <Button onClick={() => open('editAgent',profile)}>{tr('Modifica agente')}</Button> :
        <Button disabled={s.stopped} onClick={() => chooseAgentModel(s,true)}>{tr('Scegli modello')}</Button>)}
    {inputs.length > 0 && <div className="list">
      <h3>{tr('Risultati da condividere')} <Help topic={tr('Risultati da condividere')}
        text={tr('L’agente riceve solo i risultati selezionati. Leggi ogni testo prima di includerlo.')}/></h3>
      <small>{waiting ? tr('Attendi i lavori richiesti') :
        tr('L’agente riceve solo i risultati selezionati. Leggi ogni testo prima di includerlo.')}</small>
      {inputs.map(x => {
        const job = jobs.get(x.id)
        const selected = !!job && shared.includes(job.id)
        return job && canShare(job) ? <details key={x.id} className="team-settings">
          <summary>{label(x)} · {selected ? tr('Incluso nella richiesta') : tr('Escluso dalla richiesta')}</summary>
          <div className="list">
            <small>{x.task}</small>
            <pre className="team-text">{job.result.text}</pre>
            <label className="check"><input type="checkbox" checked={selected}
              onChange={() => share(toggle(shared, job.id))}/>{tr('Includi questo risultato')}</label>
          </div>
        </details> : <Button key={x.id} className="plain small" onClick={() => focus(x.id)}>
          {label(x)} · {job ? statusLabel(job.status) : tr('Apri incarico')}<ChevronRight size={16}/>
        </Button>
      })}
    </div>}
    {(notes.length > 0 || note) && <label>{tr('Nota facoltativa')}
      <Select label={tr('Nota facoltativa')} value={note} onChange={attach}
        items={[[ '', tr('Nessuna') ], ...notes.map(n => [n.id, n.title] as [string, string])]}/>
    </label>}
    <Button primary disabled={!allowed} onClick={preview}><Eye size={17}/>{tr('Anteprima incarico')}</Button>
    {review && <Dialog wide title={tr('Anteprima incarico')} onClose={() => show(undefined)} submit={start}
      footer={<><Button onClick={() => show(undefined)}>{tr('Annulla')}</Button>
        <Button type="submit" primary disabled={!allowed || !reviewedModel || paused}>
          <Play size={16}/>{tr('Conferma e avvia')}
        </Button></>}>
      <div className="rows">
        <Row label={tr('Progetto')}>{localTitle(getProject(s).name)}</Row>
        <Row label={tr('Agente')}>{label(step)}</Row>
        <Row label={tr('Modello locale')}>{reviewedModel && modelNames(s.models).get(reviewedModel.id) || tr('Da scegliere')}</Row>
        <Row label={tr('Risposta massima')}>{tr('{count} token', { count: review.spec.settings.limit })}</Row>
        {review.budget && review.spec.teamReserve != null && <>
          <Row label={tr('Disponibili in squadra')}>{tr('{count} token', { count: review.budget.remaining })}</Row>
          <Row label={tr('Riserva per questo incarico')}>{tr('{count} token', { count: review.spec.teamReserve })}</Row>
        </>}
        <Row label={tr('Priorità')}>{review.priority}</Row>
        <Row label={tr('Permessi')}>{privacy}</Row>
      </div>
      {review.budget && <small>{tr('La coda prenota i token alla conferma. Il motore controlla il testo esatto prima di generare.')}</small>}
      <small>{tr('La coda conserva una copia del testo approvato. Le modifiche successive alle note non cambiano la richiesta.')}</small>
      <h3>{tr('Istruzioni')}</h3>
      <pre className="team-text">{review.system}</pre>
      <h3>{tr('Testo per il modello')}</h3>
      <pre className="team-text">{review.spec.prompt}</pre>
      {paused && <p role="status">{tr('Riprendi la coda prima di iniziare')}</p>}
    </Dialog>}
  </section>
}
