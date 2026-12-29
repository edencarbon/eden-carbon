import type { Clip } from '../media/edit'
import { api, route, snapshot, transferStudioResult } from '../../client'
import { generationPage } from '../../launch/intent'
import { forbidden } from './recipe'
import { closeClip } from './session'

type Transfer = { target: 'images'; file: File } | { target: 'media'; clip: Clip }
type Offer = { project: string; data: Transfer; page?: ReturnType<typeof route.get> }
let pending: Offer | undefined
let timer: ReturnType<typeof setTimeout> | undefined

function active(project: string) {
  const s = snapshot.get()
  return s?.project === project && !forbidden(s)
}
export function generating(project: string) {
  const page = route.get()
  return active(project) && generationPage(page)
}
function release() {
  clearTimeout(timer)
  const offer = pending
  pending = undefined
  if (offer?.data.target === 'media') closeClip(api, offer.project, offer.data.clip)
}

// No paths, prompts, tickets or file data in a route, the project, or browser storage.
// Route object identity prevents a later visit to the same editor claiming stale work.
export function releaseStaleTransfer() {
  if (!pending) return
  const page = route.get()
  if (!active(pending.project) || page.view !== 'studio' || page.target !== pending.data.target ||
      (pending.page && pending.page !== page)) release()
}
function handoff(project: string, data: Transfer) {
  release()
  if (!generating(project)) {
    if (data.target === 'media') closeClip(api, project, data.clip)
    return
  }
  const offer: Offer = { project, data }
  pending = offer
  timer = setTimeout(release, 90_000)
  transferStudioResult(data.target)
  offer.page = route.get()
}
export function editGeneratedImage(project: string, png: string) {
  const pixels = atob(png)
  const bytes = new Uint8Array(pixels.length)
  for (let i = 0; i < pixels.length; i++) bytes[i] = pixels.charCodeAt(i)
  handoff(project, { target: 'images', file: new File([bytes], 'EDEN.png', { type: 'image/png' }) })
}
export function editGeneratedVideo(project: string, clip: Clip) {
  handoff(project, { target: 'media', clip })
}
function claim(project: string, target: Transfer['target']) {
  releaseStaleTransfer()
  if (!pending || pending.project !== project || pending.data.target !== target) return
  const { data } = pending
  clearTimeout(timer)
  pending = undefined
  return data
}
export function takeGeneratedImage(project: string) {
  const data = claim(project, 'images')
  return data?.target === 'images' ? data.file : undefined
}
export function takeGeneratedVideo(project: string) {
  const data = claim(project, 'media')
  return data?.target === 'media' ? data.clip : undefined
}
