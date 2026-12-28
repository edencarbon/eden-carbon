import { nocaCommand } from './command.ts'
import { validGoal } from './plan.ts'

// Parse a single user request, never a substring or a model response. Only the
// command words are folded. Offsets into the original goal must stay intact.
function fold(text:string) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u0303\u0308\u0327]/gu,'')
    .replace(/’/gu,"'").replace(/[ \t\u00a0\u202f]+/gu,' ').trim()
    .replace(/\bnvidia noca\b/gu,'noca')
}

const polite = "per favore|per piacere|gentilmente|please|por favor|s'il te plait|s'il vous plait|svp|bitte"
const prefix = new RegExp('^(?:'+polite+')(?:, ?| )','u')
const suffix = new RegExp('(?:, ?| )(?:'+polite+'|for me)$','u')
const ask = /^(?:puoi|mi puoi|potresti|mi potresti|potete|potreste|can you|could you|would you|puedes|podrias|podria|puede|peux[- ]tu|pourrais[- ]tu|pouvez[- ]vous|pourriez[- ]vous|kannst du|konntest du|konnen sie|konnten sie) /u
function request(text:string) {
  return fold(text).replace(/^¿ ?/u,'').replace(/ ?[!?.]$/u,'')
    .replace(prefix,'').replace(ask,'').replace(prefix,'').replace(suffix,'')
}

type Action = 'open' | 'start' | 'stop' | 'setup'
const verbs:[Action,RegExp][] = [
  ['open',/^(?:apri|aprimi|aprire|aprirmi|mostra|mostrami|mostrare|mostrarmi|fammi vedere|fai vedere|vai a|portami su|open|show(?: me)?|go to|take me to|abre|abreme|abrir|abrirme|muestra|muestrame|mostrar|mostrarme|ver|ouvre|ouvrir|affiche|afficher|montre(?:-moi)?|montrer|offne|zeige?(?: mir)?) /u],
  ['start',/^(?:avvia(?:mi|re|rmi)?|(?:fai|fammi|far|farmi) partire|accendi|attiva|lancia|start|launch|turn on|inicia|iniciar|arranca|arrancar|enciende|encender|activa|activar|pon en marcha|demarre|demarrer|lance|lancer|active|activer|starte) /u],
  ['stop',/^(?:ferma(?:mi|re|rmi)?|arresta(?:mi|re|rmi)?|spegni|spegnere|disattiva|stop|turn off|shut down|deten|detener|apaga|apagar|desactiva|desactivar|arrete|arreter|stoppe|stopper|eteins|eteindre|beende) /u],
  ['setup',/^(?:configura(?:mi|re|rmi)?|installa(?:mi|re|rmi)?|prepara|set up|configure|install|configurar|instala|instalar|configurer|installe|installer|konfiguriere|installiere) /u],
]
const germanEnd:[Action,RegExp][] = [
  ['open',/ (?:offnen|anzeigen|zeigen)$/u],
  ['start',/ (?:starten|einschalten)$/u],
  ['stop',/ (?:stoppen|beenden|ausschalten)$/u],
  ['setup',/ (?:einrichten|konfigurieren|installieren)$/u],
]

function splitVerb(text:string):[Action|undefined,string] {
  for (const [action,re] of verbs) {
    if (re.test(text)) return [action,text.replace(re,'').replace(/^bitte /u,'')]
  }
  for (const [action,re] of germanEnd) {
    if (re.test(text)) return [action,text.replace(re,'').replace(/ bitte$/u,'')]
  }
  const split = /^(richte|schalte) (?:bitte )?noca (ein|aus)$/u.exec(text)
  if (split) {
    if (split[1]==='schalte') return [split[2]==='ein'?'start':'stop','noca']
    if (split[2]==='ein') return ['setup','noca']
  }
  return [undefined,text]
}

