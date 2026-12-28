import { modelNames } from './labels.ts'
import { audioModel, audioParts, componentFile, fileTitle, type AudioPart } from './component-files.ts'
import type { Catalog, Model, State, Transfer } from '../types'
import type { Status } from '../managed/logic'
import type { SetupState } from '../setup/service'
import { weightEngine } from '../engineguide/logic.ts'
import { visionIds, omniSource, visionSources } from '../setup/vision.ts'

export { visionIds, omniSource }

export type Inventory = {
  // Window-local provenance for shortcuts, never sent to native code.
  removedAtCheck?: string[]
  missing: string[]
  missingSecondary?: string[]
  unchecked?: string[]
  recoverable: Array<{id: string; updated: number; published?: boolean; registered?: boolean}>
  restorePackages?: Array<{id: string; updated: number}>
  restoreVision?: Array<{
    id: string; kind: 'qwen' | 'omni'; updated: number; file: string; repo: string
    revision: string; bytes: number; license: string; missing?: true
  }>
}
type Kind = 'chat' | 'engine' | 'general' | 'hud' | 'voice' | 'memory' | 'studio' | 'file' | 'recover'
export type Entry = {
  id: string
  name: string
  bytes: number
  format: string
  kind: Kind
  model?: Model
  transfer?: Transfer
  meta?: Catalog
  vision?: boolean
  qwenPair?: 'paired' | 'needsProjector' | 'needsModel' | 'check'
  qwenReceipt?: Transfer
  recoverable?: boolean
  missing?: boolean
  missingSecondary?: boolean
  canRestorePackage?: boolean
  audio?: AudioPart[]
  unchecked?: boolean
}

// These are display shortcuts to the protected vision flow. Desktop checks
// both installations and pins again before it accepts an image for analysis.
const {qwen, projector, omni} = visionIds
const qwenRepo = visionSources.qwen.repo

type Files = Pick<State, 'models' | 'transfers'>
export type CheckedInventory = Inventory & {stamps: Map<string, string>}

// Keep only the identities inspected by the local check. A transfer can
// change or disappear without unmounting Installed. Hiding history, changing
// a filter or resolving an unrelated model must not clear other findings.
function inventoryStamps(s: Files, ids: Iterable<string>) {
  const stamps = new Map<string,string>()
  for (const id of ids) stamps.set(id, '')
  if (!stamps.size) return stamps
  for (const m of s.models) if (stamps.has(m.id)) {
    stamps.set(m.id, (stamps.get(m.id) ?? '') + JSON.stringify(['model',m.bytes,m.installed,m.source]))
  }
  for (const t of s.transfers) if (stamps.has(t.id)) {
    stamps.set(t.id, (stamps.get(t.id) ?? '') + JSON.stringify(['file',t.updated,t.state,t.done,t.size,
      t.meta?.id,t.meta?.repo,t.meta?.file,t.meta?.revision,t.meta?.bytes,t.meta?.container,
      t.meta?.origin,t.meta?.external,t.meta?.component,t.meta?.blocked,t.meta?.license,t.meta?.weightkit,
      t.meta?.format,t.meta?.code]))
  }
  return stamps
}

export function checkedInventory(s: Files, result: Inventory): CheckedInventory {
  const removedAtCheck = result.removedAtCheck ?? s.transfers
    .filter(t => t.state === 'removed' && (t.id === projector || t.id === omni)).map(t => t.id)
  const ids = new Set([...result.missing, ...(result.missingSecondary ?? []), ...(result.unchecked ?? []),
    ...result.recoverable.map(row=>row.id), ...(result.restorePackages ?? []).map(row=>row.id),
    ...(result.restoreVision ?? []).map(row=>row.id), ...removedAtCheck])
  if (ids.has(projector)) ids.add(qwen)
  return {...result, removedAtCheck, stamps:inventoryStamps(s,ids)}
}

export function currentInventory(s: Files, seen: CheckedInventory): Inventory {
  const now = inventoryStamps(s,seen.stamps.keys())
  const same = (id: string) => !!seen.stamps.get(id) && seen.stamps.get(id) === now.get(id)
  return {
    removedAtCheck:seen.removedAtCheck?.filter(same),
    missing:seen.missing.filter(same), missingSecondary:seen.missingSecondary?.filter(same),
    unchecked:seen.unchecked?.filter(same),
    recoverable:seen.recoverable.filter(row=>same(row.id)),
    restorePackages:seen.restorePackages?.filter(row=>same(row.id)),
    restoreVision:seen.restoreVision?.filter(row=>same(row.id) && (row.id !== projector || same(qwen))),
  }
}

