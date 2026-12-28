import {blocked,changed,expired,issue,resultMatches,sameSet,task,token,unavailable,validReview,validStatus} from './logic.ts'
import type {Environment,Moving,Offer,Result,Review,Status} from './logic.ts'

export type Screen = {
  status?:Status; offer?:Offer; loading?:boolean; statusError?:string; error?:string; notice?:string
  working?:'preview'|'confirm'|'forget'; cancel?:'asking'|'accepted'|'late'
}
type Call = (method:string,args:Record<string,unknown>)=>Promise<unknown>
type Current = ()=>Environment|undefined
type Timer = ReturnType<typeof setTimeout>

// Limit errors to reviewed application messages. Never echo a native OS
// exception, which may contain a private path or a temporary ticket.
const messages = new Set([
  "Rivedi la destinazione e conferma di nuovo lo spostamento.",
  "Attendi la fine dei lavori e dei trasferimenti. Scarica il modello dalla memoria in Sistema.",
  "Spostamento interrotto. La posizione attiva non è cambiata.",
  "Verifica la posizione del modello in Archiviazione.",
  "Scegli una cartella su disco locale, fuori dai dati e dai programmi di EDEN e senza collegamenti.",
  "Un GGUF è assente, modificato o non verificabile. Controlla le copie in Archiviazione.",
  "Copia non completata. Verifica spazio, disco e permessi. I file precedenti sono conservati.",
  "Prima di rimuovere questo modello torna alla posizione originale in Archiviazione.",
  "Nessun GGUF installato da spostare.",
  "Gestisci prima lo spostamento esistente in Archiviazione.",
  unavailable, changed, expired,
])
function message(e:unknown) {
  const value=e instanceof Error ? e.message : typeof e==='string' ? e : ''
  return messages.has(value) ? value : unavailable
}
export function reserved(s:Screen) {
  return !s.status || !!(s.loading || s.statusError || s.working || s.offer || s.status.running)
}

