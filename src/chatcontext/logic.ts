type Position = {project:string; chat:string; through:string; revision:number; tailJob?:string}
export type Marker = Position & {used:number; capacity:number; estimated:boolean; revoked:boolean}
export type Original = {id:string; role:'user'|'assistant'; created:number; text:string}
export type Excerpt = Original & {truncated:boolean}
export type Summary = Marker & {digest:string; items:Excerpt[]; draft:string}
type Profile = {id:string; locale:string}
export type Anchor = Marker & {profileId:string; locale:string}
export type DraftSource = Anchor & {digest:string}
export type ReviewedSource = DraftSource & {consent:true}

type Snapshot = {
  project:string; chat:string; profile:Profile
  messages:{id:string; role:string; status:string; meta:{external?:boolean; cloud?:boolean; engine?:string; refs?:unknown[]}}[]
  jobs?:{id:string; kind:string; status:string; attempt:number; spec:{
    message?:string;user?:string;refs?:unknown[];settings?:{model?:string}
  }}[]
  connection?:{active:boolean}|null; contextSummary?:Marker|null
}

const id = (value:string)=>typeof value==='string' && !!value.trim()
const digest = (value:string)=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value)
const same = (a:Marker,b:Marker)=>a.project===b.project && a.chat===b.chat && a.through===b.through && a.tailJob===b.tailJob &&
  a.revision===b.revision && a.capacity===b.capacity && a.used===b.used &&
  a.estimated===b.estimated && a.revoked===b.revoked

// The native receipt is required for one terminal local failure immediately
// after the measured answer. Never search backwards for another large turn.
function afterFailure(s:Snapshot,m:Marker) {
  const failed=s.messages.at(-1), user=s.messages.at(-2), previous=s.messages.at(-3)
  if (!m.tailJob || !/^[0-9a-f]{32}$/i.test(m.tailJob) || !Array.isArray(s.jobs) ||
      !failed || !id(failed.id) || failed.role!=='assistant' || !['error','cancelled','interrupted'].includes(failed.status) ||
      !failed.meta || typeof failed.meta!=='object' || Array.isArray(failed.meta) || Object.keys(failed.meta).some(key=>key!=='reason') ||
      !user || !id(user.id) || user.role!=='user' || user.status!=='done' || !Array.isArray(user.meta?.refs) ||
      Object.keys(user.meta).length!==1 || !previous || previous.id!==m.through ||
      previous.role!=='assistant' || previous.status!=='done' ||
      !/^llama\.cpp b[0-9]+$/.test(previous.meta?.engine || '') ||
      'external' in previous.meta || 'cloud' in previous.meta) return false
  const matches=s.jobs.filter(j=>j.kind==='chat' && j.spec?.message===failed.id)
  const job=matches[0]
  return matches.length===1 && job.id===m.tailJob && job.status===failed.status && job.attempt===1 &&
    job.spec.user===user.id && Array.isArray(job.spec.refs) && job.spec.refs.length===user.meta.refs.length &&
    Object.keys(job.spec).length===4 &&
    digest(job.spec.settings?.model || '')
}

// Only the latest successfully completed local answer's own measurement can
// qualify. The server resolves older source links and checks the live receipt.
export function marker(s:Snapshot|null) {
  const m = s?.contextSummary
  if (!s || !m || !id(s.profile.id) || s.connection?.active || !id(m.project) || !id(m.chat) || !id(m.through) ||
      m.project!==s.project || m.chat!==s.chat || !Number.isSafeInteger(m.revision) || m.revision<0 ||
      typeof m.estimated!=='boolean' || typeof m.revoked!=='boolean' ||
      !Number.isSafeInteger(m.capacity) || m.capacity<512 || m.capacity>2_147_483_647 ||
      !Number.isSafeInteger(m.used) || 4*m.used<3*m.capacity || m.used>m.capacity) return
  if (m.tailJob!==undefined) return afterFailure(s,m) ? m : undefined
  const last = s.messages.at(-1)
  if (last?.id===m.through && last.role==='assistant' && last.status==='done' &&
      !last.meta?.external && !last.meta?.cloud) return m
}
export function position({project,chat,through,revision,tailJob}:Marker):Position {
  return {project,chat,through,revision,...(tailJob===undefined ? {} : {tailJob})}
}
export function matches(s:Snapshot|null, anchor:Anchor) {
  const m = marker(s)
  return !!s && !!m && same(m,anchor) && anchor.locale===s.profile.locale && anchor.profileId===s.profile.id
}
export function identity(m:Marker,profile:Profile) {
  return JSON.stringify([m.project,m.chat,m.through,m.revision,m.used,m.capacity,m.estimated,m.revoked,profile.id,profile.locale,m.tailJob])
}

function bounded(text:string, limit:number) {
  if (typeof text!=='string' || text.length>limit*2) return false
  if (text.length<=limit) return true
  let size=0
  for (const _point of text) if (++size>limit) return false
  return true
}
export function validSummary(anchor:Anchor, data:Summary) {
  if (!data || anchor.revoked || !same(anchor,data) || !digest(data.digest) ||
      typeof data.draft!=='string' || !data.draft.trim() || data.draft.length>20_000 ||
      !Array.isArray(data.items) || !data.items.length || data.items.length>8) return false
  const ids = new Set<string>()
  for (const row of data.items) {
    if (!row || !id(row.id) || ids.has(row.id) || !['assistant','user'].includes(row.role) ||
        !Number.isSafeInteger(row.created) || row.created<0 || row.created>8_640_000_000_000_000 ||
        typeof row.truncated!=='boolean' || !bounded(row.text,480) ||
        (row.truncated && Array.from(row.text).length!==480)) return false
    ids.add(row.id)
  }
  const last = data.items[data.items.length-1]
  return last.id===anchor.through && last.role==='assistant'
}
export function validOriginal(row:Excerpt, data:Original) {
  return !!data && data.id===row.id && data.role===row.role && data.created===row.created &&
    bounded(data.text,256_000) && (row.truncated
      ? data.text.length>row.text.length && data.text.startsWith(row.text)
      : data.text===row.text)
}

// This is the only extension to chat.new. The native transaction validates
// the source again. Never drop the binding when its revision has expired.
export function draftArgs(s:Snapshot|null, source:ReviewedSource, draft?:string) {
  if (source.consent!==true || !matches(s,source) || source.revoked || !digest(source.digest) ||
      !draft?.trim() || draft.length>20_000) return
  const {project,chat,...binding} = position(source)
  return {project,chat,draft,contextSource:{...binding,digest:source.digest,consent:source.consent}}
}
