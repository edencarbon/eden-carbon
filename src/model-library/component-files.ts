import type { Catalog, Transfer } from '../types'
import { packageProblem, type Inventory as Packages } from '../package-state.ts'
import { voiceAssets, voiceKit, voiceRuntime } from '../setup/voice-kit.ts'

// Only files read in place. Python, bundled runtimes and installer archives
// have a different lifecycle. The native action rechecks the pinned file.
const supported = new Set([...voiceAssets, 'whisper-tiny', 'recall-e5'])
const speakers = voiceAssets.filter(code => code.startsWith('kokoro-'))
export type AudioModel = 'whisper-tiny' | 'whisper-turbo' | 'voice-kit'
export type AudioPart = {code: string; receipt?: Transfer; issue?: 'missing' | 'unchecked'}
type Checks = {missing: string[]; unchecked?: string[]}

export function componentFile(m?: Catalog) {
  if (m?.component === 'package' && m.origin === 'vendor' && m.code && supported.has(m.code) &&
    !m.external && !m.weightkit && !m.blocked && !m.ticket && /^[0-9a-f]{64}$/.test(m.id)) return m.code
}

export function audioModel(code?: string): AudioModel | undefined {
  if (code === 'whisper-tiny' || code === 'whisper-turbo' || code === voiceKit) return code
}

export function fileTitle(m: Catalog) {
  // The main Kokoro file carries the name of the combined installer.
  return componentFile(m) === voiceKit ? 'Kokoro 82M' : m.name || m.file
}

export function componentGroup(code: string, transfers: Transfer[], whisperRepair?: Packages['whisperRepair']) {
  if (code === 'recall-e5') return code
  if (code === 'whisper-tiny' || code === 'whisper-turbo' && whisperRepair) return 'whisper'
  if (code === 'whisper') {
    // An installed CLI may belong to a Turbo-only kit. Removed archives
    // always use the dedicated Whisper repair card in Downloads.
    const has = (name: string) => transfers.some(t => present(t) && componentFile(t.meta) === name)
    return !has('whisper-tiny') && has('whisper-turbo') ? voiceKit : 'whisper'
  }
  if (supported.has(code)) return voiceKit
}

function present(t: Transfer) {
  return t.state === 'done' && t.id === t.meta?.id && Number.isSafeInteger(t.size) && t.size > 0 &&
    t.size === t.done && t.size === t.meta.bytes
}

export function audioParts(model: AudioModel, transfers: Transfer[], checks?: Checks): AudioPart[] {
  return (model === voiceKit ? speakers : ['whisper']).map<AudioPart>(code => {
    const matches = transfers.filter(t => t.meta?.code === code)
    if (matches.length > 1) return {code, issue: 'unchecked'}
    const receipt = matches[0]
    if (receipt && (receipt.id !== receipt.meta.id || componentFile(receipt.meta) !== code)) return {code, issue: 'unchecked'}
    if (!receipt || !present(receipt)) return {code, issue: receipt?.state === 'done' ? 'unchecked' : 'missing'}
    const issue = checks?.unchecked?.includes(receipt.id) ? 'unchecked' :
      checks?.missing.includes(receipt.id) ? 'missing' : undefined
    return {code, receipt, issue}
  })
}

// The count in Model Hub refers to models. One CLI shared by both Whisper
// variants and each Kokoro voice belong in the detail view only.
export function audioParent(id: string, rows: {id: string; audio?: AudioPart[]}[]) {
  return rows.find(row => row.audio?.some(part => part.receipt?.id === id))?.id || id
}

// Removing one model never removes its companion files or the shared CLI.
// Keep those copies reachable even if the transfer history was cleared.
export function remainingAudio(transfers: Transfer[], rows: {id: string; audio?: AudioPart[]}[], checks?: Checks) {
  const claimed = new Set(rows.flatMap(row => row.audio?.map(p => p.code) || []))
  return [...audioParts(voiceKit, transfers, checks), ...audioParts('whisper-turbo', transfers, checks)]
    .filter(part => part.receipt && !claimed.has(part.code))
}

