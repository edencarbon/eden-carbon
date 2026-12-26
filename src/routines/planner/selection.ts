import type {Plan, Run} from '../plan'
import {bytes} from '../plan.ts'
import {sensitive} from '../saved.ts'
import {isProposalRun, parseProposal} from './logic.ts'

export type Request = {id:string; project:string; goal:string; edition:number; status?:Run['status']}
export type Editor = {project:string; goal:string; edition:number; blocked:boolean; request?:Request}
export type Suggestions = {
  editor:Editor
  applied:(plan:Plan,id:string)=>void
  seen:(id:string,status:Run['status'])=>void
  locate:number
}

export function identified(run:Run, project:string, selected:string) {
  return !!selected && !!project && run.id===selected && run.project===project && isProposalRun(run) &&
    typeof run.goal==='string' && !!run.goal.trim() && bytes(run.goal)<=8000 && !sensitive(run.goal)
}

export function candidate(run:Run, project:string, selected:string):Plan {
  if (!identified(run,project,selected) || run.status!=='done' || run.error ||
      run.steps.length!==1 || run.steps[0].status!=='done' || run.steps[0].error) {
    throw Error('La proposta non è disponibile per questo piano.')
  }
  const steps = parseProposal(run.steps[0].text)
  return {project,goal:run.goal,steps:steps.map(({agent,task})=>({agent,task})),note:null,saveNote:false}
}

// For a request just issued, an edit invalidates the response even if the
// user changed a different step or typed the original goal back in. An older
// proposal can be reviewed from history in a blank or matching editor.
export function conflict(editor:Editor, run:Run) {
  const request = editor.request
  if (editor.blocked || editor.project!==run.project) return 'La proposta non è disponibile per questo piano.'
  if (request?.id===run.id && (request.edition!==editor.edition || request.project!==run.project || request.goal!==run.goal)) {
    return 'Hai modificato il piano durante la richiesta. Chiedi una nuova proposta.'
  }
  if (editor.goal.trim() && editor.goal.trim()!==run.goal) {
    return 'Obiettivo diverso. Per usare questa proposta, svuota il campo obiettivo o inserisci quello mostrato qui.'
  }
  return ''
}

export function adopted(editor:Editor, run:Run, selected:string, edition:number, approved:boolean) {
  if (!approved || editor.edition!==edition || conflict(editor,run)) throw Error('La proposta non è disponibile per questo piano.')
  return candidate(run,editor.project,selected)
}
