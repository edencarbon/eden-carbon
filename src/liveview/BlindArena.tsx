import {ArrowRight, Play, Square} from 'lucide-react'
import {change, go, snapshot, statusLabel} from '../client'
import {tr} from '../i18n'
import type {Job, State} from '../types'
import {Button} from '../ui'
import {actions} from './jobs'

type BlindRound = {title:string; room?:string}

// Match the API activity view. A missing room or a job outside that room's
// roster is not evidence that the comparison has been revealed.
export function blindRound(s:State, job:Job):BlindRound|undefined {
  if (job.kind !== 'arena') return
  const room = s.objects.find(o => o.kind === 'arena' && o.id === job.parent)
  const members = room?.data?.jobs
  const index = Array.isArray(members) ? members.indexOf(job.id) : -1
  if (index >= 0 && room?.data?.revealed === true) return
  if (index < 0 || index >= 12) return {title:'Model Arena'}
  return {title:'Model Arena · '+String.fromCharCode(65+index), room:room?.id}
}

// Both job panels use this view instead of mounting the event log, stream,
// connector-specific controls or export actions for an anonymous answer.
export function BlindArena({s,job,round}:{s:State; job:Job; round:BlindRound}) {
  const allowed = actions(job,s.stopped)
  function act(action:'cancel'|'start'|'stopRound') {
    const state = snapshot.get()
    const target = state?.jobs.find(row => row.id === job.id)
    if (!state || state.project !== s.project || state.profile.id !== s.profile.id ||
        !target || target.kind !== 'arena' || target.parent !== job.parent) {
      throw Error(tr('Il lavoro è cambiato. Controlla lo stato.'))
    }
    // The native queue accepts cancellation of starting jobs at room level.
    if (action === 'stopRound') {
      if (!round.room || blindRound(state,target)?.room !== round.room)
        throw Error(tr('Il lavoro è cambiato. Controlla lo stato.'))
      return change('arena.cancel',{project:s.project,id:round.room})
    }
    if (!actions(target,state.stopped).includes(action) ||
        (action === 'start' && (target.status !== 'paused' || target.attempt !== job.attempt))) {
      throw Error(tr('Il lavoro è cambiato. Controlla lo stato.'))
    }
    return change('job.action',{project:s.project,id:job.id,action})
  }
  return <>
    <div className="inline spread wrap"><h2>{round.title}</h2><small role="status">{statusLabel(job.status)}</small></div>
    <strong>{tr('Confronto cieco')}</strong>
    <small>{tr('I nomi, le prestazioni e i dettagli degli errori restano nascosti finché non riveli i modelli in Arena.')}</small>
    <div className="actions wrap">
      {allowed.includes('cancel') && <Button onClick={()=>act('cancel')}><Square size={15}/>{tr('Interrompi')}</Button>}
      {job.status==='starting' && round.room && <Button onClick={()=>act('stopRound')}>
        <Square size={15}/>{tr('Ferma confronto')}
      </Button>}
      {job.status==='paused' && allowed.includes('start') && <Button onClick={()=>act('start')}><Play size={15}/>{tr('Riprendi')}</Button>}
      <Button primary onClick={()=>go('arena',round.room)}>{tr(round.room?'Apri confronto':'Arena')}<ArrowRight size={15}/></Button>
    </div>
  </>
}
