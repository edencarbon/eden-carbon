import { useEffect, useRef, useState } from 'react'
import { api } from '../client'
import type { RequestPlan, Preview, Report } from './sources'

export function useSearch(project: string, blocked: boolean) {
  const [report, setReport] = useState<Report>()
  const [preview, setPreview] = useState<Preview>()
  const [error, setError] = useState('')
  const [work, setWork] = useState<'planning' | 'running' | 'stopping' | ''>('')
  const ticket = useRef('')
  const seq = useRef(0)
  const lock = useRef(false)

  function cancelPending() {
    seq.current++
    const current = ticket.current
    ticket.current = ''
    if (current) return api('research.cancel', { project, ticket: current })
    return Promise.resolve()
  }
  useEffect(
    () => () => {
      void cancelPending().catch(() => {})
    },
    [project],
  )
  useEffect(() => {
    if (!blocked) return
    void cancelPending().catch(() => {})
    lock.current = false
    setPreview(undefined)
    setWork('')
  }, [blocked])
  async function plan(request: RequestPlan) {
    if (blocked || lock.current || ticket.current) return
    const n = ++seq.current
    lock.current = true
    setWork('planning')
    setError('')
    try {
      const next = await api<Preview>('research.preview', { project, request })
      if (n !== seq.current) {
        await api('research.cancel', { project, ticket: next.ticket })
        return
      }
      ticket.current = next.ticket
      setPreview(next)
    } catch (e) {
      if (n === seq.current) setError(String(e))
    } finally {
      if (n === seq.current) {
        lock.current = false
        setWork('')
      }
    }
  }
  async function start() {
    if (!preview || blocked || lock.current || !ticket.current) return
    const n = ++seq.current
    lock.current = true
    setWork('running')
    setPreview(undefined)
    setReport(undefined)
    setError('')
    try {
      const value = await api<Report>('research.run', { project, ticket: ticket.current, consent: true })
      if (n === seq.current) setReport(value)
    } catch (e) {
      if (n === seq.current) setError(String(e))
    } finally {
      if (n === seq.current) {
        ticket.current = ''
        lock.current = false
        setWork('')
      }
    }
  }
  async function cancel() {
    const running = work === 'running'
    setPreview(undefined)
    setWork('stopping')
    lock.current = true
    const pending = cancelPending()
    const n = seq.current
    try {
      await pending
      if (n === seq.current && running) setError('Ricerca annullata')
    } catch (e) {
      if (n === seq.current) setError(String(e))
    } finally {
      if (n === seq.current) {
        setWork('')
        lock.current = false
      }
    }
  }
  return { work, preview, report, error, plan, start, cancel }
}