export function fileIssue(report: Inventory | undefined, id: string) {
  return report?.missing.includes(id) ? 'File non raggiungibile' :
    report?.unchecked?.includes(id) ? 'File non controllato' : ''
}

function complete(t: Transfer) {
  return t.state === 'done' && t.id === t.meta?.id && !t.meta.blocked &&
    t.done === t.size && t.size > 0 && t.meta.bytes === t.size
}

function reviewedQwenBase(t: Transfer) {
  const source = visionSources.qwen, pin = source.files[0]
  const m = t.meta
  return t.id === pin.id && m?.id === pin.id && m.file === pin.file && m.bytes === pin.bytes && t.size === pin.bytes &&
    m.container === pin.container && m.external === false && m.origin === 'hf' && m.repo === source.repo &&
    m.revision === source.revision && m.license === source.license && m.blocked === '' &&
    m.ticket == null && m.component == null && m.weightkit == null &&
    Number.isSafeInteger(t.updated) && t.updated > 0
}

// A registered model remains a chat choice while its transfer receipt is
// being reviewed. Only the native inventory can authorize verification.
function interruptedQwen(s: Files) {
  const rows = s.transfers.filter(t => t.id === qwen)
  const models = s.models.filter(m => m.id === qwen)
  if (rows.length !== 1 || models.length !== 1 || models[0].bytes !== rows[0].size) return
  const [t] = rows
  if (!reviewedQwenBase(t) || !Number.isSafeInteger(t.done) || t.done < 0 || t.done > t.size) return
  if (t.state === 'paused' || t.state === 'error' ||
      (t.state === 'cancelled' || t.state === 'removed') && t.done === 0 || t.state === 'done' && t.done < t.size) return t
}

// Never infer a compatible projector from the display name or architecture.
// Existing matched revisions can still be checked in Local vision. Components
// offers only the reviewed revision, and must not mix it with an older one.
function qwenPair(s: Pick<State, 'models' | 'transfers'>, inventory?: Inventory): Entry['qwenPair'] {
  const source = visionSources.qwen
  const models = s.models.filter(model => model.id === qwen)
  const bases = s.transfers.filter(t => t.id === qwen)
  const projections = s.transfers.filter(t => t.id === projector)
  if (!models.length && !projections.length) return
  if (models.length > 1 || bases.length > 1 || projections.length > 1 ||
      source.files.some(pin => inventory?.unchecked?.includes(pin.id) || inventory?.missing.includes(pin.id))) return 'check'
  function matches(t: Transfer, index: number) {
    const pin = source.files[index], m = t.meta
    return complete(t) && t.id === pin.id && t.size === pin.bytes && m.origin === 'hf' &&
      !m.component && !m.ticket && !m.weightkit && m.external === pin.external &&
      m.container === pin.container && m.file === pin.file && m.repo === source.repo &&
      m.license === source.license && /^[a-f0-9]{40}$/.test(m.revision)
  }
  const [base] = bases, [projection] = projections
  if (base && models[0]?.bytes === base.size && matches(base, 0)) {
    if (projection && matches(projection, 1) && base.meta.revision === projection.meta.revision) return 'paired'
    if (!projection && base.meta.revision === source.revision) return 'needsProjector'
  }
  // Removing the GGUF keeps its receipt. A removed reviewed copy can take
  // the same setup route as a first install. Components checks the disk.
  const removed = base?.state === 'removed' && base.done === 0 && reviewedQwenBase(base)
  if ((!base || removed) && !models.length && projection && matches(projection, 1) &&
      projection.meta.revision === source.revision) return 'needsModel'
  return 'check'
}

export function engineOf(t: Transfer): 'Basalt' | 'Strata' | undefined {
  if (complete(t) && !t.meta.weightkit) return weightEngine(t)
}

export function engineChoices(transfers: Transfer[], status?: Status) {
  return transfers.flatMap(t => {
    const engine = engineOf(t)
    if (!engine) return []
    const managed = engine === 'Basalt' && status?.choices.find(c => c.id === t.id && c.bytes === t.size)
    const name = managed ? managed.name : t.meta.file.split('/').pop()!.replace(/\.[^.]+$/, '')
    return [{id: t.id, name, engine, managed: !!managed}]
  })
}

