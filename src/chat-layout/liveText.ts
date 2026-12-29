import type {EventData,Job,State} from '../types'

type Chunks=Record<string,string>
type Tail={start:number,text:string}
type Reply={
  chat:string
  message:string
  attempt:number
  text:string
  tail?:Tail
  requested:number
  reading?:boolean
}

// While switching projects, SQLite can be one write behind the next event.
// Keep the readable prefix on screen and at most one disconnected suffix.
// Index by position, never by a text search (e.g. "ha" + "ha" is "haha").
function append(reply:Reply,start:number,text:string){
  if(start<=reply.text.length){
    reply.text+=text.slice(reply.text.length-start)
    connect(reply)
    return
  }
  const tail=reply.tail
  if(!tail||start>tail.start+tail.text.length)reply.tail={start,text}
  else if(start>=tail.start)tail.text+=text.slice(tail.start+tail.text.length-start)
  else if(start+text.length>=tail.start)reply.tail={start,text:text+tail.text.slice(start+text.length-tail.start)}
}

function connect(reply:Reply){
  const tail=reply.tail
  if(!tail||reply.text.length<tail.start)return
  reply.text+=tail.text.slice(reply.text.length-tail.start)
  reply.tail=undefined
  reply.requested=0
}

function allowed(job:Job,reply:Reply){
  if(job.kind!=='chat'||job.spec.message!==reply.message||job.chatDeleted)return false
  // The worker can beat a refresh of the queued row. A new attempt starts
  // from zero, even when that row still contains the last partial answer.
  if(job.attempt<reply.attempt)return !['done','cancelled'].includes(job.status)
  return job.attempt===reply.attempt&&job.status==='running'
}

function restore(state:State,job:Job,reply:Reply){
  if(state.chat!==reply.chat||job.attempt!==reply.attempt||job.status!=='running')return
  const saved=state.messages.find(m=>m.id===reply.message&&m.role==='assistant'&&m.status==='streaming')
  if(saved&&saved.text.length>reply.text.length){
    reply.text=saved.text
    connect(reply)
  }
}

function publish(chunks:Chunks,id:string,text?:string){
  if(chunks[id]===(text||undefined))return chunks
  const updated={...chunks}
  if(text)updated[id]=text
  else delete updated[id]
  return updated
}

export class ReplyStreams{
  private replies=new Map<string,Reply>()
  clear(){this.replies.clear()}

  receive(state:State,chunks:Chunks,frame:EventData):{chunks:Chunks;afterRead?:()=>void}{
    const {id,chat,message,attempt,offset,savedThrough,text}=frame
    const skip={chunks}
    if(frame.project!==state.project)return skip
    // Other jobs still produce ordinary append-only chunks.
    if(offset===undefined&&attempt===undefined&&savedThrough===undefined)
      return {chunks:{...chunks,[id]:(chunks[id]||'')+text}}
    if(offset===undefined||attempt===undefined||savedThrough===undefined||!chat||!message||
      !Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(attempt)||attempt<1||
      !Number.isSafeInteger(savedThrough)||savedThrough<0||savedThrough>offset+text.length)return skip
    let reply=this.replies.get(id)
    if(reply&&(reply.chat!==chat||reply.message!==message||reply.attempt>attempt))return skip
    if(!reply||reply.attempt!==attempt){
      const job=state.jobs.find(row=>row.id===id)
      reply={chat,message,attempt,text:'',requested:0}
      if(job){
        if(!allowed(job,reply))return skip
        restore(state,job,reply)
      }
      this.replies.set(id,reply)
    }
    append(reply,offset,text)
    chunks=publish(chunks,id,reply.text)
    if(!reply.tail||state.chat!==chat||reply.reading||
       savedThrough<reply.tail.start||savedThrough<=reply.requested)return {chunks}
    // At most one read per commit. If a read fails we can try again on
    // new progress. Completion can only release this particular attempt.
    const owner=reply
    owner.reading=true
    owner.requested=savedThrough
    return {chunks,afterRead:()=>{owner.reading=false}}
  }

  reconcile(state:State,chunks:Chunks){
    for(const [id,reply] of this.replies){
      const job=state.jobs.find(row=>row.id===id)
      if(!job||!allowed(job,reply)){
        this.replies.delete(id)
        chunks=publish(chunks,id)
      }else{
        restore(state,job,reply)
        chunks=publish(chunks,id,reply.text)
      }
    }
    return chunks
  }
}
