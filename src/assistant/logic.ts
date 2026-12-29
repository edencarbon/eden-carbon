import type {State,Message} from '../types'
import {naturalNoca} from '../noca/natural.ts'
import {naturalApp} from '../launch/natural.ts'
import {sensitive} from '../routines/saved.ts'

// This route only runs on an explicit composer submission. A model reply,
// a job log or the content of an attachment is never fed through this parser.
export function userAction(text:string) {
  if(!text || text.length>8192 || /^\s*[/@]/.test(text)) return
  return naturalNoca(text) ?? naturalApp(text)
}
// Adding the catalog to every prompt hurts small conversational models.
// This is a relevance filter, not an action parser. An app-related request
// can still be phrased freely. Only userAction may choose a local shortcut.
const features = new Set((
  'eden carbon noca basalt strata gguf vram gpu mcp plugin plugins skill skills api cuda '+
  'settings preferences theme colors appearance language font zoom models model downloads download library '+
  'agents agent team coordinator workflows automation automations jobs tasks components tools extensions '+
  'connections providers projects workspaces notes graph backups backup storage disk history nodes vision '+
  'voice microphone dictation call screen screens desktops desktop chat comparison app launcher '+
  'windows computer pc finestra finestre ventanas ordenador fenetre fenetres ordinateur fenster rechner '+
  'impostazioni preferenze tema colori aspetto lingua caratteri modello modelli scaricati libreria biblioteca '+
  'agenti agente squadra coordinatore flussi automazione automazioni lavori incarichi componenti strumenti estensioni '+
  'connessioni servizi progetti progetto spazi note grafo archivio spazio disco cronologia nodi visione '+
  'voce microfono dettatura chiamata schermo schermi postazioni applicazione '+
  'ajustes configuracion preferencias apariencia idioma modelos descargas agentes equipo coordinador tareas '+
  'componentes herramientas conexiones proyectos notas copias almacenamiento historial voz llamada pantallas '+
  'parametres reglages preferences langue modele modeles telechargements equipe coordinateur taches composants '+
  'outils connexions projets sauvegarde espace historique voix appel ecrans '+
  'einstellungen design sprache modelle modell agenten koordinator aufgaben komponenten werkzeuge verbindungen '+
  'projekte notizen sicherung speicher verlauf stimme mikrofon anruf bildschirme'
).split(' '))
function related(text:string){
  const words=text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
  if(/\b(?:explain|spiega(?:mi)?|explique|explica|erklare|traduci|translate|traduce|traduis|ubersetze|esempio|example|exemple|ejemplo|beispiel|fingi|pretend|simula|simulate)\b/u.test(words))return false
  if(/\b(?:non|not|never|don't|don’t|mai|no|nunca|pas|jamais|nicht|niemals)\b/u.test(words))return false
  const tokens=words.match(/[a-z]+/gu)??[]
  if(tokens.some(word=>features.has(word)))return true
  return /\b(?:crea(?:mi)?|genera(?:mi)?|disegna(?:mi)?|realizza|create|generate|draw|make|haz|dibuja|cree|genere|dessine|erstelle|generiere|zeichne)\b.*\b(?:video|immagin[ei]|images?|imagen|bild|foto|photo|clip|animation|animazione|movie|film)\b/u.test(words)
}
export function acceptsTools(text:string){
  // Multi-line content includes quoted notes, pasted code and tool output.
  return !!text.trim()&&!/[\r\n\u2028\u2029]/.test(text)&&text.length<=8192&&new TextEncoder().encode(text).length<=8192&&
    !/^\s*[/@>\x60"'«“„‘‹]/u.test(text)&&!/\beden\s*[:：]/iu.test(text.normalize('NFKC'))&&
    !sensitive(text)&&!text.includes('\x60\x60\x60')&&related(text)
}
export type Receipt={id:string;message:string;profile:string;project:string;chat:string;page:object;expires:number;target:string}
export function target(s:State){
  const c=s.connection?.active?s.connection:null
  return JSON.stringify([c?.id,c?.model,s.settings.model,s.settings.task,s.profile.locale])
}
export function receipt(s:State,page:object,reply:{id:string;message:string}|undefined,now:number):Receipt|undefined{
  if(typeof reply?.id!=='string'||!reply.id||typeof reply.message!=='string'||!reply.message)return
  return {id:reply.id,message:reply.message,profile:s.profile.id,project:s.project,chat:s.chat,page,
    expires:now+10*60*1000,target:target(s)}
}
// An old history entry, regenerated answer or restored backup cannot present
// runnable controls. The invitation is never saved or reconstructed on load.
export function offered(s:State,m:Message,grant:Receipt|undefined,page:object,now:number) {
  if(!grant||grant.page!==page||grant.expires<=now||grant.profile!==s.profile.id||s.stopped||
    grant.project!==s.project||grant.chat!==s.chat||grant.target!==target(s)||
    m.id!==grant.message||m.status!=='done'||m.role!=='assistant'||m.meta?.finish!=='stop'||
    s.messages.at(-1)?.meta.finish!=='stop'||s.messages.at(-1)?.id!==m.id||s.messages.at(-1)?.meta.edenTool!==m.meta?.edenTool||
    typeof m.meta.edenTool!=='string') return
  const job=s.jobs.find(j=>j.id===grant.id)
  const user=s.messages.at(-2)
  if(!job||job.kind!=='chat'||job.status!=='done'||job.spec.message!==m.id||job.spec.voiceCall||
    !user||user.role!=='user'||user.status!=='done'||user.meta.refs?.length||
    (job.spec.user&&job.spec.user!==user.id)||!acceptsTools(user.text))return
  return {id:m.meta.edenTool,user:user.text}
}
