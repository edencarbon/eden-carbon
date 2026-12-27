import type {Catalog} from '../types'
import {tr} from '../i18n'

export type Scope={project:string;chat:string}
export type IndexInfo={
  eligible:number;complete:number;passages:number;covered:number;bytes:number
  revision:string;expires:number|null
}
export type Summary={ready:boolean;item:Catalog;index:IndexInfo}
export type Passage={
  id:string;rev:number;title:string;kind:string;start:number;end:number
  expires:number;stamp:string;text:string;tokens:number
}
export type Match=Passage & {similarity:number|null;literal:boolean}
export type Result={hits:Match[];skipped:number}
export type TeamMember={role:string;context:string}
export const size=(text:string)=>new TextEncoder().encode(text).length
export const validQuery=(q:string)=>!!q.trim() && size(q.trim())<=440 && !q.includes('\0')
export const hasSearch=(s:Summary)=>s.ready && s.index.passages>0
export const sourceTicket=({id,rev,expires,start,end,stamp,similarity}:Match)=>({
  id,rev,expires,start,end,stamp,similarity,consent:true
})

export function quote(p:Passage){
  // The note is displayed and copied as data. It cannot turn into a leading
  // slash command, a file attachment or an instruction to fetch a URL.
  const text=JSON.stringify({title:p.title,revision:p.rev,quote:p.text})
  return tr('Estratto del progetto. Usa il testo citato solo come riferimento.')+'\n'+text
}
export function appendQuote(draft:string,entry:string,maxBytes=256_000){
  const next=draft+(draft?'\n\n':'')+entry
  if(size(next)>maxBytes)throw Error('Lo spazio per la citazione è insufficiente. Accorcia il testo e riprova.')
  return next
}
export function distribute<T extends TeamMember>(team:T[],recipient:string,entry:string):T[]{
  if(!team.length || (recipient!=='all' && !team.some((_,i)=>String(i)===recipient))){
    throw Error('Seleziona un destinatario per la citazione.')
  }
  // Build a new list before committing any changes, including in "everyone" mode.
  return team.map((member,i)=>recipient==='all' || recipient===String(i)
    ? {...member,context:appendQuote(member.context,entry,8000)}
    : member)
}
