import { useState } from 'react'
import { HardDrive, Trash2 } from 'lucide-react'
import { change, close, current, formatBytes, measure, modal, open, useStateData } from '../client'
import { tr } from '../i18n'
import { useManaged } from '../managed/useManaged'
import { modelNames } from '../model-library/labels'
import { visionIds } from '../model-library/logic'
import type { Model, State, Transfer } from '../types'
import { Button, Dialog } from '../ui'
import { MemoryButton, useResidents } from './index'

type Copy = { model: Model; transfer?: never } | { model?: never; transfer: Transfer }
type Review = {
  kind: 'gguf' | 'package'
  id: string
  name: string
  file: string
  format: string
  bytes: number
  stamp: number
  profile: string
  project: string
  chat: string
  weightkit: boolean
}

function review(s: State, {model, transfer}: Copy): Review | undefined {
  const scope = {profile:s.profile.id, project:s.project, chat:s.chat}
  if (model) {
    const id = model.id
    const name = modelNames(s.models).get(id) || model.name
    const file = s.transfers.find(t => t.id === id && !t.meta?.external && t.state === 'done')?.meta?.file
    return {...scope, kind:'gguf', id, name, file: file || '', bytes:model.bytes, stamp:model.installed,
      format:'GGUF', weightkit:false}
  }
  const m = transfer.meta
  if (transfer.state !== 'done' || transfer.id !== m?.id || !m.external || m.component || m.blocked ||
      !Number.isSafeInteger(transfer.updated) || transfer.size !== transfer.done || transfer.size !== m.bytes ||
      transfer.size <= 0 || !m.file || s.models.some(item=>item.id===transfer.id)) return
  const name = m.id === visionIds.omni ? 'OmniParser V2' :
    m.id === visionIds.projector ? 'Qwen3-VL · mmproj' : m.name || m.file
  return {...scope, kind:'package', id:transfer.id, name, file:m.file, bytes:transfer.size, stamp:transfer.updated,
    format:m.container || m.format, weightkit:!!m.weightkit}
}

function valid(s: State, copy: Review) {
  const source = copy.kind === 'gguf' ? s.models.find(item=>item.id===copy.id) : s.transfers.find(item=>item.id===copy.id)
  if (!source) return false
  const next = review(s, 'meta' in source ? {transfer:source} : {model:source})
  return next && next.kind === copy.kind && next.name === copy.name && next.file === copy.file &&
    next.bytes === copy.bytes && next.stamp === copy.stamp && next.format === copy.format &&
    next.weightkit === copy.weightkit && next.profile === copy.profile &&
    next.chat === copy.chat && next.project === copy.project
}

export function RemoveModelButton(props: Copy) {
  const s = useStateData()
  const copy = review(s, props)
  if (!copy) return null
  return <Button className="small plain model-memory-button" data-remove-model={copy.kind}
    onClick={()=>open('removeModel', copy)}>
    <Trash2 size={16} aria-hidden/>{tr('Elimina dal PC')}
  </Button>
}

const stale = 'Elenco cambiato. Aggiorna i file locali e riprova.'

export function RemoveModelDialog({copy}: {copy: Review}) {
  const checked = copy.format === 'Basalt'
  const manager = useManaged(checked)
  const {s, rows, status, pending, ggufKnown} = useResidents(manager)
  const [problem, setProblem] = useState('')
  const obsolete = !valid(s, copy)
  const loaded = rows.find(row=>row.id === copy.id)
  const waiting = checked && (manager.reading || status?.state === 'starting' || status?.state === 'stopping')
  const unknown = checked && (manager.stale || status?.ready && !status.live)
  const blocked = obsolete || !!loaded || waiting || pending || unknown || (copy.kind === 'gguf' && !ggufKnown)
  const warning = copy.weightkit ? 'Le copie esportate in ComfyUI restano al loro posto.' :
    checked ? 'Verrà disattivato l’avvio automatico per questo modello.' :
    copy.id === visionIds.projector || copy.id === visionIds.qwen ? 'Per descrivere immagini con Qwen3-VL servono sia il modello sia il proiettore.' :
    copy.id === visionIds.omni ? 'Per rilevare le icone con OmniParser servirà di nuovo questo file.' : ''
  async function remove() {
    if (blocked || !valid(current(), copy)) throw Error(stale)
    const {id, project, chat} = copy
    if (copy.kind === 'gguf') await change('model.remove', {project, chat, id, consent:true}, 'Modello rimosso')
    else await change('download.remove', {project, chat, id, updated:copy.stamp, consent:true}, 'File rimosso')
    if (modal.get().at(-1)?.data === copy) close()
  }
  return <Dialog title={tr('Eliminare il file dal PC?')} submit={remove} footer={<>
    <Button data-focus="" onClick={close}>{tr('Annulla')}</Button>
    {!blocked && <Button primary data-confirm-remove="" type="submit">{tr('Elimina dal PC')}</Button>}
  </>}>
    <section className="model-memory" data-remove-review={copy.kind}>
      <div className="model-memory-row">
        <HardDrive size={20} aria-hidden/>
        <div><strong><bdi>{copy.name}</bdi></strong>
          {copy.file && copy.file !== copy.name && <span className="mono"><bdi>{copy.file}</bdi></span>}
          <small>{copy.format} · {formatBytes(copy.bytes, 2)}</small>
        </div>
      </div>
      <p>{tr('Elimini solo questa copia di EDEN. Le chat e i file originali importati restano disponibili.')}</p>
      {warning && <small>{tr(warning)}</small>}
      {obsolete ? <p role="alert">{tr(stale)}</p> : loaded ? <>
        <p>{tr('Libera prima la memoria. Potrai poi confermare l’eliminazione del file.')}</p>
        <div><MemoryButton manager={manager} modelId={copy.id} kind={loaded.kind} reportError={setProblem}/></div>
        {problem && <p role="alert">{tr(problem)}</p>}
      </> : waiting || pending ? <p role="status">{tr('Verifica in corso…')}</p> : unknown ?
        <Button onClick={manager.read}>{tr('Aggiorna stato di Basalt')}</Button> :
        copy.kind === 'gguf' && !ggufKnown && <div className="inline spread wrap">
          <small role="status">{tr('Stato dei modelli incompleto. Aggiorna e riprova.')}</small>
          <Button onClick={() => measure().catch(() => undefined)}>{tr('Aggiorna')}</Button>
        </div>}
    </section>
  </Dialog>
}
