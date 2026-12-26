import type { Job, Model } from '../types'

export const permissions = ['status', 'chat', 'queue'] as const
export type Scope = typeof permissions[number]
export type Kind = 'chat' | 'pause' | 'resume'
export type Device = {
  id: string; label: string; ip: string; expires: number; scopes: Scope[]; state: 'pending' | 'connected'
}
export type Proposal = {
  id: string; session: string; label: string; ip: string; kind: Kind; text: string; expires: number
  state: 'pending' | 'review'; reply?: string
}
export type Invitation = { code: string; expires: number }
export type Signal = { running: boolean; expires: number | null; pending: number }
export type Host = {
  running: boolean; origin: string | null; expires: number | null; pairing: { expires: number } | null
  sessions: Device[]; proposals: Proposal[]; audit: { at: number; event: string; ip: string }[]
}
export type Focus = { type: 'device'; device: Device } | { type: 'proposal'; proposal: Proposal }
export type Local = { jobs: Job[]; models: Model[] }
export type Action = { method: 'pair' | 'decide' | 'reply'; args: Record<string, unknown> }

export const scopeNames: Record<Scope, string> = {
  status: 'Conteggi dei lavori',
  chat: 'Proposte di chat locale',
  queue: 'Proposte per la coda',
}
export const requests: Record<Kind, string> = {
  chat: 'Nuova domanda locale',
  pause: 'Pausa di un agente',
  resume: 'Ripresa di un agente',
}
export const events: Record<string, string> = {
  start: 'Host avviato',
  stop: 'Host arrestato',
  invite: 'Codice di abbinamento creato',
  cancelInvite: 'Codice di abbinamento ritirato',
  pair: 'Richiesta di abbinamento',
  approve: 'Dispositivo autorizzato',
  reject: 'Abbinamento rifiutato',
  revoke: 'Accesso revocato',
  disconnect: 'Dispositivo disconnesso',
  expire: 'Accesso scaduto',
  propose: 'Nuova proposta',
  accept: 'Proposta autorizzata',
  deny: 'Proposta rifiutata',
  share: 'Risposta condivisa',
  withhold: 'Risposta trattenuta sul PC',
  failure: 'Richiesta remota non riuscita',
  rate: 'Limite di richieste raggiunto',
  unauthorized: 'Accesso non autorizzato',
}

export function endpoint(ip: string, value: string) {
  const segments = ip.split('.')
  if (segments.length !== 4 || segments.some(s => !/^(?:0|[1-9]\d{0,2})$/.test(s) || Number(s) > 255)) return null
  const [a, b] = segments.map(Number)
  if (ip !== '127.0.0.1' && a !== 10 && !(a === 172 && b >= 16 && b <= 31) && !(a === 192 && b === 168)) return null
  const port = Number(value)
  if (!/^[1-9]\d{3,4}$/.test(value) || port < 1024 || port > 65535) return null
  return { ip, port }
}
export function acceptsPassword(text: string) {
  return !!text && !text.includes('\0') && !/[\ud800-\udfff]/u.test(text) && new TextEncoder().encode(text).length <= 1024
}
export const idOK = (id: string) => /^[a-f0-9]{32}$/.test(id)
export function comparison(id: string) {
  return idOK(id) ? id.slice(0, 12).toUpperCase().match(/.{4}/g)!.join(' ') : ''
}
export const models = (s: Local) => s.models.filter(model => model.id && model.context >= 4096)
export const jobs = (s: Local, kind: Kind) => s.jobs.filter(job => job.kind === 'agent' && !job.spec?.connection &&
  ((kind === 'pause' && job.status === 'queued') || (kind === 'resume' && job.status === 'paused' && job.attempt < 3)))

function same(a: string[], b: string[]) {
  return a.length === b.length && a.every((value, i) => value === b[i])
}
// Bind an approval to precisely what the host saw, including the public session,
// operation, original plain text and any reply. The bridge checks again natively.
export function current(focus: Focus, host: Host, now: number) {
  if (!host.running || !host.expires || now >= host.expires) return false
  if (focus.type === 'device') {
    const d = focus.device
    return idOK(d.id) && d.state === 'pending' && d.expires > now && host.sessions.some(row =>
      row.id === d.id && row.state === d.state && row.label === d.label && row.ip === d.ip &&
      row.expires === d.expires && same(row.scopes, d.scopes))
  }
  const p = focus.proposal
  return idOK(p.id) && idOK(p.session) && p.expires > now && host.sessions.some(row =>
    row.id === p.session && row.state === 'connected' && row.expires > now && row.ip === p.ip && row.label === p.label &&
    row.scopes.includes(p.kind === 'chat' ? 'chat' : 'queue')) &&
    host.proposals.some(row => row.id === p.id && row.kind === p.kind && row.state === p.state &&
      row.text === p.text && row.reply === p.reply && row.session === p.session && row.label === p.label &&
      row.ip === p.ip && row.expires === p.expires)
}
export function decision(focus: Focus, host: Host, local: Local, allow: boolean, confirmed: boolean,
  scopes: Scope[], choice: string, now: number): Action | null {
  if (!current(focus, host, now) || (allow && !confirmed)) return null
  if (focus.type === 'device') {
    const d = focus.device
    if (allow && (!scopes.length || new Set(scopes).size !== scopes.length ||
      scopes.some(scope => !permissions.includes(scope) || !d.scopes.includes(scope)))) return null
    return { method: 'pair', args: { session: d.id, allow, scopes: allow ? [...scopes] : [], reviewed: true } }
  }
  const p = focus.proposal
  if (p.state === 'review') {
    if (p.kind !== 'chat' || !p.reply) return null
    return { method: 'reply', args: { request: p.id, reply: p.reply, allow, reviewed: true } }
  }
  if (p.state !== 'pending' || !['chat', 'pause', 'resume'].includes(p.kind)) return null
  const args: Record<string, unknown> = { request: p.id, kind: p.kind, text: p.text, allow, reviewed: true }
  if (allow && p.kind === 'chat') {
    if (!models(local).some(model => model.id === choice)) return null
    args.model = choice
  } else if (allow) {
    if (!jobs(local, p.kind).some(job => job.id === choice)) return null
    args.target = choice
  }
  return { method: 'decide', args }
}
