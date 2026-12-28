import { useLayoutEffect, useRef, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { api, notify, route, snapshot, toast } from '../client'
import { tr } from '../i18n'
import type { Model, State } from '../types'
import { Button } from '../ui'

const scopeOf = (s: State) => JSON.stringify([s.profile.id, !!s.personalProfile, !!s.restored, s.project, s.chat])
const version = (m?: Model) => m && JSON.stringify([m.id, m.installed, m.bytes])

// Each visit can confirm just the displayed registration. The same digest
// may be reinstalled, or selected again after a slow verification was started.
export function useVerification(s: State, model?: Model, tab = 'installed') {
  const page = route.use()
  const scope = scopeOf(s)
  const copy = version(model)
  const [stamp, setStamp] = useState<{page: typeof page; scope: string; tab: string; copy: string}>()
  const request = useRef(0)
  const notice = useRef<ReturnType<typeof toast.get>>(null)
  const verified = !!stamp && stamp.page === page && stamp.scope === scope && stamp.tab === tab && stamp.copy === copy

  function invalidate() {
    request.current++
    if (notice.current && notice.current === toast.get()) toast.set(null)
    notice.current = null
  }
  useLayoutEffect(() => {
    if (stamp && !verified) setStamp(undefined)
    return invalidate
  }, [page, scope, tab, copy])

  function clear() {
    invalidate()
    setStamp(undefined)
  }
  function currentCopy(id: string) {
    const now = snapshot.get()
    if (now && route.get() === page && scopeOf(now) === scope)
      return version(now.models.find(m => m.id === id))
  }
  async function verify() {
    if (!model || !copy || currentCopy(model.id) !== copy) return
    clear()
    const attempt = request.current
    const live = () => attempt === request.current && currentCopy(model.id) === copy
    try {
      const result = await api<{bytes: number}>('model.verify', {id: model.id})
      if (!live()) return
      if (result?.bytes !== model.bytes) throw Error('Elenco cambiato. Aggiorna i file locali e riprova.')
      setStamp({page, scope, tab, copy})
      notify('Integrità confermata')
      notice.current = toast.get()
    } catch (error) {
      if (live()) throw error
    }
  }
  function recovered(id: string) {
    // A successful recovery can create the first registration for this ID.
    const saved = currentCopy(id)
    if (saved && (!model || model.id === id && saved === copy)) setStamp({page, scope, tab, copy: saved})
  }
  const button = model && <Button key={JSON.stringify([scope, tab, copy])} data-verify-gguf="" onClick={verify}>
    <ShieldCheck size={17}/>{tr(verified ? 'Verificato' : 'Verifica file')}
  </Button>
  return {button, clear, recovered}
}