export function removedComponents(transfers: Transfer[]) {
  const links = new Map<string, string[]>()
  for (const t of transfers) {
    const code = componentFile(t.meta)
    if (!code || !audioModel(code) && code !== 'recall-e5' || t.id !== t.meta.id ||
        t.state !== 'removed' || t.done !== 0 || !t.size || t.size !== t.meta.bytes ||
        transfers.some(other => other.state !== 'removed' && componentFile(other.meta) === code)) continue
    const group = componentGroup(code, transfers)!
    const names = links.get(group) || []
    const name = fileTitle(t.meta)
    if (!names.includes(name)) names.push(name)
    links.set(group, names)
  }
  return [...links].map(([group,names]) => ({group, name:names.join(' · ')}))
}

export type AudioState = 'available' | 'partial' | 'repair' | 'check' | 'setup'
export function inspectAudio(weight: Transfer, parts: AudioPart[], inv?: Packages): AudioState {
  const model = audioModel(componentFile(weight.meta))
  if (!model || !present(weight) || parts.some(p => p.issue === 'unchecked')) return 'check'
  if (!inv || !Array.isArray(inv.items) || !inv.installed || inv.stage ||
      inv.items.some(pin => !pin || typeof pin.code !== 'string')) return 'check'
  // Bind the reply to this transfer and revision. A stale report or ambiguous
  // pin must not present an arbitrary audio package as a working voice.
  const expected = model === voiceKit ? speakers : ['whisper']
  if (parts.length !== expected.length || parts.some((p,i) => p.code !== expected[i])) return 'check'
  // Kokoro needs its model and lexicon, but it reads one speaker at a time.
  // Only a known missing style can be skipped. Ambiguous or blocked files
  // must still be reviewed, even if another voice looks usable.
  const files: AudioPart[] = [{code:model, receipt:weight}, ...parts]
  const ids = new Set<string>()
  let requiredMissing = false, voices = 0, missingVoices = 0
  for (const {code, receipt:t, issue} of files) {
    const [pin, extra] = inv.items.filter(p => p.code === code)
    if (!pin || extra || componentFile(pin) !== code || ids.has(pin.id)) return 'check'
    ids.add(pin.id)
    if (t && (!present(t) || componentFile(t.meta) !== code || pin.id !== t.id ||
      pin.revision !== t.meta.revision || pin.file !== t.meta.file ||
      pin.repo !== t.meta.repo || pin.bytes !== t.size)) return 'check'
    const problem = packageProblem(pin, t, inv.packageIssues)
    if (problem === 'blocked' || !t && (issue !== 'missing' || inv.packageIssues?.[pin.id]?.kind === 'blocked')) return 'check'
    const missing = issue === 'missing' || problem === 'missing'
    if (code.startsWith('kokoro-') && code !== 'kokoro-lexicon') {
      if (missing) missingVoices++
      else voices++
    } else if (missing) requiredMissing = true
  }
  if (model !== voiceKit && inv.whisperRepair) return inv.whisperRepair === 'missing' ? 'repair' : 'check'
  if (requiredMissing || model === voiceKit && !voices) return 'repair'
  if (model === voiceKit) {
    const runtime = voiceRuntime(inv)
    if (runtime !== 'installed') return runtime === 'absent' ? 'setup' : 'check'
  }
  return missingVoices ? 'partial' : 'available'
}

// Components keeps the repair plan for the whole kit. Only offer the
// shortcut for a partial installation when all other checks have passed.
export function partialSpeech(inv: Packages, transfers: Transfer[]) {
  const weights = transfers.filter(t => t.meta?.code === voiceKit)
  return weights.length === 1 && inspectAudio(weights[0], audioParts(voiceKit, transfers), inv) === 'partial'
}

export const partialSpeechHint = 'Alcune voci sono installate. Apri Voce locale per controllare quali puoi usare.'

export function removalWarning(code: string) {
  if (code === 'whisper') return 'Whisper Tiny e Turbo usano lo stesso programma. Per dettare di nuovo, ripristinalo in Componenti.'
  if (code === 'recall-e5') return 'Per cercare nella memoria del progetto, ripristina questo modello in Componenti.'
  if (code === 'whisper-tiny') return 'Per usare di nuovo Whisper Tiny, cerca «Whisper Tiny» in Componenti.'
  if (code === 'whisper-turbo') return 'Per usare di nuovo Whisper Turbo, apri Componenti e scegli «Dettatura e lettura».'
  if (code === voiceKit || code === 'kokoro-lexicon')
    return 'Kokoro richiede questo file per leggere il testo. Puoi ripristinarlo in Componenti, in «Dettatura e lettura».'
  return 'Per ripristinare questa voce, apri Componenti e scegli «Dettatura e lettura».'
}
