import type { Area, ImageSource, Size } from '../pixels'

export const engines = ['qwen', 'omni'] as const
export type Engine = (typeof engines)[number]
export type Capability = { id: Engine; ready: boolean; edge: number; pixels: number; reason?: string }
export type Scope = { project: string; chat: string }
export type Review = Scope & Size & {
  engine: Engine
  language: string
  source: ImageSource
  prompt: string
  sha256: string
}
export type Item = Area & { label: string; confidence?: number }
export type DraftOffer = { token: string; text: string; until: number }
export type Analysis = { text: string; items: Item[]; elapsed?: number; draft?: DraftOffer }
export const promptLimit = 2000
export const unavailable = 'Impossibile verificare i componenti di visione.'
export const invalidResult = 'Risultato visivo non valido. Rivedi l’immagine e riprova.'
export const expired = 'Conferma scaduta. Puoi rivedere l’analisi senza selezionare di nuovo l’immagine.'
const byteLength = (text: string) => new TextEncoder().encode(text).length
const controls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\ud800-\udfff]/u
const row = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
const fit = (n: unknown, min: number): n is number => finite(n) && Number.isSafeInteger(n) && n >= min

export function promptIssue(text: string) {
  if (controls.test(text)) return 'Rimuovi i caratteri invisibili dalla domanda.'
  return byteLength(text) > promptLimit ? 'Accorcia la domanda a 2.000 byte.' : ''
}

export function inventory(value: unknown): Capability[] {
  if (!row(value) || !Array.isArray(value.engines)) throw Error(unavailable)
  const list: unknown[] = value.engines
  return engines.map((id) => {
    const matches = list.filter((entry) => row(entry) && entry.id === id)
    const entry = matches[0]
    if (matches.length !== 1 || !row(entry) || entry.ready !== true ||
        !fit(entry.edge, 2) || !fit(entry.pixels, 4))
      return { id, ready: false, edge: 0, pixels: 0 }
    // A native capability can lower the safety ceiling, never raise it.
    return { id, ready: true, edge: Math.min(entry.edge, 1440), pixels: Math.min(entry.pixels, 1_440_000) }
  })
}

export function validSession(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value)
}

function box(entry: unknown, size: Size): Item {
  if (row(entry)) {
    const { label, x, y, width, height, confidence } = entry
    if (typeof label === 'string' && label.trim() && label.length <= 512 && !controls.test(label) &&
        finite(x) && finite(y) && finite(width) && finite(height) && x >= 0 && y >= 0 &&
        width > 0 && height > 0 && x + width <= size.width && y + height <= size.height &&
        (confidence === undefined || (finite(confidence) && confidence >= 0 && confidence <= 1)))
      return { label, x, y, width, height, confidence }
  }
  throw Error(invalidResult)
}

export function readAnalysis(value: unknown, review: Review): Analysis {
  if (!row(value) || value.engine !== review.engine || value.sha256 !== review.sha256)
    throw Error(invalidResult)
  const { text, items = [], elapsed } = value
  if (typeof text !== 'string' || text.length > 32_000 || controls.test(text) ||
      !Array.isArray(items) || items.length > 256 ||
      (elapsed !== undefined && (!finite(elapsed) || elapsed < 0)) ||
      (review.engine === 'qwen' && !text.trim()))
    throw Error(invalidResult)
  const analysis: Analysis = { text, elapsed, items: items.map((item) => box(item, review)) }
  if ('draftToken' in value || 'draftText' in value) {
    const { draftToken, draftText } = value
    if (!validSession(draftToken) || typeof draftText !== 'string' || !draftText.trim() ||
        controls.test(draftText) || byteLength(draftText) > 16000 ||
        (review.engine === 'omni' && !items.length)) throw Error(invalidResult)
    analysis.draft = { token: draftToken, text: draftText, until: Date.now() + 120000 }
  }
  return analysis
}
