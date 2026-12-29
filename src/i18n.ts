// Locale is changed at the same time as the application snapshot.
// Only application strings go through tr(). Documents, conversation text and names stay untouched.
import keys from 'virtual:eden-language/it'
import english from 'virtual:eden-language/en'
import spoken from 'virtual:eden-language/spoken'

export const languages = [['en','English'],['it','Italiano'],['es','Español'],['fr','Français'],['de','Deutsch']] as const
export type Language=typeof languages[number][0]
const columns: Record<Language,number>={it:0,en:1,es:2,fr:3,de:4}
const rows=new Map(keys.map((key,index)=>[key,index]))
const speech=new Map(spoken.map(row=>[row[0],row]))
const translations:Partial<Record<Language,string[]>>={it:keys,en:english}
const loaders={
 es:()=>import('virtual:eden-language/es'),
 fr:()=>import('virtual:eden-language/fr'),
 de:()=>import('virtual:eden-language/de'),
}
const pending:Partial<Record<Language,Promise<void>>>={}
const unavailable=new Set<Language>()
const resolveCode=(input:string)=>languages.find(([code])=>code===input)?.[0]||'en'

// Loading can overlap a newer snapshot. Only its eventual owner may change
// the visible language. A failed local module is retried on the next launch.
export function prepareLanguage(input:string){
 const code=resolveCode(input)
 if(code==='it'||code==='en'||translations[code]||unavailable.has(code))return
 return pending[code]??=loaders[code]().then(({default:column})=>{
   if(column.length!==keys.length)throw Error('Incomplete language column')
   translations[code]=column
 }).catch(()=>{unavailable.add(code)})
}

let active:Language='en'
export function applyLanguage(language:string){
 const code=resolveCode(language)
 active=translations[code]?code:'en'
 document.documentElement.lang=active
 return active===code
}
export const language=()=>active
export const regional=()=>({it:'it-IT',en:'en-GB',es:'es-ES',de:'de-DE',fr:'fr-FR'})[active]
// The spoken language may differ from the interface language.
export function labelIn(locale:Language,key:string){
 // Older service errors name an internal counter that is no longer editable.
 const label=key==='Budget insufficiente per testo e risposta'
   ?'Questa chat ha raggiunto il limite del servizio. Riduci la risposta massima o avvia una nuova chat.':key
 const index=rows.get(label)
 if(index===undefined)return label
 return translations[locale]?.[index]??speech.get(label)?.[columns[locale]]??english[index]
}
export function tr(key:string,values:Record<string,string|number>={}){
 const label=labelIn(active,key)
 return label.replace(/\{(\w+)\}/g,(token,k)=>String(values[k]??token))
}
export function localTitle(text:string) {
 return text==='Nuova chat'||text==='Generale'?tr(text):text
}
export function spaceName(text:string) {
 return ['Studio e compiti','Coding e app','Ricerca e AI','Creatività','Gaming e PC','Personale','Lavoro e progetti'].includes(text)?tr(text):text
}
export function userLabel(text:string){return text==='Utente'?tr(text):text}
export function greet(text:string){return text==='Bentornato'?tr(text):text}
