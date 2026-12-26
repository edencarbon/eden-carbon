import { tr } from '../i18n'
import type { ExtensionManifest, TextOperation } from './types'
export const tools: Record<TextOperation, string> = {
  statistics: 'Statistiche testo',
  deduplicate: 'Righe uniche',
  checklist: 'Checklist Markdown',
  template: 'Modello di testo',
}
const catalog: Record<string, [string, string]> = {
  'eden.text-statistics': ['Statistiche testo', 'Conta parole, righe e caratteri Unicode nel testo che inserisci.'],
  'eden.unique-lines': ['Righe uniche', 'Mantieni la prima occorrenza di ogni riga e conserva l’ordine originale.'],
  'eden.markdown-checklist': ['Checklist Markdown', 'Trasforma ogni riga non vuota in un’attività Markdown.'],
  'eden.review-template': ['Schema di revisione', 'Inserisci il testo in uno schema modificabile per la revisione.'],
  'eden.brief-summary': ['Sintesi breve', 'Prepara una richiesta di sintesi, separando i punti da verificare.'],
  'eden.code-review': ['Revisione del codice', 'Prepara una richiesta di revisione mirata a regressioni e test.'],
}
export const titleOf = (m: ExtensionManifest) => (catalog[m.id] ? tr(catalog[m.id][0]) : m.name)
export const descriptionOf = (m: ExtensionManifest) => (catalog[m.id] ? tr(catalog[m.id][1]) : m.description)
export const permission = (m: ExtensionManifest) =>
  tr(
    m.kind === 'plugin'
      ? 'Elabora esclusivamente il testo fornito allo strumento.'
      : 'Può preparare una bozza su richiesta. Controllala prima dell’invio.',
  )
export const editorHelp =
  'Le skill sono istruzioni modificabili. Usa {{input}} per indicare dove inserire il testo. Se ometti il segnaposto, il testo viene aggiunto alla fine.'
export const pluginHelp =
  'I plugin applicano operazioni integrate al testo che scegli. Importa un manifest JSON compatibile. Le estensioni restano disattivate fino alla tua autorizzazione.'
export const noAccess = 'Nessun accesso a file, rete, credenziali, altre chat o note. Nessun codice eseguibile.'
export const blocked = 'Strumenti sospesi. Riprendi l’attività per usarli.'
export const limit = 'Il file supera il limite di 96 KiB.'
export async function upload(file: File, skill: boolean) {
  const name = file.name.toLowerCase()
  const source = skill && name === 'skill.md' ? 'markdown' : name.endsWith('.json') ? 'json' : ''
  if (!source)
    throw Error(skill ? 'Scegli un manifest JSON o un singolo file SKILL.md.' : 'Scegli un manifest JSON.')
  if (file.size > 96 * 1024) throw Error(limit)
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    return { text, source }
  } catch {
    throw Error('Usa un file di testo UTF-8 leggibile.')
  }
}
