import {sensitive} from '../routines/saved.ts'
import {fits} from './intent.ts'

// Exact destinations only. In particular, don't reuse palette search here:
// its help text and aliases also match questions and destructive actions.
const pages = new Map<string,string>()
for (const [command, labels] of Object.entries({
  impostazioni: 'impostazioni|settings|ajustes|configuracion|parametres|einstellungen',
  installati: 'modelli|installati|modelli installati|modelli scaricati|models|installed models|downloaded models|modelos|modelos instalados|modeles|modeles installes|modelle|installierte modelle|installierten modelle',
  hub: 'model hub|catalogo modelli|model catalog|catalogo de modelos|catalogue de modeles|modellkatalog',
  download: 'download|downloads|cronologia download|cronologia dei download|download history|descargas|telechargements',
  componenti: 'componenti|components|componentes|composants|komponenten',
  api: 'chiavi api|chiave api|api keys|api key|clave api|claves api|claves de api|cle api|cles api|cles d’api|api-schlussel|api schlussel',
  mcp: 'mcp|server mcp|mcp server|servidor mcp|serveur mcp|mcp-server',
  agenti: 'agenti|agents|agentes|agenten',
  schermi: 'desktop|desktop windows|windows desktop|schermi|schermo|screens|screen|escritorio|escritorio de windows|pantallas|pantalla|bureau|bureau windows|ecrans|ecran|bildschirme|bildschirm|windows-desktop',
  coordina: 'coordinatore|coordinator|coordinador|coordinateur|koordinator',
  connessioni: 'connessioni|connections|conexiones|connexions|verbindungen',
  plugin: 'plugin|plugins|complementos|extensions',
  skill: 'skill|skills',
  sistema: 'sistema|system|systeme',
  voce: 'voce|voice|voz|voix|stimme',
  visione: 'visione|visione locale|vision|local vision|vision local|vision locale|bildanalyse|lokale bildanalyse',
  lavori: 'lavori|jobs|trabajos|taches|auftrage',
})) {
  for (const label of labels.split('|')) pages.set(label,'/'+command)
}

const fold = (s:string) => s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/'/g,'’').replace(/\s+/gu,' ').trim()
const please = /^(?:per favore|please|por favor|s[’']il te pla[iî]t|bitte),?\s+/iu
const open = /^(?:apri(?:mi)?|mostra(?:mi)?|visualizza|open|show(?: me)?|abre(?:me)?|muestra(?:me)?|ouvre|affiche|montre(?:-moi)?|offne|zeige?(?: mir)?) /
const article = /^(?:il |lo |la |le |gli |i |l’|the |el |los |las |les |den |die |das )?(?:miei |mie |my |mis |mes |meine |meinen )?/
function navigation(text:string) {
  const phrase = fold(text).replace(/[.!]$/,'').replace(/,? (?:per favore|please|por favor|s’il te plait|bitte)$/,'')
  if (open.test(phrase)) return pages.get(phrase.replace(open,'').replace(article,''))
  // Both surfaces require a separate user action. Neither connects a server
  // nor releases memory merely by opening the page or dialog.
  if (/^(?:connetti|collega|connect(?: to)?|conecta|connecte|verbinde) (?:(?:un|an|the|einen) )?(?:(?:server|servidor|serveur) mcp|mcp(?:[ -]server)?)$/.test(phrase)) return '/mcp'
  if (/^(?:libera (?:la )?vram|free (?:up )?(?:the )?vram|libere (?:la )?vram|gib (?:den )?vram frei|vram freigeben)$/.test(phrase)) return '/libera'
}

// Match the instruction in the original text so decomposed accents, case,
// spacing and punctuation in a reviewed prompt survive unchanged.
const draft = /^(?:(coordina|coordinate|coordonne|koordiniere)|(?:genera(?:mi)?|crea(?:mi)?|generate|create|make|g[ée]n[èé]re|cr[ée]e|erstelle|generiere|erzeuge)\s+(?:un[’']|(?:un|una|an?|une|ein|eine)\s+)?(immagine|imagen?|bild|v[ií]d[eé]o))(?=\s|:|$)/iu
const sequence = /\b(?:poi|quindi|then|luego|despues|puis|ensuite|dann|danach)\b/
const clauses = /[,.!+&]|\b(?:e|ed|oppure|o|and|or|y|et|ou|und|oder)\b/
const another = /^(?:coordina|coordinate|coordonne|koordiniere|genera|crea|create|generate|make|genere|cree|erstelle|generiere|erzeuge|connetti|collega|connect|conecta|connecte|verbinde|libera|free|libere|gib)\b/
const unsafe = /^(?:non|no|not|never|ne|nicht|kein|don’t|do not|avvia|ferma|stop|start|scarica|installa|install|download|esegui|run|elimina|cancella|delete|remove|borra|supprime|losche|offline|online)\b/
const otherMedia = /^(?:(?:un|una|an?|une|ein|eine) |un’)?(?:immagine|imagen?|bild|video)\b/
function ambiguous(prompt:string) {
  const words = fold(prompt)
  if (sequence.test(words) || /^(?:come|how|como|comment|wie|and|und|et|or|ou|oppure)\b/.test(words)) return true
  if (navigation(prompt) || draft.test(prompt)) return true
  return words.split(clauses).some((part,i)=>{
    const phrase = part.trim().replace(please,'')
    return unsafe.test(phrase) || i>0 && (open.test(phrase) || another.test(phrase) || otherMedia.test(phrase))
  })
}

/** Suggest one existing, reviewable shortcut. Never consume a normal message. */
export function naturalApp(text:string): string | undefined {
  if (typeof text!=='string' || !text || text.length>20_064) return
  const value = text.trimStart().replace(please,'')
  const normalized = value.normalize('NFKC')
  if (!value || sensitive(value) || sensitive(normalized) ||
      /[\r\n\u2028\u2029?¿;\x60"“”„«»<>]|(?:^|\s)['’‘/]|['’](?=\s|$)|@provider\b|\bnoca\b/iu.test(normalized)) return
  const head = draft.exec(value)
  if (!head) return navigation(value)
  const tail = value.slice(head[0].length).trimStart()
  const prompt = tail.startsWith(':') ? tail.slice(1).trimStart() :
    head[1] ? tail : tail.replace(/^(?:di|de|of|von)(?:\s+|$)/iu,'')
  if (!prompt || !/[\p{L}\p{N}]/u.test(prompt) || ambiguous(prompt) || /^[/@:]/.test(prompt)) return
  if (head[1]) return fits('chat',prompt) ? '/coordina '+prompt : undefined
  const kind = fold(head[2])==='video' ? 'video' : 'image'
  if (fits(kind,prompt)) return '/'+kind+' '+prompt
}