function usage(t: Transfer): Kind | undefined {
  const m = t.meta
  if (m.weightkit) return m.component ? undefined : 'studio'
  if (m.component) {
    const code = componentFile(m)
    if (audioModel(code)) return 'voice'
    if (code === 'recall-e5') return 'memory'
    return
  }
  if (!m.external) return m.file?.toLowerCase().endsWith('.gguf') ? 'recover' : undefined
  if (engineOf(t)) return 'engine'
  if (m.id === projector && m.repo === qwenRepo && m.file === 'mmproj-Qwen3VL-4B-Instruct-F16.gguf') return 'general'
  if (m.id === omni && m.origin === 'hf' && m.container === 'ONNX' &&
    m.repo === omniSource.repo && m.file === omniSource.file) return 'hud'
  return 'file'
}

export function hasOmniReceipt(t: Transfer) {
  return complete(t) && usage(t) === 'hud'
}

// A removed receipt is a route to the existing vision review, never a model
// or an executable download. Match native offers to this exact revision, even
// when another download of the same model completed while checking the disk.
export function visionRepairs(s: Pick<State, 'models' | 'transfers'>, inventory?: Inventory) {
  const repairs: Array<Entry & {kind: 'general' | 'hud'; removed: boolean}> = []
  for (const t of s.transfers) {
    if (t.id !== projector && t.id !== omni) continue
    const m = t.meta
    const removed = t.state === 'removed' && t.done === 0
    if (!m || t.id !== m.id || m.blocked || m.component || m.weightkit || m.ticket || m.origin !== 'hf' ||
        !m.external || m.bytes !== t.size || !(t.size > 0) || inventory?.unchecked?.includes(t.id) ||
        !removed && (!complete(t) || !inventory?.missing.includes(t.id))) continue
    const kind = usage(t)
    if (kind !== 'general' && kind !== 'hud') continue
    if (kind === 'general') {
      const base = s.transfers.find(row => row.id === qwen)
      if (m.container !== 'GGUF' || !base || !complete(base) || base.meta.external || base.meta.repo !== qwenRepo ||
          base.meta.revision !== m.revision || inventory?.missing.includes(qwen) || inventory?.unchecked?.includes(qwen) ||
          !s.models.some(model => model.id === qwen && model.bytes === base.size)) continue
    }
    // A receipt removed since the check can open a fresh protected review.
    // Files inspected in their current state still require an exact offer.
    const newRemoval = removed && inventory?.removedAtCheck?.includes(t.id) === false &&
      !inventory.restoreVision?.some(offer => offer.id === t.id)
    if (inventory && !newRemoval && !inventory.restoreVision?.some(offer =>
      offer.id === t.id && offer.kind === (kind === 'general' ? 'qwen' : 'omni') &&
      offer.updated === t.updated && offer.bytes === t.size && offer.file === m.file && offer.repo === m.repo &&
      offer.revision === m.revision && offer.license === m.license && offer.missing === (removed ? undefined : true)
    )) continue
    repairs.push({id:t.id, kind, removed, name:kind === 'general' ? 'Qwen3-VL · mmproj' : 'OmniParser V2',
      bytes:t.size, format:m.container || m.format, meta:m})
  }
  return repairs
}

// The last file can arrive before setup publishes its runtime receipt.
// Refresh on the start/end boundary only, not for individual progress ticks
// or when a completed task is dismissed. Both Whisper models share a CLI.
export function installingRuntime(task: SetupState | undefined, profile: string, model: string) {
  if (!task || task.finished || task.plan.scope.profile !== profile) return false
  const {code} = task.plan
  if (model === 'omnivision' || model === 'voice-kit') return code === model
  return (model === 'whisper-tiny' || model === 'whisper-turbo') &&
    (code === 'whisper' || code === 'whisper-engine' || code === 'voice-kit')
}

// A component receipt describes the installation only. The detector must
// still pass the combined native checks before the user can select it.
export function omniRuntimeState(value: unknown): 'installed' | 'missing' | 'unknown' {
  const record = (obj: unknown): obj is Record<string, unknown> =>
    !!obj && typeof obj === 'object' && !Array.isArray(obj)
  if (!record(value) || !record(value.installed) || value.visionIssue !== undefined) return 'unknown'
  if (!('omnivision' in value.installed)) return 'missing'
  const runtime = value.installed.omnivision
  return record(runtime) && (typeof runtime.version === 'string' && runtime.version.length > 0 ||
    typeof runtime.hash === 'string' && /^[a-f0-9]{64}$/i.test(runtime.hash)) ? 'installed' : 'unknown'
}

