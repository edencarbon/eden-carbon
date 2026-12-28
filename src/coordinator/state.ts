import type {State} from '../types'
import {validGoal} from '../noca/plan.ts'
import {fits} from '../launch/intent.ts'
import {bytes} from '../routines/plan.ts'
import {sensitive} from '../routines/saved.ts'
import type {Destination} from './plan'

export type Choice=Destination|'auto'|'a01'
type Suggestion={destination:Destination;agent:string}
export type Draft={goal:string;choice:Choice}

export function scopeKey(s:Pick<State,'profile'|'project'|'chat'|'personalProfile'|'portable'|'restored'>) {
  return JSON.stringify([s.profile.id,s.project,s.chat,!!s.personalProfile,!!s.portable,!!s.restored])
}

// A coordinator can stay available while the user checks a component or
// returns from a draft. It never keeps chat history, files, service IDs,
// approval tickets or a second conversation's proposal.
export function createNotebook(){
  let owner:string|undefined
  let epoch=0
  let saved:Draft|undefined
  return {
    epoch:()=>epoch,
    visit(key?:string){
      if(owner!==key){saved=undefined;epoch++}
      owner=key
    },
    read(key:string){return owner===key && saved ? {...saved}:undefined},
    save(key:string,{goal,choice}:Draft,source=epoch){
      if(source!==epoch)return
      owner=key
      saved=goal.trim()&&!draftIssue('chat',goal.trim(),false)?{goal,choice}:undefined
    }
  }
}

export function pickRoute(suggestion:Suggestion,choice:Choice,managed:boolean,gguf:boolean):Suggestion {
  const {destination,agent}=suggestion
  if(choice==='a01'||(choice==='auto'&&destination==='plan'&&managed&&!gguf))
    return {destination:'delegate',agent:'A01'}
  return {destination:choice==='auto'?destination:choice,agent}
}

export function draftIssue(destination:Destination,text:string,managed:boolean){
  if(text.length>20000)return 'Bozza troppo lunga'
  if(/^\s*\/[\p{L}\d_-]+(?:\s|$)/u.test(text))return 'Descrivi il risultato desiderato senza iniziare con un comando.'
  if(sensitive(text)||sensitive(text.normalize('NFKC')))return 'Rimuovi eventuali credenziali o caratteri di controllo prima di continuare.'
  if(destination==='noca-plan'&&!validGoal(text))return 'Usa un obiettivo di massimo 1.024 byte senza credenziali.'
  if((destination==='image'||destination==='video')&&!fits(destination,text))return 'Riduci il prompt a 700 caratteri.'
  if(destination==='plan'&&!fits('automations',text))return 'Riduci l’obiettivo a 8.000 byte.'
  if((destination==='team'||destination==='delegate'&&managed)&&bytes(text)>4000)
    return 'Riduci l’obiettivo della squadra a 4.000 byte.'
  return ''
}
