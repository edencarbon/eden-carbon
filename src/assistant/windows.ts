// Only the whole, unquoted user draft is eligible. No app, target, file,
// command or other parameter can be extracted from text or from a reply.
export type WindowsIntent = 'computer' | 'list' | 'organize' | 'maximize' | 'pair' | 'notepad'

const requests: Record<WindowsIntent, RegExp[]> = {
  computer: [
    /^(?:(?:usa|usare|controlla|controllare|gestisci|gestire|mostrami|mostrarmi|apri|aprire)|(?:interagisci|interagire) con) (?:tutto )?(?:il |questo )?(?:mio )?(?:pc|computer)(?: principale)?$/,
    /^(?:use|control|manage|show me|open|interact with) (?:my|this|the) (?:(?:whole|entire|main) )?(?:pc|computer)$/,
    /^(?:apri|mostrami|attiva) (?:i )?controlli (?:di windows|del (?:mio )?pc)$/,
    /^(?:show|open) (?:the )?(?:windows|pc) controls$/,
    /^(?:usa|usar|controla|controlar|gestiona|gestionar|muestrame|interactua con) (?:mi|este|el) (?:pc|ordenador|equipo|computador)(?: principal)?$/,
    /^(?:utilise|utiliser|controle|controler|gere|gerer|montre-moi|montre moi|interagis avec) (?:mon|cet|ce) (?:pc|ordinateur)(?: principal)?$/,
    /^(?:nutze|verwende|steuere|kontrolliere|bediene|zeige mir|zeig mir) (?:meinen|diesen|den) (?:haupt-?)?(?:pc|computer|rechner)$/,
    /^(?:meinen|diesen|den) (?:haupt-?)?(?:pc|computer|rechner) (?:nutzen|verwenden|steuern|bedienen)$/,
  ],
  list: [
    /^(?:mostra(?:mi)?|mostrare|mostrarmi|elenca(?:mi)?|elencare|elencarmi|fammi vedere) (?:tutte )?(?:le )?(?:finestre|app|applicazioni)(?: aperte)?(?: (?:sul (?:mio )?pc|su windows|di windows))?$/,
    /^(?:quali|che) (?:finestre|app|applicazioni) (?:sono aperte|ho aperte)$/,
    /^(?:show(?: me)?|list) (?:all )?(?:the |my )?(?:open )?(?:windows|apps|applications)(?: on (?:my |this )?pc)?$/,
    /^what (?:windows|apps|applications) are open$/,
    /^(?:muestra(?:me)?|mostrar(?:me)?|lista|listar|ensename) (?:todas )?(?:las )?(?:ventanas|aplicaciones)(?: abiertas)?$/,
    /^(?:affiche|afficher|montre[- ]moi|montrer|liste|lister) (?:toutes )?(?:les |mes )?(?:fenetres|applications)(?: ouvertes)?$/,
    /^(?:(?:zeig|zeige|liste) (?:mir )?(?:alle |die )?(?:offene[n]? )?(?:fenster|apps)(?: an)?|(?:alle |die )?(?:offene[n]? )?(?:fenster|apps) (?:anzeigen|auflisten))$/,
  ],
  organize: [
    /^(?:organizza|organizzare|gestisci|gestire|sistema|sistemare) (?:le )?finestre(?: aperte)?$/,
    /^(?:manage|organize|organise|arrange) (?:the |my )?(?:open )?windows$/,
    /^(?:organiza|organizar|gestiona|gestionar) (?:las )?ventanas$/,
    /^(?:organise|organiser|gere|gerer) (?:les |mes )?fenetres$/,
    /^(?:ordne (?:die )?fenster an|(?:die )?fenster (?:anordnen|verwalten))$/,
  ],
  maximize: [
    /^(?:massimizza|massimizzare|ingrandisci|ingrandire) (?:una |la )?finestra$/,
    /^(?:metti|mettere|porta) (?:una |la )?finestra a (?:tutto schermo|schermo intero)$/,
    /^(?:maximize|maximise) (?:a |the )?window$/,
    /^(?:maximiza|maximizar) (?:una |la )?ventana$/,
    /^(?:agrandis|agrandir|maximise|maximiser) (?:une |la )?fenetre$/,
    /^(?:maximiere (?:ein |das )?fenster|(?:ein |das )?fenster maximieren)$/,
  ],
  pair: [
    /^(?:(?:affianca|affiancare) (?:(?:le )?(?:due |2 )?)finestre|(?:metti|mettere) (?:due|2) finestre affiancate)$/,
    /^(?:tile (?:two|2) windows|(?:put|arrange|show) (?:two|2) windows side by side)$/,
    /^(?:coloca|colocar|pon|poner) (?:dos|2) ventanas (?:en paralelo|lado a lado)$/,
    /^(?:place|placer|affiche|afficher|mets|mettre) (?:deux|2) fenetres cote a cote$/,
    /^(?:ordne (?:zwei|2) fenster nebeneinander an|(?:zwei|2) fenster nebeneinander anordnen)$/,
  ],
  notepad: [
    /^(?:apri|aprire|aprimi|aprirmi|avvia|avviare|lancia|lanciare) (?:il )?(?:blocco ?note|notepad)(?: di windows)?$/,
    /^(?:open|launch|start) (?:the )?(?:windows )?notepad$/,
    /^(?:abre|abrir|inicia|iniciar) (?:el )?(?:bloc de notas|notepad)(?: de windows)?$/,
    /^(?:ouvre|ouvrir|lance|lancer) (?:le )?(?:bloc[- ]notes|notepad)(?: de windows)?$/,
    /^(?:(?:offne|starte) (?:den )?(?:windows[- ])?(?:editor|notepad)|(?:den )?(?:windows[- ])?(?:editor|notepad) (?:offnen|starten))$/,
  ],
}

export function windowsIntent(draft: string): WindowsIntent | undefined {
  if (!draft || draft.length > 180 || !/^[\p{L}\p{M}2 ,?¿!.-]+$/u.test(draft)) return
  const phrase = draft.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .trim().replace(/ +/g, ' ').replace(/^¿/, '').replace(/ ?[!?.]$/, '')
    .replace(/^(?:eden|eden carbon)[,]? /, '')
    .replace(/^(?:per favore|please|por favor|bitte),? /, '')
    .replace(/^(?:puoi|potresti|mi puoi|mi potresti|can you|could you|puedes|podrias|peux-tu|pourrais-tu|kannst du|konntest du) /, '')
    .replace(/^(?:please|bitte) /, '')
    .replace(/,? (?:per favore|please|por favor|bitte)$/, '')
  for (const [intent, phrases] of Object.entries(requests)) {
    if (phrases.some(re => re.test(phrase))) return intent as WindowsIntent
  }
}