// Models are profile-wide. A project's current model and a chat connection
// are selection state, never filters. History visibility is also unrelated.
export function library(s: Pick<State, 'models' | 'catalog' | 'transfers'>, inventory?: Inventory) {
  const entries = new Map<string, Entry>()
  const names = modelNames(s.models)
  const completeFiles = new Map(s.transfers.filter(complete).map(t => [t.id, t]))
  const catalog = new Map(s.catalog.map(m => [m.id, m]))
  const missing = new Set(inventory?.missing)
  const secondary = new Set(inventory?.missingSecondary)
  const unchecked = new Set(inventory?.unchecked)
  const recover = new Map(inventory?.recoverable.map(r => [r.id, r]))
  const restore = new Map(inventory?.restorePackages?.map(r => [r.id, r.updated]))
  const pair = qwenPair(s, inventory)
  const qwenReceipt = interruptedQwen(s)
  for (const model of s.models) {
    const file = completeFiles.get(model.id)
    const transfer = file && !file.meta.external && !file.meta.component ? file : undefined
    const meta = transfer?.meta ?? (model.id === qwen ? qwenReceipt?.meta : undefined) ?? catalog.get(model.id)
    const vision = model.id === qwen && pair === 'paired'
    const offer = recover.get(model.id)
    entries.set(model.id, {id: model.id, name: names.get(model.id) ?? model.name, bytes: model.bytes, format: 'GGUF',
      kind: 'chat', model, transfer, meta, vision, qwenPair: model.id === qwen ? pair : undefined,
      ...(model.id === qwen && qwenReceipt ? {qwenReceipt,
        recoverable: offer?.registered === true && offer.updated === qwenReceipt.updated &&
          !missing.has(model.id) && !unchecked.has(model.id)} : {}),
      missing: missing.has(model.id), unchecked: unchecked.has(model.id),
      missingSecondary: missing.has(model.id) && secondary.has(model.id)})
  }
  for (const t of s.transfers) {
    if (!t.meta || t.id !== t.meta.id || t.meta.blocked) continue
    const offer = recover.get(t.id)
    if (t.id === qwen && entries.has(t.id) || offer?.registered) continue
    const published = t.state === 'cancelled' && t.done === 0 && offer?.published === true &&
      !t.meta.component && !t.meta.weightkit && !entries.has(t.id)
    const recoverable = !t.meta.component && !!offer && offer.updated === t.updated &&
      (published || ['done', 'paused', 'error'].includes(t.state))
    if (entries.has(t.id) && !recoverable || !complete(t) && !recoverable) continue
    const kind = recoverable ? 'recover' : usage(t)
    if (!kind) continue
    const name = kind === 'hud' ? 'OmniParser V2' : kind === 'general' ? 'Qwen3-VL · mmproj' :
      fileTitle(t.meta)
    const voice = kind === 'voice' && audioModel(t.meta.code)
    const audio = voice ? audioParts(voice, s.transfers, inventory) : undefined
    const canRestorePackage = kind === 'engine' && missing.has(t.id) && !unchecked.has(t.id) &&
      restore.has(t.id) && restore.get(t.id) === t.updated
    entries.set(t.id, {id: t.id, name, bytes: t.size, format: t.meta.container || t.meta.format || 'GGUF', canRestorePackage,
      kind, transfer: t, meta: t.meta, audio, recoverable, qwenPair: kind === 'general' ? pair : undefined,
      missing: missing.has(t.id), unchecked: unchecked.has(t.id)})
  }
  return [...entries.values()]
}

const words = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

// The GGUF remains a vision asset even while its projector needs repair.
// The separate "vision" flag still gates actual image actions.
export function isVisionFile(entry: Entry) {
  return entry.kind === 'hud' || entry.kind === 'general' || entry.id === qwen || !!entry.vision
}

export function matchesModel(entry: Entry, query: string, label = '') {
  const tokens = words(query)
  if (!tokens.length) return true
  const visual = isVisionFile(entry)
  const fields = [entry.name, entry.format, entry.model?.architecture, entry.meta?.repo,
    entry.meta?.file, entry.meta?.format, entry.meta?.quant, entry.id, label,
    entry.kind === 'voice' ? (entry.meta?.code === 'voice-kit' ? 'voice voce Kokoro TTS' : 'voice voce Whisper STT') : '',
    entry.audio?.map(p => [p.code, p.receipt?.meta.name, p.receipt?.meta.file].join(' ')).join(' '),
    entry.kind === 'hud' ? 'HUD' : '', visual ? 'vision visione Bildanalyse' : ''].join(' ')
  const key = words(fields).join('')
  return tokens.every(token => key.includes(token))
}

export function managedTarget(target?: string) {
  return target?.startsWith('managed:') && /^[a-f0-9]{64}$/i.test(target.slice(8)) ? target.slice(8) : undefined
}
