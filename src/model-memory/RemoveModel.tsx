import { useEffect, useState } from 'react'
import { HardDrive, Trash2 } from 'lucide-react'
import { api, change, close, confirmAction, current, formatBytes, go, listObjects, measure, modal, open, useStateData } from '../client'
import { tr } from '../i18n'
import { useManaged } from '../managed/useManaged'
import { modelNames } from '../model-library/labels'
import { visionIds } from '../model-library/logic'
import { componentFile, fileTitle, removalWarning } from '../model-library/component-files'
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
  component?: string
  revision?: string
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
  const component = componentFile(m)
  if (transfer.state !== 'done' || transfer.id !== m?.id || (!component && (!m.external || m.component)) || m.blocked ||
      (component && (!m.revision || !m.format || !Number.isSafeInteger(transfer.size) ||
        s.transfers.filter(row => row.id === transfer.id).length !== 1)) ||
      !Number.isSafeInteger(transfer.updated) || transfer.size !== transfer.done || transfer.size !== m.bytes ||
      transfer.size <= 0 || !m.file || s.models.some(item=>item.id===transfer.id)) return
  const name = m.id === visionIds.omni ? 'OmniParser V2' :
    m.id === visionIds.projector ? 'Qwen3-VL · mmproj' : fileTitle(m)
  return {...scope, kind:'package', id:transfer.id, name, file:m.file, bytes:transfer.size, stamp:transfer.updated,
    format:m.container || m.format, weightkit:!!m.weightkit, component, revision:m.revision}
}

function valid(s: State, copy: Review) {
  const source = copy.kind === 'gguf' ? s.models.find(item=>item.id===copy.id) : s.transfers.find(item=>item.id===copy.id)
  if (!source) return false
  const next = review(s, 'meta' in source ? {transfer:source} : {model:source})
  return next && next.kind === copy.kind && next.name === copy.name && next.file === copy.file &&
    next.bytes === copy.bytes && next.stamp === copy.stamp && next.format === copy.format &&
    next.component === copy.component && next.revision === copy.revision &&
    next.weightkit === copy.weightkit && next.profile === copy.profile &&
    next.chat === copy.chat && next.project === copy.project
}

export function RemoveModelButton(props: Copy) {
  const s = useStateData()
  const copy = review(s, props)
  if (!copy) return null
  return <Button className="small plain model-memory-button" data-remove-model={copy.kind}
    data-remove-component={copy.component}
    label={copy.component ? tr('Elimina dal PC · {name}', {name:copy.name}) : undefined}
    onClick={()=>open('removeModel', copy)}>
    <Trash2 size={16} aria-hidden/>{tr('Elimina dal PC')}
  </Button>
}

const stale = 'Elenco cambiato. Aggiorna i file locali e riprova.'

const reasons = {
  drive: ['Prima di rimuovere questo modello torna alla posizione originale in Archiviazione.', 'Archiviazione', () => go('storage')],
  job: ['Un lavoro utilizza ancora questo modello', 'Lavori', () => go('agents','jobs')],
  agent: ['Scegli un altro modello per l’agente che usa questo file.', 'Agenti', () => go('agents')],
  flow: ['Sostituisci il modello nel flusso che usa questo file.', 'Studio nodi', () => go('nodes')],
  preset: ['Scollega il modello dai preset che lo usano. I parametri salvati resteranno disponibili.', 'Preset', () => { close(); open('presets') }],
  other: ['Un altro progetto usa questo modello. Controlla anche Archivio e Cestino.', 'Spazi', () => go('spaces')],
  transfer: ['Trasferimento già attivo', 'Download', () => go('downloads')],
} as const
type Block = keyof typeof reasons | 'unknown' | null
function request(copy:Review) {
  const {project,chat,profile,id,bytes,stamp:installed}=copy
  return {project,chat,profile,id,bytes,installed}
}
function useRemovalCheck(copy:Review, inactive:boolean) {
  const [attempt,retry]=useState(0)
  const [result,setResult]=useState<{target:Review;attempt:number;block:Block}>()
  useEffect(()=>{
    if(inactive || copy.kind!=='gguf')return
    let active=true
    const show=(block:Block)=>{ if(active)setResult({target:copy,attempt,block}) }
    void api<{blocked:unknown}>('model.removalCheck',request(copy)).then(info=>{
      const value=info?.blocked
      show(value===null?null:typeof value==='string' && Object.hasOwn(reasons,value)?value as keyof typeof reasons:'unknown')
    }).catch(()=>show('unknown'))
    return ()=>{ active=false }
  },[copy,attempt,inactive])
  const block=copy.kind!=='gguf'?null:
    result?.target===copy && result.attempt===attempt ? result.block : 'checking'
  return {block,retry:()=>retry(n=>n+1)} as const
}

