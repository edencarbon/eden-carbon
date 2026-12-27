import { useEffect, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { api, change, current, formatBytes, notify, route, stopping, useStateData } from '../../client'
import { tr } from '../../i18n'
import { visionIds } from '../../model-library/logic'
import type { State, Transfer } from '../../types'
import { Button, Dialog, Row } from '../../ui'
import type { Capability, Engine } from './logic'

type Offer = {
  id: string; updated: number; kind: Engine; file: string; repo: string
  revision: string; bytes: number; license: string
}
const files = {
  qwen: { id: visionIds.projector, name: 'Qwen3-VL · mmproj', container: 'GGUF' },
  omni: { id: visionIds.omni, name: 'OmniParser V2 · ONNX', container: 'ONNX' },
}
const stale = 'Controlla il profilo e i file in I miei modelli, poi riprova.'

// Clearing visible history leaves the profile's transfer receipts intact.
// Only the native inventory can offer a download and validate its destination.
function removed(s: State, kind: Engine): Transfer | undefined {
  const { id, container } = files[kind]
  const t = s.transfers.find(row => row.id === id)
  if (!t || t.state !== 'removed' || t.done !== 0 || t.meta?.id !== id ||
    t.size !== t.meta.bytes || t.size <= 0 || t.meta.container !== container ||
    t.meta.origin !== 'hf' || !t.meta.external || t.meta.blocked || t.meta.component || t.meta.weightkit) return
  if (kind === 'qwen') {
    const base = s.transfers.find(row => row.id === visionIds.qwen)
    if (!base || base.state !== 'done' || base.done !== base.size || base.meta?.revision !== t.meta.revision ||
        !s.models.some(model => model.id === base.id && model.bytes === base.size)) return
  }
  return t
}

function matches(t: Transfer | undefined, offer: Offer) {
  return !!t && offer.id === t.id && offer.updated === t.updated && offer.bytes === t.size &&
    offer.repo === t.meta.repo && offer.file === t.meta.file && offer.license === t.meta.license &&
    offer.revision === t.meta.revision
}

function allowed(s: State) {
  const now = current()
  return !stopping.get() && !document.hidden && route.get().view === 'desktop' &&
    now.profile.id === s.profile.id && now.project === s.project && now.chat === s.chat &&
    !now.profile.offline && !now.paused && !now.stopped
}

function Approval({ offer, close }: { offer: Offer; close: () => void }) {
  const s = useStateData()
  const [approved, approve] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const { id, updated, kind, file, repo, revision, bytes, license } = offer
  const url = 'https://huggingface.co/' + repo + '/tree/' + revision
  async function copyRevision() {
    try {
      await navigator.clipboard.writeText(url)
      setCopyFailed(false)
      notify('Link alla revisione copiato')
    } catch { setCopyFailed(true) }
  }
  // util::space_ok retains 32 MiB. Round the total up to the next decimal MB.
  const requiredMB = Math.ceil((bytes + 32 * 1024 * 1024) / 1_000_000)
  async function submit() {
    if (!approved || !allowed(s) || !matches(removed(current(), kind), offer)) return
    await change('model.restorePackage', {
      profile: s.profile.id, id, updated, source: 'download', consent: true,
      review: { repo, revision, file, container: files[kind].container, bytes, license },
    }, tr('Download in coda') + ' · ' + files[kind].name)
    close()
  }
  return <Dialog title={tr('Conferma download')} onClose={close} submit={submit} footer={<>
    <Button onClick={close}>{tr('Annulla')}</Button>
    <Button type="submit" primary disabled={!approved}>{tr('Scarica di nuovo')}</Button>
  </>}>
    <div className="vision-tools" data-vision-approval={kind}>
      <div className="vision-file"><h3>{files[kind].name}</h3><small dir="ltr">{file}</small></div>
      <div className="vision-file-sizes">
        <Row label={tr('Dimensione')}>{formatBytes(bytes)}</Row>
        <Row label={tr('Spazio libero richiesto')}>{requiredMB} MB</Row>
      </div>
      <div className="rows">
        <Row label={tr('Origine')}>huggingface.co · {repo}</Row>
        <Row label={tr('Licenza dichiarata')}>{license}</Row>
      </div>
      {license === 'other' && <small>{tr('La dicitura «other» non specifica i diritti di utilizzo. Controlla le condizioni dell’autore.')}</small>}
      <div className="vision-review-links">
        <Button className="small" onClick={copyRevision}><Copy size={16}/>{tr('Copia link alla revisione')}</Button>
        <details>
          <summary>{tr('Revisione')} · SHA-256</summary>
          <Row label={tr('Revisione')}>{revision}</Row>
          <Row label="SHA-256">{id}</Row>
          {!copyFailed && <code dir="ltr">{url}</code>}
        </details>
      </div>
      {copyFailed && <code role="status" dir="ltr">{url}</code>}
      <small>{tr('EDEN scaricherà lo stesso file da Hugging Face e verificherà il contenuto. Nessuna chat verrà inviata.')}</small>
      {kind === 'omni' && <small>{tr('Il download include solo il rilevatore ONNX. Per usarlo serve anche il runtime OmniVision-2 nel profilo.')}</small>}
      <label className="desk-check">
        <input type="checkbox" checked={approved} onChange={event => approve(event.currentTarget.checked)}/>
        <span>{tr('Ho controllato la licenza e autorizzo il download di questo file.')}</span>
      </label>
    </div>
  </Dialog>
}

export function RestoreVision({ capabilities, disabled }: { capabilities: Capability[]; disabled: boolean }) {
  const s = useStateData()
  const [pending, setPending] = useState<Engine>()
  const [review, choose] = useState<Offer>()
  const [error, warn] = useState('')
  const missing = capabilities.filter(item => !item.ready).map(item => item.id)
  const candidates = missing.map(kind => ({kind, transfer: removed(s, kind)}))
  const blocked = disabled || s.profile.offline || s.stopped || s.paused
  const valid = !blocked && !!review && candidates.some(item => item.kind === review.kind && matches(item.transfer, review))
  useEffect(() => { if (review && !valid) choose(undefined) }, [review, valid])
  async function inspect(kind: Engine, transfer: Transfer) {
    if (pending || blocked || !allowed(s)) return
    setPending(kind)
    warn('')
    try {
      const { restoreVision } = await api<{restoreVision?: Offer[]}>('model.inventory')
      if (!allowed(s)) return
      const offer = restoreVision?.find(item => item.kind === kind && matches(transfer, item))
      if (!offer || !matches(removed(current(), kind), offer)) warn(stale)
      else choose(offer)
    } catch { warn('Impossibile verificare i componenti di visione.') }
    finally { setPending(undefined) }
  }
  return <>
    {candidates.map(({ kind, transfer }) => {
      const row = s.transfers.find(item => item.id === files[kind].id)
      if (row?.state === 'error' && !row.done && row.historyEntry === null)
        return <small key={kind}>{tr('Download non riuscito. In Model Hub → Catalogo online cerca {repo} e seleziona {file}.',
          {repo: row.meta.repo, file: row.meta.file})}</small>
      if (row && ['queued', 'running', 'checking', 'paused', 'error'].includes(row.state))
        return <small key={kind}>{tr('Segui {file} in Download. Al termine verifica di nuovo i componenti di visione.', {file: files[kind].name})}</small>
      if (kind === 'qwen' && row?.state === 'removed' && !transfer)
        return <small key={kind}>{tr('Cerca Qwen3VL-4B-Instruct-Q4_K_M.gguf in I miei modelli. Per ripristinare mmproj serve la stessa revisione.')}</small>
      if (kind === 'omni' && row?.state === 'done')
        return <small key={kind}>{tr('Verifica il file ONNX in I miei modelli e il runtime OmniVision-2 del profilo.')}</small>
      if (!transfer) return <small key={kind}>{tr(kind === 'qwen'
        ? 'Per Qwen3-VL verifica che il GGUF e il file mmproj siano della stessa revisione.'
        : 'Per OmniParser servono il modello ONNX e il runtime verificato da EDEN.')}</small>
      return <Button key={kind} data-vision-restore={kind} disabled={blocked || !!pending}
        onClick={() => inspect(kind, transfer)}>
        <Download size={17} aria-hidden/>
        {pending === kind ? tr('Verifica in corso…') : tr('Ripristina {file} · {size}', {
          file: files[kind].name, size: formatBytes(transfer.size),
        })}
      </Button>
    })}
    {s.profile.offline && candidates.some(item => item.transfer) &&
      <small>{tr('Solo locale è attivo. Per scaricare, disattivalo in Impostazioni → Connessioni.')}</small>}
    {error && <small role="alert">{tr(error)}</small>}
    {valid && review && <Approval offer={review} close={() => choose(undefined)}/>}
  </>
}
