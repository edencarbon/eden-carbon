import { listObjects } from '../client'
import { tr } from '../i18n'
import type { State } from '../types'

export type Agent = {id:string; name:string; instructions:string; model:string; rev?:number}

// Keep the IDs and built-in names submitted to job.create stable across locales.
const base = [
  ['Coordinatore', 'Piano e dipendenze', 'Organizza il lancio di una piccola app in cinque passaggi. Indica cosa va fatto prima.'],
  ['Ricerca', 'Analisi delle fonti fornite', 'Confronta le fonti che ti fornisco. Distingui i fatti confermati dalle domande aperte.'],
  ['Codice', 'Revisione testuale del codice', 'Controlla questa funzione e suggerisci un test per i valori negativi.\n\nfunction double(n) { return n + 2 }'],
  ['Visione', 'Solo descrizioni testuali', 'Una finestra ha tre pulsanti identici e nessuna etichetta. Come la renderesti più chiara?'],
  ['Verifica', 'Controllo dei risultati', 'Il prezzo scende da 100 a 80 euro. Un aumento del 20% lo riporta a 100? Controlla il calcolo.'],
  ['Documentazione', 'Report e sintesi Markdown', 'Scrivi una guida in Markdown per preparare una riunione di 15 minuti.']
]

export function agents(s:State):Agent[] {
  return [
    ...base.map(([name,instructions],i)=>({id:'A0'+(i+1),name,instructions,model:''})),
    ...listObjects<{instructions:string;model:string}>(s,'agent').map(a=>({...a.data,id:a.id,name:a.name,rev:a.rev}))
  ]
}

export const agentLabel = (a:Agent)=>a.rev?a.name:tr(a.name)
export const description = (a:Agent)=>a.rev?a.instructions:tr(a.instructions)
export function example(a:Agent){
  if(a.rev)return ''
  const prompt = base[Number(a.id.slice(1))-1]?.[2]
  if(!prompt)return ''
  const [sentence,code] = prompt.split('\n\n')
  return tr(sentence)+(code?'\n\n'+code:'')
}
