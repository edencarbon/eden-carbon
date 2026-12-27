import { api, current, route, stopping } from '../../client'
import type { State } from '../../types'

export const slots = [1,2,3,4,5,6,7,8]
export const isSlot = (value:unknown):value is number =>
  typeof value === 'number' && slots.includes(value)

export type Status = {available:boolean; installed:boolean; busy:boolean; running:number[]}
export type Scope = Pick<State,'project'|'chat'> & {profile:string; location:'noca'|'components'}
export type Request = {action:'prepare'|'stopAll'} | {action:'start'|'stop'; slot:number}
export type Input =
  | {type:'click'; x:number; y:number; button:1|3}
  | {type:'drag'; x:number; y:number; toX:number; toY:number}
  | {type:'scroll'; x:number; y:number; direction:1|-1}
  | {type:'key'; key:string}
  | {type:'text'; text:string}

export function valid(scope:Scope) {
  const s = current()
  return !!s && !document.hidden && !stopping.get() && !s.stopped && !s.paused && !s.profile.offline &&
    s.project===scope.project && s.chat===scope.chat && s.profile.id===scope.profile && route.get().view===scope.location
}

// The webview never accepts a host, arbitrary command, display path or file.
// Only an ephemeral grant returned by this scope may address a desktop.
export function call<T>(scope:Scope, method:'status'|Request['action']|'open'|'close'|'frame'|'arm'|'disarm'|'input', fields:Record<string,unknown>={}) {
  if(method!=='close'&&method!=='disarm'&&!valid(scope))return Promise.reject(Error())
  return api<T>('noca.screens.'+method,{project:scope.project,chat:scope.chat,...fields})
}

export function checked(value:Status) {
  if(!value||typeof value.available!=='boolean'||typeof value.installed!=='boolean'||typeof value.busy!=='boolean'||
    !Array.isArray(value.running)||value.running.length>8||!value.running.every(isSlot)||
    new Set(value.running).size!==value.running.length||(!value.installed||!value.available)&&value.running.length)
    throw Error()
  return {...value,running:[...value.running].sort((a,b)=>a-b)}
}

export function coordinates(el:HTMLElement,clientX:number,clientY:number) {
  const {left,top,width,height}=el.getBoundingClientRect()
  const x=Math.floor((clientX-left)*1024/width), y=Math.floor((clientY-top)*640/height)
  return x>=0&&x<1024&&y>=0&&y<640 ? {x,y} : undefined
}
