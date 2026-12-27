import { modelNames } from './labels.ts'
import type { Catalog, Model, State, Transfer } from '../types'
import type { Status } from '../managed/logic'
import { weightEngine } from '../engineguide/logic.ts'

export type Inventory = {
  missing: string[]
  missingSecondary?: string[]
  unchecked?: string[]
  recoverable: Array<{id: string; updated: number; published?: boolean}>
  restorePackages?: Array<{id: string; updated: number}>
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
  recoverable?: boolean
  missing?: boolean
  missingSecondary?: boolean
  canRestorePackage?: boolean
  unchecked?: boolean
}

// These are display shortcuts to the protected vision flow. Desktop checks
// both installations and pins again before it accepts an image for analysis.
const qwen = '66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a'
const projector = '256f3a43bd4205ffef48d6b92715e1e70b5b0e9aef06522584967513a9985331'
const omni = 'cd605c0633d50be46dba060a763840a065b00bcf9d7ab47e8753e91428109357'
const qwenRepo = 'Qwen/Qwen3-VL-4B-Instruct-GGUF'
export const visionIds = { qwen, projector, omni } as const
export const omniSource = { repo: 'hjc4869/OmniParser-v2.0-ONNX', file: 'icon_detect/model.onnx' } as const

function complete(t: Transfer) {
  return t.state === 'done' && t.id === t.meta?.id && !t.meta.blocked &&
    t.done === t.size && t.size > 0 && t.meta.bytes === t.size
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
  if (m.weightkit) return 'studio'
  if (m.component) {
    if (m.component === 'package' && m.origin === 'vendor') {
      if (m.code === 'whisper-tiny') return 'voice'
      if (m.code === 'recall-e5') return 'memory'
    }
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

// A component receipt describes the installation only. The detector must
// still pass the combined native checks before the user can select it.
export function omniRuntimeState(value: unknown): 'installed' | 'missing' | 'unknown' {
  const record = (obj: unknown): obj is Record<string, unknown> =>
    !!obj && typeof obj === 'object' && !Array.isArray(obj)
  if (!record(value) || !record(value.installed)) return 'unknown'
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
  const projection = completeFiles.get(projector)
  for (const model of s.models) {
    const file = completeFiles.get(model.id)
    const transfer = file && !file.meta.external && !file.meta.component ? file : undefined
    const meta = transfer?.meta ?? catalog.get(model.id)
    const vision = model.id === qwen && !!projection && usage(projection) === 'general' &&
      transfer?.meta.repo === qwenRepo && transfer.meta.revision === projection.meta.revision &&
      !missing.has(projector) && !unchecked.has(projector)
    entries.set(model.id, {id: model.id, name: names.get(model.id) ?? model.name, bytes: model.bytes, format: 'GGUF',
      kind: 'chat', model, transfer, meta, vision, missing: missing.has(model.id),
      missingSecondary: missing.has(model.id) && secondary.has(model.id)})
  }
  for (const t of s.transfers) {
    if (!t.meta || t.id !== t.meta.id || t.meta.blocked) continue
    const offer = recover.get(t.id)
    const published = t.state === 'cancelled' && t.done === 0 && offer?.published === true &&
      !t.meta.component && !t.meta.weightkit && !entries.has(t.id)
    const recoverable = !!offer && offer.updated === t.updated &&
      (published || ['done', 'paused', 'error'].includes(t.state))
    if (entries.has(t.id) && !recoverable || !complete(t) && !recoverable) continue
    const kind = recoverable ? 'recover' : usage(t)
    if (!kind) continue
    const name = kind === 'hud' ? 'OmniParser V2' : kind === 'general' ? 'Qwen3-VL · mmproj' :
      t.meta.name || t.meta.file
    const canRestorePackage = kind === 'engine' && missing.has(t.id) && !unchecked.has(t.id) &&
      restore.has(t.id) && restore.get(t.id) === t.updated
    entries.set(t.id, {id: t.id, name, bytes: t.size, format: t.meta.container || t.meta.format || 'GGUF', canRestorePackage,
      kind, transfer: t, meta: t.meta, recoverable, missing: missing.has(t.id), unchecked: unchecked.has(t.id)})
  }
  return [...entries.values()]
}

const words = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

export function matchesModel(entry: Entry, query: string, label = '') {
  const tokens = words(query)
  if (!tokens.length) return true
  const fields = [entry.name, entry.format, entry.model?.architecture, entry.meta?.repo,
    entry.meta?.file, entry.meta?.format, entry.meta?.quant, entry.id, label].join(' ')
  const key = words(fields).join('')
  return tokens.every(token => key.includes(token))
}

export function managedTarget(target?: string) {
  return target?.startsWith('managed:') && /^[a-f0-9]{64}$/i.test(target.slice(8)) ? target.slice(8) : undefined
}
