// The native service chooses the folder and owns the model set. Paths are for
// display only. Never return one in an IPC argument, toast, console or log.
export type Action = 'move' | 'return'
export type Model = {id:string; name:string; bytes:number}
export type Group = {id:string; folder:string; ids:string[]; count:number; bytes:number}
export type Entry = Group & {state:'copying'|'active'|'retained'}
export type Moving = {id:string; action:Action; phase:'copy'|'verify'|'commit'; done:number; total:number}
export type Status = {record:Entry|null; running:Moving|null}
export type Review = Group & {
  action:Action; ticket:string; expiresIn:600; required:number; free:number|null; fits:boolean
}
export type Result = Omit<Group,'ids'> & {action:Action}
export type Offer = {kind:'verify'; item:Review; expires:number} | {kind:'forget'; item:Entry}
export type Environment = {
  project:string; profile:string; models:readonly Model[]; stopped:boolean; paused:boolean
  transfer:boolean; job:boolean; engine:boolean; scanning:boolean
}
export type Task = Action|'forget'
export const unavailable = 'Rileggi lo stato delle cartelle prima di continuare.'
export const expired = 'Anteprima scaduta. Rivedi la destinazione.'
export const changed = 'I dati sono cambiati. Apri una nuova anteprima.'
export const insufficient = 'Lo spazio disponibile è insufficiente o non verificabile.'
export const lowerBound = 1024
export const limit = 1024
const mib = 1024 * 1024
const upperBound = 256 * 1024 * mib

const positive = (n:number) => Number.isSafeInteger(n) && n>0
const path = (v:string) => typeof v==='string' && v.length>0 && v.length<=16384 &&
  !/[\u0000-\u001f\u007f-\u009f]/.test(v)
export const token = (s:string) => typeof s==='string' && /^[a-f0-9]{32}$/.test(s)
const hash = (s:string) => typeof s==='string' && /^[a-f0-9]{64}$/.test(s)
export const visible = (s:string) => s.replace(/[\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g,
  char=>'[U+'+char.charCodeAt(0).toString(16).toUpperCase().padStart(4,'0')+']')

function group(g:Group) {
  return !!g && token(g.id) && path(g.folder) && positive(g.count) && g.count<=limit &&
    positive(g.bytes) && g.bytes>=g.count*lowerBound && g.bytes<=g.count*upperBound &&
    Array.isArray(g.ids) && g.ids.length===g.count && g.ids.every(hash) && new Set(g.ids).size===g.count
}

// For a short interval before the journal transaction, a fresh copy may
// already be running without a record. During commit, either record can win.
export function validStatus(s:Status) {
  if (!s || s.record!==null && (!group(s.record) || !['copying','active','retained'].includes(s.record.state))) return false
  const p=s.running
  if (p===null) return true
  if (!p || !token(p.id) || !['move','return'].includes(p.action) ||
      !['copy','verify','commit'].includes(p.phase) || !Number.isSafeInteger(p.done) ||
      !positive(p.total) || p.done<0 || p.done>p.total || p.phase==='commit' && p.done!==p.total ||
      p.action==='return' && p.phase==='copy') return false
  if (!s.record) return p.action==='move' && p.phase==='copy' && p.done===0
  const before=p.action==='move'?'copying':'active'
  const after=p.action==='move'?'active':'retained'
  return s.record.id===p.id && (s.record.state===before || (p.phase==='commit' && s.record.state===after)) &&
    p.total===s.record.bytes*(p.action==='move'?2:1)
}
export function task(s:Status):Task|undefined {
  if (s.running) return
  return !s.record ? 'move' : s.record.state==='active' ? 'return' : 'forget'
}
export function blocked(env:Environment,kind:Task) {
  if (env.scanning) return 'Attendi la fine del controllo dello spazio.'
  if (env.stopped || env.paused) return 'Riattiva le attività per gestire le cartelle.'
  if (kind==='forget') return ''
  if (kind==='move' && !env.models.length) return 'Nessun modello locale installato'
  if (kind==='move' && env.models.length>limit) return 'Sono supportati fino a 1.024 GGUF per profilo.'
  if (env.engine) return 'Prima libera il modello dalla memoria in Sistema.'
  if (env.transfer || env.job) return 'Attendi la fine dei lavori e dei download attivi.'
  return ''
}

export function sameSet(a:Group,b:Group) {
  return a.id===b.id && a.count===b.count && a.bytes===b.bytes && a.ids.every((id,i)=>b.ids[i]===id)
}
function installed(r:Review,rows:readonly Model[]) {
  // A return must also work if more models have since been installed.
  if (r.action==='move' && rows.length!==r.count) return false
  const catalog=new Map(rows.map(row=>[row.id,row.bytes]))
  let total=0
  for (const id of r.ids) {
    const n=catalog.get(id)
    if (n===undefined || !positive(n) || n<lowerBound || n>upperBound) return false
    total+=n
  }
  return total===r.bytes
}

export function validReview(r:Review,s:Status,models:readonly Model[]) {
  if (!group(r) || !token(r.ticket) || r.expiresIn!==600 || r.action!==task(s) ||
      r.free!==null && (!Number.isSafeInteger(r.free) || r.free<0) || !installed(r,models)) return false
  if (r.action==='move') {
    return !s.record && r.required===r.bytes+32*mib && r.fits===(r.free!==null && r.free>=r.required)
  }
  return r.action==='return' && r.fits===true && r.required===0 && !!s.record && sameSet(r,s.record)
}
export function issue(offer:Offer,state:Status,env:Environment,now:number) {
  if (offer.kind==='forget') {
    const current=state.record
    return current && task(state)==='forget' && current.state===offer.item.state &&
      current.folder===offer.item.folder && sameSet(offer.item,current) ? blocked(env,'forget') : changed
  }
  if (now>=offer.expires) return expired
  if (!validReview(offer.item,state,env.models)) return changed
  if (!offer.item.fits) return insufficient
  return blocked(env,offer.item.action)
}

export function resultMatches(result:Result,review:Review) {
  return !!result && result.id===review.id && result.action===review.action && result.folder===review.folder &&
    result.bytes===review.bytes && result.count===review.count
}
export function progress(p:Moving) {
  // Copy and readback alternate once per GGUF. Only cumulative bytes are monotonic.
  return Math.floor(100*p.done/p.total)
}
