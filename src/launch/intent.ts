// An explicit choice always wins. The home composer only suggests a destination.
// No action, provider switch or network call is ever inferred from a message.
export const destinations = ['chat', 'automations', 'image', 'video'] as const
export type Destination = typeof destinations[number]
export type Opening = Exclude<Destination, 'chat'>
type Route = { view: string; target?: string }

// Home, the command palette and Chat agree on explicit shortcuts. Match
// complete tokens only so file paths and Markdown links are never commands.
export function draftShortcut(text:string): {kind:Opening; text:string} | undefined {
  const match = /^\s*\/(image|immagine|imagen|bild|genera-immagine|video|vidéo|genera-video|automate|automazioni|automations|automatizza|automatizar|automatiser|automatisieren|routine)(?:[ \t]+|\r?\n|$)/iu.exec(text)
  if (!match) return
  const name = match[1].toLowerCase()
  const kind:Opening = /^(image|immagine|imagen|bild|genera-immagine)$/.test(name) ? 'image' :
    /^(video|vidéo|genera-video)$/.test(name) ? 'video' : 'automations'
  return {kind, text:text.slice(match[0].length)}
}

export function commandRoute(id:string): Opening | undefined {
  if (id==='genera-immagine') return 'image'
  if (id==='genera-video') return 'video'
  if (id==='automations') return 'automations'
  return undefined
}

export function suggested(text: string): Destination {
  const manual = draftShortcut(text)
  if (manual) return manual.kind
  const clean = text.trimStart().slice(0, 144).toLowerCase().normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/\s+/g, ' ')
  if (/^(?:turn|convert|transform|trasforma|trasformami|transforme|transforma|convierte|wandle|verwandle)\b.+\b(?:into|in|en|to|zu)\b/.test(clean) &&
      /\b(?:notes?|appunti|notas?|notizen|reunion|riunione|meeting|transcript|report|reportes?|rapport|plan|piano|bericht)\b/.test(clean))
    return 'automations'
  if (/^(?:automate|automatizza|automatiser?|automatiza|automatisiere|organizza una squadra|run a team|delegate|delega|prepare a report|prepara (?:un |il )?report)\b/.test(clean))
    return 'automations'
  if (!/^(?:generate|create|make|draw|design|paint|disegna|genera|crea|realizza|dipingi|cree|generer?|dessine|erzeuge|erstelle|zeichne|dibuja)\b/.test(clean))
    return 'chat'
  const first = clean.match(/\b(video|clip|film|movie|animation|animazione|animacion|kurzfilm|image|photo|picture|illustration|immagine|foto|illustrazione|imagen|ilustracion|bild|grafik|poster)\b/)?.[1]
  if (!first) return 'chat'
  return /^(video|clip|film|movie|animation|animazione|animacion|kurzfilm)$/.test(first) ? 'video' : 'image'
}
// Match each destination's existing limit. Media counts code points, a
// plan counts UTF-8 bytes and the chat launch field uses UTF-16 units.
export function draftLength(kind: Destination, value: string, team = false) {
  if (kind === 'chat') return {count:value.length, max:20_000, unit:''}
  if (kind === 'automations') return {
    count:new TextEncoder().encode(team ? value : value.trim()).length,
    max:team ? 4000 : 8000, unit:'B',
  }
  let count = 0
  for (const _point of value) count++
  return {count, max:700, unit:''}
}
export function fits(kind: Destination, value: string) {
  const {count,max} = draftLength(kind,value)
  return count <= max
}
export function destinationText(mode: Destination, value: string) {
  // Slash commands signal how to open the draft. Preserve instructions,
  // newline layout and literal commands destined for another mode.
  const offer = draftShortcut(value)
  return offer?.kind===mode ? offer.text : value
}
export function generationPage(page: Route) {
  return page.view === 'studio' && (!page.target || page.target === 'generation' ||
    page.target === 'generate-image' || page.target === 'generate-video')
}
function matches(page: Route, kind: Opening) {
  return kind === 'automations' ? page.view === 'automations' :
    page.view === 'studio' && page.target === 'generate-' + kind
}
export function createHandoff() {
  // Tie the text to a single in-memory route object. It cannot appear in the
  // URL, the command history, a saved shortcut, an IPC call or another project.
  const drafts = new WeakMap<Route, { project: string; destination: Opening; text: string }>()
  return {
    give(page: Route, project: string, destination: Opening, text: string) {
      if (!project || !matches(page, destination) || !fits(destination, text) || drafts.has(page)) return false
      drafts.set(page, { project, destination, text })
      return true
    },
    read(page: Route, project: string) {
      const offer = drafts.get(page)
      if (!offer || offer.project !== project || !matches(page, offer.destination)) return ''
      return offer.text
    },
  }
}
