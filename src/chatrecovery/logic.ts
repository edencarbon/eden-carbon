import type { Ref, State } from '../types'

export type Recovery = {
  project: string
  chat: string
  user: string
  message: string
  job: string
  text: string
  refs: Ref[]
  stamp: string
  saved: string
}

// Names are historical labels only. No path, URL or reference is opened here.
export function referenceName(name: string) {
  if (typeof name !== 'string') return '—'
  return name.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '�')
}

export function recoverable(s: State): Recovery | undefined {
  if (s.paused || s.stopped || s.connection?.active || s.connection?.pending) return
  const answer = s.messages.at(-1)
  if (answer?.role !== 'assistant' || !['error', 'cancelled', 'interrupted'].includes(answer.status) ||
      answer.meta.external || answer.meta.cloud) return
  const job = s.jobs.find(j => j.kind === 'chat' && j.spec.message === answer.id)
  if (!job || !job.id || job.status !== answer.status ||
      'connection' in job.spec || 'consented' in job.spec ||
      job.result?.metrics?.external || job.result?.metrics?.cloud || !('user' in job.spec)) return
  // Regeneration can add several assistant rows for one user turn. Never guess
  // an earlier prompt when the source has left the visible history.
  let index = s.messages.length - 2
  while (index >= 0 && s.messages[index].role === 'assistant') index--
  const user = s.messages[index]
  const chat = s.chats.find(c => c.id === s.chat)
  if (!chat || !user || user.id !== job.spec.user || !user.id || user.role !== 'user' ||
      user.status !== 'done' || !user.text.trim() || user.meta.external || user.meta.cloud) return
  const refs = user.meta.refs ?? []
  if (!Array.isArray(refs) || refs.length > 12 ||
      refs.some(r => !r || !['file','note','chat'].includes(r.type) || typeof r.name !== 'string')) return
  const stamp = JSON.stringify([s.profile.id,s.profile.offline,s.connection?.id,s.connection?.model,
    s.settings.model,job.modified,job.attempt,answer.status,refs.map(r=>[r.type,r.id,r.name]),chat.refs])
  return {project:s.project,chat:s.chat,user:user.id,message:answer.id,job:job.id,
    text:user.text,refs,stamp,saved:chat.draft}
}

export function sameRecovery(a: Recovery, b?: Recovery) {
  return !!b && a.project === b.project && a.chat === b.chat &&
    a.job === b.job && a.message === b.message && a.user === b.user &&
    a.stamp === b.stamp && a.text === b.text && a.saved === b.saved
}

export function recoveryArgs({project,chat,text,job,user,message}: Recovery) {
  return {project,chat,text,refs:[],expectedRecovery:{job,user,message,consent:true}}
}
