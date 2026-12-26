import type { State, Transfer } from '../../types'
import { portNumber } from '../generation/recipe.ts'

export const version = '0.50.0'
const repo = 'Comfy-Org/ComfyUI'
const github = 'https://github.com/' + repo
const tagged = github + '/blob/v' + version + '/'
const pages = {
  release: github + '/releases/tag/v' + version,
  license: tagged + 'LICENSE',
  taesd: 'https://github.com/comfyanonymous/taesd',
  dependencies: tagged + '.github/workflows/stable-release.yml',
}

export type Page = keyof typeof pages
export type Variant = 'nvidia' | 'cu126' | 'amd' | 'intel'
export type Archive = {
  variant: Variant
  id: string
  name: string
  bytes: number
  python: string
  cuda: string
}
export type Catalog = typeof pages & {version: string, files: Archive[]}
export type Action = 'queue' | 'export'
export type Permit = {key: string, ticket: string, start: number, end: number}
export type Work = {request: string, action: Action, stopping?: boolean}
type Snapshot = Pick<State, 'project' | 'paused' | 'stopped' | 'transfers' | 'downloads'> & {profile: {offline: boolean}}

// Compare every user-visible field with the fixed native release before offering consent.
// Never relay transport metadata, external URLs or filesystem paths back to the service.
export const pins: Catalog = {...pages, version, files: [
  {variant: 'nvidia', name: 'ComfyUI_windows_portable_nvidia.7z', bytes: 1970315900, python: '3.13', cuda: '13.0',
    id: 'ee186ed7678eba4ce4afde6c1d4c0ff8eff708043fa7bf926c2bdb28e7b59f1d'},
  {variant: 'cu126', name: 'ComfyUI_windows_portable_nvidia_cu126.7z', bytes: 1861634192, python: '3.12', cuda: '12.6',
    id: '13708eed38230bd4da56f689d46dea0e9308dcf487381baff997553f46b5d309'},
  {variant: 'amd', name: 'ComfyUI_windows_portable_amd.7z', bytes: 1587621825, python: '', cuda: '',
    id: 'e225d57f159956f0625d7118ce92f6a370e01d71751b7440c55cb3ed8baf7563'},
  {variant: 'intel', name: 'ComfyUI_windows_portable_intel.7z', bytes: 1403003776, python: '', cuda: '',
    id: '85404bb9242ed73f56c0eef7eb67f766433632744ecd93bfbb4789f6a146bbc7'},
]}

function pinned(file: Archive) {
  return !!file && pins.files.some(p => p.variant === file.variant && p.name === file.name && p.id === file.id
    && p.bytes === file.bytes && p.python === file.python && p.cuda === file.cuda)
}

export function matches(source: Catalog) {
  return !!source && source.version === version && Object.entries(pages).every(([key, url]) => source[key as Page] === url)
    && Array.isArray(source.files) && source.files.length === pins.files.length
    && pins.files.every(item => source.files.some(f => f?.variant === item.variant && pinned(f)))
}

function corresponds(transfer: Transfer, file: Archive) {
  const meta = transfer.meta
  return transfer.size === file.bytes && meta?.component === 'comfypack' && meta.origin === 'vendor'
    && meta.external === false && meta.id === file.id && meta.bytes === file.bytes && meta.file === file.name
    && meta.repo === repo && meta.revision === 'v' + version && meta.container === '7z'
    && 'variant' in meta && meta.variant === file.variant && meta.format === '7z' && meta.name === file.name
}

export function inventory(file: Archive, transfers: Transfer[]) {
  const group = transfers.filter(t => t.id === file.id)
  const transfer = group[0]
  const conflict = group.length > 1 || !!transfer && (!corresponds(transfer, file)
    || transfer.state === 'done' && transfer.done !== file.bytes)
  const complete = !conflict && transfer?.state === 'done'
  const available = !conflict && (!transfer || ['removed', 'cancelled', 'error'].includes(transfer.state))
  return {transfer, conflict, complete, available}
}

export function initialFile(transfers: Transfer[], selected?: string) {
  return pins.files.find(file => file.id === selected && transfers.some(t => t.id === file.id && t.meta.component === 'comfypack'))
      ?? pins.files.find(file => inventory(file, transfers).complete)
    ?? pins.files.find(file => ['running', 'queued', 'checking', 'paused'].includes(inventory(file, transfers).transfer?.state))
    ?? pins.files[0]
}

export function plan(s: Snapshot, project: string, file: Archive, retry = false) {
  const info = inventory(file, s.transfers)
  const busy = s.downloads.active.includes(file.id) || s.downloads.waiting.includes(file.id)
  const action: Action | null = busy ? null : info.complete && !retry ? 'export'
    : info.available || info.complete && retry ? 'queue' : null
  const allowed = !!action && !!project && project === s.project && !s.stopped && !s.paused && pinned(file)
    && (action !== 'queue' || !s.profile.offline)
  const revision = JSON.stringify([file.id, info.transfer?.state ?? '', info.transfer?.updated ?? null])
  const key = allowed ? JSON.stringify([project, version, file.variant, revision, file.bytes, action, s.profile.offline]) : ''
  return {...info, file, project, action, key, revision}
}

type Plan = ReturnType<typeof plan>
const nonce = (id: string) => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id)

export function permit(plan: Plan, review: {ticket: string, expiresIn: number}, start: number): Permit | null {
  return plan.key && review?.expiresIn === 600 && nonce(review.ticket) && Number.isSafeInteger(start) && start >= 0
    ? {key: plan.key, ticket: review.ticket, start, end: start + 600000} : null
}

export function consent(plan: Plan, pass: Permit | null, request: string, agreed: boolean, now: number) {
  if (!agreed || !pass || !plan.key || pass.key !== plan.key || !nonce(request) || !nonce(pass.ticket)
      || !Number.isSafeInteger(now) || now < pass.start || now >= pass.end || pass.end !== pass.start + 600000
      || !pinned(plan.file)) return null
  const {variant, id, bytes} = plan.file
  return {project: plan.project, request, ticket: pass.ticket, variant, id, bytes, version,
    reviewed: true, included: true, consent: true}
}

export function launchPreview(port: string, cpu: boolean) {
  const value = portNumber(port)
  if (value === null) return null
  return '.\\python_embeded\\python.exe -s .\\ComfyUI\\main.py --listen 127.0.0.1 --port ' + value
    + ' --disable-all-custom-nodes --offline --disable-metadata --disable-assets --disable-auto-launch'
    + (cpu ? ' --cpu' : '')
}

export function percent(done: number, total: number) {
  return Number.isFinite(done) && Number.isFinite(total) && total > 0 && done >= 0 && done <= total
    ? Math.floor(100 * done / total) : undefined
}
