import { useEffect, useRef, useState } from 'react'
import { api } from '../../client'
import { tr } from '../../i18n'
import { errorText } from '../generation/session'
import { percent, permit, type Permit, type Work, type plan } from './archive'

export const invalid = 'La versione del pacchetto è cambiata. Riapri il pannello.'
export const expired = 'Conferma scaduta. Rivedi il pacchetto e autorizza di nuovo.'
type Selection = ReturnType<typeof plan>

// Request a short-lived local ticket only when the user explicitly checks the terms.
// A change of variant, transfer, project or review step revokes the visible approval.
export function useApproval(selection: Selection, visible: boolean, fail: (message: string) => void) {
  const {file, action, project} = selection
  const key = visible ? selection.key : ''
  const pending = useRef<object | null>(null)
  const [waiting, setWaiting] = useState(false)
  const [pass, setPass] = useState<Permit | null>(null)
  const clear = () => {
    pending.current = null
    setWaiting(false)
    setPass(null)
  }
  useEffect(() => {
    clear()
    return () => {pending.current = null}
  }, [key])
  useEffect(() => {
    if (!pass || pass.key !== key) return
    const end = window.setTimeout(() => {
      setPass(null)
      fail(expired)
    }, Math.max(0, pass.end - Date.now()))
    return () => window.clearTimeout(end)
  }, [key, pass, fail])

  async function agree(checked: boolean) {
    clear()
    if (!key || !checked) return
    fail('')
    const handle = {}
    pending.current = handle
    setWaiting(true)
    const start = Date.now()
    try {
      const review = await api<{ticket: string, expiresIn: number}>('comfypack.review', {project, action, variant: file.variant})
      if (pending.current !== handle) return
      const token = permit(selection, review, start)
      if (!token) throw Error(invalid)
      if (Date.now() >= token.end) throw Error(expired)
      setPass(token)
    } catch (e) {
      if (pending.current === handle) fail(errorText(e))
    } finally {
      if (pending.current === handle) {
        pending.current = null
        setWaiting(false)
      }
    }
  }

  return {agree, clear, waiting, pass: pass?.key === key ? pass : null}
}

type Progress = {stage: string, done: number, total: number}

export function Activity({project, work}: {project: string, work: Work}) {
  const [progress, update] = useState<Progress>()
  useEffect(() => {
    if (work.stopping || work.action !== 'export') return
    let live = true, busy = false
    const timer = window.setInterval(async () => {
      if (busy) return
      busy = true
      try {
        const value = await api<Progress | null>('generation.progress', {project, request: work.request})
        if (live && value) update(value)
      } catch {
        // Only the owning export can report a result.
      } finally {busy = false}
    }, 650)
    return () => {live = false; window.clearInterval(timer)}
  }, [project, work])

  const label = work.stopping ? tr('Interruzione in corso')
    : work.action === 'queue' ? tr('Preparazione dei download')
    : progress?.stage === 'hash' ? tr('Verifica dell’archivio')
    : progress?.stage === 'copy' ? tr('Copia e verifica SHA-256')
    : tr('Scegli la cartella di destinazione')
  const value = !work.stopping && progress ? percent(progress.done, progress.total) : undefined
  return <div className="cpk-operation" role="status">
    <strong>{label}{value !== undefined && ' · ' + value + '%'}</strong>
    <progress max={100} value={value} aria-label={label}/>
    {work.stopping && <small>{tr('Se è aperta una finestra di Windows, chiudila per continuare.')}</small>}
  </div>
}
