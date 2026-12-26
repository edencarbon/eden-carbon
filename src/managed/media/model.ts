import type { State } from '../../types'
import { referenceName } from '../../chatrecovery/logic.ts'

export type Owner = { project:string; chat:string; id:string; model:string; profile:string }
type Source = (Pick<State,'project'|'chat'|'stopped'|'paused'|'connection'> & {profile:{id:string}}) | null
export type Selection = {
  ticket:string; name:string; kind:'image'|'video'; bytes:number
  width:number; height:number; durationMs?:number; preview?:string; expiresIn:number
}
export type Answer = { text:string; elapsed:number; partial?:boolean }
export const expired = 'La selezione è scaduta. Scegli di nuovo il file per continuare.'
export const invalidFile = 'File non disponibile per questo modello. Scegli una foto o un video compatibile.'
export const invalidAnswer = 'Nessuna risposta valida da Basalt. Seleziona di nuovo il file per riprovare.'

const errors = new Map([
  ['MD-OFFLINE','Collega Basalt gestito da EDEN per analizzare il file.'],
  ['MD-SCOPE','La chat, il progetto o il modello è cambiato. Scegli di nuovo il file.'],
  ['MD-BUSY','Basalt è occupato. Attendi prima di riprovare.'],
  ['MD-TICKET',expired],
  ['MD-SIZE','Usa una foto fino a 8 MiB o un video fino a 16 MiB.'],
  ['MD-IMAGE','Scegli una foto JPEG o PNG statica valida, con dimensioni ridotte.'],
  ['MD-VIDEO','Scegli un video MP4 valido di massimo 10 secondi.'],
  ['MD-TOOLS','Per leggere i video, installa o verifica FFmpeg in Componenti.'],
  ['MD-PROMPT','Scrivi una domanda tra 1 e 4.000 byte.'],
  ['MD-BUDGET','Contesto o budget insufficiente. Riduci la domanda o il file.'],
  ['MD-REPLY',invalidAnswer],
  ['MD-LOCAL','Analisi locale non riuscita. Controlla Basalt in Connessioni.'],
])
export function explanation(error:unknown,fallback:string) {
  const code=error instanceof Error?error.message:typeof error==='string'?error:''
  return errors.get(code)??fallback
}

export function mediaOwner(s:Source|undefined):Owner|undefined {
  const link=s?.connection
  if(!s?.chat || !s.project || !s.profile?.id || s.paused || s.stopped || !link?.active || link.pending ||
    !link.managed || link.cloud || link.engine!=='Basalt' || !link.id || !link.model)return
  return {project:s.project,chat:s.chat,id:link.id,model:link.model,profile:s.profile.id}
}
export function stillHere(source:Owner,s:Source|undefined){
  const next=mediaOwner(s)
  return !!next && source.project===next.project && source.chat===next.chat &&
    source.id===next.id && source.model===next.model && source.profile===next.profile
}
export function scope({project,chat}:Owner){return {project,chat}}

const object=(value:unknown):value is Record<string,unknown>=>!!value && typeof value==='object' && !Array.isArray(value)
const positive=(n:unknown):n is number=>typeof n==='number' && Number.isSafeInteger(n) && n>0
export function ticketOf(value:unknown){
  if(object(value) && typeof value.ticket==='string' && /^[a-f0-9]{32}$/.test(value.ticket))return value.ticket
}
// Only a local JPEG thumbnail may enter an img element. Never use a path,
// a server URL, an SVG or the original media as a fallback.
function previewUrl(value:unknown){
  const prefix='data:image/jpeg;base64,'
  if(typeof value!=='string' || value.length>12*1024*1024 || !value.startsWith(prefix+'/9j/'))return
  const body=value.slice(prefix.length)
  if(body.length%4===0 && /^[a-zA-Z0-9+/]+={0,2}$/.test(body))return value
}
export function selection(value:unknown,model:string):Selection|undefined {
  const ticket=ticketOf(value)
  if(!ticket || !object(value) || value.model!==model)return
  const {name,kind,bytes,width,height,durationMs,expiresIn}=value
  if(typeof name!=='string' || !name.trim() || /[\\/:]/.test(name) ||
     !positive(width) || !positive(height) || !positive(bytes) ||
     !positive(expiresIn) || expiresIn>120 || (kind!=='image' && kind!=='video') ||
     bytes>(kind==='video'?16:8)*1024*1024)return
  if(kind==='video' && (!positive(durationMs) || durationMs>10_000 ||
     Math.max(width,height)>1920 || Math.min(width,height)>1080))return
  return {ticket,name:referenceName(name),kind,bytes,width,height,expiresIn,
    durationMs:kind==='video'?Number(durationMs):undefined,preview:previewUrl(value.preview)}
}
export function readAnswer(value:unknown,model:string):Answer|undefined {
  if(!object(value) || value.model!==model || typeof value.text!=='string' || !value.text.trim() ||
    typeof value.elapsed!=='number' || !Number.isFinite(value.elapsed) || value.elapsed<0)return
  return {text:value.text,elapsed:value.elapsed,...(value.partial===true?{partial:true}:{})}
}

export const questionLimit=4000
export const questionSize=(text:string)=>new TextEncoder().encode(text.trim()).length
export function questionIssue(text:string) {
  if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\ud800-\udfff]/u.test(text))
    return 'Rimuovi i caratteri invisibili dalla domanda.'
  return questionSize(text)>questionLimit ? 'Accorcia la domanda a 4.000 byte.' : ''
}
export function requestFor(owner:Owner,s:Source|undefined,file:Selection,until:number,now:number,
  prompt:string,consent:boolean) {
  if(!consent || !stillHere(owner,s) || !prompt.trim() || questionIssue(prompt) ||
     !Number.isFinite(until) || !Number.isFinite(now) || now>=until || !ticketOf(file))return
  return {...scope(owner),ticket:file.ticket,prompt:prompt.trim(),consent:true}
}
