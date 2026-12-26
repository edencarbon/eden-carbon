import {useMemo, useRef, useState} from 'react'
import {ArrowRight, Sparkles} from 'lucide-react'
import {snapshot, statusLabel} from '../../client'
import {tr} from '../../i18n'
import {Button, Dialog} from '../../ui'
import {roles, running} from '../plan'
import type {Run, Plan} from '../plan'
import {adopted, candidate, conflict} from './selection'
import type {Request, Suggestions} from './selection'
import './proposal.css'

const caution = 'I modelli piccoli possono proporre passaggi incompleti o errati. Rivedili prima di usarli.'
export const privacy = 'Nessuna nota o cronologia allegata. Il modello locale usa l’obiettivo e le istruzioni mostrate in anteprima.'

export function Ask({request,busy,blocked,reason,ask,locate,undo}:{
  request?:Request; busy:boolean; blocked:boolean; reason:string
  ask:()=>Promise<void>; locate:()=>void; undo?:()=>void
}) {
  const waiting = !!request && (!request.status || request.status==='queued' || request.status==='running')
  return <section className="rt-ask">
    <div className="rt-line">
      {waiting ? <>
        <strong role="status">{tr('Preparazione della proposta…')}</strong>
        <Button className="small" onClick={locate}>{tr('Segui o interrompi')}<ArrowRight size={15}/></Button>
      </> : <>
        <Button className="small" disabled={busy || blocked || !!reason} hint={reason || undefined} onClick={ask}>
          <Sparkles size={16}/>{tr('Suggerisci passaggi con l’IA locale')}
        </Button>
        {undo && <Button className="small" disabled={busy} onClick={undo}>{tr('Ripristina i passaggi precedenti')}</Button>}
      </>}
    </div>
    <small>{reason || (undo ? tr('Bozza modificabile. Per avviarla, controlla il piano e conferma una nuova esecuzione.') : tr(privacy))}</small>
  </section>
}

type Opened = {edition:number; run:string; text:string; goal:string; modified:number}
export default function Proposal({run,id,planner,disabled}:{
  run:Run; id:string; planner:Suggestions; disabled:boolean
}) {
  const [opened, open] = useState<Opened>()
  const [checked, check] = useState(false)
  const lock = useRef(false)
  const {editor} = planner
  const result = useMemo<{plan?:Plan;error?:string}>(()=>{
    if (run.status!=='done') return {}
    try { return {plan:candidate(run,editor.project,id)} }
    catch (error) { return {error:tr(error instanceof Error ? error.message : String(error))} }
  },[run,id,editor.project])
  const plan = result.plan
  const changed = conflict(editor,run)
  const allowed = !!plan && !changed && !disabled
  const current = opened && allowed && opened.edition===editor.edition &&
    opened.run===run.id && opened.goal===run.goal && opened.modified===run.modified && opened.text===run.steps[0]?.text
  function review() {
    if (!allowed) return
    check(false)
    open({edition:editor.edition,run:run.id,text:run.steps[0].text,goal:run.goal,modified:run.modified})
  }
  function apply() {
    if (!checked || !current || !opened || lock.current || snapshot.get()?.project!==editor.project) return
    const next = adopted(editor,run,id,opened.edition,checked)
    lock.current = true
    try {
      planner.applied(next,id)
      open(undefined)
      check(false)
    } finally { lock.current = false }
  }
  if (running(run)) return <div className="rt-readout" role="status">
    <strong>{statusLabel(run.status)}</strong>
    <small>{tr('Il coordinatore prepara i suggerimenti. Il piano corrente rimane invariato.')}</small>
  </div>
  if (run.status!=='done') return <small>{tr('Nessuna modifica al piano. Puoi riprovare o scrivere i passaggi a mano.')}</small>
  if (!plan) return <div className="rt-readout">
    <p role="alert">{result.error || tr('La proposta non è disponibile per questo piano.')}</p>
    <small>{tr(caution)}</small>
  </div>
  return <div className="rt-readout">
    <h3>{tr('Passaggi suggeriti')} · {plan.steps.length}</h3>
    <p>{plan.steps.map(step=>tr(roles.find(([agent])=>agent===step.agent)?.[1] || 'Agente')).join(' → ')}</p>
    {changed && <small role="status">{tr(changed)}</small>}
    <Button primary disabled={!allowed} onClick={review}>{tr('Rivedi suggerimenti')}<ArrowRight size={16}/></Button>
    {opened && <Dialog wide title={tr('Rivedi suggerimenti')} onClose={()=>open(undefined)} submit={apply}
      footer={<><Button onClick={()=>open(undefined)}>{tr('Mantieni il piano attuale')}</Button>
        <Button primary type="submit" disabled={!checked || !current}>{tr('Usa come bozza')}</Button></>}>
      {!current ? <div role="alert" className="callout">{tr('La proposta non è disponibile per questo piano.')}</div> :
        <div className="rt-review">
          <strong>{tr('Obiettivo')}</strong>
          <pre className="rt-text" dir="auto" tabIndex={0}>{plan.goal}</pre>
          <p>{tr(caution)}</p>
          {plan.steps.map((step,i)=><section className="rt-inspect" key={i}>
            <h3><span className="rt-index">{i+1}</span>{tr(roles.find(([agent])=>agent===step.agent)?.[1] || 'Agente')}</h3>
            <p dir="auto">{step.task}</p>
          </section>)}
          <small>{tr('Sostituisci i passaggi in una nuova bozza. Potrai modificarli e selezionare di nuovo la nota. I modelli salvati restano invariati.')}</small>
          <label className="check"><input type="checkbox" checked={checked} onChange={e=>check(e.target.checked)}/>
            {tr('Ho verificato i passaggi e voglio inserirli senza avviare la routine.')}
          </label>
        </div>}
    </Dialog>}
  </div>
}
