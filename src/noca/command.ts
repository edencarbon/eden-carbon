import { validGoal } from './plan.ts'

type MainAction = 'status'|'setup'|'start'|'stop'|'plan'
export type NocaAction = MainAction|'desk-start'|'desk-stop'
export type NocaControl = {action:NocaAction; goal:string}
type Verb = MainAction|'screens'|'pc'|'help'
export type NocaCommand =
  | {kind:'open'}
  | {kind:'help'}
  | {kind:'pc'}
  | {kind:'screens'; number?:number}
  | {kind:'control'; control:NocaControl}
  | {kind:'invalid'; issue:string}

const aliases:Record<Verb,string[]> = {
  status:['stato','status','state','estado','état','etat','zustand'],
  setup:['setup','configura','configure','configurar','configurer','einrichten'],
  start:['avvia','start','iniciar','démarrer','demarrer','starten'],
  stop:['ferma','stop','detener','arrêter','arreter','stoppen'],
  plan:['piano','plan','planen'],
  screens:['schermi','schermo','screens','screen','pantallas','pantalla','écrans','ecrans','bildschirme'],
  pc:['pc','windows','computer','equipo','ordinateur','rechner'],
  help:['aiuto','help','guida','ayuda','aide','hilfe','?'],
}
const verbs = Object.keys(aliases) as Verb[]
// Normalize command words only. Keep the goal and original caret positions.
const word = (token:string)=>token.normalize('NFC').toLowerCase()
const deskVerbs = ['start','stop'] as const
const slotAndVerb = /^[ \t]+([1-8])(?:[ \t]+(\S*))?$/u
const deskControl = (verb:typeof deskVerbs[number],slot:string):NocaControl =>
  ({action:verb==='start'?'desk-start':'desk-stop',goal:slot})
const leading = /^\s*\/noca(?=\s|$)/iu
const usage = 'Comando NOCA non valido. Digita /noca help per vedere i comandi.'
const deskUsage = 'Dopo il numero del desktop puoi scrivere solo avvia o ferma. Per selezionarlo usa il numero da solo.'
const invalid = (issue=usage):NocaCommand => ({kind:'invalid',issue})

// Only an explicit first token can become a command. An invalid subcommand
// is still local. In particular it must never fall back to a model prompt.
export function nocaCommand(text:string):NocaCommand|undefined {
  const head = leading.exec(text)
  if (!head) return
  const rest = text.slice(head[0].length).trimEnd()
  if (!rest) return {kind:'open'}
  const split = /^[ \t]+(\S+)([\s\S]*)$/u.exec(rest)
  if (!split) return invalid()
  const token = word(split[1])
  const verb = verbs.find(key=>aliases[key].includes(token))
  const arg = split[2].trim()
  if (verb==='screens') {
    if (!arg) return {kind:'screens'}
    const desk=slotAndVerb.exec(split[2])
    if (!desk) return invalid(/^[ \t]+[1-8](?=\s)/u.test(split[2])?deskUsage:'Scegli uno schermo virtuale NOCA da 1 a 8.')
    if (!desk[2]) return {kind:'screens',number:Number(desk[1])}
    const action=deskVerbs.find(key=>aliases[key].includes(word(desk[2])))
    return action?{kind:'control',control:deskControl(action,desk[1])}:invalid(deskUsage)
  }
  if (verb==='plan') {
    const goal = arg.replace(/\r\n/g,'\n')
    if (goal && !validGoal(goal)) return invalid('Usa un obiettivo di massimo 1.024 byte senza credenziali.')
    return {kind:'control',control:{action:verb,goal}}
  }
  if (!verb || arg) return invalid()
  // Navigation only. The command cannot select an app or carry an action.
  if (verb==='pc') return {kind:'pc'}
  return verb==='help' ? {kind:'help'} : {kind:'control',control:{action:verb,goal:''}}
}

// Suggestions contain only fixed verbs and an optional validated slot number.
// Never interpolate the goal or treat commands in a pasted plan as actions.
export function nocaSuggestions(text:string):(Verb|NocaControl)[] {
  const match = /^\s*\/noca(?:[ \t]+(\S*)([\s\S]*))?$/iu.exec(text)
  if (!match) return []
  const term = word(match[1]||'')
  if (match[2]) {
    if (!aliases.screens.includes(term)) return []
    const desk=slotAndVerb.exec(match[2])
    if (!desk) return []
    const prefix=word(desk[2]||'')
    return deskVerbs.filter(key=>aliases[key].some(name=>name.startsWith(prefix)))
      .map(key=>deskControl(key,desk[1]))
  }
  return verbs.filter(key=>aliases[key].some(name=>name.startsWith(term)))
}

type Scope = {profile:{id:string};project:string;chat:string}
type Route = {view:string;target?:string}
type Offer = NocaControl & {profile:string;project:string;chat:string}
export const cardRoute = 'noca-command'
const handoffs = new WeakMap<Route,Offer>()

// The route has a fixed target. The command lives in memory until one
// composer claims it. Changing chat, project or profile invalidates it.
export function offerControl(page:Route,s:Scope,control:NocaControl) {
  if (page.view!=='chat' || page.target!==cardRoute || handoffs.has(page)) return
  if ((control.action==='desk-start'||control.action==='desk-stop')&&!/^[1-8]$/.test(control.goal)) return
  handoffs.set(page,{...control,profile:s.profile.id,project:s.project,chat:s.chat})
}
export function takeControl(page:Route,s:Scope):NocaControl|undefined {
  const request = handoffs.get(page)
  handoffs.delete(page)
  if (!request || page.view!=='chat'||page.target!==cardRoute||request.profile!==s.profile.id||
      request.project!==s.project||request.chat!==s.chat) return
  return {action:request.action,goal:request.goal}
}