const statusQuestion = /^(?:noca (?:e |esta |est[- ]il )?(?:attiv[ao]|avviat[ao]|in esecuzione|in funzione|acceso|activ[ao]|en marcha|actif|en marche)|e (?:attiv[ao]|avviat[ao]) noca|is noca (?:running|active|ready|on)|esta noca (?:activo|activa|en marcha)|ist noca (?:aktiv|gestartet)|lauft noca)$/u
// A check on an existing service is always a read, even when it mentions
// the words "started" or "running". Never ask a model to invent that fact.
const checkStatus = [
  /^(?:(?:controlla|controllare|verifica|verificare|guarda|vedi|vedere|dimmi|dire|dirmi|sai) se )?noca (?:e |sta )?(?:gia |ancora |attualmente )?(?:acces[oa]|spento|spenta|attiv[oa]|avviat[oa]|in esecuzione|in funzione|in esecuzione ora|girando|funzionando|pront[oa]|operativ[oa])(?: (?:ora|adesso|su eden))?$/u,
  /^(?:(?:check|see|tell me|verify|find out) (?:if|whether) noca is |is noca |noca is )(?:currently |already |still )?(?:running|active|available|on|off|started|up|ready|online|working)(?: (?:right now|now|in eden))?$/u,
  /^(?:(?:mira|comprobar|comprueba|verifica|dime) si noca esta |esta noca )(?:ya )?(?:activo|activa|en marcha|encendido|funcionando|listo)(?: ahora)?$/u,
  /^(?:(?:verifie|verifier|regarde|dis-moi) si noca est |noca est-il )(?:deja )?(?:actif|en marche|en cours|pret|allume)$/u,
  /^(?:(?:prufe|schau nach|sage mir),? ob noca (?:schon |gerade )?(?:lauft|aktiv ist|gestartet ist)|lauft noca (?:schon|gerade|noch))$/u,
]
const statusVerb = /^(?:qual e|qual'e|dimmi|controlla|verifica|what is|what's|check|tell me|cual es|consulta|comprueba|quel est|verifie|prufe|wie ist) /u
const article = /^(?:(?:il|lo|la|le|i|gli|tutti gli|the|all(?: the)?|el|los|las|todos los|todas las|les|tous les|den|der|die|das|alle) |l')/u
const screen = /^(?:(?:virtual|virtuelle|virtuellen) )?(?:scherm[oi]|screens?|desktops?|pantallas?|escritorios?|ecrans?|bureaux?|bildschirme?)(?: (?:virtuale|virtuali|virtual|virtuales|virtuels?))?(?: (?:numero |number |nummer |nr\.? |n° ?|#)?([1-8]))?$/u

function simple(text:string):string|undefined {
  if (text.match(/\bnoca\b/gu)?.length!==1) return
  if (statusQuestion.test(text) || checkStatus.some(re=>re.test(text))) return '/noca status'
  const onlyStatus = statusVerb.test(text)
  const [action,raw] = splitVerb(text.replace(statusVerb,''))
  const target = raw.replace(article,'')
  if (/^(?:(?:servizio|service|servicio|dienst) )?noca$|^noca[ -](?:service|dienst)$/u.test(target)) {
    if (!action || onlyStatus) return
    return action==='open'?'/noca':'/noca '+action
  }
  // Accept both "NOCA screen 2" and "screen 2 of NOCA". Never infer a
  // desktop number, a host PC, or a start/stop action from an unmatched tail.
  const part = target.replace(/^noca(?:'s)?[ -]/u,'')
    .replace(/ (?:(?:di|su|in|con|per|of|for|on|de|en|sur|von|zu) )?noca(?= [1-8]$|$)/u,'')
  if (part===target || /\bnoca\b/u.test(part)) return
  const desk = screen.exec(part)
  if (!onlyStatus && desk && action!=='setup') {
    const number=desk[1]
    if (action==='start'||action==='stop') {
      return number?'/noca screens '+number+' '+action:undefined
    }
    return number?'/noca screens '+number:'/noca screens'
  }
  if (action && action!=='open') return
  if (/^(?:stato|status|state|estado|etat|statut|zustand)$/u.test(part)) return '/noca status'
  if (onlyStatus) return
  if (/^(?:aiuto|aiutami|guida|comandi|help|help me with|guide|commands|ayuda|guia|comandos|aide|commandes|hilfe|befehle)$/u.test(part)) return '/noca help'
  if (/^(?:configurazione|impostazioni|installazione|setup|configuration|configuracion|instalacion|installation|einrichtung)$/u.test(part)) return '/noca setup'
  if (/^(?:(?:mio|my|main|host|mi|mon|mein|meinen) )?(?:pc|computer|windows|equipo|ordinateur|rechner|haupt-pc)(?: (?:principale|principal))?$/u.test(part)) return '/noca pc'
}

const planHeads = [
  /^(?:(?:crea|creami|creare|prepara|preparami|preparare|genera(?:mi|re)?) (?:un |il )?)?piano (?:(?:con|di) )?noca$|^pianifica(?:re)? con noca$/u,
  /^(?:(?:create|draft|prepare|make|build) (?:a |the )?)?(?:noca plan|plan (?:with|using) noca)$/u,
  /^(?:(?:crea|crear|prepara|preparar|haz|genera) (?:un |el )?)?plan (?:(?:con|de) )?noca$|^planifica(?:r)? con noca$/u,
  /^(?:(?:cree|creer|prepare|preparer|fais|genere) (?:un |le )?)?plan avec noca$|^planifie(?:r)? avec noca$/u,
  /^(?:(?:erstelle|erstelle mir|plane) (?:einen |den )?)?(?:noca[ -]plan|plan mit noca)$|^plane mit noca$/u,
]

// Conjunctions between nouns ("costs and revenue") are common in one goal.
// A second independent instruction after a comma or conjunction is ambiguous.
function anotherRequest(words:string) {
  return words.split(/, *| (?:e|ed|and|y|et|und) /u).slice(1).some(tail=>{
    const part=request(tail)
    return !!splitVerb(part)[0] ||
      /^(?:crea|invia|scrivi|esegui|scarica|salva|elimina|create|send|write|run|download|save|delete|envia|escribe|ejecuta|descarga|guarda|cree|envoie|ecris|execute|telecharge|enregistre|supprime|erstelle|sende|schreibe|speichere|losche)\b/u.test(part)
  })
}

// Goals are read from the source string, not the folded copy. Keep case,
// repeated spaces, accents and punctuation. Refuse ambiguous extra requests.
function plan(text:string):string|undefined {
  const separators = /:[ \t\u00a0\u202f]*|[ \t]+(?:per|for|to|para|pour|für|fu\u0308r|fur)[ \t]+/giu
  for (const separator of text.matchAll(separators)) {
    if (separator.index>200) break
    const head=request(text.slice(0,separator.index))
    if (!planHeads.some(re=>re.test(head))) continue
    const goal=text.slice(separator.index+separator[0].length)
    if (!validGoal(goal) || /[;]|[.!?]\s|(?:^|\s)\/\w/u.test(goal)) return
    const words=fold(goal)
    if (!/[\p{L}\p{N}]/u.test(goal) || /^(?:favore|favor)[.!?]?$/u.test(words)) return
    if (/\b(?:noca|non|mai|not|never|don't|no|nunca|pas|jamais|nicht|niemals|poi|then|also|despues|luego|puis|ensuite|dann|danach)\b/u.test(words)) return
    if (/^(?:come|how|como|comment|wie)\b/u.test(words) || anotherRequest(words)) return
    return '/noca plan '+goal
  }
}

export function naturalNoca(text:string):string|undefined {
  if (typeof text!=='string' || text.length>1280 || !/\bnoca\b/iu.test(text)) return
  // No quoted speech, fenced code, multiline input or hidden formatting.
  // An apostrophe inside a word (l'écran, NOCA's) is not a quotation.
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}"\x60«»“”„‘‹›]|(?:^|[^\p{L}])['’]|['’](?!\p{L})/u.test(text.replace(/\t/gu,' '))) return
  const source=text.trim()
  const command=plan(source) ?? (source.length<=200?simple(request(source)):undefined)
  if (!command) return
  const parsed=nocaCommand(command)
  if (!parsed || parsed.kind==='invalid') return
  return command
}
