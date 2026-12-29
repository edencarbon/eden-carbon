import { nocaCommand, nocaSuggestions } from './noca/command.ts'

// Only complete, leading tokens are local commands. Keep paths, quoted
// examples, inline code and message bodies out of the command dispatcher.
const serviceShortcuts = new Map<string,string>([
 ['api','api-keys'],['api-keys','api-keys'],
 ...['connessioni','connections','conexiones','connexions','verbindungen'].map(word=>[word,'connessioni'] as const),
 ...['costi','uso','costs','usage','api-usage','costes','costos','coûts','couts','kosten'].map(word=>[word,'api-usage'] as const),
 ['offline','offline'],
 ...Object.entries({
   componenti:['componenti','components','setup','componentes','composants','komponenten'],
   schermi:['schermi','screens','pantallas','écrans','ecrans','bildschirme'],
   aiuto:['aiuto','help','guida','ayuda','aide','hilfe'],
   installati:['installati','models','modelli','modelos','modèles','modelle'],
   modello:['modello','hub'],download:['download','downloads'],
   agente:['agente','agenti','agents','agentes','agenten'],
   squadra:['squadra','team','equipo','équipe','equipe'],live:['live'],
   basalt:['basalt'],
   libera:['libera','unload','vram','liberar','libérer','liberer','entladen'],
   parallela:['parallela','parallel','paralelo','parallèle','parallele','squadra-parallela','parallel-team','equipo-paralelo','équipe-parallèle','paralleles-team'],
   incarichi:['incarichi','lavori','jobs','trabajos','tâches','taches','aufträge','auftraege'],
   storia:['storia','cronologia','history','historial','historique','verlauf'],
   backup:['backup','respaldo','copia-de-seguridad','sauvegarde','sicherung'],
   confronta:['confronta','compare','comparar','comparer','vergleichen','arena'],
   stop:['stop'],pausa:['pausa','pause'],
   coordina:['coordina','coordinatore','coordinate','coordinator','coordinar','coordinador','coordonner','coordinateur','koordinieren','koordinator'],
   lavoro:['lavoro','delegate','delega','delegar','déléguer','deleguer','zuweisen'],nodi:['nodi','nodes'],
   plugin:['plugin','plugins'],skill:['skill','skills'],mcp:['mcp'],
   visione:['visione','vision','visión'],voce:['voce','voice','voz','voix','stimme'],
   sistema:['sistema','system','système'],impostazioni:['impostazioni','settings','ajustes','paramètres','einstellungen'],
 }).flatMap(([id,words])=>words.map(word=>[word,id] as const)),
] as const)
export function serviceShortcut(text:string){
 const token=/^\s*\/([^\s/\\:]+)(?=\s|$)/u.exec(text)
 if(!token)return
 const id=serviceShortcuts.get(token[1].normalize('NFC').toLowerCase())
 return id ? {id,extra:!!text.slice(token[0].length).trim()} : undefined
}

// Replacing a message with a navigation shortcut should not erase it. Do not
// retain a previous command, a NOCA goal or any of their arguments here.
export function beforeShortcut(before:string,next:string,saved:string){
 if(!next.trimStart().startsWith('/'))return ''
 return before.trimStart().startsWith('/')?saved:before
}

export function triggerAt(text:string,end:number){
 if(nocaCommand(text)){
   const start=text.indexOf('/')
   if(end!==text.length||!nocaSuggestions(text).length)return null
   return {mode:'/',search:text.slice(start+1),start,end}
 }
 if(serviceShortcut(text)?.extra)return null
 const before=text.slice(0,end)
 const line=before.split('\n').pop()||''
 if(/^\s*>/.test(line)||(before.match(/```/g)||[]).length%2||(line.match(/(?<!`)`(?!`)/g)||[]).length%2)return null
 const match=before.match(/(?:^|\s)([/@])([^\s/@\\:]*)$/u)
 if(!match)return null
 const start=end-match[2].length-1
 // Plain text containing a command is a message. Keep @ references inline.
 if(match[1]==='/'&&(text.slice(0,start).trim()||text.slice(end).trim()))return null
 // Only replace an entire reference. Selecting @Br inside @Brief would
 // leave "ief" in the message.
 if(match[1]==='@'&&end<text.length&&/[^\s/@\\:]/u.test(text[end]))return null
 return {mode:match[1],search:match[2],start,end}
}

// The References button asks for an attachment, never a replacement of
// the active selection. Keep the original boundaries for Enter and Esc.
export function referenceShortcut(text:string,start:number,end:number){
 const pos=start!==end||/\S/u.test(text.slice(start,start+1))?text.length:start
 const before=text.slice(0,pos),after=text.slice(pos)
 const prefix=before+(/\S$/u.test(before)?' @':'@')
 const value=prefix+after,offset=prefix.length
 if(triggerAt(value,offset)?.mode==='@')return {value,offset,before,after,prefix,suffix:after}
 // Inside a quotation or unclosed code block, use the start of the
 // message. The normal typed-token rules still apply everywhere else.
 return {value:'@ '+text,offset:1,before:'',after:text,prefix:'@',suffix:' '+text}
}
