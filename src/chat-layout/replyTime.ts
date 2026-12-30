import type {EventData,Job,State} from '../types'

type Frame={chat:string;message:string;attempt:number}&(
  {phase:'waiting'|'thinking';since:number} | {phase:'done';thinkingMs:number}
)
export type ReplyTimes=ReadonlyMap<string,Frame>

export function durationKnown(ms:unknown):ms is number{
  return typeof ms==='number'&&Number.isSafeInteger(ms)&&ms>=0
}

// A queued row still carries the preceding attempt. The worker increments
// it when starting, and the first event can beat the running snapshot.
function matches(job:Job,frame:Frame){
  if(job.kind!=='chat'||job.chatDeleted||job.spec.message!==frame.message)return false
  return job.status==='running'?job.attempt===frame.attempt:
    job.status==='queued'&&job.attempt+1===frame.attempt
}

// Keep only the identity and times of active answers. A background chat can
// finish thinking while another transcript is open in this project.
export function reconcileTimes(state:State,prior:ReplyTimes,chunks:Record<string,string>):ReplyTimes{
  const next=new Map<string,Frame>()
  for(const job of state.jobs){
    if(job.kind!=='chat'||job.chatDeleted||!job.spec.message)continue
    const old=prior.get(job.id)
    if(old&&matches(job,old)){
      next.set(job.id,old)
      continue
    }
    if(job.status!=='running'||chunks[job.id]?.trim())continue
    const answer=state.messages.find(m=>m.id===job.spec.message&&m.role==='assistant')
    if(answer&&(answer.status==='queued'||answer.status==='streaming'&&!answer.text.trim()))
      next.set(job.id,{chat:state.chat,message:answer.id,attempt:job.attempt,phase:'waiting',since:performance.now()})
  }
  return next.size===prior.size&&[...next].every(([id,time])=>prior.get(id)===time)?prior:next
}

export function receiveTime(state:State,prior:ReplyTimes,chunks:Record<string,string>,event:EventData):ReplyTimes{
  const {id,chat,message,attempt,project,phase,thinkingMs}=event
  if(project!==state.project||!id||!chat||!message||!attempt||!Number.isSafeInteger(attempt)||attempt<1||
     !durationKnown(thinkingMs)||phase!=='start'&&phase!=='end')return prior
  const old=prior.get(id)
  if(old&&(old.chat!==chat||old.message!==message||old.attempt!==attempt||old.phase==='done'))return prior
  const answer=state.messages.find(m=>m.id===message&&m.role==='assistant')
  if(state.chat!==chat&&(answer||!old&&!state.chats.some(row=>row.id===chat)))return prior
  const frame:Frame=phase==='start'?{chat,message,attempt,phase:'thinking',since:performance.now()}:
    {chat,message,attempt,phase:'done',thinkingMs}
  const job=state.jobs.find(row=>row.id===id)
  if(job&&!matches(job,frame))return prior
  // An answer may start before its first snapshot. An unclaimed frame is
  // never shown without a matching job and expires at the next snapshot.
  if(!job&&(answer||prior.size>=16))return prior
  if(phase==='start'&&(thinkingMs!==0||old?.phase==='thinking'||chunks[id]?.trim()||
     answer?.status==='streaming'&&answer.text.trim()))return prior
  return new Map(prior).set(id,frame)
}
