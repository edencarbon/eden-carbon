import type {State, Transfer} from '../../types'
import type {Recipe} from '../generation/recipe'

export type Mode = 'queue' | 'copy'
export type Source = {
  recipe: Recipe['recipe']
  repo: string
  revision: string
  license: string
  page: string
  files: {id:string, bytes:number, file:string, page:string}[]
}
export type Check = {present:string[], missing:string[], conflict:string[]}

// No links or paths from props are passed to the native browser/queue actions.
// The native manifest and the current recipe must agree before consent.
export function compatible(recipe: Recipe, source: Source) {
  const image = recipe.recipe === 'sd15.1'
  const repo = image ? 'Comfy-Org/stable-diffusion-1.5' : 'Comfy-Org/Wan-2.1'
  const terms = image ? 'https://huggingface.co/spaces/CompVis/stable-diffusion-license'
    : 'https://www.apache.org/licenses/LICENSE-2.0'
  return !!source && (image || recipe.recipe === 'wan21.1') && source.recipe === recipe.recipe
    && source.repo === repo && source.license === terms && /^[a-f0-9]{40}$/.test(source.revision)
    && recipe.repository === source.repo && recipe.revision === source.revision
    && recipe.license === (image ? 'CreativeML Open RAIL-M' : 'Apache-2.0')
    && source.page === 'https://huggingface.co/'+repo+'/tree/'+source.revision
    && Array.isArray(source.files) && source.files.length === (image ? 1 : 3)
    && source.files.length === recipe.files.length
    && new Set(recipe.files.map(file => file.sha256)).size === recipe.files.length
    && recipe.files.every((file,i) => {
      const item = source.files[i]
      const path = image ? file.name : 'split_files/'+file.folder+'/'+file.name
      return !!item && /^[a-f0-9]{64}$/.test(file.sha256)
        && /^[a-zA-Z0-9_.-]+\.safetensors$/.test(file.name) && /^[a-z_]+$/.test(file.folder)
        && Number.isSafeInteger(file.bytes) && file.bytes > 10
        && item.id === file.sha256 && item.bytes === file.bytes && item.file === path
        && item.page === 'https://huggingface.co/'+repo+'/blob/'+source.revision+'/'+path
    })
}

export function rowsFor(recipe: Recipe, transfers: Transfer[], mode: Mode, retryCache = false) {
  return recipe.files.map(file => {
    const matches = transfers.filter(t => t.id === file.sha256)
    const transfer = matches[0]
    // Model Hub may already hold these bytes. Match the digest and finished
    // length, without requiring the same repository or a weightkit marker.
    const cached = matches.length === 1 && transfer?.state === 'done'
      && transfer.size === file.bytes && transfer.done === file.bytes
      && transfer.meta?.external === true && transfer.meta.container === 'Safetensors'
      && transfer.meta.id === file.sha256 && transfer.meta.bytes === file.bytes
    const queueable = matches.length <= 1 && (!transfer ||
      ['removed','cancelled','error','paused'].includes(transfer.state))
    const selectable = mode === 'copy' ? cached : queueable || (retryCache && cached)
    return {file,transfer,cached,queueable,selectable}
  })
}

// Checking a folder describes the destination. The current transfer list
// determines how to fill its gaps, independently of the visible mode.
export function missingActions(rows: ReturnType<typeof rowsFor>, checked: Check, downloads: State['downloads']) {
  const copy: string[] = [], queue: string[] = [], inspect: string[] = []
  for (const {file, cached, queueable} of rows) {
    const id = file.sha256
    if (!checked.missing.includes(id)) continue
    if (downloads.active.includes(id) || downloads.waiting.includes(id)) inspect.push(id)
    else if (cached) copy.push(id)
    else if (queueable) queue.push(id)
    else inspect.push(id)
  }
  return {copy,queue,inspect}
}

export function review(source: Source, mode: Mode, rows: ReturnType<typeof rowsFor>, selected: string[]) {
  const files = rows.filter(row => row.selectable && selected.includes(row.file.sha256))
  const ids = files.map(row => row.file.sha256)
  const bytes = files.reduce((total,row) => total + row.file.bytes,0)
  const versions = files.map(({transfer:t}) => t ? [t.state,t.updated,t.done,t.size] : null)
  const key = ids.length && files.length === selected.length
    ? JSON.stringify([mode,source.recipe,source.repo,source.revision,source.license,ids,bytes,versions]) : ''
  return {files:ids,bytes,key}
}

type Snapshot = Pick<State,'project'|'paused'|'stopped'|'downloads'> & {profile:{offline:boolean}}

// This identity is UI-only. Never forward a transfer snapshot or a path over IPC.
export function approvalKey(state: Snapshot, project: string, mode: Mode, plan: ReturnType<typeof review>) {
  if (!project || state.project !== project || !plan.key || state.paused || state.stopped
      || (mode === 'queue' && state.profile.offline)
      || plan.files.some(id => state.downloads.active.includes(id) || state.downloads.waiting.includes(id))) return ''
  return JSON.stringify([project,mode,state.profile.offline,plan.key])
}

export function checkResult(result: Check, recipe: Recipe) {
  const groups = [result?.present,result?.missing,result?.conflict]
  if (!groups.every(list => Array.isArray(list) && list.length <= recipe.files.length)) return false
  const all = groups.flat()
  return all.length === recipe.files.length && recipe.files.every(file => all.includes(file.sha256))
}
