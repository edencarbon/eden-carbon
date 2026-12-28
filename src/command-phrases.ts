// Search phrases point to existing command IDs. They never dispatch an action
// or become slash commands in a message. Keep related destinations distinct.
const topics:Record<string,string[]> = {
  installati:[
    'glimmer','muse glimmer','muse-glimmer','glimmer unrestricted','glimmer uncensored',
    'i miei modelli','modelli','modelli installati','modelli già scaricati','modelli scaricati',
    'dove sono i modelli','dove sono i miei modelli','ho già un modello','modello mancante',
    'modelli mancanti','modello già scaricato','non trovo il modello','controlla i file locali',
    'my models','models','installed models','downloaded models','already downloaded',
    'where are my models','where are my downloaded models','missing models','missing model',
    'find my models','i already have a model','check local files',
  ],
  modello:['scarica modello','scarica modelli','importa gguf','download a model','download models','import gguf'],
  libera:[
    'libera memoria','libera vram','libera ram','togli dalla vram','togli il modello dalla vram',
    'scarica dalla memoria','scarica il modello dalla memoria','scarica modello dalla vram','scarica dalla vram',
    'unload model','free memory','free vram','free ram','unload gguf','unload basalt',
    'liberar vram','liberar ram','libérer la vram','libérer la ram','vram freigeben','ram freigeben',
  ],
  download:[
    'nascondi dalla cronologia','elimina file parziale','hide from history','delete partial file',
    'cronologia download','cronologia dei download','svuota cronologia','svuota cronologia download',
    'cancella cronologia download','cancella la cronologia dei download','cancella download passati',
    'rimuovi dalla cronologia','pulisci elenco download','download passati','download completati',
    'download history','clear history','clear download history','clear downloads','remove from history',
    'delete download history','past downloads','completed downloads','download queue','where are my downloads',
  ],
  storia:['cronologia chat','chat history'],
  connessioni:[
    'basalt','strata','ollama','connessione','connection','collega basalt','avvia basalt','ferma basalt',
    'scollega chat','scollega servizio','scollega api',
    'scollega','disconnetti','cambia servizio','cambia connessione','modifica connessione',
    'gestisci connessione','servizi locali','scollega basalt','cambia provider',
    'connect basalt','start basalt','stop basalt','disconnect chat','disconnect service','disconnect api',
    'disconnect','change service','change connection','edit connection','manage connection',
    'local services','disconnect basalt','switch provider','change provider',
  ],
  'api-keys':['chiavi api','chiave api','collega api','cambia chiave api','api keys','api key','connect api','change api key'],
  'api-usage':['utilizzo api','api usage','costi api','api costs'],
  agente:[
    'agenti','agente locale','come usare gli agenti','scegli un agente','collega agente','collega modello agente',
    'risposte basalt','riprendi incarico','agents','agent','local agents','choose an agent','how to use agents',
    'connect an agent','agent model','basalt replies','resume task',
  ],
  lavoro:[
    'assegna','assegna un compito','assegna un obiettivo','assegna un incarico','affida un compito',
    'delega un lavoro','nuovo incarico','assign','assign a task','assign task','assign a goal','delegate a task','new task',
  ],
  noca:[
    'nvidia noca','avvia noca','attiva noca','configura noca','installa noca','collega basalt a noca',
    'ferma noca','piano noca','start noca','enable noca','set up noca','install noca','connect basalt to noca',
    'stop noca','noca plan',
  ],
  visione:[
    'visione locale','vision','local vision','visión local','vision locale','lokale bildanalyse',
    'descrivi immagine','descrivi l’immagine','rileva icone','analizza immagine','describe image',
    'describe the image','detect icons','analyze image','omniparser','qwen3-vl','qwen vision',
  ],
  schermi:[
    'schermo','schermi','monitor','lock','secondo monitor','secondo schermo','sposta eden','mostra finestre',
    'vedi schermi','vedere lo schermo','controlla schermo','anteprima dal vivo','scegli cosa mostrare',
    'screen','screens','displays','second monitor','second screen','move eden','show windows',
    'switch windows','view screens','screen preview','live preview','choose what to show',
  ],
  live:['live view','coda del progetto','stato lavori','registro lavori','project queue','job queue','job status'],
}

function normalize(query:string) {
  return query.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
    .replace(/[?!.,]+$/u,'').replace(/\s+/gu,' ').trim()
}

const names=new Map<string,string>()
for(const [id,phrases] of Object.entries(topics)) {
  for(const phrase of phrases) names.set(normalize(phrase),id)
}

// Exact phrases outrank a favorite whose help happens to mention the same term.
// While typing a phrase, show the matching command once, even with many aliases.
export function phraseMatches(query:string){
  const term=normalize(query)
  const partial=new Set<string>()
  if(term.length>=2)for(const [phrase,id] of names)if(phrase.startsWith(term))partial.add(id)
  return {exact:names.get(term),partial}
}
