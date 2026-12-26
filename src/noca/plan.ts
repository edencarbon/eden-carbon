import type {BasaltLink} from '../noca-state'
import {validTicket,validModelId} from '../noca-state.ts'
import {sensitive} from '../routines/saved.ts'

export type PlanPreview={
  ticket:string;expires:number;alias:'noca/planning';model:string;port:number;borrow:boolean;
  goal:string;locale:string;instructions:string;maxTokens:768;timeoutSeconds:30
}
export type PlanResult={
  text:string;alias:'noca/planning';model:string;port:number;elapsedMs:number;truncated:boolean
}
export const byteLength=(value:string)=>new TextEncoder().encode(value).length
const fields=(value:unknown,count:number)=>!!value && typeof value==='object' &&
  !Array.isArray(value) && Object.keys(value).length===count
const usable=(text:string,max:number)=>typeof text==='string' && text.length<=max &&
  !!text.trim() && byteLength(text)<=max && !/[\r\uD800-\uDFFF]/u.test(text) && !sensitive(text)
const validLink=(link:BasaltLink)=>link.connected===true&&typeof link.borrow==='boolean'&&
  Number.isSafeInteger(link.port)&&link.port>=1024&&link.port<=65535&&![8080,8090].includes(link.port)&&
  validModelId(link.model)

export const validGoal=(text:string)=>usable(text,1024)&&text===text.trim()

export function matchesPlan(value:PlanPreview,bridge:BasaltLink,goal:string,locale:string,now:number) {
  return fields(value,11)&&validLink(bridge)&&validTicket(value.ticket)&&Number.isSafeInteger(value.expires)&&
    value.expires>now&&value.expires-now<=120000&&value.alias==='noca/planning'&&
    value.model===bridge.model&&value.port===bridge.port&&value.borrow===bridge.borrow&&
    value.locale===locale&&['it','en','fr','de','es'].includes(locale)&&
    value.goal===goal&&validGoal(goal)&&usable(value.instructions,1024)&&
    value.maxTokens===768&&value.timeoutSeconds===30
}

export function matchesAnswer(value:PlanResult,offer:PlanPreview) {
  return fields(value,6)&&value.alias==='noca/planning'&&value.model===offer.model&&value.port===offer.port&&
    typeof value.truncated==='boolean'&&Number.isSafeInteger(value.elapsedMs)&&
    value.elapsedMs>=0&&value.elapsedMs<=30000&&usable(value.text,6144)&&
    !/<(?:\/?think|tool_call|\|tool|analysis|reasoning|function_call)/i.test(value.text)
}
