import {bytes, type Step} from '../routines/plan.ts'
import {sensitive} from '../routines/saved.ts'

export type Destination = 'plan'|'delegate'|'team'|'chat'|'image'|'video'|'noca'|'noca-plan'|'noca-screens'|'models'|'components'|'library'
type Suggestion = {destination:Destination; agent:string; steps:Step[]}

// Each routine step receives just the preceding result, so the reviewer
// must carry the useful facts forward to the writer. A04 reads text only.
const tasks = {
  A01:'Dividi il lavoro in attività ordinate. Indica cosa serve e quale risultato aspettarsi da ciascuna.',
  A02:'Confronta i dati forniti. Raccogli i fatti utili con le fonti e segnala le informazioni mancanti.',
  A03:'Esamina il codice come testo. Proponi una soluzione con un esempio di prova senza eseguirla.',
  A04:'Usa solo le descrizioni visive fornite nel testo. Indica cosa si può dedurre e cosa resta da verificare.',
  A05:'Controlla la coerenza dei risultati. Riporta i fatti confermati con le fonti e separa le ipotesi e i dubbi.',
  A06:'Scrivi il testo nel formato richiesto. Mantieni i riferimenti alle fonti e segnala le conclusioni incerte.'
}
type Role = keyof typeof tasks

// Match the requested action first. A noun mentioned in a question,
// document title or example is not enough to suggest opening a tool.
function words(...groups:string[]) {
  return new Set(groups.join(' ').split(/\s+/))
}
const questions = words(
  'chat ciao come cosa perche quando dove quale spiega spiegami dimmi',
  'hello hi what why which when where how explain',
  'hola como que cuando donde cual explica explicame',
  'bonjour salut comment pourquoi quel quelle explique',
  'hallo wie was wo warum welche welcher welches erklare'
)
const create = words(
  'crea creami genera generami disegna realizza produci fai fammi',
  'create make generate draw design render produce',
  'haz hazme dibuja disena', 'cree genere dessine fais produis',
  'erstelle erzeuge zeichne gestalte generiere mach'
)
const manage = words(
  'apri mostra mostrami trova trovami cerca scegli cambia scarica installa aggiorna configura imposta gestisci carica libera',
  'open show find search pick choose select switch download install update configure manage load unload free',
  'abre muestra muestrame busca elige cambia descarga instala actualiza configura gestiona carga libera',
  'ouvre affiche montre cherche trouve choisis selectionne change telecharge installe gere charge libere',
  'offne zeige finde durchsuche suche wahle wechsle lade installiere aktualisiere konfiguriere verwalte entlade'
)
const inspect = words(
  'analizza analisi confronta paragona ricerca esamina', 'analyze analyse analysis compare research examine',
  'analiza analisis compara investiga examina', 'confronte recherche', 'analysiere vergleiche recherchiere untersuche'
)
const check = words('controlla verifica rivedi revisione review verify check revisa comprueba verifie revise prufe uberprufe kontrolliere')
const describe = words('descrivi describe decris beschreibe valuta evaluate evalua evalue bewerte')
const author = words('scrivi redigi riassumi sintetizza write draft summarize summarise escribe redacta resume ecris redige synthetise schreibe verfasse')
const writing = words(
  'rapporto rapporti resoconto relazione riassunto sintesi guida guide articolo lettera documentazione sceneggiatura testo scaletta',
  'report reports summary article email emails letter documentation storyboard prompt prompts script scripts text caption captions outline',
  'informe informes resumen guia articulo documentacion guion texto',
  'rapport rapports synthese scenario scenarios texte',
  'bericht berichte zusammenfassung anleitung artikel brief dokumentation drehbuch skript videoskript'
)
const code = words('codice codigo code quellcode funzione function funcion fonction funktion debug refactor python typescript javascript rust sql')
const images = words(
  'immagine immagini ritratto ritratti illustrazione illustrazioni', 'image images picture pictures photo photos portrait portraits',
  'logo logos poster illustration illustrations foto fotos imagen imagenes fotografia fotografias retrato retratos ilustracion ilustraciones',
  'bild bilder portrat plakat'
)
const videos = words('video videos clip clips videoclip videoclips film films filmato filmati animazione animazioni animation animations animacion animaciones kurzfilm')
const models = words('modello modelli model models modelo modelos modele modeles modell modelle modellen gguf safetensors gptq glimmer vram bildmodell')
const components = words(
  'componente componenti component components componentes composant composants komponente komponenten',
  'dipendenze dependencies dependencias dependances abhangigkeiten voce voice voz voix sprachpaket sprachpakete sprache',
  'whisper cuda ffmpeg pytorch python vulkan runtime omniparser tts stt'
)
const library = words('nota note appunti biblioteca notes library vault notas bibliotheque notizen bibliothek')
const assignment = words('delega assegna delegate assign asigna delegue confie delegiere beauftrage')
const parallel = /\b(?:in parallelo|parallel|en paralelo|en parallele|gleichzeitig|simultaneously|squadra di agenti|team of agents|equipo de agentes|equipe d agents|agententeam)\b/
const noca = /\b(?:noca|desktop virtual[ei]|virtual desktops?|escritorios? virtual(?:es)?|bureaux? virtuels?|virtuelle[nr]? desktops?)\b/