export function RemoveModelDialog({copy}: {copy: Review}) {
  const checked = copy.format === 'Basalt'
  const manager = useManaged(checked)
  const {s, rows, status, pending, ggufKnown} = useResidents(manager)
  const [problem, setProblem] = useState('')
  const obsolete = !valid(s, copy)
  const loaded = rows.find(row=>row.id === copy.id)
  const waiting = checked && (manager.reading || status?.state === 'starting' || status?.state === 'stopping')
  const unknown = checked && (manager.stale || status?.ready && !status.live)
  const {block,retry}=useRemovalCheck(copy,obsolete)
  const reason=block && block!=='checking' && block!=='unknown' ? reasons[block] : undefined
  const presets=block==='preset' ? listObjects<{model?:string}>(s,'preset').filter(p=>p.data?.model===copy.id) : []
  function unpin(preset:typeof presets[number]) {
    const {id,rev,name}=preset
    confirmAction(tr('Scollegare il modello da «{name}»?',{name}),
      tr('Il preset userà il modello del progetto. Il file rimane sul PC finché non ne confermi l’eliminazione.'),
      tr('Scollega'),async()=>{
        const state=current()
        if(!valid(state,copy) || !state.objects.some(o=>o.id===id && o.kind==='preset' && o.rev===rev))throw Error(stale)
        try { await change('model.unpinPreset',{...request(copy),preset:id,rev,consent:true}) }
        finally { retry() }
      })
  }
  const blocked = obsolete || !!loaded || waiting || pending || unknown || block!==null || (copy.kind === 'gguf' && !ggufKnown)
  const warning = copy.component ? removalWarning(copy.component) :
    copy.weightkit ? 'Le copie esportate in ComfyUI restano al loro posto.' :
    checked ? 'Verrà disattivato l’avvio automatico per questo modello.' :
    copy.id === visionIds.projector || copy.id === visionIds.qwen ? 'Per descrivere immagini con Qwen3-VL servono sia il modello sia il proiettore.' :
    copy.id === visionIds.omni ? 'Per rilevare le icone con OmniParser servirà di nuovo questo file.' : ''
  async function remove() {
    if (blocked || !valid(current(), copy)) throw Error(stale)
    const {id, project, chat} = copy
    if (copy.kind === 'gguf') {
      try { await change('model.remove', {...request(copy), consent:true}, 'Modello rimosso') }
      catch(error){ retry(); throw error }
    }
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
      {copy.component && <p className="mono">SHA-256 · {copy.id}</p>}
      {warning && <small>{tr(warning)}</small>}
      {obsolete ? <p role="alert">{tr(stale)}</p> : block==='checking' ?
        <p role="status">{tr('Verifica in corso…')}</p> : block ?
        <div data-removal-block={block}>
          <p role="alert">{tr(reason?.[0] ?? 'Non riesco a verificare se il modello è in uso. Riprova.')}</p>
          <div className="inline wrap">
            {presets.map(preset=><Button key={preset.id} data-unpin-preset="" onClick={()=>unpin(preset)}>
              <bdi>{tr('Scollega da {name}',{name:preset.name})}</bdi>
            </Button>)}
            {reason && !presets.length && <Button onClick={reason[2]}>{tr(reason[1])}</Button>}
            <Button className="plain" onClick={retry}>{tr('Riprova')}</Button>
          </div>
        </div> : null}
      {!obsolete && (loaded ? <>
        <p>{tr(block ? 'Puoi liberare la memoria senza eliminare il file.' : 'Libera prima la memoria. Potrai poi confermare l’eliminazione del file.')}</p>
        <div><MemoryButton manager={manager} modelId={copy.id} kind={loaded.kind} reportError={setProblem}/></div>
        {problem && <p role="alert">{tr(problem)}</p>}
      </> : waiting || pending ? <p role="status">{tr('Verifica in corso…')}</p> : unknown ?
        <Button onClick={manager.read}>{tr('Aggiorna stato di Basalt')}</Button> :
        copy.kind === 'gguf' && !ggufKnown && <div className="inline spread wrap">
          <small role="status">{tr('Stato dei modelli incompleto. Aggiorna e riprova.')}</small>
          <Button onClick={() => measure().catch(() => undefined)}>{tr('Aggiorna')}</Button>
        </div>)}
    </section>
  </Dialog>
}