// One owner per mounted Storage page. Navigation revokes previews only.
// Operations already confirmed belong to the native service across visits.
export class FolderSession {
  private screen:Screen={}
  private listeners=new Set<()=>void>()
  private life=0
  private mounted=false
  private read=0
  private poll?:Timer
  private expiry?:Timer
  private readonly project:string
  private readonly profile:string
  private readonly current:Current
  private readonly send:Call
  private readonly now:()=>number
  private readonly verified?: (ids:string[])=>void
  constructor(project:string,profile:string,current:Current,send:Call,now:()=>number=Date.now,verified?:(ids:string[])=>void) {
    this.project=project
    this.profile=profile
    this.current=current
    this.send=send
    this.now=now
    this.verified=verified
  }
  snapshot=()=>this.screen
  subscribe=(cb:()=>void)=>{
    this.listeners.add(cb)
    return ()=>{this.listeners.delete(cb)}
  }
  private set(patch:Partial<Screen>) {
    this.screen={...this.screen,...patch}
    for (const cb of this.listeners) cb()
  }
  private owner(life=this.life) {
    if (!this.mounted || this.life!==life) return
    const env=this.current()
    if (env && env.project===this.project && env.profile===this.profile) return env
  }
  private call(method:string,args:Record<string,unknown>={}) {
    return this.send('storage.move'+method,{project:this.project,...args})
  }
  private discard(ticket:string) {
    if (token(ticket)) void this.call('Discard',{ticket}).catch(()=>{})
  }
  connect=()=>{
    this.mounted=true
    const life=++this.life
    this.screen={}
    void this.refresh()
    return ()=>{
      if (this.life!==life) return
      this.mounted=false
      clearTimeout(this.poll)
      clearTimeout(this.expiry)
      const offer=this.screen.offer
      if (offer?.kind==='verify') this.discard(offer.item.ticket)
      this.screen={}
    }
  }
  private later() {
    clearTimeout(this.poll)
    this.poll=setTimeout(()=>{void this.refresh(true)},750)
  }
  reload=async()=>{
    if (!this.owner() || this.screen.offer || this.screen.working==='preview') return
    this.set({error:undefined})
    return this.refresh()
  }
  refresh=async(quiet=false)=>{
    if (!this.owner() || this.screen.offer || this.screen.working==='preview') return
    clearTimeout(this.poll)
    const life=this.life, seq=++this.read
    const latest=()=>seq===this.read && this.owner(life)
    if (!quiet) this.set({loading:true,notice:undefined})
    try {
      const status=await this.call('Status') as Status
      if (!latest()) return
      if (!validStatus(status)) throw Error(unavailable)
      const previous=this.screen.status?.running
      const cancel=previous && status.running?.id===previous.id && status.running.action===previous.action
        ? this.screen.cancel : undefined
      this.set({status,statusError:undefined,cancel,loading:false})
      return status
    } catch (e) {
      if (latest()) this.set({statusError:message(e),loading:false})
    } finally {
      if (latest() && (this.screen.working==='confirm' ||
          this.screen.status?.running && !this.screen.statusError)) this.later()
    }
  }
  prepare=async()=>{
    const env=this.owner(), {status}=this.screen
    if (!env || !status || reserved(this.screen)) return
    const action=task(status)
    if (!action || blocked(env,action)) return
    this.set({error:undefined,notice:undefined})
    if (action==='forget') {
      if (status.record) this.set({offer:{kind:'forget',item:status.record}})
      return
    }
    const life=this.life
    this.set({working:'preview'})
    try {
      const item=await (action==='move' ? this.call('Preview') :
        this.call('ReturnPreview',{id:status.record?.id})) as Review|null
      const current=this.owner(life)
      if (!current) {
        if (item) this.discard(item.ticket)
        return
      }
      if (item===null && action==='move') {
        this.set({working:undefined})
        return
      }
      if (!item || !validReview(item,status,current.models) || blocked(current,action)) {
        if (item) this.discard(item.ticket)
        throw Error(changed)
      }
      const offer:Offer={kind:'verify',item,expires:this.now()+item.expiresIn*1000}
      this.expiry=setTimeout(()=>this.close(offer,expired),item.expiresIn*1000)
      this.set({working:undefined,offer})
    } catch(e) {
      if (!this.owner(life)) return
      this.set({working:undefined,error:message(e)})
      await this.refresh()
    }
  }
  close=(offer:Offer,reason?:string)=>{
    if (!offer || offer!==this.screen.offer) return
    clearTimeout(this.expiry)
    this.set({offer:undefined,error:reason})
    if (offer.kind==='verify') this.discard(offer.item.ticket)
  }
  reconcile=()=>{
    const env=this.owner(),{offer,status}=this.screen
    if (!offer || !env || !status) return
    const reason=issue(offer,status,env,this.now())
    const busy=blocked(env,offer.kind==='forget'?'forget':offer.item.action)
    if (reason===changed || reason===expired || busy) this.close(offer,busy || reason)
  }
  confirm=async(offer:Offer,approved:boolean)=>{
    const env=this.owner(),{status}=this.screen
    if (!offer || approved!==true || !env || !status || this.screen.offer!==offer) return
    const reason=issue(offer,status,env,this.now())
    if (reason) { this.close(offer,reason);return }
    const life=this.life
    clearTimeout(this.expiry)
    // Detach the one-use offer before invoking IPC, including for double clicks.
    this.set({working:offer.kind==='forget'?'forget':'confirm',offer:undefined,
      error:undefined,notice:undefined,cancel:undefined})
    let error:string|undefined
    try {
      if (offer.kind==='forget') {
        if (await this.call('Dismiss',{id:offer.item.id,consent:true})!==true) throw Error(unavailable)
      } else {
        this.later()
        const r=offer.item
        const data=await this.call(r.action==='move'?'Start':'Return',{ticket:r.ticket,consent:true})
        if (!resultMatches(data as Result,r)) throw Error(unavailable)
      }
    } catch(e) { error=message(e) }
    if (!this.owner(life)) return
    this.set({working:undefined,error})
    const after=await this.refresh()
    if (!after || error || !this.owner(life)) return
    const record=after.record
    const success=!after.running && (offer.kind==='forget' ? !record :
      !!record && sameSet(offer.item,record) && (offer.item.action==='move'
        ? record.state==='active' && record.folder===offer.item.folder
        : record.state==='retained' && record.folder===status.record?.folder))
    if (success && offer.kind==='verify') this.verified?.(offer.item.ids)
    if (!success) this.set({error:unavailable})
    else this.set({notice:offer.kind==='forget' ? 'Riferimento rimosso. I file sono rimasti sul disco.' :
      offer.item.action==='move' ? 'Copie verificate. EDEN ora legge questi modelli dalla seconda cartella.' :
      'Originali verificati e di nuovo in uso.'})
  }
  cancel=async(progress:Moving)=>{
    const {status,cancel,statusError}=this.screen
    const life=this.life
    if (!progress || !this.owner() || !status || statusError || cancel || progress!==status.running || progress.phase==='commit') return
    const sameRun=()=>{
      const running=this.screen.status?.running
      return this.owner(life) && running?.id===progress.id && running.action===progress.action
    }
    this.set({cancel:'asking',error:undefined})
    try {
      const accepted=await this.call('Cancel',{id:progress.id})
      if (typeof accepted!=='boolean') throw Error(unavailable)
      if (sameRun()) this.set({cancel:accepted?'accepted':'late'})
    } catch(e) {
      if (sameRun()) this.set({cancel:undefined,error:message(e)})
    }
  }
}