export function recommend(goal:string, t:(key:string)=>string):Suggestion {
  // Return fresh, editable values. The intent and role IDs are the only
  // information inferred from the request. Never translate or embed the input.
  const offer = (destination:Destination, agent:Role='A01', ...next:Role[]):Suggestion => ({
    destination,agent,steps:[agent,...next].map(id=>({agent:id,task:t(tasks[id])}))
  })
  if (!goal || goal.length>8000 || bytes(goal)>8000 || sensitive(goal)) return offer('plan')
  const normalized = goal.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/ß/g,'ss')
  if (sensitive(normalized)) return offer('plan')
  const text = normalized.replace(/[^a-z0-9]+/g,' ').trim()
    .replace(/^(?:per favore|puoi|please|can you|could you|por favor|puedes|peux tu|s il te plait|bitte|kannst du) /,'')
  if (!text || /^(?:non|do not|don t|not|no|ne|nicht)\b/.test(text)) return offer('plan')
  const tokens = text.split(' ')
  const first = tokens[0]
  const has = (group:Set<string>)=>tokens.some(token=>group.has(token))
  if (questions.has(first) || /^(?:che cosa|cos e|tell me|por que|qu est|c est quoi)\b/.test(text)) return offer('chat')

  const writingRequested = has(author) || has(writing) || /^fasse\b.*\bzusammen\b/.test(text)
  const analysis = has(inspect) || has(check) || has(describe)
  const picture = has(images), movie = has(videos)
  const coding = has(code)
  const reading = has(library)
  const aboutModel = has(models) || /\bqwen\w*\b/.test(text)
  const planning = /^(?:pianifica|plan|planifica|planifie|plane)\b/.test(text) ||
    create.has(first) && /\b(?:piano|plan)\b/.test(text)
  if (planning) return offer('plan','A01','A05')
  if (!writingRequested && !analysis) {
    if (manage.has(first) || /^(?:set up|mets a jour)\b/.test(text)) {
      if (noca.test(text)) return offer('noca')
      if (reading) return offer('library','A02')
      if (aboutModel) return offer('models')
      if (has(components)) return offer('components')
    }
    if (/^(?:noca|avvia noca|start noca|inicia noca|lance noca|starte noca)\b/.test(text)) return offer('noca')
    if (create.has(first) && !coding && (picture || movie)) {
      if (picture && movie) return offer('plan')
      return offer(picture?'image':'video','A06')
    }
  }
  const role:Role = coding?'A03' : analysis && !aboutModel && (picture || movie)?'A04' :
    has(inspect) || has(describe) || reading?'A02' : has(check)?'A05' : writingRequested?'A06' : 'A01'
  if (parallel.test(text) || /^(?:avvia una squadra|start a team|inicia un equipo|lance une equipe|starte ein team)\b/.test(text)) return offer('team',role)
  if (assignment.has(first)) return offer('delegate',role)
  if (writingRequested && (analysis || reading || coding)) {
    if (role==='A05') return offer('plan','A05','A06')
    if (role!=='A06') return offer('plan',role,'A05','A06')
  }
  if (role!=='A01') return offer('delegate',role)
  return offer('plan')
}
