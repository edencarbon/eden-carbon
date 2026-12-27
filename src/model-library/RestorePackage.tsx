import { useState } from 'react'
import { Download, FolderOpen } from 'lucide-react'
import { change, formatBytes, go, importProgress, notify, route, snapshot, useStateData } from '../client'
import { tr } from '../i18n'
import type { Transfer } from '../types'
import { Button, Dialog, Row } from '../ui'

type Source = 'local' | 'download'
type Props = {transfer: Transfer; restored: (id: string) => Promise<void>}

export default function RestorePackage({transfer, restored}: Props) {
  const s = useStateData()
  const [source, setSource] = useState<Source>()
  const progress = importProgress.use()
  const {meta, id, updated} = transfer
  const local = source === 'local'
  const networkBlocked = s.profile.offline || s.stopped || s.paused
  const blocked = local ? s.stopped : networkBlocked
  const title = local ? tr('Scegli copia locale') : tr('Conferma download')
  const warning = s.stopped ? tr('Arresto globale attivo') : s.profile.offline ? tr('Solo locale attivo')
    : s.paused ? tr('Riattiva coda') : ''
  async function submit() {
    if (!source || blocked) return
    const page = route.get()
    const {repo, revision, file, container, bytes, license} = meta
    const result = await change<{id: string} | null>('model.restorePackage', {
      profile: s.profile.id, id, updated, source, consent: true,
      review: {repo, revision, file, container, bytes, license},
    })
    const current = snapshot.get()
    if (page !== route.get() || current?.profile.id !== s.profile.id ||
        current?.project !== s.project || current?.chat !== s.chat) return
    setSource(undefined)
    if (!result || result.id !== id) return
    if (local) await restored(id)
    else {notify('Download in coda'); go('downloads')}
  }
  return <>
    <p>{tr('Il file manca nella cartella di EDEN. Se lo hai spostato, scegli la copia dal tuo disco.')}</p>
    <div className="actions wrap" data-restore-package={id}>
      <Button primary disabled={s.stopped} onClick={() => {importProgress.set(0); setSource('local')}}>
        <FolderOpen size={17}/>{tr('Scegli copia locale')}
      </Button>
      <Button disabled={networkBlocked} onClick={() => setSource('download')}>
        <Download size={17}/>{tr('Scarica di nuovo')}
      </Button>
    </div>
    {warning && <small>{warning}</small>}
    {source && <Dialog title={title} onClose={() => setSource(undefined)} submit={submit}
      footer={<><Button onClick={() => setSource(undefined)}>{tr('Annulla')}</Button>
        <Button type="submit" disabled={blocked} primary>{tr(local ? 'Seleziona e verifica' : 'Scarica di nuovo')}</Button></>}>
      <p>{tr(local ?
        'EDEN verifica il contenuto e salva una copia nel profilo. Il file originale resta intatto. Non serve Internet.' :
        'EDEN scaricherà lo stesso file da Hugging Face e verificherà il contenuto. Nessuna chat verrà inviata.')}</p>
      <div className="rows" data-restore-review={source}>
        <Row label={tr('File')}>{meta.file}</Row>
        <Row label={tr('Dimensione')}>{formatBytes(meta.bytes)}</Row>
        <Row label={tr('Origine')}>huggingface.co · {meta.repo}</Row>
        <Row label={tr('Licenza')}>{meta.license}</Row>
        <Row label={tr('Revisione')}>{meta.revision}</Row>
        <Row label="SHA-256">{id}</Row>
      </div>
      {blocked && <p role="status">{warning}</p>}
      {local && progress > 0 && <progress value={progress} max={1}/>}
    </Dialog>}
  </>
}
