// Static contracts for the native catalogue. A recipe never comes from a URL or a workflow file.
export type RecipeId = 'sd15.1' | 'wan21.1'
export type Options = {
  width: number
  height: number
  frames: number
  steps: number
  cfg: number
  seed: number
  prompt: string
  negative: string
}
export type Recipe = {
  recipe: RecipeId
  name: string
  repository: string
  revision: string
  license: string
  sampler: string
  scheduler: string
  files: { folder: string; name: string; bytes: number; sha256: string }[]
  sizes: [number, number][]
  frames: number[]
  defaults: Options
  fps: number
}
export type Catalog = { version: string; flags: string[]; recipes: Recipe[] }
export type Inspection = {
  ticket: string
  recipe: RecipeId
  port: number
  version: string
  nodes: number
  free: number | null
  total: number | null
  ram: number | null
  cpu: boolean
}
export type Result = Pick<Options, 'width' | 'height' | 'frames'> & {
  result: string
  recipe: RecipeId
  fps: number
}
export type Format = 'png' | 'webm' | 'zip'
export type Stage = 'choose' | 'hash' | 'inspect' | 'submit' | 'queue' | 'frames' | 'save' | 'open'
export type Progress = { stage: Stage; done: number; total: number }
export type Draft = Omit<Options, 'seed'> & { seed: string }
export const randomSeed = () => String(crypto.getRandomValues(new Uint32Array(1))[0])
export const draft = (recipe: Recipe, seed = randomSeed()): Draft => ({ ...recipe.defaults, seed })
export const length = (text: string) => Array.from(text).length
export const modelBytes = (recipe: Recipe) => recipe.files.reduce((sum, file) => sum + file.bytes, 0)
export function portNumber(value: string) {
  return /^[1-9]\d{3,4}$/.test(value) && Number(value) >= 1024 && Number(value) <= 65535
    ? Number(value)
    : null
}
export function dimension(width: number, height: number) {
  return width + ' × ' + height
}
export function permittedText(text: string) {
  return !/embedding[:(]|:\/\/|[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/iu.test(text)
    && (text.match(/[()[\]\\]/g)?.length ?? 0) <= 24
}
export type Validation = { ok: true; options: Options } | { ok: false; reason: string }
export function validate(recipe: Recipe, value: Draft): Validation {
  // Review and submit exactly the same fields. Never forward a spread draft.
  const { width, height, frames, steps, cfg, prompt, negative } = value
  if (!prompt.trim()) return { ok: false, reason: 'Descrivi cosa vuoi creare.' }
  if (length(prompt) > 700 || length(negative) > 350)
    return { ok: false, reason: 'Riduci il testo entro i limiti indicati.' }
  if (!permittedText(prompt) || !permittedText(negative))
    return { ok: false, reason: 'Usa testo semplice senza link, embedding o sequenze complesse di parentesi.' }
  if (!recipe.sizes.some(([w, h]) => w === width && h === height) || !recipe.frames.includes(frames))
    return { ok: false, reason: 'Scegli un formato disponibile per questo modello.' }
  if (!Number.isInteger(steps) || steps < 8 || steps > 40 || !Number.isInteger(cfg * 2) || cfg < 1 || cfg > 12)
    return { ok: false, reason: 'Usa da 8 a 40 passi e un valore CFG da 1 a 12 con incrementi di 0,5.' }
  if (!/^\d{1,10}$/.test(value.seed) || Number(value.seed) > 4294967295)
    return { ok: false, reason: 'Inserisci un seed intero da 0 a 4294967295.' }
  return { ok: true, options: { width, height, frames, steps, cfg, seed: Number(value.seed), prompt, negative } }
}
export function forbidden(state: { paused: boolean; stopped: boolean; profile: { offline: boolean } }) {
  if (state.stopped || state.paused) return 'Riprendi le attività per usare ComfyUI.'
  return state.profile.offline ? 'La modalità solo locale blocca anche i servizi su questo PC.' : ''
}
