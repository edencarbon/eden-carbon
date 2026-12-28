// Locale is changed at the same time as the application snapshot.
// Only application strings go through tr(). Documents, conversation text and names stay untouched.
export const languages = [['en','English'],['it','Italiano'],['es','Español'],['fr','Français'],['de','Deutsch']] as const
export type Language=typeof languages[number][0]
const columns: Record<Language,number>={it:0,en:1,es:2,fr:3,de:4}
const texts=new Map<string,string[]>()
const sources=import.meta.glob<string>('./locales/*.txt',{eager:true,query:'?raw',import:'default'})
for(const content of Object.values(sources)){
 for(const line of content.split(/\r?\n/)){
   if(!line.trim()||line.startsWith('//'))continue
   const cols=line.split('|')
   if(cols.length!==5||cols.some(v=>!v)) throw Error('Invalid language row '+cols[0])
   if(texts.has(cols[0]))throw Error('Repeated language row '+cols[0])
   texts.set(cols[0],cols)
 }
}
let active:Language='en'
export function applyLanguage(language:string){
 active=languages.find(([code])=>code===language)?.[0]||'en'
 document.documentElement.lang=active
}
export const language=()=>active
export const regional=()=>({it:'it-IT',en:'en-GB',es:'es-ES',de:'de-DE',fr:'fr-FR'})[active]
// The spoken language may differ from the interface language.
export function labelIn(locale:Language,key:string){
 return texts.get(key)?.[columns[locale]]||key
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
