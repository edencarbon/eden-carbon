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
    .replace(/’/gu,"'").trim().replace(/[?!.,]+$/u,'').replace(/\s+/gu,' ').trim()
}

// Complete searches only. Never parse an object name or a slash command here.
// Each destination opens a list, preferences or help. The user chooses the item.
// Destinations are fixed identifiers. Never put the user's free text into
// a URL, a preference value, a CSS selector or a recent command.
const preferenceTerms = {
  'ui-theme':[
    'tema','temi','aspetto','cambia tema','ripristina aspetto',
    'theme','themes','appearance','change theme','reset appearance',
    'apariencia','cambiar tema','restablecer apariencia','thème','apparence','changer de thème','réinitialiser l’apparence',
    'design','darstellung','design ändern','darstellung zurücksetzen',
  ],
  'ui-accent':[
    'colore','colori','colore in evidenza','cambia colore','accent color','accent colour','color','colors','colour','colours',
    'color de acento','cambiar color','colores','couleur','couleurs','couleur d’accentuation','changer de couleur','akzentfarbe','farbe','farben',
  ],
  'ui-backdrop':[
    'sfondo','sfondo eden','cambia sfondo','sfondo interattivo','sfondo statico','spegni sfondo',
    'background','eden background','change background','interactive background','still background','turn off background',
    'fondo','fondo eden','cambiar fondo','fondo interactivo','fondo estático','apagar fondo',
    'arrière-plan','arrière-plan eden','changer l’arrière-plan','arrière-plan interactif','arrière-plan statique','désactiver l’arrière-plan',
    'hintergrund','eden-hintergrund','hintergrund ändern','interaktiver hintergrund','statischer hintergrund','hintergrund ausschalten',
  ],
  'ui-mode':[
    'modalità interfaccia','essenziale','avanzata','modalità essenziale','modalità avanzata',
    'interface mode','essential','advanced','essential mode','advanced mode',
    'modo de interfaz','esencial','avanzada','modo esencial','modo avanzado',
    'mode d’interface','essentielle','avancée','mode essentiel','mode avancé',
    'oberflächenmodus','kompakt','erweitert','kompakter modus','erweiterter modus',
  ],
  'ui-motion':['animazioni','riduci movimento','animations','reduce motion','animaciones','reducir movimiento','réduire les animations','animationen','bewegung reduzieren'],
  'ui-wave':[
    'onda','onda della home','pausa onda','metti in pausa l’onda','riprendi l’onda',
    'wave','home wave','pause wave','resume wave',
    'onda de inicio','pausar la onda','reanudar la onda',
    'vague','vague de l’accueil','mettre la vague en pause','relancer la vague',
    'welle','welle auf der startseite','welle pausieren','welle fortsetzen',
  ],
  'ui-zoom':['zoom','zoom interfaccia','interface zoom','zoom de interfaz','zoom de la interfaz','zoom de l’interface','oberflächenzoom'],
  'ui-density':['densità','densità interfaccia','density','interface density','densidad','densité','dichte'],
  'ui-start':['area iniziale','pagina iniziale','schermata iniziale','start page','startup page','página inicial','page de démarrage','startseite'],
  'ui-language':['lingua','lingue','cambia lingua','language','languages','change language','idioma','cambiar idioma','langue','changer de langue','sprache','sprache ändern'],
} as const
export type PreferenceTarget=keyof typeof preferenceTerms
export const preferenceLabel:Record<PreferenceTarget,string>={
  'ui-theme':'Tema','ui-accent':'Colore in evidenza','ui-backdrop':'Sfondo EDEN',
  'ui-mode':'Modalità interfaccia','ui-zoom':'Zoom interfaccia','ui-language':'Lingua',
  'ui-motion':'Animazioni','ui-wave':'Onda della Home','ui-density':'Densità','ui-start':'Area iniziale',
}
const settings=new Map<string,PreferenceTarget>()
for(const id of Object.keys(preferenceTerms) as PreferenceTarget[]){
  for(const phrase of preferenceTerms[id])settings.set(normalize(phrase),id)
}
export function preferenceTarget(query:string){
  return settings.get(normalize(query))
}

const guideTerms = {
  storia:[
    'elimina chat','elimina la chat','cancella chat','cancella conversazione','elimina conversazione','elimina la conversazione','elenco chat','tutte le chat',
    'delete chat','delete a chat','remove chat','delete conversation','delete a conversation','chat list','all chats',
    'eliminar chat','eliminar el chat','borrar chat','eliminar conversación','lista de chats','todos los chats',
    'supprimer la discussion','supprimer une discussion','supprimer la conversation','liste des discussions','toutes les discussions',
    'chat löschen','unterhaltung löschen','chatliste','alle chats',
  ],
  agente:[
    'elimina agente','elimina un agente','rimuovi agente','nascondi agente','mostra nascosti','mostra agenti nascosti','ripristina agente',
    'delete agent','delete an agent','remove agent','hide agent','show hidden agents','restore agent',
    'eliminar agente','eliminar un agente','ocultar agente','mostrar agentes ocultos','restaurar agente',
    'supprimer l’agent','supprimer un agent','masquer l’agent','masquer un agent','afficher les agents masqués','restaurer un agent',
    'agent löschen','agenten löschen','agent ausblenden','agenten ausblenden','ausgeblendete agenten anzeigen','agent wieder einblenden',
  ],
  impostazioni:[...settings.keys()],
  aiuto:[
    'barra laterale','apri navigazione','espandi navigazione','riduci navigazione','espandi barra laterale','riduci barra laterale',
    'sidebar','side bar','open navigation','expand sidebar','collapse sidebar',
    'barra lateral','abrir navegación','expandir barra lateral','contraer barra lateral',
    'barre latérale','ouvrir la navigation','développer la barre latérale','réduire la barre latérale',
    'seitenleiste','navigation öffnen','seitenleiste erweitern','seitenleiste einklappen',
  ],
} as const
type GuideDestination=keyof typeof guideTerms
const destinations=new Map<string,GuideDestination>()
for(const id of Object.keys(guideTerms) as GuideDestination[]){
  for(const phrase of guideTerms[id])destinations.set(normalize(phrase),id)
}
export function guideDestination(query:string){
  return destinations.get(normalize(query))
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
