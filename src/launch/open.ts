import { current, dismiss, notify, route } from '../client'
import { createHandoff, type Opening } from './intent'

const drafts = createHandoff()
export const initialText = drafts.read
export function openDraft(destination: Opening, project: string, text = '') {
  if (current().project !== project) return
  const page = destination === 'automations'
    ? { view: 'automations' as const }
    : { view: 'studio' as const, target: 'generate-' + destination }
  if (!drafts.give(page, project, destination, text)) {
    notify(destination === 'automations' ? 'Riduci l’obiettivo a 8.000 byte.' : 'Riduci il prompt a 700 caratteri.', true)
    return
  }
  dismiss()
  route.set(page)
  window.scrollTo(0, 0)
}
