// Only complete, leading tokens are local commands. Keep paths, quoted
// examples, inline code and message bodies out of the command dispatcher.
const serviceShortcuts = new Map<string,string>([
 ['api','api-keys'],['api-keys','api-keys'],
 ...['connessioni','connections','conexiones','connexions','verbindungen'].map(word=>[word,'connessioni'] as const),
 ...['costi','uso','costs','usage','api-usage','costes','costos','coûts','couts','kosten'].map(word=>[word,'api-usage'] as const),
 ['offline','offline'],
] as const)
export function serviceShortcut(text:string){
 const token=/^\s*\/([^\s/\\:]+)(?=\s|$)/u.exec(text)
 if(!token)return
 const id=serviceShortcuts.get(token[1].toLowerCase())
 return id ? {id,extra:!!text.slice(token[0].length).trim()} : undefined
}

export function triggerAt(text:string,end:number){
 const before=text.slice(0,end)
 const line=before.split('\n').pop()||''
 if(/^\s*>/.test(line)||(before.match(/```/g)||[]).length%2||(line.match(/(?<!`)`(?!`)/g)||[]).length%2)return null
 const match=before.match(/(?:^|\s)([/@])([^\s/@\\:]*)$/u)
 if(!match)return null
 return {mode:match[1],search:match[2],start:end-match[2].length-1,end}
}
